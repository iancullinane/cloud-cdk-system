/*
 * Template snapshots.
 *
 * Read a changed snapshot before running `npx jest -u`:
 *   - A removed `Export` under `Outputs` means another stack may still import it.
 *     Removing it takes two PRs: see docs/runbook.md#removing-a-shared-value.
 *   - A changed logical ID (a resource key) means CloudFormation will REPLACE that resource.
 *
 * Asset hashes are masked, so editing lambda/handler.ts does not change the snapshot.
 * Snapshots are generated locally and committed; CI fails if one is missing.
 */
import { Stack } from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { buildApp } from '../lib/build-app';
import { testConfig } from './fixtures';

const ASSET_HASH = /[a-f0-9]{64}/g;

function mask(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value).replace(ASSET_HASH, 'ASSET_HASH'));
}

describe('template snapshots', () => {
  const { stage } = buildApp(testConfig);
  const stacks = stage.node.children.filter((c): c is Stack => Stack.isStack(c));

  test.each(stacks.map((s) => [s.stackName, s] as const))('%s matches its snapshot', (_name, stack) => {
    expect(mask(Template.fromStack(stack).toJSON())).toMatchSnapshot();
  });
});
