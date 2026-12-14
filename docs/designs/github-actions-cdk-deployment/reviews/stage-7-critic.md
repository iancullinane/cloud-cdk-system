# Stage 7: Critic Review

**Target:** `design-as-reviewed.md`, FeatureRange lines 1–603
**GoldfishContext:** none
**Mode:** uninterrupted, single pass (no review loop)
**Reviewers:**
- `egm-design` (`feature-spec-standard`): 0 Blockers, 13 Majors, 9 Nits
- `egm-structural` (`feature-spec-standard`): 0 Blockers, 7 Majors, 12 Nits
- `egm-style`: 0 Blockers, 10 Majors, 24 Nits

## egm-design

| # | Severity | Scope | Finding | Suggested action |
| --- | --- | --- | --- | --- |
| D1 | Major | Bootstrap and trust layer (L351–362); Security (L557–558); The Problem (L29–34) | Branch protection doesn't require an approving review. The Problem says "No review. A change can reach AWS without anyone else seeing what it will do", yet anyone with write access can merge their own PR and get admin. | Require 1 approval, dismiss stale approvals, add CODEOWNERS for `.github/workflows/`, `bootstrap/` and `config/`. Or make review an explicit personal-account non-goal and a must-do before the work rollout. |
| D2 | Major | Decisions "Deploy role trust" (L180); Bootstrap step 3 (L360); Alternative H (L445–453) | Branch protection is "the security boundary", but private repos on GitHub Free have no branch protection or rulesets **[unverified]**. Alternative H is faulted for "If that rule is missing, any branch can deploy", and the chosen option fails the same way. | State the GitHub plan this needs. Add a setup check that protection exists. Reword the Alternative H reason. |
| D3 | Major | Decisions (L180); Security (L557, L561–563) | Any trunk-context workflow given `id-token: write` (`workflow_run`, `issue_comment`, `workflow_dispatch`, `schedule`) gets the deploy role while handling untrusted input. | A test that allows `id-token: write` only in the deploy job and the PR diff job, and makes the deploy job check `event_name == 'push'`. Note that only a customized `sub` (`job_workflow_ref`) lets AWS enforce this. |
| D4 | Major | PR workflow (L285–311); Security (L561–563); Decisions (L187) | "No job holds both AWS credentials and write access" and "App code … never run while AWS credentials exist" are false against a PR author, who controls `pr.yml` and the lockfile on `pull_request`. `--ignore-scripts` doesn't stop a substituted CLI. | Limit the claim to supply-chain protection. The PR-side boundary is only the PR role's AWS permissions. |
| D5 | Major | Goal 10 (L76); Configuration (L232–247); CUJ 5 | `defaultBranch` is configurable, but the workflow triggers hard-code `trunk`, so "configuration, not code" is false. | Fix `trunk` as a convention, or add a test that triggers match `defaultBranch` and document the exception. |
| D6 | Major | The Problem (L31); CUJ 1 (L121); Failure handling (L346–349); Bootstrap (L351–362); CDK app shape (L256) | Engineers have no AWS write credentials, yet bootstrap, applying the trust layer, `continue-update-rollback`, deleting stacks, checking stack status and refreshing `cdk.context.json` all need human AWS access. No break-glass path is defined. | Define a break-glass path (for example an Identity Center admin permission set with MFA): who holds it, how it's audited, and how context gets refreshed. |
| D7 | Major | Goal 7 (L69); Decisions "Export check" (L183); CUJ 4 (L149–157) | Goal 7 promises a pass/fail check, but the mechanism is "a reminder, not a guard". What the test compares is underspecified. It fails on CUJ 4's legitimate PR 2. Changed export values aren't covered, and there's no runbook row for them. | Reword Goal 7, specify the test, add how PR 2 updates the list, and add a runbook row for a changed export value. |
| D8 | Major | Goal 11 (L77); CUJ 2 (L137); Deploy step 4 (L332) | Only the first hop carries `gh-<run_id>-<sha>`. The bootstrap deploy role and `cfn-exec-role` sessions don't. | Document the correlation steps, propagate `sts:SourceIdentity` **[verify trust policies allow it]**, or weaken the goal. |
| D9 | Major | Credential flow (L279–283); Decisions (L180); Alternative I | Trust is by `repo:<owner>/<repo>` name. A rename or transfer breaks it, and a freed owner name allows repojacking. | Add `repository_owner_id` or `repository_id` through a customized `sub` (a pro for Alternative I), or add a runbook rule about renames. |
| D10 | Major | Alternatives B–E (L381–420); preamble (L366); H–R | B and C are neither rejected nor open. Rejections are credited to "reviewers" without links. H–R reasons only name the winner. | Give each alternative its deciding trade-off. Link the reviewer source or restate it as a technical reason. Mark B and C as deferred, with what would trigger reconsidering them. |
| D11 | Major | Open Questions (L102–112); PR step 4 (L303); Credential flow (L283); Performance (L578) | Nine unverified external claims, several of them load-bearing (`--no-change-set` with the lookup role only, `--app cdk.out` needing no source, the `sub` formats), with no fallbacks. | Settle them with doc links, or give a fallback for each. |
| D12 | Major | PR workflow (L285–311); CUJ 1 (L126) | `pr.yml` has no concurrency group, so an older run can overwrite the comment with a stale diff. | Add `concurrency: pr-<number>` with `cancel-in-progress: true`, and put the head SHA in the comment. |
| D13 | Major | Security (L568) | In a public repo, diff comments, deploy logs and `cdk.out` artifacts (templates, IAM, bundles) are also public. | Require a private repo, or set short retention and document the exposure. |
| D14 | Nit | Goal 3 (L65) | Stale "open decision" text. | Make it match the decision. |
| D15 | Nit | Credential flow (L283); Performance (L578) | The 1-hour reasoning is questionable: the real ceiling is the first-hop session. Deploy time isn't measured. | Confirm how the CLI refreshes credentials. Record deploy time as a scaling limit. |
| D16 | Nit | Deploy workflow (L317–321, L330) | The concurrency level isn't stated. A skipped stale run looks like a green deploy. | State the level. Write a "skipped: superseded by <sha>" summary line. |
| D17 | Nit | Bootstrap (L360) | Reusable-workflow check names are `build / <job>`. A skipped fork `diff` counts as passing. | Give exact check names and note the fork behavior. |
| D18 | Nit | Goal 9 (L75) | "CI never deploys or changes them" is a convention, not something enforced. | Say so. |
| D19 | Nit | Security (L567); PR step 1 (L300) | The CLI and the library are pinned separately, so a schema mismatch is possible. | A compatibility rule or CI check. |
| D20 | Nit | Rollout (L574); Components (L220) | Deleting the stack can remove an OIDC provider that another app reuses. | State who owns the provider. |
| D21 | Nit | NFRs (L553–578) | No cost statement. | Add one line. |
| D22 | Nit | Alternatives J (L472), Q (L539) | "CLI may try lookup role first" and "three places" are unexplained. | Explain them. |

