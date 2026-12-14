import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { parse } from 'yaml';

const dir = join(__dirname, '..', '.github', 'workflows');
const files = ['build.yml', 'pr.yml', 'deploy.yml'] as const;
type Name = (typeof files)[number];

const raw = {} as Record<Name, string>;
const wf = {} as Record<Name, any>;
for (const f of files) {
  const path = join(dir, f);
  raw[f] = existsSync(path) ? readFileSync(path, 'utf8') : '';
  wf[f] = parse(raw[f]) ?? {};
}

const jobs = (f: Name): [string, any][] => Object.entries(wf[f].jobs ?? {});
const allJobs = () => files.flatMap((f) => jobs(f).map(([id, job]) => ({ f, id, job })));
const steps = (job: any): any[] => job.steps ?? [];
const runs = (job: any) => steps(job).map((s) => (s.run ?? '') as string);
const hasIdToken = (job: any) => job.permissions?.['id-token'] === 'write';

describe('workflow files', () => {
  test.each(files)('%s exists and declares permissions: {} at the top level', (f) => {
    expect(raw[f]).not.toBe('');
    expect(wf[f].permissions).toEqual({});
  });

  test('job ids match the required checks (lint, build / build, diff)', () => {
    expect(Object.keys(wf['build.yml'].jobs)).toEqual(['build']);
    expect(Object.keys(wf['pr.yml'].jobs)).toEqual(['lint', 'build', 'diff', 'comment']);
    expect(Object.keys(wf['deploy.yml'].jobs)).toEqual(['build', 'deploy']);
    expect(wf['pr.yml'].jobs.build.uses).toBe('./.github/workflows/build.yml');
    expect(wf['deploy.yml'].jobs.build.uses).toBe('./.github/workflows/build.yml');
  });

  test('id-token: write appears only on pr.yml diff and deploy.yml deploy', () => {
    const withIdToken = allJobs().filter(({ job }) => hasIdToken(job)).map(({ f, id }) => `${f}:${id}`);
    expect(withIdToken.sort()).toEqual(['deploy.yml:deploy', 'pr.yml:diff']);
  });

  test('no job holds both id-token: write and pull-requests: write', () => {
    for (const { job } of allJobs()) {
      expect(hasIdToken(job) && job.permissions?.['pull-requests'] === 'write').toBe(false);
    }
  });

  test('every job declares its own permissions', () => {
    for (const { f, id, job } of allJobs()) {
      expect({ job: `${f}:${id}`, permissions: job.permissions }).toEqual({ job: `${f}:${id}`, permissions: expect.any(Object) });
    }
  });

  test('every remote uses: is pinned to a 40-character commit SHA', () => {
    const uses = allJobs().flatMap(({ job }) => [job.uses, ...steps(job).map((s) => s.uses)]).filter(Boolean) as string[];
    const remote = uses.filter((u) => !u.startsWith('./'));
    expect(remote.length).toBeGreaterThan(0);
    for (const u of remote) expect(u).toMatch(/^[\w.-]+\/[\w.-]+(\/[\w./-]+)?@[0-9a-f]{40}$/);
  });

  test('every checkout sets persist-credentials: false', () => {
    const checkouts = allJobs().flatMap(({ job }) => steps(job)).filter((s) => s.uses?.startsWith('actions/checkout@'));
    expect(checkouts.length).toBeGreaterThan(0);
    for (const s of checkouts) expect(s.with?.['persist-credentials']).toBe(false);
  });

  test('triggers: build is reusable only, pr on pull_request to trunk, deploy on push to trunk', () => {
    expect(wf['build.yml'].on).toEqual({ workflow_call: null });
    expect(wf['pr.yml'].on).toEqual({ pull_request: { branches: ['trunk'] } });
    expect(wf['deploy.yml'].on).toEqual({ push: { branches: ['trunk'] } });
  });

  test('concurrency: PR runs cancel older runs; deploys queue and are never cancelled', () => {
    expect(wf['pr.yml'].concurrency).toEqual({ group: 'pr-${{ github.event.pull_request.number }}', 'cancel-in-progress': true });
    expect(wf['deploy.yml'].concurrency).toBeUndefined();
    expect(wf['deploy.yml'].jobs.deploy.concurrency).toEqual({
      group: 'cdk-deploy-${{ github.repository }}',
      'cancel-in-progress': false,
    });
  });

  test.each(['--hotswap', '--no-rollback', '--all', '--concurrency', 'pull_request_target'])('no workflow contains %s', (s) => {
    for (const f of files) expect(raw[f]).not.toContain(s);
  });

  test('build.yml runs npm ci, build, test and synth, then uploads cdk.out as cdk-out', () => {
    const job = wf['build.yml'].jobs.build;
    expect(job.permissions).toEqual({ contents: 'read' });
    expect(runs(job).filter(Boolean)).toEqual(['npm ci', 'npm run build', 'npm test', 'npm run synth']);
    const upload = steps(job).find((s) => s.uses?.startsWith('actions/upload-artifact@'));
    expect(upload.with).toMatchObject({ name: 'cdk-out', path: 'cdk.out', 'retention-days': 3 });
  });
});

