import { spawnSync } from 'child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

const scripts = join(__dirname, '..', 'scripts');

/**
 * A stand-in for the gh CLI. Every call is appended to calls.log. A read returns
 * $FAKE_GH_STDOUT, or fails when $FAKE_GH_FAIL is set (writes still succeed, so
 * a test can see a script carry on after a failed read). Every --input payload
 * is copied to payload-<n>.json so the test can read what would have been sent.
 */
const FAKE_GH = `#!/usr/bin/env bash
set -euo pipefail
echo "$*" >> "$FAKE_DIR/calls.log"
args=("$@")
for ((i = 0; i < \${#args[@]}; i++)); do
  if [[ "\${args[i]}" == "--input" ]]; then
    n=$(ls "$FAKE_DIR" | grep -c '^payload-' || true)
    cp "\${args[i+1]}" "$FAKE_DIR/payload-$n.json"
    echo '{}'
    exit 0
  fi
done
if [[ -n "\${FAKE_GH_FAIL:-}" ]]; then echo "gh: HTTP 502" >&2; exit 1; fi
printf '%s' "\${FAKE_GH_STDOUT:-}"
`;

function sandbox() {
  const dir = mkdtempSync(join(tmpdir(), 'scripts-test-'));
  writeFileSync(join(dir, 'gh'), FAKE_GH);
  chmodSync(join(dir, 'gh'), 0o755);
  writeFileSync(join(dir, 'output'), '');
  writeFileSync(join(dir, 'summary'), '');
  const run = (script: string, args: string[], env: Record<string, string>) =>
    spawnSync('bash', [join(scripts, script), ...args], {
      env: {
        PATH: `${dir}:${process.env.PATH}`,
        FAKE_DIR: dir,
        GITHUB_OUTPUT: join(dir, 'output'),
        GITHUB_STEP_SUMMARY: join(dir, 'summary'),
        ...env,
      },
      encoding: 'utf8',
    });
  const read = (f: string) => (existsSync(join(dir, f)) ? readFileSync(join(dir, f), 'utf8') : '');
  const calls = () => read('calls.log').trim().split('\n').filter(Boolean);
  const payloads = () =>
    readdirSync(dir)
      .filter((f) => f.startsWith('payload-'))
      .sort()
      .map((f) => JSON.parse(read(f)));
  return { dir, run, read, calls, payloads };
}

describe('scripts/check-stale-run.sh', () => {
  const SHA = 'a'.repeat(40);
  const HEAD = 'b'.repeat(40);
  const env = { GH_TOKEN: 't', GH_REPO: 'o/r', GITHUB_SHA: SHA };

  test('reads the head of trunk from the GitHub API', () => {
    const s = sandbox();
    s.run('check-stale-run.sh', [], { ...env, FAKE_GH_STDOUT: SHA });
    expect(s.calls()).toEqual(['api repos/o/r/branches/trunk --jq .commit.sha']);
  });

  test('writes stale=false when this run is for the head of trunk', () => {
    const s = sandbox();
    const r = s.run('check-stale-run.sh', [], { ...env, FAKE_GH_STDOUT: `${SHA}\n` });
    expect(r.status).toBe(0);
    expect(s.read('output')).toBe('stale=false\n');
    expect(s.read('summary')).toBe('');
  });

  test('writes stale=true and a summary line when trunk has moved on', () => {
    const s = sandbox();
    const r = s.run('check-stale-run.sh', [], { ...env, FAKE_GH_STDOUT: HEAD });
    expect(r.status).toBe(0);
    expect(s.read('output')).toBe('stale=true\n');
    expect(s.read('summary')).toBe(`Skipped: ${SHA} superseded by ${HEAD}\n`);
  });

  test('fails closed when the API call fails: exit 1, no stale=false', () => {
    const s = sandbox();
    const r = s.run('check-stale-run.sh', [], { ...env, FAKE_GH_FAIL: '1' });
    expect(r.status).toBe(1);
    expect(s.read('output')).not.toContain('stale=false');
  });

  test('fails closed when the API returns something that is not a SHA', () => {
    const s = sandbox();
    const r = s.run('check-stale-run.sh', [], { ...env, FAKE_GH_STDOUT: '' });
    expect(r.status).toBe(1);
    expect(s.read('output')).not.toContain('stale=false');
  });
});