## egm-structural

All the standard's sections are present except **Risks & Mitigations**. The Alternatives use a consistent format, and the markdown is well-formed.

| # | Severity | Scope | Finding | Suggested action |
| --- | --- | --- | --- | --- |
| S1 | Major | Document-level | There's no Risks & Mitigations section. Risks are spread across Failure handling, Security, Performance and Open Questions. Scalability limits have no home. | Add an H2 table: risk, impact, mitigation or acceptance, owner. |
| S2 | Major | Additional Resources (L582), Future Improvements (L591) | These are H3s, so they nest under Non-Functional Requirements. | Promote them to H2 or put them under an Appendix H2. |
| S3 | Major | Alternatives I–R; preamble (L366) | The Reason fields only name the winner. | Name the deciding trade-off in each one. |
| S4 | Major | Alternatives B–E | Rejections credited to reviewers without links. The status of B and C is unclear. | Reject them with a reason or move them to Open Questions. Link the source. |
| S5 | Major | Goal 3 (L65) | Contradicts the settled decision. | Change it to "PR comment". |
| S6 | Major | CUJ 5 (L159–169) vs Decisions (L179), Bootstrap step 3 | CUJ 5 leaves out setting the default branch to `trunk`. | Make it match the Bootstrap steps. |
| S7 | Major | Additional Resources (L582–589); L195 | No hyperlinks anywhere. The `--all` claim is uncited. `../brief.md` is unlinked, at the repo root, and untracked. | Add URLs and a relative link, or commit the brief next to the design. |
| S8 | Nit | Open Questions vs body | `[verify]` markers are inconsistent. | Mark every dependent claim. |
| S9 | Nit | Goal 9 (L75) vs Bootstrap (L353) | The goal says the commands are "committed in their own directory", but they live in the README. | Make them consistent. |
| S10 | Nit | Components tree (L199–228) | Leaves out `README.md`, `cdk.json`, `cdk.context.json`, `package.json` and `scripts/`. Column misalignment. | Complete the tree. |
| S11 | Nit | The Problem (L43–57) | Solution content under bold pseudo-headings. | Move it, or use H3s. |
| S12 | Nit | Horizontal rules | Used inconsistently. | Align them with the headings. |
| S13 | Nit | Deploy and PR workflow | The job lists have no "Jobs:" label. | Add one. |
| S14 | Nit | Credential flow diagram (L274) | The "runs as" connector sits under the lookup role. | Move it. |
| S15 | Nit | Decisions "Default branch" | No matching alternative. | Add `main` as an alternative or drop the claim. |
| S16 | Nit | Goals lead-in (L61); Open Questions (L97) | Refers to the Verification Plan and "the brief" without saying where they are. | Name or link them. |
| S17 | Nit | CUJ Given blocks | Format inconsistent. | Make them consistent. |
| S18 | Nit | Alternatives grouping | "Decisions made while drafting" clashes with "Decisions". | Rename it. |
| S19 | Nit | Bootstrap section title (L351) | "once per account and region", but step 3 is per repo. | Retitle it. |