describe('jobs that hold AWS credentials', () => {
  const credentialed = () => allJobs().filter(({ job }) => hasIdToken(job));

  test('install with npm ci --ignore-scripts and nothing else', () => {
    for (const { job } of credentialed()) {
      const installs = runs(job).filter((r) => /\bnpm (ci|install|i)\b/.test(r));
      expect(installs).toEqual(['npm ci --ignore-scripts']);
    }
  });

  test('never build, test or synthesize; every cdk command reads the built cdk.out', () => {
    for (const { job } of credentialed()) {
      const all = runs(job).join('\n');
      expect(all).not.toMatch(/npm (run|test)|cdk synth|tsx|tsc/);
      const cdkCalls = all.split('\n').filter((l) => /\bcdk\b/.test(l));
      expect(cdkCalls.length).toBeGreaterThan(0);
      for (const l of cdkCalls) expect(l).toMatch(/npx cdk (diff|deploy) --app cdk\.out '\*\*'/);
    }
  });

  test('download the cdk-out artifact from the build job', () => {
    for (const { job } of credentialed()) {
      expect(job.needs).toBe('build');
      const dl = steps(job).find((s) => s.uses?.startsWith('actions/download-artifact@'));
      expect(dl.with).toMatchObject({ name: 'cdk-out', path: 'cdk.out' });
    }
  });

  test.each([
    ['pr.yml', 'diff', 'github-pr'],
    ['deploy.yml', 'deploy', 'github-deploy'],
  ] as const)('%s %s assumes <app>-%s from config, restricted to the configured account', (f, id, suffix) => {
    {
      const job = wf[f].jobs[id];
      const creds = steps(job).find((s) => s.uses?.startsWith('aws-actions/configure-aws-credentials@'));
      expect(creds.with).toMatchObject({
        'role-to-assume': `arn:aws:iam::\${{ steps.cfg.outputs.account }}:role/\${{ steps.cfg.outputs.app }}-${suffix}`,
        'aws-region': '${{ steps.cfg.outputs.region }}',
        'allowed-account-ids': '${{ steps.cfg.outputs.account }}',
      });
      const cfgIndex = steps(job).findIndex((s) => s.id === 'cfg');
      expect(cfgIndex).toBeGreaterThan(-1);
      expect(cfgIndex).toBeLessThan(steps(job).indexOf(creds));
    }
  });
});

