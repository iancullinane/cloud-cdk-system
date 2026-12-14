# Consolidated Review Report

**Target:** `design-as-reviewed.md`
**Mode:** Consolidated (uninterrupted), Stages 5 → 6 → 7 → 8 → 9
**GoldfishContext:** none
**Split:** FeatureRange lines 1–603. DetailedRange lines 604–983.
**Failed reviewers:** none

**Stage reports:**
- [`stage-5-zoom-out.md`](stage-5-zoom-out.md) (Stage 5): `egm-zoom-out`, `egm-inventive-catalyst`
- [`stage-6-comprehension.md`](stage-6-comprehension.md) (Stage 6): `egm-comprehension`
- [`stage-7-critic.md`](stage-7-critic.md) (Stage 7): `egm-design`, `egm-structural`, `egm-style`
- [`stage-8-intermediate-zoom-out.md`](stage-8-intermediate-zoom-out.md) (Stage 8): `egm-zoom-out`
- [`stage-9-implementation-readiness.md`](stage-9-implementation-readiness.md) (Stage 9): `egm-implementation-readiness`, `egm-codebase-details`, `egm-style`

## Verdict

- **No Blockers.**
- **The core architecture held up under every lens:**
  - OIDC with two chained roles
  - a synth job with no credentials, then a deploy job that deploys the built artifact
  - the `'**'` selector
  - CloudFormation rollback plus a runbook
  - a trust layer applied by hand
- **The design is not ready to implement.** Two kinds of problem remain:
  1. **Copy drift.** The same fact is written in several places that now disagree: Goal 3, the setup lists, Goals 4–5 versus the guard, and the Non-Goal versus file 23a. Stage 8 found this behind about 15 Majors.
  2. **Gaps in the Detailed Implementation Plan.** Under the Zero-Decision Rule, three of them would fail CI on the first run: the short-SHA expression, the comment job's checkout, and `cdk diff` writing to stderr.
- **Four of the author's decisions were challenged.** Each has reviewers on both sides, so they need the author's call. They are listed under 🟡 Author decisions.

Severity follows the reviewers' own ratings, grouped by root cause, so a fix that's one word long but was flagged by many reviewers counts once (ZO8-20).

---

## 🔴 Blockers

None.

## 🟡 Major: author decisions reopened by reviewers

These items need the author's choice. Reviewers disagree on them, and some contradict a decision recorded during drafting.

| ID | Item | Citation | For changing it | For keeping it | Raw findings |
| --- | --- | --- | --- | --- | --- |
| M-A1 | Concurrency key and its duplicated repository variables | Deploy workflow: "Concurrency: `group: cdk-deploy-${{ vars.AWS_ACCOUNT_ID }}-${{ vars.AWS_REGION }}`" | Z1 and ZO8-13 favour a fixed key per repository, which removes the variables, the check step and one setup step. I2 keeps the account key but takes it from the build job's outputs at job level **[verify]**. | Recorded author decision, made to prepare for multi-account deploys later. | Z1, I2, ZO8-13, C14, C15, D16 |
| M-A2 | Execution policy file that is never used | Non-Goals: "The scoped policy is deferred"; file 23a | Z2 and ZO8-13 say delete it, which makes the Non-Goal true. I5 says put it in the trust layer and bootstrap with it now, so it gets tested. | Recorded author decision to follow the brief. The file is also underspecified: it has no actions or ARNs, and a static JSON file can't know `appName`. | Z2, I5, Y9, S9-M9, IR10, CD17, ZO8-13 |
| M-A3 | Export check mechanism | Decisions "Export check": "It's a reminder, not a guard" | Z4 and ZO8-9 say fold it into the snapshot and reword Goal 7. I1 says use a live check in the `diff` job, which already has credentials. | Recorded author decision, made because the offline check needs no AWS. | Z4, I1, ZO8-9 (mechanism); see M-F3 for the text fixes |
| M-A4 | PR role read scope and the bootstrap qualifier | Security: "PR runs can read the whole account"; "Shared bootstrap with the default qualifier" | I3: adopt Alternative J now, because the AWS role is the only boundary that holds on the PR side. I4: a qualifier per app is cheap given the single config source. | Recorded author decisions. ZO8-19 agrees with keeping J deferred, with the boundary stated plainly. | I3, I4, D4, ZO8-19 |

## 🟡 Major: design fixes (FeatureRange)

