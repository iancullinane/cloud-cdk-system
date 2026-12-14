import { readFileSync } from 'fs';
import { join } from 'path';
import { Stack } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { buildApp } from '../lib/build-app';
import { testConfig } from './fixtures';

const nodeMajor = readFileSync(join(__dirname, '..', '.nvmrc'), 'utf8').trim();

function stacksOf() {
  const { stage } = buildApp(testConfig);
  const stacks = stage.node.children.filter((c): c is Stack => Stack.isStack(c));
  const byName = (name: string) => {
    const s = stacks.find((x) => x.stackName === name);
    if (!s) throw new Error(`stack ${name} not found; have ${stacks.map((x) => x.stackName).join(', ')}`);
    return s;
  };
  return {
    stacks,
    shared: byName('testapp-test-shared'),
    service: byName('testapp-test-service'),
  };
}

const expectedTags = [
  { Key: 'app', Value: 'testapp' },
  { Key: 'repo', Value: 'some-owner/some-repo' },
  { Key: 'stage', Value: 'test' },
];

function sortedTags(tags: Array<{ Key: string; Value: string }>) {
  return [...tags].sort((a, b) => a.Key.localeCompare(b.Key));
}

describe('buildApp', () => {
  test('the stage holds exactly the shared and service stacks, with fixed names', () => {
    const { stacks } = stacksOf();
    expect(stacks.map((s) => s.stackName).sort()).toEqual(['testapp-test-service', 'testapp-test-shared']);
  });

  test('both stacks target the configured account and region', () => {
    const { shared, service } = stacksOf();
    for (const s of [shared, service]) {
      expect(s.account).toBe('123456789012');
      expect(s.region).toBe('eu-west-2');
    }
  });

  test('the synthesized assembly deploys the shared stack before the service stack', () => {
    // Cross-stack reference dependencies are recorded at synthesis; the CLI orders deploys from the assembly.
    const { stage } = buildApp(testConfig);
    const assembly = stage.synth();
    const [service, shared] = ['testapp-test-service', 'testapp-test-shared'].map((n) => assembly.getStackByName(n));
    expect(service.dependencies.map((d) => d.id)).toContain(shared.id);
  });

  test('the shared stack has one SNS topic and exports a value', () => {
    const template = Template.fromStack(stacksOf().shared);
    template.resourceCountIs('AWS::SNS::Topic', 1);
    const outputs = template.findOutputs('*', { Export: Match.anyValue() });
    expect(Object.keys(outputs).length).toBeGreaterThanOrEqual(1);
  });

  test('the service function receives the topic ARN through a cross-stack import', () => {
    const template = Template.fromStack(stacksOf().service);
    template.resourceCountIs('AWS::Lambda::Function', 1);
    template.hasResourceProperties('AWS::Lambda::Function', {
      Environment: { Variables: { TOPIC_ARN: { 'Fn::ImportValue': Match.anyValue() } } },
    });
  });

  test('the function runtime matches the Node major in .nvmrc', () => {
    const template = Template.fromStack(stacksOf().service);
    template.hasResourceProperties('AWS::Lambda::Function', { Runtime: `nodejs${nodeMajor}.x` });
  });

  test('the topic and the function carry exactly the app, stage and repo tags', () => {
    const { shared, service } = stacksOf();
    const topics = Template.fromStack(shared).findResources('AWS::SNS::Topic');
    const fns = Template.fromStack(service).findResources('AWS::Lambda::Function');
    for (const resource of [...Object.values(topics), ...Object.values(fns)]) {
      expect(sortedTags(resource.Properties.Tags)).toEqual(expectedTags);
    }
  });
});