describe('pr.yml', () => {
  const pr = () => wf['pr.yml'].jobs;
  const forkGuard = 'github.event.pull_request.head.repo.full_name == github.repository';

  test.each(['diff', 'comment'])('%s only runs for branches in this repository (fork guard)', (id) => {
    expect(pr()[id].if).toContain(forkGuard);
  });

  test('lint runs pinned actionlint (checksum verified) and pinned cfn-lint on the trust template', () => {
    const all = runs(pr().lint).join('\n');
    expect(all).toMatch(/sha256sum (-c|--check)/);
    expect(all).toMatch(/actionlint/);
    expect(all).toMatch(/cfn-lint==\$\{?CFN_LINT_VERSION\}?.*bootstrap\/github-oidc\.yaml/);
    expect(pr().lint.env.ACTIONLINT_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    expect(pr().lint.env.ACTIONLINT_SHA256).toMatch(/^[0-9a-f]{64}$/);
    expect(pr().lint.env.CFN_LINT_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });

  test('diff uses the lookup role only (--method=template) and saves the output as diff-txt', () => {
    const job = pr().diff;
    expect(job.permissions).toEqual({ contents: 'read', 'id-token': 'write' });
    expect(runs(job)).toContain("npx cdk diff --app cdk.out '**' --method=template --no-color > diff.txt 2>&1");
    const up = steps(job).find((s) => s.uses?.startsWith('actions/upload-artifact@'));
    expect(up.with).toMatchObject({ name: 'diff-txt', path: 'diff.txt' });
  });

  test('comment has no AWS access and posts diff.txt with the script', () => {
    const job = pr().comment;
    expect(job.needs).toBe('diff');
    expect(job.permissions).toEqual({ contents: 'read', 'pull-requests': 'write' });
    const post = steps(job).find((s) => s.run?.includes('scripts/post-diff-comment.sh'));
    expect(post.run).toBe('bash scripts/post-diff-comment.sh diff.txt');
    expect(Object.keys(post.env).sort()).toEqual(['GH_REPO', 'GH_TOKEN', 'HEAD_SHA', 'PR_NUMBER', 'RUN_URL']);
    expect(post.env.HEAD_SHA).toBe('${{ github.event.pull_request.head.sha }}');
  });
});

describe('deploy.yml deploy job', () => {
  const job = () => wf['deploy.yml'].jobs.deploy;
  const notStale = "steps.stale.outputs.stale == 'false'";

  test('only checkout runs before the stale check', () => {
    const s = steps(job());
    const staleIndex = s.findIndex((x) => x.id === 'stale');
    expect(staleIndex).toBeGreaterThan(0);
    for (const before of s.slice(0, staleIndex)) expect(before.uses).toMatch(/^actions\/checkout@/);
    expect(s[staleIndex].run).toBe('bash scripts/check-stale-run.sh');
    expect(Object.keys(s[staleIndex].env).sort()).toEqual(['GH_REPO', 'GH_TOKEN']);
  });

  test('every step after the stale check is skipped unless stale == false', () => {
    const s = steps(job());
    const after = s.slice(s.findIndex((x) => x.id === 'stale') + 1);
    expect(after.length).toBeGreaterThan(5);
    for (const step of after) expect(step.if).toBe(notStale);
  });

  test('names the AWS session after the run id and short commit SHA', () => {
    const s = steps(job());
    const creds = s.find((x) => x.uses?.startsWith('aws-actions/configure-aws-credentials@'));
    expect(creds.with['role-session-name']).toBe('gh-${{ github.run_id }}-${{ steps.sha.outputs.short }}');
    const sha = s.find((x) => x.id === 'sha');
    expect(sha.run).toContain('short=${GITHUB_SHA::7}');
    expect(s.indexOf(sha)).toBeLessThan(s.indexOf(creds));
  });

  test('diffs, then deploys every stack in the stage without prompting', () => {
    const r = runs(job()).filter((x) => x.includes('cdk'));
    expect(r).toEqual([
      "npx cdk diff --app cdk.out '**'",
      "npx cdk deploy --app cdk.out '**' --require-approval never --progress events",
    ]);
  });
});