describe('scripts/post-diff-comment.sh', () => {
  const MARKER = '<!-- cdk-diff -->';
  const env = { GH_TOKEN: 't', GH_REPO: 'o/r', PR_NUMBER: '7', HEAD_SHA: 'c'.repeat(40), RUN_URL: 'https://example.test/run/1' };
  const comment = (id: number, login: string, body: string) => ({ id, user: { login }, body });

  function post(diff: string, existing: object[][]) {
    const s = sandbox();
    writeFileSync(join(s.dir, 'diff.txt'), diff);
    // gh api --paginate prints one JSON array per page, back to back.
    const r = s.run('post-diff-comment.sh', [join(s.dir, 'diff.txt')], {
      ...env,
      FAKE_GH_STDOUT: existing.map((p) => JSON.stringify(p)).join(''),
    });
    return { ...s, r };
  }

  test('creates a comment with the marker, the head SHA and the diff in a four-backtick fence', () => {
    const s = post('Stack testapp-test-service\n[~] AWS::Lambda::Function Handler\n', [[]]);
    expect(s.r.status).toBe(0);
    expect(s.calls()[0]).toBe('api --paginate repos/o/r/issues/7/comments');
    expect(s.calls()[1]).toMatch(/^api -X POST repos\/o\/r\/issues\/7\/comments --input /);
    const [{ body }] = s.payloads();
    expect(body).toBe(
      `${MARKER}\nDiff for ${env.HEAD_SHA}\n\n\`\`\`\`\nStack testapp-test-service\n[~] AWS::Lambda::Function Handler\n\n\`\`\`\`\n`,
    );
  });

  test('edits the existing bot comment that has the marker, found on any page', () => {
    const s = post('x', [
      [comment(1, 'someone', 'hello')],
      [comment(2, 'someone', `${MARKER} copied by a person`), comment(3, 'github-actions[bot]', `${MARKER}\nold`), comment(4, 'github-actions[bot]', `${MARKER}\nolder`)],
    ]);
    expect(s.r.status).toBe(0);
    expect(s.calls()[1]).toMatch(/^api -X PATCH repos\/o\/r\/issues\/comments\/3 --input /);
    expect(s.payloads()).toHaveLength(1);
  });

  test('ignores marker comments by other users and bot comments without the marker', () => {
    const s = post('x', [[comment(2, 'someone', MARKER), comment(5, 'github-actions[bot]', 'other bot comment')]]);
    expect(s.calls()[1]).toMatch(/^api -X POST /);
  });

  test('cuts a long diff to 60,000 characters and links to the run', () => {
    const s = post('y'.repeat(70_000), [[]]);
    const [{ body }] = s.payloads();
    expect(body).toContain('y'.repeat(60_000));
    expect(body).not.toContain('y'.repeat(60_001));
    expect(body).toContain(`Diff cut at 60,000 characters. Full diff: ${env.RUN_URL}`);
    expect(body.length).toBeLessThan(65_536);
  });

  test('does not add the cut notice to a short diff', () => {
    const [{ body }] = post('short', [[]]).payloads();
    expect(body).not.toContain('Diff cut');
  });

  test('fails without posting when listing comments fails (no duplicate comment)', () => {
    const s = sandbox();
    writeFileSync(join(s.dir, 'diff.txt'), 'x');
    const r = s.run('post-diff-comment.sh', [join(s.dir, 'diff.txt')], { ...env, FAKE_GH_FAIL: '1' });
    expect(r.status).not.toBe(0);
    expect(s.payloads()).toEqual([]);
  });
});
