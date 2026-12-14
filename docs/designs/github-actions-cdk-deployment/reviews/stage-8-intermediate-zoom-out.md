# Stage 8: Intermediate Zoom Out

**Target:** `design-as-reviewed.md`, full file. It is unchanged since Stage 5, because this is an uninterrupted run with no edits between stages.
**Context read:** `stage-5-zoom-out.md`, `stage-6-comprehension.md`, `stage-7-critic.md`
**Reviewer:** `egm-zoom-out` (`zoom-out-standard`)
**Result:** 0 Blockers, 13 Majors, 8 Nits.

The context check passes. Most Stage 6 and 7 findings are real, but they mostly need text fixes, not new mechanisms. Several Stage 7 suggestions push past the root problem.

## Findings

| # | Severity | Scope | Finding | Recommendation |
| --- | --- | --- | --- | --- |
| ZO8-1 | Major | Whole document; the convergence clusters in Stages 6 and 7 | Nearly every Stage 6/7 Major that several reviewers raised comes from **one fact copied into several places that now disagree**. Examples: Goal 3, CUJ 5's setup list, Goals 4–5 against the guard, and the Non-Goal against file 23a. | Give each fact one authoritative place. Setup steps live only in "Bootstrap and trust layer", and CUJ 5 and the README point to it. Goals state outcomes, and Decisions and the Technical Plan own the mechanisms. Keep one list of manual exceptions (Y5). This resolves about 15 findings. |
| ZO8-2 | Major | S1 | A separate Risks section would be a sixth copy of accepted risks, which already appear in Decisions, Security, Alternatives, Open Questions and Future Improvements. | If the standard requires the section, *move* risk content into it and point to it from the other sections. Don't restate. |
| ZO8-3 | Major | D1; The Problem L33; Bootstrap L360 | Requiring approval while "administrators included" is set deadlocks a repo with one maintainer: you can't approve your own PR. CODEOWNERS with one owner adds nothing. | Record "required approvals ≥ 1" as a GitHub setting for the work rollout. On the personal account, "review" means the visible PR diff, so reword The Problem and CUJ 1 to say that. Defer CODEOWNERS. |
| ZO8-4 | Major | D6; CUJ 1 L121 | The contradiction is real, but designing access governance is beyond the root problem. Context refresh isn't needed because the app makes no lookups. | Add one exception-list entry: the repo owner holds admin for these manual steps, and how the account grants that is a prerequisite for the work rollout. |
| ZO8-5 | Major | D2 + D13; Decisions L180; Security L568 | Requiring a private repo (D13) on GitHub Free may remove branch protection (D2) **[verify]**, which is the stated security boundary. D2's automated protection check adds machinery. | State a single prerequisite: either a public repo with the exposure accepted, or a private repo on a plan that has branch protection. Move the public/private decision to Open Questions or Decisions. No automated check. |
| ZO8-6 | Major | D3, D9; Alternative I; file 24 L845 | Both findings lead toward a customized `sub`, which reopens a settled decision for threats a single personal repo doesn't face. D3's test already exists (L845). The `event_name` check is redundant with the push-only trigger test. | Add one runbook line about renames and transfers. Note D9 in Alternative I as a reason to reconsider before the work rollout. |
| ZO8-7 | Major | D3, D17, C16 vs Z5 | More custom workflow assertions conflict with Z5's finding that the suite is already a bespoke linter. | Settle Z5 first: ecosystem linters for generic hygiene, custom tests only for project-specific rules. |
| ZO8-8 | Major | D8, C6, Y4; Goal 11 | `sts:SourceIdentity` needs the bootstrap trust policies to allow `SetSourceIdentity` **[verify]**. If they don't, it needs a custom bootstrap, which contradicts the default-bootstrap decisions. | Weaken the goal: the first-hop session carries the run ID and SHA, and later sessions are correlated in CloudTrail. Fix Z8/C5 by asserting `role-session-name` or by dropping the coverage claim. |
| ZO8-9 | Major | D7, C2, Y8, C9, Y3 vs Z4, I1 | Stage 7 asks to specify the export test further, while the Stage 5 conflict between Z4 and I1 is still open. | Adopt Z4: an export removal shows up as a reviewed snapshot diff, updated with `jest -u` in PR 2. Reject I1 for v1. Reword Goal 7 to "flagged for review before merge". Add a one-line runbook note for changed values. |
| ZO8-10 | Major | C1, Y2; Goal 5; guard L330; check 5 | Essential, and fixed by wording. The guard itself is right. | Use Y2's wording: "the latest commit on trunk is always deployed; deploys never overlap; intermediate commits may be skipped". Update check 5. Add the runbook edge case: if the newest run's build fails after an older run skipped, the head stays undeployed. |
| ZO8-11 | Major | C3; check 8; file 11 | Check 8 is an experiment to answer a verify item, presented as an acceptance check. | Answer it from the CDK docs or source instead (believed: the CLI deletes a `ROLLBACK_COMPLETE` stack before redeploying, **[verify]**). Drop check 8. |
| ZO8-12 | Major | **New.** Files 1–7 (L636–689) | The plan specifies, file by file, scaffolding that `cdk init app --language typescript` already generates. That reinvents platform output and drops to code altitude. | Replace with "start from `cdk init` at the pinned version" plus the differences only: exact pins, no install scripts, esbuild and yaml, `.nvmrc`, committed `cdk.context.json`, and `synth --no-lookups`. |
| ZO8-13 | Major | Unresolved pairs Z1/I2 and Z2/I5; dependents C15, D16, Y9 | Stage 7 findings depend on Stage 5 conflicts that are still unresolved. | Take the simpler side of each pair. Z1: a fixed group per repository, with no repository variables. Z2: delete file 23a. Then C15, D16 and Y9 become one-line clarifications. |
| ZO8-14 | Nit | D12 | Essential and cheap. | Adopt PR concurrency with `cancel-in-progress: true`, and put the head SHA in the comment. |
| ZO8-15 | Nit | D11, Y6 | Writing fallbacks for all nine verify items is speculative. | Settle them by doc lookup. Give fallbacks only for the load-bearing items: `--no-change-set` with the lookup role, `--app cdk.out`, and the `sub` formats. |
| ZO8-16 | Nit | D10, S3, S4, S7, Y10, C11, C12, S15 | | One deciding clause per alternative. Drop the process narration instead of committing the brief. No `main` alternative: drop the "more than one defensible answer" claim for that row. |
| ZO8-17 | Nit | C19, C20; file 13 | GitHub-hosted runners have Docker **[verify]**, so the "Docker unavailable" test can't be built. The Node-major plumbing isn't worth it. | Drop both assertions. |
| ZO8-18 | Nit | D19, D20, D21 | | A one-sentence pin rule for the CLI and library, not a CI check. One line each for OIDC provider ownership and cost. |
| ZO8-19 | Nit | D4, Z12, I3 | No conflict. | State that the PR role's AWS permissions are the only boundary on the PR side. Keep Alternative J deferred. |
| ZO8-20 | Nit | Severity calibration | The one-word Goal 3 fix is rated Major three times. | Weight by root cause, not by how many reviewers raised it. |
| ZO8-21 | Nit | Z13 | No README or context.md exists. | The README (file 32) should state the "configuration, not code" principle. |

## Disposition of Stage 6/7 suggestions

- **Essential, adopt with minimal text:**
  - C1/Y2: reword the goals
  - C7/S6/Y7: through ZO8-1
  - C8: make check 6 change both stacks
  - D2: state the GitHub plan prerequisite
  - D4/Z12: state the boundary plainly
  - D5/Z3: fix `trunk` as a convention
  - D12: PR concurrency
  - Z8/C5: the session-name test
- **Beyond the root problem or scope, decline or defer:**
  - CODEOWNERS and required approvals on the personal repo (D1)
  - break-glass governance (D6)
  - customized `sub` (D3, D9)
  - `sts:SourceIdentity` (D8)
  - live export check (I1)
  - requiring a private repo (D13)
  - more custom workflow tests (D3, D17, C16)
  - a Risks section that restates content (S1)
  - fallbacks for every verify item (D11)
  - a CI compatibility check (D19)
  - a `main` alternative (S15)
- **Conflicts with Stage 5:**
  - D3/D17/C16 vs Z5
  - D7 vs Z4, with I1 still open
  - C15/D16 depend on Z1/I2
  - Y9 depends on Z2/I5
  - D13 vs D2 and the L180 boundary
