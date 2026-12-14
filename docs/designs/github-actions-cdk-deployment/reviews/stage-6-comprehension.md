# Stage 6: Comprehension Test

**Target:** `design-as-reviewed.md`
**Ranges:** FeatureRange lines 1–603. DetailedRange lines 604–983.
**Reviewer:** `egm-comprehension`, dispatched directly with no document standard and no GoldfishContext.

## Paraphrase: FeatureRange (lines 1-603)

**What this proposes**
The design replaces running `cdk deploy` from a laptop with two GitHub Actions workflows for one TypeScript CDK app, in one AWS account and region. It starts on a personal account and is meant to become the pattern a work team copies.

- **PR workflow (`pr.yml`)**
  - Runs actionlint.
  - Runs a reusable build (`npm ci`, tests, `cdk synth --no-lookups`) with no AWS credentials and uploads `cdk.out`.
  - A separate `diff` job assumes a `<app>-github-pr` role through OIDC. That role can only chain into the CDK bootstrap lookup role. The job runs `cdk diff` against the pre-built `cdk.out`.
  - A fourth job, which holds no AWS credentials, posts or updates one PR comment with the diff.
- **Deploy workflow (`deploy.yml`, on push to `trunk`)**
  - Builds `cdk.out` without credentials.
  - The deploy job checks that the repository variables match `config/deployment.json`.
  - It skips if the commit is no longer the head of `trunk`.
  - It assumes `<app>-github-deploy`, which chains into the bootstrap deploy, file-publishing and lookup roles, with a session name that holds the run ID and SHA.
  - It runs a diff, then `cdk deploy '**'`, which deploys stacks one at a time in dependency order.
  - Runs are serialized by a concurrency group keyed on account and region.
- **Manual trust layer.** The OIDC provider and the two roles are a plain CloudFormation template applied by hand. The bootstrap uses the default qualifier and the admin execution policy. A scoped execution policy file is kept in the repo but not used.
- **Sharing values between stacks.** Stacks share values through CloudFormation exports. An offline unit test against a committed `test/exports.json` reminds engineers that removing an export takes two PRs.
- **Failures.** CloudFormation rollback is the only automatic recovery. Everything else goes through a runbook, and mixed states are fixed by merging a fix or a revert.

**How the existing system works, per this document**
There is no pipeline. The author deploys by hand from a laptop with long-lived admin credentials. Nothing links what is deployed to a commit, nobody reviews changes before they reach AWS, and nothing stops two people deploying at once. No incident has happened. The project is greenfield, so nothing has to be migrated, but early choices (trust rules, stack names, how stacks share values, bootstrap settings) are hard to undo.

## Paraphrase: DetailedRange (lines 604-983)

**What this proposes**
The build is test-first, in eight steps that create about 33 files:

1. **Tooling.** Pinned dependencies with no install scripts, strict TypeScript, ts-jest, `.nvmrc`, a `cdk.json` with no qualifier override, and an empty committed `cdk.context.json`.
2. **Config loader.** A validated loader for `config/deployment.json`.
3. **CDK app.**
   - An `AppStage` holding `SharedStack` (one SNS topic) and `ServiceStack`.
   - `ServiceStack` has one esbuild-bundled `NodejsFunction` whose `TOPIC_ARN` comes from a cross-stack import.
   - Assertion and snapshot tests.
4. **Export check.** A test that compares synthesized export names with `test/exports.json` in both directions.
5. **Trust layer.** YAML-parsing tests of the trust-layer template's parameters, trust conditions, permissions and session length, plus a shape check of `bootstrap/execution-policy.json`. Then the template and the policy file.
6. **Workflows.**
   - Workflow-structure tests: permissions, SHA pinning, trigger, concurrency, forbidden flags, `--ignore-scripts`, fork guard, stale-run guard.
   - The three workflow files.
   - Two shell scripts: one posts the comment through `gh api` with a hidden marker, and one detects a stale run and sets a step output.
7. **Runbook and README.**
8. **Manual setup and acceptance checks.**

Verification is build plus `npm test` plus actionlint, then 11 one-time manual acceptance checks against the personal account.

**How the existing system works, per this document**
Nothing exists yet. Every file is "Create." The section adds no new description of the current system.

## Findings