| ID | Action | Citation | Raw findings |
| --- | --- | --- | --- |
| M-F1 | **Give each fact one authoritative place.** Setup steps live only in "Bootstrap and trust layer", and CUJ 5 and the README point there. Goals state outcomes, and the Technical Plan owns mechanisms. Keep one list of manual exceptions. Make Goal 3 read "single PR comment" and say forks are excluded. | Goal 3: "depending on an open decision". CUJ 5: "They do three things". The Problem: "the one documented exception". | ZO8-1, Z7, C4, C7, C10, D14, S5, S6, S9, Y1, Y5, Y7, IR19, CD28 |
| M-F2 | **Make Goals 4–5 and check 5 match the stale-run guard.** Suggested wording: "the latest commit on trunk is always deployed; deploys never overlap; intermediate commits may be skipped." Add the runbook edge cases: the newest build fails after an older run skipped; a `[skip ci]` head blocks every deploy. Write a "skipped: superseded" summary line. | Goal 5: "Two quick merges deploy one after the other". Deploy step 2, the stale-run guard. | C1, Y2, CD15, ZO8-10, D16, CD29 |
| M-F3 | **Fix the export-check text.** Goal 7 overclaims. CUJ 4's PR 2 needs to update the list or the snapshot. The failure message has to state the two PRs exactly. Add a runbook row for "export value in use cannot be updated". | Goal 7: "is caught before merge"; CUJ 4 PR 2 | C2, C9, D7, Y3, Y8, S9-M4 |
| M-F4 | **Narrow Goal 11 and test it.** The first-hop session carries the run ID and short SHA, and later sessions are correlated through AssumeRole in CloudTrail. Add a `role-session-name` assertion and a step that derives the short SHA. | Goal 11: "Every AWS change can be traced to a run" | Z8, C5, C6, D8, Y4, S9-M1, IR11, IR16, CD1, CD20, ZO8-8 |
| M-F5 | **Make `trunk` a fixed convention.** Remove `defaultBranch` from config and the `DefaultBranch` parameter, or state that the workflows have to be edited too. | Configuration: `defaultBranch: trunk`; Goal 10 | Z3, D5 |
| M-F6 | **State security boundaries plainly.** The diff/comment job split and `--ignore-scripts` protect against compromised dependencies, not against PR authors. The PR role's AWS permissions are the only boundary on the PR side. "CI never changes the trust layer" is a convention. | Security: "No job holds both AWS credentials and write access to GitHub" | D4, Z12, D18, ZO8-19 |
| M-F7 | **Review gap.** On the personal repo, "review" means the visible PR diff. Record "required approvals ≥ 1" as a GitHub setting for the work rollout. Defer CODEOWNERS. | The Problem: "No review. A change can reach AWS without anyone else seeing" | D1, ZO8-3 |
| M-F8 | **Make the GitHub plan and repo visibility a stated prerequisite.** Branch protection on private repos needs a paid plan **[verify]**. A public repo exposes diffs, logs and artifacts. Move the public-or-private choice to Open Questions or Decisions. Reword Alternative H's rejection, since the chosen option fails the same way. | Decisions: "branch protection on `trunk` is the security boundary"; Security: "If the repository is public" | D2, D13, ZO8-5, Y32 |
| M-F9 | **Human AWS access for the manual steps.** Add an entry to the exceptions list: the repo owner holds admin for bootstrap, the trust layer, rollback recovery and stack deletion, and how the account grants it is a prerequisite for the work rollout. | CUJ 1: "no AWS write credentials on their laptop"; Failure handling | D6, ZO8-4 |
| M-F10 | **Trust-context workflows and renames.** Add a runbook line that renaming or transferring the repo requires re-applying the trust layer. Note repojacking and `job_workflow_ref` in Alternative I as reasons to reconsider before the work rollout. No customized `sub` in v1. | Credential flow; Alternative I | D3, D9, ZO8-6 |
| M-F11 | **Settle the load-bearing [verify] items before implementation:** `--no-change-set` with only the lookup role, `--no-lookups`, `--app cdk.out` needing no source, the `sub` formats, and `ROLLBACK_COMPLETE` behaviour. CD18 believes the flags exist and that the CLI re-creates a `ROLLBACK_COMPLETE` stack **[unverified]**. Mark every claim that depends on them. | Open Questions "To verify"; PR workflow step 4 | Z9, D11, Y6, S8, S9-M11, IR15, CD18, ZO8-15 |
| M-F12 | **Add PR workflow concurrency** (`pr-<number>`, cancel in progress) and put the head SHA in the comment. | PR workflow; CUJ 1: "updated on each push" | D12, ZO8-14 |
| M-F13 | **Alternatives.** One deciding clause per alternative. Drop the process narration ("reviewers' assessment", "first review", "the brief"). Mark B and C as deferred, with what would trigger reconsidering them. | Alternatives preamble; B, C: "the author has not decided against it" | D10, S3, S4, Y10, C11, C12, ZO8-16, D22 |
| M-F14 | **Document structure.** If a Risks & Mitigations section is required, *move* the accepted-risk content into it rather than repeating it. Promote Additional Resources and Future Improvements to H2. Add real URLs for the CDK docs claims. | Document-level; "### Additional Resources" | S1, S2, S7, ZO8-2 |
| M-F15 | **Generic hygiene to ecosystem linters.** Use actionlint plus a workflow security linter, and cfn-lint for the template. Keep custom tests only for project-specific rules: `sub`/`aud`, the role allow-list, `--ignore-scripts`, the guard order and the session name. Drop the long-form-only YAML rule. | File 23: "uses only the long-form intrinsic functions"; file 24 | Z5, ZO8-7, S9-M5 |

