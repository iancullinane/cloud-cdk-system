Status: resolved

**Resolution (2026-12-13):** The author delegated the four ESCALATE decisions ("You decide"). Applied, each choosing the option with the fewest moving parts:
- **Issue 1:** option (b), a fixed job-level key `cdk-deploy-${{ github.repository }}`, with no repository variables or variable check.
- **Issue 2:** option (a), the execution policy file is deleted.
- **Issue 3:** option (a), the snapshot plus the PR diff comment replace `test/exports.json`.
- **Issue 4:** both kept as decided.

All 28 PROPOSE FIX items were applied in a single rewrite of the design, with these adjustments:
- **Issue 18:** SHA pinning and `permissions: {}` stay as unit tests, and zizmor moves to Future Improvements, to avoid adding another tool now. cfn-lint is added.
- **Issue 26:** `appName` and `stageName` use valid placeholders (`cdkapp`, `personal`). Choosing the real values is listed in Open Questions.
- **Issues 22 and 25:** the per-stack test files are merged into `test/app.test.ts` and `test/snapshot.test.ts`.

Issue 33 (nits) was declined, except where the rewrite touched the same text.

**Counts:** 32 applied (28 fixes plus 4 delegated decisions), 0 contested, 0 escalated items remaining, 1 nit group declined.

# Goldfish Annotated Review Report

**Target:** `design-as-reviewed.md` (full file, lines 1–983)
**Findings source:** `consolidated.md`. Items are resolved at the level of its consolidated action items. The raw finding IDs for each are in that report's traceability matrix.

**Checked against current docs during resolution:**

| Claim | Source | Result |
| --- | --- | --- |
| `cdk diff --method=template` uses only the lookup role. `--no-change-set` is a deprecated alias for it. | AWS CDK guide, `cdk diff` reference | Confirmed |
| `--lookups=false` makes synth fail rather than perform a lookup. | AWS CDK guide, CLI reference | Confirmed |
| `jobs.<job_id>.concurrency` can use the `github`, `needs`, `strategy`, `matrix`, `inputs` and `vars` contexts. Workflow-level `concurrency` can use only `github`, `inputs` and `vars`. | GitHub docs, context availability | Confirmed |
| The OIDC `sub` formats are `repo:O/R:pull_request` and `repo:O/R:ref:refs/heads/<branch>`. | GitHub docs, OIDC | Confirmed |
| The CDK CLI deletes and re-creates a stack in `ROLLBACK_COMPLETE` by itself. | Only the CDK Pipelines doc was found, and it says to delete the stack by hand. | **Not confirmed.** The runbook keeps manual deletion. |

**Order of edits.** Several fixes depend on the four ESCALATE decisions, so those decisions come first:
- M-A1 changes M-F1, M-I10 and M-I12.
- M-A2 changes M-I6.
- M-A3 changes M-F3, M-I7 and M-I11.

## Prioritized Findings & AI Suggestions