## egm-style

The prose is mostly direct. The main problems are claims in Goals and CUJs that later sections contradict.

| # | Severity | Scope | Finding | Action |
| --- | --- | --- | --- | --- |
| Y1 | Major | Goal 3 (L65) | Stale "open decision". It also claims every PR gets a diff, but fork PRs and truncated comments are exceptions. | Calibrate. |
| Y2 | Major | Goals 4–5 (L66–67) vs Deploy workflow (L319–320, L330) | The concurrency rules and stale-run guard mean the first of two quick merges can skip. That fails "Every merge deploys every stack" and "Two quick merges deploy one after the other". | Calibrate. Suggested wording: "the latest commit on trunk is always deployed; deploys never overlap; intermediate commits may be skipped". |
| Y3 | Major | Goal 7 (L69) | Overclaims compared with "a reminder, not a guard". | Calibrate. |
| Y4 | Major | Goal 11 (L77); CUJ 2; deploy step 4 | Overbroad. Manual changes and chained sessions can't be traced, and "commit SHA" is inconsistent with "short SHA". | Calibrate and add [verify]. |
| Y5 | Major | The Problem (L47); Failure handling (L346–347); Bootstrap (L362) | "The one documented exception" conflicts with the other manual exceptions in the document. | List all exceptions in one place. |
| Y6 | Major | Open Questions verify list vs body | Unverified claims are stated as fact without markers. "Stops at the first stack that fails" isn't on the list. | Mark them all. |
| Y7 | Major | CUJ 5 (L164–169) | Says "three things" but lists four or more, and leaves out the default branch step. | List every step. |
| Y8 | Major | CUJ 4 (L155–157) | PR 2 must also edit `test/exports.json`. | Add the step. |
| Y9 | Major | Non-Goals (L91) vs Components (L206), Security (L558) | Non-Goals says the scoped policy is "deferred", yet the file exists in v1. | Say exactly what is deferred. |
| Y10 | Major | Alternatives preamble (L366); I, K, L, M, O, R | The preamble claims a trade-off is recorded, but the reasons only name the winner. | Give one deciding reason each. Drop the preamble. |
| Y11–Y34 | Nit | Throughout | Vague or idiomatic wording: "normal way", "fails where people can see it", "It doesn't scale", "the obvious version", "least extra machinery", "from day one", "brings everything back in line". Process narration ("settled while drafting", "reviewers' assessment", "first review"). Unmeasured claims: "Fastest feedback", "expected to take minutes", "Few people know". Repeated qualifier and policy statements. Inconsistent terms ("default branch" vs `trunk`, "first version" vs "this version"). The failure email depends on notification settings. Goal 10's parenthetical is incomplete. Failure-table rows 2 and 3 overlap. "The named owner" is unnamed. An open account-ID decision sits in NFRs. Additional Resources has no URLs. | Drop, calibrate or relocate, per the reviewer's notes. |

## Cross-reviewer convergence

- **Goal 3 is stale** (D14, S5, Y1, and C4 at Stage 6).
- **CUJ 5 setup steps are incomplete** (S6, Y7, C7).
- **Goal 7 and CUJ 4 export check** (D7, Y3, Y8, C2, C9, plus Z4 and I1 at Stage 5).
- **Goal 11 traceability** (D8, Y4, C5, C6, Z8).
- **Goals 4 and 5 vs the stale-run guard** (Y2, C1).
- **Alternatives reasons and reviewer attribution** (D10, S3, S4, Y10, C11, C12).
- **`defaultBranch` half-abstraction** (D5, and Z3 at Stage 5).
- **The job split overstated as a security boundary** (D4, Z12, I3).