## 🟡 Major: implementation plan fixes (DetailedRange)

| ID | Action | Citation | Raw findings |
| --- | --- | --- | --- |
| M-I1 | **Comment job wiring.** Add `contents: read`, checkout, `GH_TOKEN`, `GH_REPO` and the PR number. Update the file 24 rule that allows permissions. | File 26: "The `comment` job runs `scripts/post-diff-comment.sh`" | CD2, IR14 |
| M-I2 | **Diff capture.** Use the exact shell line: `2>&1`, `--no-color`, and how the exit code is handled. | File 26: "Its output goes to `diff.txt`" | CD3, IR15 |
| M-I3 | **Test harness.** Add a `buildApp(config)` factory in `lib/`, called by both `bin/app.ts` and the tests. Apply tags inside `AppStage` and give their exact values. Say how tags are asserted. | File 14: "Adds the tags … at the app level" | CD4, IR6, IR7, CD30 |
| M-I4 | **Lambda runtime.** Name the Node major, set `runtime` explicitly, have test 13 compare against `.nvmrc`, and give a fallback if Lambda lacks that runtime. Replace the Docker test with a concrete assertion, or drop it. | Versions: "The Lambda runtime matches the Node major version"; file 13 | IR1, CD6, C19, IR8, CD5, S9-M6, C20, ZO8-17 |
| M-I5 | **Skeleton and versions.** Start from `cdk init` run in a temporary directory, copy only what's needed, and list only the differences. Give a complete pin list and the compatibility rules: the CLI at least as new as the lib's schema, a TypeScript version that ts-node and ts-jest support. | File 7: "generated by `cdk init` for the pinned version" | ZO8-12, IR3, CD8, CD7, D19, IR20, S9-N2 |
| M-I6 | **Phase exit criteria.** Phase 1 must be buildable: use `--passWithNoTests` or a first test. Put 23a in phase 5. Fix test 11 being written before file 17. Renumber the files. | Implementation order | IR2, CD9, S9-M10, C18, IR21 |
| M-I7 | **Snapshots.** Name the owning test file, the masking method and the fields masked, and say that snapshots are generated locally and committed. Fix the wording "code changes don't break the snapshot". | File 19 | IR9, CD10, S9-M8 |
| M-I8 | **Config loader contract.** Every field is a string, `account` included. Rules for every field: stack-name characters for `stageName`, exact case for owner and repo. Fixtures, the path base and unknown fields. Give values or placeholders for `appName` and `stageName`. Fix "the role ARN is read from config" to "built from". | Files 9–10; file 26 L877 | IR4, IR5, CD11, S9-M7, S9-M2 |
| M-I9 | **Script interfaces.** For file 28: arguments, a numeric limit (65,536 minus overhead), `--paginate`, a bot-author filter, fence handling. For file 29: inputs, `GH_TOKEN`, the strict shell flag, always writing `stale`, the step id, and **fail-closed on API error**. | Files 28, 29 | IR17, IR18, CD14 |
| M-I10 | **Complete workflow step lists.** Give the step lists with ids, the fork-guard expression, artifact names, `needs`/`if`, the concurrency level, and the actionlint install with its checksum source. Decide on file 30. | Files 26, 27: "exactly as described in the Technical Plan" | IR12, IR13, CD12, CD13, CD22, Z11, C22, IR27 |
| M-I11 | **Acceptance checks.** Check 6 must change both stacks. Answer check 8 from docs and drop it, or say which tests change. Check 7 should remove the consumer's use, not the topic. Make the check 2 log expectation match the "Proceeding anyway" behaviour. | Verification Plan checks 6, 7, 8 | C3, C8, CD16, S9-M3, CD31, CD19, ZO8-11 |
| M-I12 | **README setup.** Exact commands, the step that sets the default branch, and the real required-check names (`build / <inner>`). Note that a skipped fork `diff` counts as passing. | File 32 | IR19, CD28, D17, C16 |

