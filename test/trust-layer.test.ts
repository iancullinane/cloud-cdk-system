import { readFileSync } from 'fs';
import { join } from 'path';
import { loadCfnYaml } from './cfn-yaml';

const root = join(__dirname, '..');
const template = loadCfnYaml(join(root, 'bootstrap', 'github-oidc.yaml'));
const resources: Record<string, any> = template.Resources;

function roleNamed(suffix: string) {
  const match = Object.values(resources).find(
    (r) => r.Type === 'AWS::IAM::Role' && JSON.stringify(r.Properties.RoleName) === JSON.stringify({ 'Fn::Sub': `\${AppName}-${suffix}` }),
  );
  if (!match) throw new Error(`no AWS::IAM::Role named \${AppName}-${suffix}`);
  return match.Properties;
}

const bootstrapRole = (kind: string) => ({
  'Fn::Sub': `arn:\${AWS::Partition}:iam::\${AWS::AccountId}:role/cdk-hnb659fds-${kind}-role-\${AWS::AccountId}-\${AWS::Region}`,
});

const roles = {
  pr: { name: 'github-pr', sub: 'pull_request', assumes: ['lookup'] },
  deploy: { name: 'github-deploy', sub: 'ref:refs/heads/trunk', assumes: ['lookup', 'deploy', 'file-publishing'] },
};

describe('bootstrap/github-oidc.yaml', () => {
  test('declares the expected parameters', () => {
    for (const p of ['AppName', 'GitHubOwner', 'GitHubRepo']) {
      expect(template.Parameters[p].Type).toBe('String');
    }
    expect(template.Parameters.CreateOidcProvider).toMatchObject({ Type: 'String', AllowedValues: ['true', 'false'] });
  });

  test('creates the OIDC provider only when CreateOidcProvider is true', () => {
    expect(template.Conditions.CreateProvider).toEqual({ 'Fn::Equals': [{ Ref: 'CreateOidcProvider' }, 'true'] });
    const provider = Object.values(resources).find((r) => r.Type === 'AWS::IAM::OIDCProvider');
    expect(provider.Condition).toBe('CreateProvider');
    expect(provider.Properties.Url).toBe('https://token.actions.githubusercontent.com');
    expect(provider.Properties.ClientIdList).toEqual(['sts.amazonaws.com']);
  });

  describe.each(Object.entries(roles))('%s role', (_key, role) => {
    const props = roleNamed(role.name);

    test('trusts exactly one GitHub OIDC subject with StringEquals on aud and sub', () => {
      const statements = props.AssumeRolePolicyDocument.Statement;
      expect(statements).toHaveLength(1);
      const [s] = statements;
      expect(s.Effect).toBe('Allow');
      expect(s.Action).toBe('sts:AssumeRoleWithWebIdentity');
      expect(Object.keys(s.Condition)).toEqual(['StringEquals']);
      expect(s.Condition.StringEquals).toEqual({
        'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com',
        'token.actions.githubusercontent.com:sub': { 'Fn::Sub': `repo:\${GitHubOwner}/\${GitHubRepo}:${role.sub}` },
      });
    });

    test('may only assume its named CDK bootstrap roles', () => {
      const statements = props.Policies.flatMap((p: any) => p.PolicyDocument.Statement);
      expect(statements).toHaveLength(1);
      expect(statements[0]).toEqual({
        Effect: 'Allow',
        Action: 'sts:AssumeRole',
        Resource: role.assumes.map(bootstrapRole),
      });
      expect(props.ManagedPolicyArns).toBeUndefined();
    });

    test('limits sessions to one hour', () => {
      expect(props.MaxSessionDuration).toBe(3600);
    });
  });

  test('never uses StringLike or a wildcard subject', () => {
    const text = JSON.stringify(template);
    expect(text).not.toContain('StringLike');
    const subs = [...text.matchAll(/"token\.actions\.githubusercontent\.com:sub":(\{[^}]*\}|"[^"]*")/g)].map((m) => m[1]);
    expect(subs).toHaveLength(2);
    for (const s of subs) expect(s).not.toContain('*');
  });

  test('outputs both role ARNs', () => {
    expect(Object.keys(template.Outputs).sort()).toEqual(['DeployRoleArn', 'PrRoleArn']);
  });

  test('uses the same bootstrap qualifier as the CDK app (the default, hnb659fds)', () => {
    const cdkJson = JSON.parse(readFileSync(join(root, 'cdk.json'), 'utf8'));
    expect(cdkJson.context?.['@aws-cdk/core:bootstrapQualifier']).toBeUndefined();
  });
});
