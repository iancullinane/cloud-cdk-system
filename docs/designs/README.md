# Designs

One folder per design. Each folder holds everything written for that design:

*   `brief.md`: the brainstorm brief (problem, scope, alternatives weighed).
*   `design.md`: the design document, once drafted. This is the current version.
*   `reviews/`: review reports, if the design was reviewed.
    *   `design-as-reviewed.md`: the design exactly as the reviewers read it.
        The reports cite line numbers in this file, not in `design.md`.
    *   `stage-5-…` to `stage-9-…`: one report per review stage.
    *   `consolidated.md`: all findings, prioritized.
    *   `resolution.md`: how each finding was resolved.

| Design | Status | Documents |
| --- | --- | --- |
| GitHub Actions deployment for a multi-stack CDK app | Implemented, not yet deployed | [design](github-actions-cdk-deployment/design.md), [brief](github-actions-cdk-deployment/brief.md), [reviews](github-actions-cdk-deployment/reviews/consolidated.md) |
| Config-driven CDK stacks (one YAML file controls which stacks exist) | Brief only; no design yet | [brief](config-driven-stacks/brief.md) |

Operational docs live outside this folder: [runbook](../runbook.md).