## 🟢 Nits (summary)

- **Wording and calibration (Y11–Y34, S9-N1–N17):**
  - "normal way", "least extra machinery", "Fastest feedback", "expected to take minutes", "from day one"
  - process narration; inconsistent terms ("default branch" vs `trunk`)
  - "The named owner"; "main (`trunk`)"
  - `<short_sha>` consistency; retention days; `.gitignore` literals
  - the real key `@aws-cdk/core:bootstrapQualifier`; the 64-character IAM role name limit
- **Structure (S8–S19):**
  - the Components tree is incomplete; horizontal rules; "Jobs:" labels
  - the credential diagram connector; CUJ Given format
  - "Decisions made while drafting" naming; the Bootstrap section title
- **Small technical gaps:**
  - template parameter types and `ThumbprintList` (IR24, CD23)
  - props must extend `StackProps`/`StageProps` (IR23, CD24)
  - OIDC provider ownership on delete (D20); cost line (D21); 1-hour ceiling reasoning (D15)
  - script exec bit (CD27); runbook commands, owner and anchor (IR28); first `exports.json` population (IR29)
  - "third-party" defined as "every non-local `uses:`" (IR25, CD21, S9-N11); the Alternative J/Q wording (D22)
- **Informational:** no README or context.md yet, so project alignment couldn't be checked (Z13, ZO8-21).
- **Advisory:** `if: failure()` stack-state reporting for expired sessions (I6).

## Traceability Matrix

| Raw finding(s) | Action item |
| --- | --- |
| Z1, I2, ZO8-13, C14, C15, D16 | M-A1 |
| Z2, I5, Y9, S9-M9, IR10, CD17 | M-A2 |
| Z4, I1, ZO8-9 | M-A3 |
| I3, I4, ZO8-19 | M-A4 |
| ZO8-1, Z7, C4, C7, C10, D14, S5, S6, S9, Y1, Y5, Y7, IR19, CD28 | M-F1 |
| C1, Y2, CD15, ZO8-10, D16, CD29 | M-F2 |
| C2, C9, D7, Y3, Y8, S9-M4 | M-F3 |
| Z8, C5, C6, D8, Y4, S9-M1, IR11, IR16, CD1, CD20, ZO8-8 | M-F4 |
| Z3, D5 | M-F5 |
| D4, Z12, D18, ZO8-19 | M-F6 |
| D1, ZO8-3 | M-F7 |
| D2, D13, ZO8-5, Y32 | M-F8 |
| D6, ZO8-4 | M-F9 |
| D3, D9, ZO8-6 | M-F10 |
| Z9, D11, Y6, S8, S9-M11, IR15, CD18, ZO8-15 | M-F11 |
| D12, ZO8-14 | M-F12 |
| D10, S3, S4, Y10, C11, C12, ZO8-16, D22 | M-F13 |
| S1, S2, S7, ZO8-2 | M-F14 |
| Z5, ZO8-7, S9-M5 | M-F15 |
| CD2, IR14 | M-I1 |
| CD3, IR15 | M-I2 |
| CD4, IR6, IR7, CD30 | M-I3 |
| IR1, CD6, C19, IR8, CD5, S9-M6, C20, ZO8-17 | M-I4 |
| ZO8-12, IR3, CD8, CD7, D19, IR20, S9-N2 | M-I5 |
| IR2, CD9, S9-M10, C18, IR21 | M-I6 |
| IR9, CD10, S9-M8 | M-I7 |
| IR4, IR5, CD11, S9-M7, S9-M2 | M-I8 |
| IR17, IR18, CD14 | M-I9 |
| IR12, IR13, CD12, CD13, CD22, Z11, C22, IR27 | M-I10 |
| C3, C8, CD16, S9-M3, CD31, CD19, ZO8-11 | M-I11 |
| IR19, CD28, D17, C16 | M-I12 |
| Z6, Z10, Z13, I6, C13, C17, C21, C23, D15, D20, D21, S10–S19, Y11–Y34, IR20–IR29, CD21–CD27, S9-N1–N17, ZO8-17, ZO8-18, ZO8-20, ZO8-21 | 🟢 Nits |
