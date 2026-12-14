# Stage 9: Implementation Readiness Test

**Target:** `design-as-reviewed.md`, DetailedRange lines 604–983
**GoldfishContext:** none
**Mode:** uninterrupted, single pass
**Reviewers:**
- `egm-implementation-readiness` (`implementation-readiness-standard`): **Not ready**. 0 Blockers, 19 Majors, 10 Nits.
- `egm-codebase-details` (`implementation-readiness-standard`): **Not ready**. 0 Blockers, 17 Majors, 14 Nits. This reviewer had no docs access, and claims are marked [unverified] where noted.
- `egm-style`: 0 Blockers, 11 Majors, 17 Nits.

The overall structure of the plan holds. It fails the Zero-Decision Rule wherever it says "exactly as described in the Technical Plan" or "for example". Three items would fail CI on the first run: CD1, CD2 and CD3.

## egm-implementation-readiness (IR)

| # | Severity | Scope | Finding |
| --- | --- | --- | --- |
| IR1 | Major | Versions; files 13, 16 | The Lambda runtime is never set in file 16. Test 13 has no source of truth to compare against. The Active LTS (likely Node 26) may not be offered by Lambda or `aws-cdk-lib` yet **[unverified]**. No fallback rule. |
| IR2 | Major | Implementation order, phase 1 | After phase 1, `tsc` fails with TS18003, `jest` exits 1 when it finds no tests, and `cdk synth` fails. No exit criteria per phase. |
| IR3 | Major | File 7 | It isn't said how the `cdk init` feature flags are obtained. `cdk init` refuses to run in a non-empty directory, and it generates files that clash with files 1, 3, 4, 6 and 32. |
| IR4 | Major | File 10 | No literal or placeholder values for `appName` and `stageName`, which become hard-to-undo names. |
| IR5 | Major | Files 9–10 | Loader contract unspecified: `account` as string or number (leading zeros), path resolution, unknown fields, rules for the other fields, how fixtures are supplied. |
| IR6 | Major | Files 11, 14, 20 | No way for tests to get a synthesized app. Importing `bin/app.ts` has side effects, and app-level tags are missed if the test builds the stage directly. |
| IR7 | Major | Files 11, 14 | Tag values are unspecified (`repo` = name or owner/name?). No concrete rule for "no tag holds a SHA". |
| IR8 | Major | File 13 | The Docker-free test is "for example …". A unit test can't make Docker unavailable. Specify bundling props and the assertion. |
| IR9 | Major | File 19 | No owning test file and no hash-normalization method. CI fails when a snapshot is missing. |
| IR10 | Major | Files 22, 23a | The policy has no actions or ARNs listed, and a static JSON file can't know `appName`, which breaks Goal 10. |
| IR11 | Major | File 24; Verification Plan | No test covers goal 11, though the plan says it's unit-tested. |
| IR12 | Major | File 24 | The fork-guard expression and step ids aren't fixed, so tests can't assert them. |
| IR13 | Major | Files 26, 27 | "Exactly as described in the Technical Plan" leaves out checkout, setup-node, the `jq` step, `aws-region`, artifact names, `needs`/`if` wiring, the inner job id and the concurrency level. |
| IR14 | Major | File 26 comment job | Needs checkout, which needs `contents: read`. `GH_TOKEN` is unspecified. |
| IR15 | Major | Files 1, 26 | Unresolved `[verify flag]` items. `cdk diff` writes to stderr, so `> diff.txt` may capture nothing. |
| IR16 | Major | File 27 | GitHub expressions have no substring function, so the short SHA needs a prior step. |
| IR17 | Major | File 28 | Inputs, numeric limit, pagination, author filter (editing someone else's comment returns 403), and backtick-fence handling are all unspecified. |
| IR18 | Major | File 29 | Inputs, `GH_TOKEN`, `set -euo pipefail`, whether `stale=false` is written, step id, and **fail-open vs fail-closed on API error** are unspecified. |
| IR19 | Major | File 32 | No exact setup commands. Leaves out setting the default branch to `trunk`. Wrong check names, since a reusable workflow's check is named `build / <inner>`. |
| IR20–IR29 | Nit | Various | Incomplete pin list and actionlint install method. Phase ranges (23a missing; test 11 written before file 17). tsconfig target/module. `.gitignore` literal patterns. Props should extend `StackProps`/`StageProps`. Template details (`CreateOidcProvider` type, condition, `ThumbprintList`, logical IDs, inline vs managed policies). "Third-party" undefined. Retention days. Drop file 30. Runbook owner, commands and anchor. How `exports.json` is first populated. |

## egm-codebase-details (CD)

| # | Severity | Scope | Finding |
| --- | --- | --- | --- |
| CD1 | Major | File 27 L886; Verification Plan L957 | Expressions can't take a substring of `github.sha`, so a derivation step is needed. Goal 11 has no test. |
| CD2 | Major | Files 26, 28; Technical Plan L307 | The comment job has no `contents: read`, so checkout fails on a private repo. `GH_TOKEN`, `GH_REPO` and the PR number aren't wired. File 29 has the same `GH_TOKEN` gap. |
| CD3 | Major | File 26 L878 | `cdk diff` writes to stderr, so `diff.txt` is empty. Needs `2>&1`. ANSI color codes may appear (`--no-color`) **[color behavior unverified]**. |
| CD4 | Major | Files 11, 14, 20 | App-level tags in `bin/app.ts` can't be tested. Aspects may not cross into a nested `Stage` **[unverified, likely]**. Fix: `Tags.of(this)` inside `AppStage`, plus a `buildApp(config)` factory. |
| CD5 | Major | File 13 L735 | GitHub-hosted runners have Docker, so "Docker unavailable" proves nothing. Use `CDK_DOCKER=/bin/false`, or assert the bundling props. |
| CD6 | Major | Versions; files 13, 16 | With the `useLatestRuntimeVersion` flag, `NodejsFunction` defaults to `NODEJS_LATEST`, which may not match `.nvmrc`. Name the Node major and set `runtime` explicitly. |
| CD7 | Major | Versions | No compatibility rules: the CLI must be at least as new as the lib's assembly schema, and the TypeScript version must work with ts-node and ts-jest. The pin list is incomplete. |
| CD8 | Major | Files 1–7, L688 | `cdk init` vs hand-writing the files is unspecified, and `cdk init` refuses a non-empty directory. The `app` command text may differ in recent templates **[unverified]**. |
| CD9 | Major | Implementation order | Phase 1 isn't buildable (TS18003, no tests). Phase 5 leaves out 23a, which test 22 reads. |
| CD10 | Major | File 19 | No snapshot-owning test. Masking method undefined. |
| CD11 | Major | Files 9–10 | Fixtures not listed. Default path base unstated. No format checks for `stageName` (stack-name characters), or for `githubOwner`/`githubRepo` (case matters because `StringEquals` is used). |
| CD12 | Major | File 26 lint job | actionlint install method and checksum source unspecified. |
| CD13 | Major | File 30 | An "optional" file is a decision left open. Drop it, or set `config-variables` to catch typos in `vars.*`. |
| CD14 | Major | File 28 L894 | No numeric limit. The GitHub body limit is 65,536 characters, and the marker, fences and link count toward it. |
| CD15 | Major | Check 5 L966 | The stale-run guard skips the first run, so "the second run waits and then deploys" is the wrong expected result. Conflicts with Goal 5. |
| CD16 | Major | Checks 6, 8 | Check 6 never produces the mixed state, because CDK skips the unchanged shared stack. An out-of-range memory size may fail at synth **[unverified]**. Check 8's PR can't merge, because test 11 asserts two stacks and snapshots would change. |
| CD17 | Major | Files 23a, 22 | The `appName` prefix in a static JSON file breaks Goal 10, or needs a placeholder that isn't designed. |
| CD18 | Nit | Files 1, 26; check 8 | Offers to resolve the [verify] items, **[reviewer's knowledge, unverified]**: `--no-lookups` and `--no-change-set` exist, and the CLI deletes and re-creates a stack in `ROLLBACK_COMPLETE`. |
| CD19 | Nit | Check 2 | The CLI logs "Proceeding anyway" with the base credentials, then fails later with AccessDenied. The expected log text differs. |
| CD20 | Nit | Check 10; Goal 11 | CloudFormation calls run under a session name the CLI picks. Correlate through AssumeRole. |
| CD21–CD31 | Nit | Various | "Third-party" undefined. Fork-guard and `stale` `if:` not spelled out. Template parameter details. Props must extend `StackProps`/`StageProps`. Retention days. `.gitignore` patterns. Script exec bit and `gh pr comment --edit-last --create-if-none` **[unverified]**. README leaves out the default branch and check names. A `[skip ci]` head blocks every deploy. How tag presence is asserted. Check 7 removes the topic, which breaks compile. |

## egm-style (S9)

| # | Severity | Scope | Finding |
| --- | --- | --- | --- |
| S9-M1 | Major | Verification Plan L951–957 | Goal 11 is claimed as unit-tested with no test behind it. |
| S9-M2 | Major | File 26 L877 | "The role ARN is read from `config/deployment.json`", but there is no such field. It's built from `account` and `appName`. File 27 doesn't say how it gets its ARN. |
| S9-M3 | Major | Check 7 L971 | Removing the topic breaks the compile before the export check runs. Remove the service stack's use of it instead. |
| S9-M4 | Major | File 20 L790 | The message lists three actions, not two PRs, and leaves out removing the consumer's use. |
| S9-M5 | Major | File 24 L852 | `--concurrency` is banned in the Technical Plan but not tested. |
| S9-M6 | Major | File 13 L735 | The "for example" assertion is undefined. |
| S9-M7 | Major | Files 9–10 | "Right types" and "invalid" are undefined for four fields. `account` must be a string. |
| S9-M8 | Major | File 19 L778 | "Code changes don't break the snapshot" contradicts L779. Only handler changes are masked. No owning test. |
| S9-M9 | Major | File 22 L816 | A prefix allow-list can't check "roles for Lambda only", "app-name prefix" or "read". |
| S9-M10 | Major | Implementation order; 23a | Step 5 leaves out 23a. The file count is now 33. |
| S9-M11 | Major | Files 1, 26 | Unresolved `[verify flag]` markers in the build spec. |
| S9-N1–N17 | Nit | Various | "Each step writes failing tests" is too broad. Pin list incomplete, and no runtime fallback. `.gitignore` literals. The real key is `@aws-cdk/core:bootstrapQualifier`. Cite the 64-character IAM limit. "Author" is ambiguous. File 12 passive wording. "Prove" should be "exercise". File 19 clause order. Duplicate README note. "Third-party". Unanchored cross-references and fork `if:`. Retention days and `npm run synth`. Comment limit number. Drop file 30. "main (`trunk`)", define "red", "from a laptop". Verification Plan wording: exact bootstrap command, duplicated `tsc`, "within a few seconds", failure email, "reach one commit", where to record results, check 9 goal number, `<short_sha>`. |