| # | Severity | Scope | Discrepancy | Rationale |
| --- | --- | --- | --- | --- |
| C1 | Major | Goal 5 (L67); Deploy concurrency and stale-run guard (L317–320, L330); file 29 (L898–907); Acceptance check 5 (L966) | The stale-run guard skips *any* run whose commit is no longer the head of `trunk`. That includes the first of two normal quick merges: if B lands while run A is building, A's deploy job sees head = B and skips. Goal 5 ("Two quick merges deploy one after the other") and check 5 ("The second run waits and then deploys") predict an outcome the guard prevents. | The concurrency rules, the guard and the goal each make sense alone but don't agree together. A reader running check 5 can't tell whether a skip is a pass. Restate Goal 5 and check 5 to match the guard. |
| C2 | Major | CUJ 4 (L149–157); Decisions "Export check" (L183); files 20–21 (L781–798) | PR 2 of CUJ 4 removes a listed export, so the test fails again with the same two-PR message. CUJ 4 never says to delete the entry from `test/exports.json`, and the message can't tell step 1 from step 2. | A step is assumed but never stated, and a reader can't finish PR 2. Say when editing the list is the right action, and cover deliberate removal in the message. |
| C3 | Major | file 11 (L713–720); Acceptance check 8 (L972–974); branch protection (L360) | Check 8 adds a third stack that fails on create. File 11 asserts "exactly two stacks", snapshot and export tests may break, and `build` is a required check, so the PR can't merge as described. | The check can't be run without unstated test changes or bypassing branch protection, which contradicts "administrators included". |
| C4 | Major | Goal 3 (L65) vs Decisions (L187), Alternative R (L543–549), Open Questions | Goal 3 says "PR comment or job summary, depending on an open decision". The decision is settled, and Open Questions doesn't list it. | Contradiction. |
| C5 | Major | Verification Plan (L951–957); file 24 (L840–855); session name (L332, L886) | Goal 11 is claimed as unit-tested, but no test checks `role-session-name`. | The coverage claim can't be traced to a test. |
| C6 | Major | Goal 11 (L77); Credential flow (L259–283); deploy step 4 (L332); check 10 (L976) | Only the first hop carries `gh-<run_id>-<sha>`. The chained bootstrap-role sessions and `cfn-exec-role` aren't linked back to the run, and check 10 only checks the first `AssumeRole`. | "Traced" is vague across several hops. State the mechanism or narrow the goal. |
| C7 | Major | CUJ 5 (L159–169); Bootstrap and trust layer (L351–362); Decisions "Default branch" (L179); README file 32 (L925–938) | The setup steps appear three times and differ. CUJ 5 says "three things" but lists four. The README leaves out setting the default branch to `trunk`, which the Decisions table says "must be set". | Goal 10 is judged by following the README, which is missing a required step. It's unclear which list is authoritative. |
| C8 | Major | Acceptance check 6 (L967–970); Failure table (L345); Goal 8 (L70–74) | The check breaks only the service stack, then expects "The shared stack updates". With no change to the shared stack, nothing updates. | The mixed state is never produced. The change must modify both stacks. |
| C9 | Nit | Goal 7 (L69) vs Decisions (L183), Alternative N (L513) | Goal 7 says the PR "is caught before merge". Elsewhere the test is "a reminder, not a guard". | The goal overstates what the mechanism does. |
| C10 | Nit | Goal 3 (L65); `diff` and `comment` jobs (L297, L306) | "Each PR shows the diff", but fork PRs skip it. | Exclude forks in the goal. |
| C11 | Nit | Open Questions (L97); Alternatives preface (L366); Alternatives B–F; Additional Resources (L584) | "The brief", "reviewers' assessment" and "the first review" are never explained before use. | The reader can't weigh "reviewers' assessment" against "Rejected by author". |
| C12 | Nit | Alternatives I, K, L, M, O, R | The only reason given is "Rejected by author in favour of X". | Add one clause per alternative saying what tipped the balance. |
| C13 | Nit | Decisions "Trust layer format" (L184) | "Role names … are written by hand" is unclear. | Say that the `cdk-hnb659fds-*` ARNs are hardcoded and must change with the qualifier. |
| C14 | Nit | Configuration (L246) vs deploy step 1 (L329) | "First step" vs "after checkout". | Minor inconsistency. |
| C15 | Nit | Deploy concurrency (L317); file 27 (L885) | It isn't stated whether concurrency is set at workflow level or job level. | This decides whether builds also serialize, and it affects C1. |
| C16 | Nit | Branch protection (L360); `build.yml` (L857–870) | The `build` check comes from a reusable workflow, and the inner job's check name isn't given. | A reader can't pick the right check name. |
| C17 | Nit | Components (L199–211); PR build (L294); file 25 (L866) | The plan says "npm ci, test, synth", but file 25 also runs `npm run build`. | Minor inconsistency. |
| C18 | Nit | Components tree; Implementation order (L623–632); file 10 (L706); file 23a (L831) | The tree leaves out `scripts/`, `lambda/`, `cdk.json`, `cdk.context.json` and `README.md`. File 10 covers two files. File 23a isn't in the implementation order. | Files, steps and components don't line up. |
| C19 | Nit | Versions (L621); file 13 (L733); file 16 (L757) | It isn't said how the stack and test learn the Node major version. | The test can't be written as specified. |
| C20 | Nit | file 13 (L735) | "Synth succeeds with Docker unavailable in CI" is a property of the environment, not a unit-test assertion. | Vague. |
| C21 | Nit | `.gitignore` (L681) | "`*.js` produced outside `jest.config.js`" is unclear. | Write "ignore `*.js` except `jest.config.js`". |
| C22 | Nit | file 30 (L912) | Mentions self-hosted runner labels, which the design never uses. | Reference has no context. |
| C23 | Nit | Failure table (L347); runbook (L923) | "The named owner" is never named, and "main (`trunk`)" brings in a second branch name. | Undefined references in operational guidance. |