### [Issue 1] [`egm-zoom-out` / `egm-inventive-catalyst`] - Severity: Major — M-A1 Concurrency key
*   **Affected Scope:** [Lines 230–247](design-as-reviewed.md#L230-L247) (Configuration); [313–335](design-as-reviewed.md#L313-L335) (Deploy workflow); [351–362](design-as-reviewed.md#L351-L362) (Bootstrap); [840–855](design-as-reviewed.md#L840-L855) (file 24)
*   **Discrepancy Description:** The concurrency key relies on the repository variables `AWS_ACCOUNT_ID` and `AWS_REGION`, which duplicate `config/deployment.json`. That makes them the only exception to "one config file", and it adds a check step and a setup step.
*   **Rationale:** Z1: multiple environments is a Non-Goal, so use a fixed key. I2: a job-level key can read `needs` outputs, so keep the account key without the variables.
*   ***AI Suggestion:*** ESCALATE
*   ***Justification:*** The author chose this during drafting to follow the brief. The critique is valid, and the reviewers disagree on the fix. The docs now confirm that I2's option works: `jobs.<job_id>.concurrency` accepts `needs`. That option keeps the author's intent (deploys serialized per account) and removes the variables, the check step and one setup step. The author has to choose.
*   ***Proposed Edit:*** Pending the decision. The options:
    *   **(a)** Use I2. `build.yml` outputs `account` and `region`, read from config with `jq`. The `deploy` job sets `concurrency: { group: cdk-deploy-${{ needs.build.outputs.account }}-${{ needs.build.outputs.region }}, cancel-in-progress: false }`. Remove the repository variables, deploy step 1 "Variable check", the variables in the README, CUJ 5 and Bootstrap step 3, and the `vars.*` assertion in file 24.
    *   **(b)** Use Z1. Key the group as `cdk-deploy-${{ github.repository }}` at job level, and make the same removals.
    *   **(c)** Keep the current design.

### [Issue 2] [`egm-zoom-out` / `egm-inventive-catalyst` / `egm-style` / `egm-implementation-readiness` / `egm-codebase-details`] - Severity: Major — M-A2 Execution policy file
*   **Affected Scope:** [Lines 79–93](design-as-reviewed.md#L79-L93) (Non-Goals); [555–568](design-as-reviewed.md#L555-L568) (Security); [800–816](design-as-reviewed.md#L800-L816) (file 22); [831–838](design-as-reviewed.md#L831-L838) (file 23a)
*   **Discrepancy Description:**
    *   The Non-Goal says "The scoped policy is deferred", but file 23a creates it.
    *   The policy has no actions or ARNs listed.
    *   A static JSON file can't know `appName`, which conflicts with Goal 10.
    *   A check of action prefixes can't verify "Lambda roles only" or "read".
*   **Rationale:** Z2 says delete the file. I5 says bootstrap the personal account with it now, so it gets tested.
*   ***AI Suggestion:*** ESCALATE
*   ***Justification:*** The author chose to add the file at the Step 6 reconciliation. Every reviewer agrees that the current state, a file that is written but never used, is the weakest of the three options. The keep, delete or use choice belongs to the author. Whichever is chosen, the Non-Goal wording must be made consistent.
*   ***Proposed Edit:*** Pending the decision. The options:
    *   **(a) Delete.** Remove file 23a and the "Execution policy shape" check from file 22. Restore the Non-Goal as written. Remove the tree entry, the Security sentence about it, and the README note.
    *   **(b) Use now.** Move the policy into `bootstrap/github-oidc.yaml` as an `AWS::IAM::ManagedPolicy` named with `Fn::Sub` from `AppName`, which solves the `appName` problem. Bootstrap with `--cloudformation-execution-policies <that ARN>`. Change the Non-Goal to "A permissions boundary (deferred)". Give the exact action list. Accept that deploys fail until the policy has every permission they need.
    *   **(c) Keep as is,** but change the Non-Goal to "Applying the scoped execution policy is deferred; the file exists but is not used or tested", give the action list, and use a placeholder token plus a substitution step.

### [Issue 3] [`egm-zoom-out` / `egm-inventive-catalyst`] - Severity: Major — M-A3 Export check mechanism
*   **Affected Scope:** [Lines 173–195](design-as-reviewed.md#L173-L195) (Decisions "Export check"); [774–798](design-as-reviewed.md#L774-L798) (files 19–21); [505–513](design-as-reviewed.md#L505-L513) (Alternative N)
*   **Discrepancy Description:** `test/exports.json` repeats facts the snapshot already holds, as a second list kept by hand. It also fails on legitimate step-2 removals and can be satisfied by editing the list.
*   **Rationale:** Z4: fold it into the snapshot. I1: run a live check in the `diff` job, which already has credentials, so the reason given for rejecting Alternative N ("Needs AWS access") no longer applies.
*   ***AI Suggestion:*** ESCALATE
*   ***Justification:*** The author chose the offline list during drafting. I1's point that the `diff` job already holds read credentials is accurate, and the reviewer could check it at L299–304. The author has to decide whether that changes the choice.
*   ***Proposed Edit:*** Pending the decision. The options:
    *   **(a) Z4.** Drop files 20–21. Snapshot tests carry the export changes, and a comment in the snapshot test points to the runbook's two-PR section.
    *   **(b) I1.** Replace files 20–21 with a `diff`-job step and `scripts/check-exports.sh`, which compares `cdk.out` exports with `list-exports` and fails only if `list-imports` shows an importer. Update Alternative N.
    *   **(c) Keep the offline list,** with the text fixes in Issue 7.

### [Issue 4] [`egm-inventive-catalyst`] - Severity: Major — M-A4 PR role read scope and qualifier
*   **Affected Scope:** [Lines 173–195](design-as-reviewed.md#L173-L195) (Decisions); [465–474](design-as-reviewed.md#L465-L474) (Alternative J); [534–541](design-as-reviewed.md#L534-L541) (Alternative Q); [555–568](design-as-reviewed.md#L555-L568) (Security)
*   **Discrepancy Description:**
    *   I3: on the PR side, the AWS role is the only boundary a PR author can't bypass, so Alternative J (a narrow read policy) should be adopted now.
    *   I4: the single config source removes the cost given for rejecting Alternative Q (a custom qualifier).
*   **Rationale:** Both are early security choices that are hard to undo.
*   ***AI Suggestion:*** ESCALATE
*   ***Justification:*** The document records both as deliberate author decisions with accepted consequences (Decisions table; Security says "Must be revisited before the work rollout"). Stage 8 (ZO8-19) supports keeping J deferred. The I4 point is new: the stated cost of Q ("keep in sync in three places") is mostly covered by the existing qualifier-consistency test. The author decides whether to reopen either one.
*   ***Proposed Edit:*** Pending the decision. If either is adopted, rewrite the affected Decisions row, the Alternative entry, the Security bullet, files 22–23 and the bootstrap command. If both are kept, change nothing here beyond Issue 9's boundary wording.

### [Issue 5] [`egm-zoom-out` (Stage 8) / multiple] - Severity: Major — M-F1 One authoritative place per fact
*   **Affected Scope:** [Lines 59–77](design-as-reviewed.md#L59-L77) (Goals); [159–169](design-as-reviewed.md#L159-L169) (CUJ 5); [43–57](design-as-reviewed.md#L43-L57) (The Problem); [351–362](design-as-reviewed.md#L351-L362) (Bootstrap); [925–938](design-as-reviewed.md#L925-L938) (file 32)
*   **Discrepancy Description:**
    *   Goal 3 still says "depending on an open decision".
    *   CUJ 5 says "three things" but has four steps and leaves out setting the default branch.
    *   The README list also leaves out the default branch.
    *   "The one documented exception" conflicts with the other manual steps.
*   **Rationale:** Facts copied into several places have drifted apart.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Every reviewer could check this in the target, and it's a real comprehension gap.
*   ***Proposed Edit:***
    *   **Goal 3:** replace the second sentence with "The diff appears as one PR comment, updated in place on each push. PRs from forks get no diff, because forks receive no OIDC token."
    *   **CUJ 5 Then:** replace the numbered list and the branch-protection bullet with "They follow the setup steps in 'Manual setup and exceptions' below. No step changes code."
    *   **Bootstrap section:**
        *   Retitle it "Manual setup and exceptions".
        *   Make it the single numbered list: edit config; set the GitHub default branch to `trunk`; `cdk bootstrap`; apply the trust layer; branch protection; plus the repository variables only if M-A1 option (c) is chosen.
        *   Add a sub-list "Manual exceptions to 'deploy only through the pipeline'": bootstrap and its upgrades; applying the trust layer; `continue-update-rollback`; deleting a stack stuck in `ROLLBACK_COMPLETE`; GitHub settings.
    *   **The Problem L47:** replace "This is the one documented exception …" with "These are the documented exceptions to 'deploy only through the pipeline' (listed under Manual setup and exceptions), because the pipeline can't create its own trust."
    *   **File 32:** replace the setup step list with "the steps from 'Manual setup and exceptions', with exact commands".

### [Issue 6] [`egm-comprehension` / `egm-style` / `egm-codebase-details`] - Severity: Major — M-F2 Goals 4–5 vs stale-run guard
*   **Affected Scope:** [Lines 66–67](design-as-reviewed.md#L66-L67) (Goals 4–5); [313–335](design-as-reviewed.md#L313-L335) (Deploy workflow); [940–983](design-as-reviewed.md#L940-L983) (check 5)
*   **Discrepancy Description:** The guard skips the first of two quick merges, but Goal 5 and check 5 say both deploy.
*   **Rationale:** The goal and the mechanism disagree.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** The critique is accurate. The guard behaves as designed, and the goal wording is what's wrong.
*   ***Proposed Edit:***
    *   **Goal 4:** "Every merge triggers a deploy of every stack, in dependency order. A run whose commit is no longer the head of `trunk` skips (see Goal 5)."
    *   **Goal 5:** "**Deploys never overlap, and the latest commit on `trunk` is always the one deployed.** Two quick merges never deploy at the same time. Intermediate commits may be skipped, because each deploy includes everything on `trunk`."
    *   **Deploy step 2:** add "and writes 'Skipped: <sha> superseded by <head>' to the job summary, so a green skipped run is not mistaken for a deploy."
    *   **Check 5:** "Merge two PRs so the second lands before the first run's deploy job starts. The first run's deploy job skips with the superseded message, the second deploys, and the two never run at the same time."
    *   **Runbook (file 31):** add two cases. If the newest run's build fails after an older run skipped, `trunk` head stays undeployed until a fix merges. A `[skip ci]` head commit blocks deploys the same way.

### [Issue 7] [`egm-comprehension` / `egm-design` / `egm-style`] - Severity: Major — M-F3 Export check text
*   **Affected Scope:** [Line 69](design-as-reviewed.md#L69) (Goal 7); [149–157](design-as-reviewed.md#L149-L157) (CUJ 4); [781–798](design-as-reviewed.md#L781-L798) (files 20–21); [337–349](design-as-reviewed.md#L337-L349) (Failure handling)
*   **Discrepancy Description:**
    *   Goal 7 overclaims.
    *   CUJ 4's PR 2 fails the test again, and the message can't tell PR 1 from PR 2.
    *   There's no runbook row for "export in use cannot be updated".
*   **Rationale:** The workflow as written can't be completed.
*   ***AI Suggestion:*** PROPOSE FIX (wording depends on the outcome of Issue 3)
*   ***Justification:*** Valid comprehension gap.
*   ***Proposed Edit:*** If Issue 3 option (c) is chosen:
    *   **Goal 7:** "**Removing a shared value is flagged before merge.** A PR that removes any export listed in `test/exports.json` fails a unit test whose message explains the two-PR sequence. Removing an export on purpose (PR 2 of that sequence) means deleting it from the list in the same PR. The test does not detect changed export values."
    *   **CUJ 4 PR 2:** add "and deletes the export's entry from `test/exports.json`".
    *   **File 20 message:** "PR 1: remove every use of the value in importing stacks and keep the export with `this.exportValue(...)`; merge and wait for the deploy. PR 2: remove the resource, the `exportValue` call, and its entry in `test/exports.json`. If this PR *is* PR 2, delete the entry and re-run."
    *   **Failure table:** add a row: "Export value in use can't be updated (for example, a replaced resource) | Run is red | Revert. Add a new export under a new name, move importers to it, then remove the old one (two-PR sequence)."
    *   If option (a) or (b) is chosen, the equivalent wording goes in the snapshot comment or the script message.

### [Issue 8] [multiple] - Severity: Major — M-F4 Goal 11 traceability
*   **Affected Scope:** [Line 77](design-as-reviewed.md#L77) (Goal 11); [259–283](design-as-reviewed.md#L259-L283) (Credential flow); [881–886](design-as-reviewed.md#L881-L886) (file 27); [840–855](design-as-reviewed.md#L840-L855) (file 24); Verification Plan
*   **Discrepancy Description:**
    *   Only the first session carries the run ID.
    *   No test checks `role-session-name`.
    *   An expression can't take the first 7 characters of `github.sha`.
*   **Rationale:** The goal can't be met or tested as written.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Valid. Stage 8 recommends the narrower goal rather than `sts:SourceIdentity`, which might need a custom bootstrap.
*   ***Proposed Edit:***
    *   **Goal 11:** "**Every pipeline session can be traced to a run.** The session that assumes `<app>-github-deploy` is named `gh-<run_id>-<short_sha>`. The CDK CLI's chained bootstrap-role sessions and CloudFormation's actions are linked to it in CloudTrail by role, time and the `AssumeRole` events that session made."
    *   **File 27:** add a step `id: sha` that runs `echo "short=${GITHUB_SHA::7}" >> "$GITHUB_OUTPUT"`, and set `role-session-name: gh-${{ github.run_id }}-${{ steps.sha.outputs.short }}`.
    *   **File 24:** add "the deploy job's `configure-aws-credentials` step sets `role-session-name` containing `github.run_id` and `steps.sha.outputs.short`".
    *   **Check 10:** "CloudTrail shows `AssumeRoleWithWebIdentity` for `<app>-github-deploy` with session `gh-<run_id>-<short_sha>`, followed by `AssumeRole` events into the bootstrap roles."
    *   **Runbook:** add a short "tracing a change" section.

### [Issue 9] [`egm-design` / `egm-zoom-out`] - Severity: Major — M-F6 State security boundaries plainly
*   **Affected Scope:** [Lines 555–568](design-as-reviewed.md#L555-L568) (Security); [285–311](design-as-reviewed.md#L285-L311) (PR workflow); [Line 75](design-as-reviewed.md#L75) (Goal 9)
*   **Discrepancy Description:** The text claims "No job holds both AWS credentials and write access", but on `pull_request` the PR author controls `pr.yml`. "CI never changes the trust layer" is a convention, not something enforced.
*   **Rationale:** The claims overstate what is protected.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Accurate. GitHub runs the workflow file from the PR branch on `pull_request`.
*   ***Proposed Edit:***
    *   **Security bullet:** "**On pull requests, the only enforced boundary is the PR role's AWS permissions.** A person with push access can change `pr.yml` and the lockfile in their PR. The split between the diff and comment jobs and `--ignore-scripts` protect against compromised third-party dependencies, not against a PR author. On `trunk`, branch protection plus the deploy role's trust policy are the boundary."
    *   **Goal 9:** end with "CI not touching the trust layer is a convention: a merged change runs with admin through the execution role and could change it (see Security)."

### [Issue 10] [`egm-design` / `egm-zoom-out`] - Severity: Major — M-F7 Review gap
*   **Affected Scope:** [Lines 29–34](design-as-reviewed.md#L29-L34) (The Problem); [116–127](design-as-reviewed.md#L116-L127) (CUJ 1); Bootstrap step 3
*   **Discrepancy Description:** The Problem says "No review" is a problem, but no approval is required, so anyone with write access can merge their own PR and get admin.
*   **Rationale:** A root problem is left unsolved.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Valid. Stage 8 shows that requiring approval on a repo with one maintainer and "administrators included" would deadlock it.
*   ***Proposed Edit:***
    *   **The Problem, "No review":** add "On the personal repo the reviewer is the author, so 'review' means the cdk diff is visible on the PR before merge. Requiring an approving review is a GitHub setting turned on for the work rollout."
    *   **Future Improvements:** add "Require at least one approving review, dismiss stale approvals, and add CODEOWNERS for `.github/workflows/`, `bootstrap/` and `config/` when the repo has more than one maintainer."

### [Issue 11] [`egm-design` / `egm-zoom-out`] - Severity: Major — M-F8 GitHub plan and repo visibility
*   **Affected Scope:** [Lines 173–195](design-as-reviewed.md#L173-L195) (Decisions "Deploy role trust"); [555–568](design-as-reviewed.md#L555-L568) (Security); [445–453](design-as-reviewed.md#L445-L453) (Alternative H)
*   **Discrepancy Description:**
    *   Branch protection is the security boundary, but private repos on GitHub Free may not have it.
    *   A public repo also exposes diffs, logs and artifacts.
    *   Alternative H is faulted for a failure mode the chosen option shares.
*   **Rationale:** An assumption the security model rests on is never checked.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Valid. Plan availability is marked [verify], because it wasn't checked in this pass.
*   ***Proposed Edit:***
    *   **Security:** replace the account-ID bullet with "**Prerequisite: the repository must support branch protection.** Either a public repository, which accepts that PR diff comments, deploy logs and `cdk.out` artifacts (templates, IAM policies, bundles) are public, or a private repository on a GitHub plan that offers branch protection or rulesets **[verify plan]**."
    *   **Open Questions:** add "Public or private repository" and remove "The author should confirm" from Security.
    *   **Alternative H Cons:** replace "If that rule is missing, any branch can deploy" with "The branch restriction lives in Environment settings, a second GitHub setting to keep correct alongside branch protection."

### [Issue 12] [`egm-design` / `egm-zoom-out`] - Severity: Major — M-F9 Human AWS access for manual steps
*   **Affected Scope:** [Line 121](design-as-reviewed.md#L121) (CUJ 1); [337–362](design-as-reviewed.md#L337-L362)
*   **Discrepancy Description:** Engineers have no AWS write credentials, yet several manual steps need admin access.
*   **Rationale:** The source of that access is undefined.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Valid. The minimal fix suggested in Stage 8 is enough.
*   ***Proposed Edit:***
    *   **Manual exceptions list (Issue 5):** add "The repository owner holds AWS admin access for these steps only. How the account grants it (for example IAM Identity Center with MFA) is a prerequisite for the work rollout and is not designed here."
    *   **CUJ 1 Given:** change to "The engineer has no AWS write credentials for routine changes."

### [Issue 13] [`egm-design` / `egm-zoom-out`] - Severity: Major — M-F10 Trust-context workflows and repo renames
*   **Affected Scope:** [Lines 259–283](design-as-reviewed.md#L259-L283) (Credential flow); [455–463](design-as-reviewed.md#L455-L463) (Alternative I)
*   **Discrepancy Description:**
    *   Any trunk workflow given `id-token: write` can assume the deploy role.
    *   Renaming the repo or owner breaks the trust, and a freed owner name allows repojacking.
*   **Rationale:** Known risks of OIDC trust, not addressed.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Valid. File 24 already allows `id-token: write` only in the `diff` and `deploy` jobs (L845). Stage 8 recommends a runbook line, not a customized `sub`.
*   ***Proposed Edit:***
    *   **Security:** add "**Repository identity.** The trust policies name `<owner>/<repo>`. Renaming or transferring the repository breaks deploys until the trust layer is re-applied. Never rename the owner account, because a freed name could be registered by someone else and match the trust policy."
    *   **Alternative I Pros:** add "Including `repository_id` or `job_workflow_ref` would let AWS enforce repository identity and which workflow may deploy. Reconsider before the work rollout."
    *   **Runbook:** add a "rename or transfer" section.

### [Issue 14] [multiple] - Severity: Major — M-F11 Load-bearing [verify] items
*   **Affected Scope:** [Lines 95–112](design-as-reviewed.md#L95-L112) (Open Questions); [285–311](design-as-reviewed.md#L285-L311); file 1; file 26
*   **Discrepancy Description:** The design rests on claims that are still unchecked, and the inline markers are inconsistent.
*   **Rationale:** Implementation shouldn't rely on unverified flags.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Four of the items were confirmed against docs during resolution (see the table at the top).
*   ***Proposed Edit:***
    *   **Everywhere:** replace `--no-change-set` with `--method=template`, and `--no-lookups` with `--lookups=false`. Remove those **[verify]** markers. In the PR workflow, step 4 becomes "`npx cdk diff --app cdk.out '**' --method=template`. A template diff uses only the lookup role ([CDK docs: cdk diff](https://docs.aws.amazon.com/cdk/v2/guide/ref-cli-cmd-diff.html))."
    *   **Remove from the verify list:** the `sub` formats, `--lookups`, and `--method`.
    *   **`ROLLBACK_COMPLETE`:** keep it, and say the runbook action is "delete the stack, then re-run", which matches the CDK Pipelines troubleshooting doc.
    *   **Mark the remaining verify items inline where they're used:** the lookup role policy, the 1-hour chain cap, the one-OIDC-provider-per-issuer limit, the concurrency default, `--app cdk.out` needing no source, the comment limit, and the "stops at first failure" behaviour.

### [Issue 15] [`egm-design` / `egm-zoom-out`] - Severity: Major — M-F12 PR comment staleness
*   **Affected Scope:** [Lines 285–311](design-as-reviewed.md#L285-L311)
*   **Discrepancy Description:** An older run can overwrite the comment with a stale diff.
*   **Rationale:** The comment is what the reviewer acts on.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Valid, and cheap to fix.
*   ***Proposed Edit:***
    *   **PR workflow:** add "Concurrency: `group: pr-${{ github.event.pull_request.number }}`, `cancel-in-progress: true`."
    *   **Comment job:** add "The comment states the head commit SHA it describes."

### [Issue 16] [multiple] - Severity: Major — M-F13 Alternatives reasons and attribution
*   **Affected Scope:** [Lines 364–549](design-as-reviewed.md#L364-L549)
*   **Discrepancy Description:**
    *   Most reasons only name the winner.
    *   B–E are credited to "reviewers" without a link.
    *   B and C are neither rejected nor open.
*   **Rationale:** This fails the standard's Alternatives Rule.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Valid. The deciding trade-offs are already in each entry's Cons, so the fix promotes one of them into the Reason line, with no new claims.
*   ***Proposed Edit:***
    *   **Delete** the preamble at L366.
    *   **B and C:** "Deferred, not rejected: the design is one account with one environment, so their main benefit, cross-account promotion, is out of scope. Reconsider when multiple environments are added."
    *   **D:** "Rejected: the project standardizes on CDK."
    *   **E:** "Rejected: it makes the GitHub role the admin role. The role chain keeps it limited to `sts:AssumeRole`."
    *   **F:** remove "It was proposed in the first review."
    *   **H:** "...the simplest setup. No Environment settings to keep correct alongside branch protection."
    *   **I:** "...the branch ref: avoids an out-of-band GitHub setting that changes both roles' claim format."
    *   **J:** "...the lookup role: no custom policy to keep in step with CLI changes, for a personal account."
    *   **K:** "...a live diff: shows drift and partial rollbacks, which a stored-template diff can't."
    *   **L:** "...exports: the weak-reference feature's release and maturity are unverified."
    *   **M:** "...exports: CDK infers deploy order and CloudFormation blocks deleting a value in use."
    *   **N:** depends on Issue 3.
    *   **O:** "...a template: CI and the main app can't import or deploy it by accident."
    *   **P:** "...two jobs: app code and install scripts never run with deploy credentials."
    *   **Q:** depends on Issue 4. Name the three places: `cdk.json`, the bootstrap command, the template ARNs.
    *   **R:** "...a PR comment: reviewers see IAM changes without leaving the PR."
    *   **Decisions "Default branch" row:** drop the claim that this row had "more than one defensible answer".

### [Issue 17] [`egm-structural` / `egm-zoom-out`] - Severity: Major — M-F14 Document structure
*   **Affected Scope:** [Lines 553–603](design-as-reviewed.md#L553-L603)
*   **Discrepancy Description:**
    *   There's no Risks & Mitigations section.
    *   Additional Resources and Future Improvements are H3s under Non-Functional Requirements.
    *   There are no URLs.
*   **Rationale:** Structure doesn't match the standard, and references can't be followed.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Valid. Following Stage 8, the risk content is moved into the new section, not copied.
*   ***Proposed Edit:***
    *   **Rename** `## Non-Functional Requirements` to `## Risks, Limits and Non-Functional Requirements`.
    *   **Rename** `### Security` to `### Security risks and accepted trade-offs`.
    *   **Add a `### Limits` subsection:**
        *   GitHub concurrency is per repository.
        *   Deploy time is bounded by the GitHub role session **[verify]**.
        *   Every deploy runs every stack one at a time.
        *   The CloudFormation per-stack resource limit **[verify]**.
    *   **Promote** `### Additional Resources` and `### Future Improvements` to `##`.
    *   **Add URLs** in Additional Resources:
        *   [CDK CLI reference](https://docs.aws.amazon.com/cdk/v2/guide/ref-cli-cmd.html)
        *   [cdk diff](https://docs.aws.amazon.com/cdk/v2/guide/ref-cli-cmd-diff.html)
        *   [cdk deploy](https://docs.aws.amazon.com/cdk/v2/guide/ref-cli-cmd-deploy.html)
        *   [GitHub OIDC reference](https://docs.github.com/en/actions/reference/security/oidc)
        *   [GitHub workflow syntax: concurrency](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax)
    *   **Replace** the `../brief.md` bullet with "Brainstorm brief: `../brief.md` (repository root, not committed)", or drop it.

### [Issue 18] [`egm-zoom-out`] - Severity: Major — M-F15 Generic checks to ecosystem linters
*   **Affected Scope:** [Lines 800–855](design-as-reviewed.md#L800-L855) (files 22–24)
*   **Discrepancy Description:** Custom Jest YAML parsing re-implements generic workflow and template hygiene, and the long-form-only rule exists only to serve that parser.
*   **Rationale:** Use the established tools.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Valid. The `yaml` package supports custom tags, so the template can use short-form intrinsics.
*   ***Proposed Edit:***
    *   **File 23:** delete the long-form-only constraint. Add "File 22 registers CloudFormation's short-form tags (`!Sub`, `!If`, `!Ref`, and so on) with the `yaml` parser."
    *   **File 24:** keep only the project rules:
        *   which jobs may have `id-token: write`
        *   no job with both `id-token` and `pull-requests: write`
        *   the deploy trigger
        *   `cancel-in-progress: false`
        *   `--ignore-scripts` on credentialed jobs
        *   the fork guard
        *   the guard step order
        *   the session name
        *   the forbidden CDK flags `--hotswap`, `--no-rollback`, `--all` and `--concurrency`
    *   **Move** SHA pinning, `permissions: {}` and `pull_request_target` to a workflow security linter run in the `lint` job (for example zizmor **[verify rules]**), alongside actionlint.
    *   **Add** `cfn-lint bootstrap/github-oidc.yaml` to the `lint` job.

### [Issue 19] [`egm-codebase-details` / `egm-implementation-readiness`] - Severity: Major — M-I1 Comment job wiring
*   **Affected Scope:** [Lines 872–879](design-as-reviewed.md#L872-L879) (file 26); [888–896](design-as-reviewed.md#L888-L896) (file 28); PR workflow L306–309
*   **Discrepancy Description:** With only `pull-requests: write`, checkout fails on a private repo. `GH_TOKEN`, `GH_REPO` and the PR number aren't wired.
*   **Rationale:** The job can't start.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Valid. Job-level `permissions` set every permission not listed to `none`.
*   ***Proposed Edit:***
    *   **PR workflow comment job:** permissions `contents: read`, `pull-requests: write`. Steps: checkout; download the `diff-txt` artifact; run `bash scripts/post-diff-comment.sh diff.txt` with env `GH_TOKEN: ${{ github.token }}`, `GH_REPO: ${{ github.repository }}`, `PR_NUMBER: ${{ github.event.pull_request.number }}`, `HEAD_SHA: ${{ github.event.pull_request.head.sha }}`, `RUN_URL: ${{ github.server_url }}/${{ github.repository }}/actions/runs/${{ github.run_id }}`.
    *   **File 24:** allow `contents: read` with `pull-requests: write`.
    *   **File 29:** gets `GH_TOKEN` the same way.

### [Issue 20] [`egm-codebase-details` / `egm-implementation-readiness`] - Severity: Major — M-I2 Diff capture
*   **Affected Scope:** [Line 878](design-as-reviewed.md#L878) (file 26)
*   **Discrepancy Description:** `cdk diff` writes to stderr **[reviewer knowledge; not confirmed in docs this pass]**, so `> diff.txt` may be empty.
*   **Rationale:** The comment would be silently empty.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Capturing both streams is correct whichever stream the CLI uses, so the fix is safe without verifying.
*   ***Proposed Edit:***
    *   **File 26:** "`npx cdk diff --app cdk.out '**' --method=template --no-color > diff.txt 2>&1`. `cdk diff` exits 0 whether or not there are differences, unless `--fail` is passed **[verify]**. A non-zero exit means the diff itself failed, and the job fails."

### [Issue 21] [`egm-codebase-details` / `egm-implementation-readiness`] - Severity: Major — M-I3 Test harness and tags
*   **Affected Scope:** [Lines 713–743](design-as-reviewed.md#L713-L743) (files 11, 14); [760–765](design-as-reviewed.md#L760-L765) (file 17); file 20
*   **Discrepancy Description:** Tests have no way to get a synthesized app. App-level tags can't be tested and may not reach the stage's stacks. Tag values aren't given.
*   **Rationale:** The test-first sequence can't pass as written.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Valid. CDK docs confirm that `Tags.of(scope)` works on any construct, including Stages, so tagging inside `AppStage` is supported.
*   ***Proposed Edit:***
    *   **Add file `lib/build-app.ts`:** `export function buildApp(config: DeploymentConfig): { app: App; stage: AppStage }`. It creates the `App` and the `AppStage`.
    *   **File 14:** `bin/app.ts` calls `buildApp(loadConfig())` and nothing else.
    *   **File 17:** `AppStage` applies `Tags.of(this).add('app', config.appName)`, `('stage', config.stageName)` and `('repo', \`${config.githubOwner}/${config.githubRepo}\`)`.
    *   **File 11:** uses `buildApp(testConfig)`. It asserts that the SNS topic and the Lambda function carry exactly those three tags with those values, and no other tag keys.
    *   **Files 12, 13, 20:** use `buildApp`.

### [Issue 22] [multiple] - Severity: Major — M-I4 Lambda runtime and the Docker test
*   **Affected Scope:** [Lines 608–621](design-as-reviewed.md#L608-L621) (Versions); [729–758](design-as-reviewed.md#L729-L758) (files 13, 16)
*   **Discrepancy Description:** The runtime is never set and has no fallback. The Docker test can't be built, because GitHub-hosted runners have Docker.
*   **Rationale:** Decisions are left to the implementer.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Valid.
*   ***Proposed Edit:***
    *   **Versions:** "Node: the newest major version that is both an LTS release and supported as a Lambda runtime by the pinned `aws-cdk-lib`. The same major goes in `.nvmrc`."
    *   **File 16:** set `runtime: lambda.Runtime.NODEJS_<N>_X` explicitly, with `entry: 'lambda/handler.ts'`, `handler: 'handler'`, and `bundling: { forceDockerBundling: false }`.
    *   **File 13:** assert that the function's `Runtime` equals `nodejs<major from .nvmrc>.x`. Delete the Docker-unavailable assertion. The esbuild devDependency plus `forceDockerBundling: false` is the mechanism.

### [Issue 23] [multiple] - Severity: Major — M-I5 Skeleton and versions
*   **Affected Scope:** [Lines 608–689](design-as-reviewed.md#L608-L689) (Versions, files 1–7)
*   **Discrepancy Description:**
    *   The plan re-specifies `cdk init` output.
    *   `cdk init` refuses to run in a non-empty directory.
    *   The pin list and the compatibility rules are incomplete.
*   **Rationale:** Reinvents what the tool generates, and leaves decisions open.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Valid.
*   ***Proposed Edit:***
    *   **Replace the file 1–7 intro** with: "Run `npx aws-cdk@<pinned> init app --language typescript` in an empty temporary directory, and copy `package.json`, `tsconfig.json`, `jest.config.js`, `.gitignore` and `cdk.json` into the repo. Then apply only these differences: …" Keep the existing difference bullets.
    *   **`.gitignore`:** add the literal lines `*.js`, `!jest.config.js`, `*.d.ts`, `diff.txt`.
    *   **Versions:**
        *   Pin every dependency and devDependency exactly, including `ts-node`, `@types/node` and `@types/jest`.
        *   The `aws-cdk` CLI version must be released on or after the pinned `aws-cdk-lib`, so it understands the lib's cloud assembly schema.
        *   TypeScript must be a major version that the pinned `ts-node` and `ts-jest` support.
        *   List the actions: `actions/checkout`, `actions/setup-node`, `actions/upload-artifact`, `actions/download-artifact`, `aws-actions/configure-aws-credentials`.

### [Issue 24] [multiple] - Severity: Major — M-I6 Phase exit criteria
*   **Affected Scope:** [Lines 623–632](design-as-reviewed.md#L623-L632)
*   **Discrepancy Description:**
    *   Phase 1 isn't buildable.
    *   File 23a isn't in any phase.
    *   Test 11 is written before files 14–16 but tests file 17.
*   **Rationale:** Every phase should end with a passing build.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Valid. The 23a part depends on Issue 2.
*   ***Proposed Edit:***
    *   **Add** "Each phase ends with `npm run build && npm test` passing. Jest runs with `--passWithNoTests` until phase 2."
    *   **Phase 5:** "files 22, 23 (and 23a if kept)".
    *   **File 11 heading:** "written before files 14–17".
    *   **Renumber** the files sequentially once the decisions are applied.

### [Issue 25] [multiple] - Severity: Major — M-I7 Snapshots
*   **Affected Scope:** [Lines 774–779](design-as-reviewed.md#L774-L779)
*   **Discrepancy Description:** No owning test and no masking method. The text says "code changes" when it means only handler changes.
*   **Rationale:** Missing file, and a decision left open.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Valid.
*   ***Proposed Edit:***
    *   **Add file `test/snapshot.test.ts`:** synthesizes both stacks through `buildApp`. Before `toMatchSnapshot()`, it replaces every 64-character hex string inside `S3Key` values and `aws:asset:*` metadata with `ASSET_HASH`.
    *   **Snapshots:** generated locally with `jest -u` and committed. CI fails on a missing snapshot.
    *   **Reword** "so code changes don't break the snapshot" to "so changes to `lambda/handler.ts` don't change the snapshot. Changes to stack code do, and that's how logical-ID changes surface in review."

### [Issue 26] [multiple] - Severity: Major — M-I8 Config loader contract
*   **Affected Scope:** [Lines 696–711](design-as-reviewed.md#L696-L711) (files 9–10); [Line 877](design-as-reviewed.md#L877)
*   **Discrepancy Description:**
    *   The field types and rules aren't given.
    *   No fixtures are listed.
    *   No values for `appName` and `stageName`.
    *   "The role ARN is read from config", but there's no such field.
*   **Rationale:** Decisions are left to the implementer.
*   ***AI Suggestion:*** PROPOSE FIX. The actual `appName` and `stageName` values are the author's to give.
*   ***Justification:*** Valid.
*   ***Proposed Edit:***
    *   **File 9:** rules, applied to strings only:
        *   `account`: `^\d{12}$` as a string
        *   `region`: `^[a-z]{2}(-[a-z]+)+-\d$`
        *   `appName`: `^[a-z][a-z0-9-]{0,19}$`
        *   `stageName`: `^[a-z][a-z0-9-]{0,19}$`
        *   `githubOwner` and `githubRepo`: non-empty, written exactly as GitHub shows them, because the trust match is case-sensitive
        *   `defaultBranch`: removed if Issue 27 is adopted
        *   unknown fields are rejected
    *   **File 9 fixtures:** tests pass in-memory objects to an exported `validateConfig(raw: unknown)`. `loadConfig(path = join(__dirname, '../config/deployment.json'))` reads the file and calls it.
    *   **File 10:** `config/deployment.json` ships with placeholder values (`"account": "000000000000"`, and so on). The README setup step replaces them before the first merge.
    *   **File 26:** "The role ARN is built as `arn:aws:iam::<account>:role/<appName>-github-pr` from values read with `jq`."
    *   **File 27:** add the same with `-github-deploy`.

### [Issue 27] [`egm-zoom-out` / `egm-design`] - Severity: Major — M-F5 `defaultBranch` half-abstraction
*   **Affected Scope:** [Lines 230–247](design-as-reviewed.md#L230-L247); [Line 76](design-as-reviewed.md#L76) (Goal 10); files 10, 22, 24
*   **Discrepancy Description:** `defaultBranch` is in config, but the workflow triggers hard-code `trunk`.
*   **Rationale:** "Configuration, not code" is false for this value.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Valid. The author chose `trunk` as a fixed decision, and the config field adds nothing.
*   ***Proposed Edit:***
    *   **Remove** `defaultBranch` from config and from the file 9 and 10 rules.
    *   **Trust template:** replace the `DefaultBranch` parameter with a literal `refs/heads/trunk`.
    *   **Configuration:** add "The branch is fixed at `trunk` by convention. It's written into the trust template and both workflow triggers, and changing it means editing those three files."
    *   **File 24:** asserts that the triggers use `trunk`.

### [Issue 28] [multiple] - Severity: Major — M-I9 Script interfaces
*   **Affected Scope:** [Lines 888–907](design-as-reviewed.md#L888-L907) (files 28–29)
*   **Discrepancy Description:**
    *   Inputs, the size limit, pagination, the author filter and fence handling are unspecified.
    *   Fail-open or fail-closed on an API error is unspecified.
*   **Rationale:** Edge-case and safety decisions are left to the implementer.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Valid. Fail-closed is proposed for the deploy guard: an API error stops the deploy and turns the run red, rather than deploying a commit that might be stale.
*   ***Proposed Edit:***
    *   **Both scripts:** run as `bash scripts/<name>.sh`, start with `set -euo pipefail`, and take their inputs from env vars (Issue 19).
    *   **File 28:**
        *   body = marker + `Diff for <HEAD_SHA>` + a fence of four backticks (safe even if the diff contains triple backticks) + the diff, cut to 60,000 characters, + a link to `RUN_URL` when cut
        *   list comments with `gh api --paginate repos/$GH_REPO/issues/$PR_NUMBER/comments`
        *   edit only a comment whose `user.login` is `github-actions[bot]` and whose body contains the marker; otherwise create a new one
    *   **File 29:**
        *   env `GH_TOKEN`, `GH_REPO`, `BRANCH=trunk`, `GITHUB_SHA`
        *   always writes `stale=true|false` to `$GITHUB_OUTPUT`
        *   step `id: stale`
        *   if the API call fails, it exits 1 (fail-closed)
        *   later steps use `if: steps.stale.outputs.stale == 'false'`

### [Issue 29] [multiple] - Severity: Major — M-I10 Complete workflow step lists
*   **Affected Scope:** [Lines 857–886](design-as-reviewed.md#L857-L886) (files 25–27); [909–912](design-as-reviewed.md#L909-L912) (file 30)
*   **Discrepancy Description:**
    *   "Exactly as described in the Technical Plan" leaves out steps, ids, artifact names and wiring.
    *   The actionlint install method isn't given.
    *   File 30 is optional.
*   **Rationale:** Under the Zero-Decision Rule, the plan must give the steps.
*   ***AI Suggestion:*** PROPOSE FIX. The concurrency part depends on Issue 1.
*   ***Proposed Edit:***
    *   **Files 26–27:** replace "exactly as described" with ordered step lists, each step with an `id`, covering: checkout; `setup-node` (`.nvmrc`); `npm ci --ignore-scripts`; download the `cdk-out` artifact; `id: cfg` (jq for account, region and appName); `id: sha`; `configure-aws-credentials` (`role-to-assume` from `cfg`, `aws-region` from `cfg`); `id: stale` (deploy only); diff; deploy.
    *   **File 25:** the job id is `build`, so the required check is named `build / build`.
    *   **Fork guard:** `if: github.event.pull_request.head.repo.full_name == github.repository`.
    *   **Lint job:** installs actionlint from its GitHub release tarball at a pinned version and checks it against the release's `checksums.txt`.
    *   **File 30:** delete it.

### [Issue 30] [multiple] - Severity: Major — M-I11 Acceptance checks
*   **Affected Scope:** [Lines 958–979](design-as-reviewed.md#L958-L979)
*   **Discrepancy Description:**
    *   Check 6 never produces the mixed state.
    *   Check 7 breaks the compile before the export check runs.
    *   Check 8 can't merge.
    *   Check 2's expected log text is wrong.
*   **Rationale:** These checks don't verify what they claim.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** Valid.
*   ***Proposed Edit:***
    *   **Check 2:** "The CLI may log that it is proceeding with the PR role's credentials, then fails with AccessDenied on a CloudFormation or S3 call. No stack changes."
    *   **Check 6:** "Merge one change that adds a tag value to the shared stack's topic and sets the service stack's Lambda timeout to an invalid value that synth accepts but CloudFormation rejects **[choose and verify the property during implementation]**. The shared stack updates, the service stack rolls back, the run is red. Merge a revert: both stacks report `UPDATE_COMPLETE` from the revert commit."
    *   **Check 7:** "Remove `ServiceStack`'s use of the topic (the `TOPIC_ARN` variable). The export check fails with the two-PR message."
    *   **Check 8:** delete it. The runbook says to delete a stack stuck in `ROLLBACK_COMPLETE` by hand.

### [Issue 31] [multiple] - Severity: Major — M-I12 README setup
*   **Affected Scope:** [Lines 925–938](design-as-reviewed.md#L925-L938)
*   **Discrepancy Description:** No exact commands. The default-branch step is missing. Wrong check names.
*   **Rationale:** Goal 10 is judged by following the README.
*   ***AI Suggestion:*** PROPOSE FIX (covered by Issues 5 and 29)
*   ***Proposed Edit:***
    *   **File 32:** "Exact commands for every step in 'Manual setup and exceptions', including how to check for an existing OIDC provider (`aws iam list-open-id-connect-providers`) to set `CreateOidcProvider`. Required checks are `lint`, `build / build` and `diff`. A `diff` job skipped for a fork PR counts as passing."

### [Issue 32] [`egm-style`] - Severity: Nit — Cheap consistency nits
*   **Affected Scope:** Throughout
*   **Discrepancy Description:**
    *   `<sha>` vs `<short_sha>`.
    *   The key `bootstrapQualifier` should be `@aws-cdk/core:bootstrapQualifier`.
    *   "Third-party" is undefined.
    *   No retention days.
    *   "main (`trunk`)".
    *   "the failure email".
*   **Rationale:** Consistency.
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** These are one-line fixes in places that other edits already touch.
*   ***Proposed Edit:***
    *   Use `<short_sha>` everywhere.
    *   Use `@aws-cdk/core:bootstrapQualifier` in files 7 and 22.
    *   File 24: "every non-local `uses:` is pinned by a 40-character SHA".
    *   File 25: artifact retention 3 days.
    *   File 31: "the default branch (`trunk`)", with "red" defined as "the latest deploy run failed".
    *   Goal 8 and check 6: "GitHub's failure notification (per the user's notification settings)".

### [Issue 33] [all] - Severity: Nit — Remaining nits
*   **Affected Scope:** Throughout. See the 🟢 list in `consolidated.md`.
*   **Discrepancy Description:**
    *   **Wording:** "normal way", "least extra machinery", "Fastest feedback".
    *   **Structure:** horizontal rules, "Jobs:" labels, the diagram connector, CUJ Given format, the "Decisions made while drafting" title.
    *   **Small technical gaps:** template parameter types and `ThumbprintList`, props extending `StackProps`, OIDC provider ownership, cost line, runbook commands, the first `exports.json` population.
    *   **Advisory:** the `if: failure()` state report (I6).
*   **Rationale:** Style and minor completeness.
*   ***AI Suggestion:*** DECLINE
*   ***Justification:*** Nits. They're recorded here and can be handled during implementation or in a later editing pass. Doing them now would add edit churn with no design effect.
*   ***Proposed Edit:*** None.

---

**Counts:**

| Category | Count | Issues |
| --- | --- | --- |
| ESCALATE | 4 | 1–4 |
| PROPOSE FIX | 28 | 5–32 |
| CONTEST | 0 | |
| DECLINE | 1 group | 33 |
