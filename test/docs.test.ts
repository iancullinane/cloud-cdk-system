import { existsSync, readdirSync, readFileSync, statSync } from 'fs';
import { dirname, join, relative } from 'path';
import { loadCfnYaml } from './cfn-yaml';

const root = join(__dirname, '..');
const read = (p: string) => (existsSync(join(root, p)) ? readFileSync(join(root, p), 'utf8') : '');
const headings = (md: string) => md.split('\n').filter((l) => /^#{2,3} /.test(l)).map((l) => l.replace(/^#+ /, ''));

describe('docs/runbook.md', () => {
  const runbook = read('docs/runbook.md');

  test.each([
    'A deploy failed',
    'A stack failed and rolled back',
    'A new stack failed to create',
    'A rollback failed',
    'Export cannot be deleted or is in use',
    "An export's value changed while in use",
    'Trunk head was never deployed',
    'Credentials expired during a deploy',
    'Removing a shared value',
    'Tracing a change',
    'Renaming or transferring the repository',
  ])('has a section "%s"', (h) => {
    expect(headings(runbook)).toContain(h);
  });

  test('gives the exact recovery command for a failed rollback', () => {
    expect(runbook).toContain('aws cloudformation continue-update-rollback --stack-name');
  });

  test('the snapshot test points at a section that exists', () => {
    const snapshotTest = read('test/snapshot.test.ts');
    expect(snapshotTest).toContain('docs/runbook.md#removing-a-shared-value');
  });
});

describe('README.md', () => {
  const readme = read('README.md');

  test('applies the trust template with every parameter it declares', () => {
    const params = Object.keys(loadCfnYaml(join(root, 'bootstrap', 'github-oidc.yaml')).Parameters);
    expect(readme).toContain('aws cloudformation deploy --template-file bootstrap/github-oidc.yaml');
    expect(readme).toContain('--capabilities CAPABILITY_NAMED_IAM');
    for (const p of params) expect(readme).toContain(`${p}=`);
  });

  test('bootstraps with the default qualifier', () => {
    expect(readme).toMatch(/npx cdk bootstrap "aws:\/\/\$ACCOUNT\/\$REGION"/);
    expect(readme).not.toContain('--qualifier');
  });

  test('lists the required status checks by their exact names', () => {
    for (const check of ['`lint`', '`build / build`', '`diff`']) expect(readme).toContain(check);
  });

  test('links to the runbook and states that app stacks deploy only through the pipeline', () => {
    expect(readme).toContain('docs/runbook.md');
    expect(readme).toMatch(/only by the deploy workflow/i);
  });
});

describe('documentation layout', () => {
  const designs = join(root, 'docs', 'designs');
  const markdownUnder = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) return markdownUnder(p);
      return name.endsWith('.md') ? [p] : [];
    });
  const designFolders = () =>
    existsSync(designs) ? readdirSync(designs).filter((n) => statSync(join(designs, n)).isDirectory()) : [];

  test('the repository root holds no markdown except README.md', () => {
    const loose = readdirSync(root).filter((n) => n.endsWith('.md') && n !== 'README.md');
    expect(loose).toEqual([]);
  });

  test('docs/designs holds one folder per design and an index, nothing loose', () => {
    const loose = readdirSync(designs).filter((n) => !statSync(join(designs, n)).isDirectory());
    expect(loose).toEqual(['README.md']);
    expect(designFolders().sort()).toEqual(['config-driven-stacks', 'github-actions-cdk-deployment']);
  });

  test.each(['config-driven-stacks', 'github-actions-cdk-deployment'])('%s has a brief and is listed in the index', (name) => {
    expect(existsSync(join(designs, name, 'brief.md'))).toBe(true);
    expect(read('docs/designs/README.md')).toContain(`](${name}/`);
  });

  test('a design with review reports keeps the reviewed version they cite', () => {
    for (const name of designFolders()) {
      const reviews = join(designs, name, 'reviews');
      if (!existsSync(reviews)) continue;
      expect(existsSync(join(designs, name, 'design.md'))).toBe(true);
      expect(existsSync(join(reviews, 'design-as-reviewed.md'))).toBe(true);
    }
  });

  test('every relative link in README.md and docs/ points at a file that exists', () => {
    const files = [join(root, 'README.md'), ...markdownUnder(join(root, 'docs'))];
    const broken: string[] = [];
    for (const file of files) {
      const text = readFileSync(file, 'utf8').replace(/^(```|````)[\s\S]*?^\1/gm, '');
      for (const [, target] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
        if (/^(https?:|mailto:|#)/.test(target)) continue;
        const path = join(dirname(file), decodeURI(target.split('#')[0]));
        if (!existsSync(path)) broken.push(`${relative(root, file)} -> ${target}`);
      }
    }
    expect(broken).toEqual([]);
  });
});
