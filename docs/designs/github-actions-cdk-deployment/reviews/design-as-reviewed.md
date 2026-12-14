# GitHub Actions Deployment for a Multi-Stack CDK App

*   **Author:** Ian Cullinane
*   **Status:** Draft
*   **Date:** 2026-12-13

--------------------------------------------------------------------------------

## Overview

This design replaces running `cdk deploy` from a laptop with deployments run by GitHub Actions. After it is in place, the repository is the normal way to change the AWS account.

*   **On a pull request:** GitHub Actions shows what would change in AWS.
*   **On a merge to the default branch:** GitHub Actions deploys every stack in the CDK app.
*   **Authentication:** GitHub signs in to AWS through OIDC. No AWS access keys are stored in GitHub.
*   **Failed deploys:** CloudFormation's built-in rollback undoes the failed stack, and the workflow run fails where people can see it.

The first version covers:

*   one CDK app written in TypeScript, in one GitHub repository
*   one AWS account and one region
*   serverless resources
*   several stacks in the app that share values with each other

It is built first on a personal AWS account. It is meant to become the pattern a team of engineers at work copies for their own CDK projects. The design is judged by that later use: moving the pattern to a new account should mean changing configuration values, not code.

## The Problem

**Today, deploys run from a laptop.** Running `cdk deploy` by hand works, but it ties every deployment to one person and one machine:

*   **Credentials.** The laptop needs standing write access to the AWS account, usually stored long-lived credentials with admin rights.
*   **No record.** Nothing ties what is running in AWS to a commit. The deployed code may include uncommitted files, a different Node or CDK version, or the wrong AWS profile.
*   **No review.** A change can reach AWS without anyone else seeing what it will do.
*   **It doesn't scale.** With several engineers, laptop deploys mean several people with admin credentials. Nobody can say for sure what is deployed, and two people can update the same stack at once.

There has been no incident; the author has not had a failure from laptop deploys. The motivation is to set up the right pattern before a team depends on it. The project is greenfield, so no existing pipeline, accounts or users have to be migrated. That also means early choices are hard to undo:

*   role trust rules
*   stack names
*   how stacks share values
*   bootstrap settings

**Proposed solution.**

*   Two GitHub Actions workflows: one for pull requests, one for merges.
*   They authenticate to AWS through two IAM roles that GitHub's OIDC tokens can assume. One role can only read, for PRs. The other can deploy, for the default branch only.
*   The AWS-side setup is kept as code in the repo and applied by hand: CDK bootstrap, the OIDC provider and the two roles. This is the one documented exception to "deploy only through the pipeline," because the pipeline cannot create its own trust.

**Why the obvious version isn't enough.** A workflow that only runs `cdk deploy` on merge leaves three gaps:

*   **The PR job holds AWS credentials and runs the PR's own code.** If it shares a role with the deploy job, an unmerged branch can deploy.
*   **Several stacks need a deploy that selects every stack (`cdk deploy '**'`), which brings two problems:**
    *   CloudFormation will not remove an export that another stack still imports, so some changes need two deploys in a set order.
    *   A failure partway through leaves some stacks updated and others rolled back.
*   **A quick second merge or a re-run can start a second deploy** of the same stacks while the first is still running.

This design handles each of these with the least extra machinery. It does not try to automate recovery.

## Goals

Each goal is a pass/fail check, verified by an automated test or a one-time manual acceptance check (see the Verification Plan).

1.  **No stored AWS keys.** GitHub has no AWS access keys in repository or organization secrets. Workflows get short-lived credentials only through OIDC.
2.  **Pull requests can't deploy.** The role used by PR runs can't create, update or delete CloudFormation stacks. AWS enforces this through the role's trust policy and permissions, not the workflow file. Check: a PR whose workflow tries `cdk deploy` fails with an access error.
3.  **Every PR shows its changes.** Each PR shows the `cdk diff` output for every stack before merge. The diff appears as a PR comment or in the job summary, depending on an open decision.
4.  **Every merge deploys every stack, in order.** A push to the default branch runs `cdk deploy '**'`, which selects every stack, including stacks inside a CDK `Stage`. Stacks that export a value deploy before the stacks that import it.
5.  **One deploy at a time.** Two quick merges deploy one after the other, never at the same time. A newer deploy never cancels one in progress.
6.  **Several stacks with shared values work from day one.** The first version has at least two stacks where one uses a value from the other, deployed by the pipeline.
7.  **Removing a shared value that's still in use is caught before merge.** A PR that removes an export another stack still imports fails a check at PR time, not at deploy.
8.  **Failures are visible and explained.** When a deploy fails:
    *   CloudFormation rolls back the failed stack.
    *   The workflow run is red, and GitHub sends its default failure email.
    *   The log names the failing resource and the reason.
    *   A one-page runbook says what to do for each failure state, including "some stacks updated, one rolled back."
9.  **The manual setup is code.** The bootstrap command, the OIDC provider and both roles are committed in their own directory, with the exact command to apply them. CI never deploys or changes them.
10. **Reproducible from zero.** Following the README, a person can stand up the whole pattern in a fresh AWS account. They change only configuration values (account ID, region, repository name), not code.
11. **Every AWS change can be traced to a run.** Pipeline sessions in CloudTrail include the GitHub run ID and commit SHA.

## Non-Goals

*   **Automated recovery from partial multi-stack failure.** If one stack fails after others updated, the environment stays mixed. The next successful deploy of a fixed commit brings everything back in line.
*   **Automated handling of a stuck rollback** (`UPDATE_ROLLBACK_FAILED`). The runbook names the manual steps. The pipeline doesn't fix it.
*   **Automating the two-deploy sequence for removing a shared value.** It stays a documented sequence of two PRs.
*   **Alerting and monitoring** beyond GitHub's built-in failure email.
*   **Application-level rollback**, such as Lambda alias traffic shifting or CodeDeploy canaries.
*   **More than one environment.** That means no dev, staging and prod promotion and no manual approval gates.
*   **Coordinating several engineers** beyond one deploy-at-a-time guard. That includes merge queues.
*   **Deploying only the stacks a PR changed.** Every deploy selects every stack with `'**'`.
*   **Running stacks in parallel** with `--concurrency`.
*   **Stateful resources** holding data, such as DynamoDB tables or S3 buckets with contents, in the first version.
*   **A least-privilege CloudFormation execution policy.** CDK's default admin execution role is accepted for the personal account and recorded as a decision. The scoped policy is deferred.
*   **Re-bootstrapping from CI.** Bootstrap upgrades stay manual.
*   **CDK Pipelines (AWS CodePipeline) and the cdk-pipelines-github workflow generator.**

## Open Questions

The architecture decisions from the brief were settled while drafting the Technical Plan. They are recorded in "Decisions" under the Technical Plan. The questions still open:

*   **Stateful stack boundary.** Where stateful resources go when the first one is added. Moving a resource between stacks later replaces it. Stateful resources are a non-goal for the first version, so this decision is deferred, but it must be made before the first stateful resource is added.
*   **Account layout for the work rollout.** With the default bootstrap qualifier, every CDK pipeline in one account can deploy every other app's stacks. Before the team rollout, choose between one AWS account per app and switching to custom qualifiers. See Non-Functional Requirements.

**To verify against current docs before the plan relies on them:**

*   whether `cdk diff` creates a CloudFormation change set by default, and the exact flags to turn that off (`--no-change-set`) and to turn off lookups (`--no-lookups`)
*   the lookup role's managed policy (believed to be close to `ReadOnlyAccess`)
*   the GitHub OIDC `sub` formats for `pull_request` runs (`repo:<owner>/<repo>:pull_request`) and branch pushes (`repo:<owner>/<repo>:ref:refs/heads/trunk`)
*   the 1-hour cap on chained role sessions
*   the one-OIDC-provider-per-issuer limit per account
*   how the CDK CLI handles a stack in `ROLLBACK_COMPLETE`
*   the default of `cdk deploy --concurrency` (believed to be 1)
*   the size limits for a PR comment (believed to be about 65,000 characters) and for a job summary
*   that `cdk diff` and `cdk deploy` with `--app cdk.out` need no part of the app's source or dependencies beyond the CDK CLI

## Critical User Journeys (CUJs)

### CUJ 1: Change infrastructure through a pull request

*   **Given:**
    *   The pipeline is set up.
    *   Branch protection on `trunk` requires a PR and passing checks.
    *   The engineer has no AWS write credentials on their laptop.
*   **When:** The engineer pushes a branch that changes a stack and opens a PR.
*   **Then:**
    *   The PR workflow lints the workflows, runs the unit tests and synthesizes the app, all without AWS credentials.
    *   It then diffs every stack against the account using the PR role.
    *   A single PR comment shows the diff, and it is updated on each push.
    *   No AWS resource changes.

### CUJ 2: Merge and deploy

*   **Given:** A PR with passing checks.
*   **When:** The engineer merges it into `trunk`.
*   **Then:**
    *   The deploy workflow builds `cdk.out` without credentials.
    *   It then deploys that exact artifact with the deploy role, one stack at a time in dependency order.
    *   The run is green.
    *   CloudTrail shows the session name with the run ID and commit SHA.

### CUJ 3: A deploy fails

*   **Given:** A merged change that CloudFormation rejects partway through, for example an invalid resource property in the second stack.
*   **When:** The deploy workflow runs.
*   **Then:**
    *   CloudFormation rolls back the failing stack. Stacks that already updated stay updated.
    *   The run is red, and GitHub emails the person who merged.
    *   The log names the failing resource and the reason.
    *   The engineer follows the runbook: merge a fix or a revert. The next deploy brings all stacks to one commit.

### CUJ 4: Remove a value another stack uses

*   **Given:** Stack A exports a value that stack B imports.
*   **When:** The engineer opens a PR that removes the resource from A, and B's use of it, in one change.
*   **Then:**
    *   The export unit test fails before merge. Its message explains the two-PR sequence and links to the runbook.
    *   The engineer splits the change:
        1.  PR 1 removes B's use of the value and keeps A's export with `exportValue()`. It merges and deploys.
        2.  PR 2 removes the resource and the `exportValue()` call. It merges and deploys.

### CUJ 5: Stand up the pattern in a new account

*   **Given:** A fresh AWS account and a new GitHub repository created from this one.
*   **When:** A person follows the README.
*   **Then:**
    *   They do three things:
        1.  Edit `config/deployment.json` (account, region, repository, app name), and set the GitHub repository variables `AWS_ACCOUNT_ID` and `AWS_REGION` to the same account and region.
        2.  Run `cdk bootstrap` once.
        3.  Apply `bootstrap/github-oidc.yaml` once.
    *   They set branch protection on `trunk`.
    *   After that, the first merge deploys the app. No code changes are needed.

## Technical Plan (Architecture)

### Decisions

The author settled these while drafting. Each had more than one defensible answer.

| Decision | Choice | Consequence carried into the design |
| --- | --- | --- |
| Default branch | `trunk` | The deploy trigger and the deploy role's trust policy name `refs/heads/trunk`. The GitHub repo's default branch must be set to `trunk`. |
| Deploy role trust | Branch ref: `repo:<owner>/<repo>:ref:refs/heads/trunk` | No GitHub Environment. Any workflow file that runs on `trunk` can deploy, so **branch protection on `trunk` is the security boundary**, not an extra. Adding `environment:` to a deploy job later changes the OIDC `sub` claim and breaks deploys until the trust policy is rewritten. |
| PR role access | Assume CDK's bootstrap lookup role | PR runs can read the whole account, data included. Accepted for the personal account. Must be revisited before the work rollout. |
| Sharing values between stacks | CloudFormation exports (CDK's default strong references) | Removing or changing an export in use takes two PRs merged in order (CUJ 4). |
| Export check | Offline unit test against a committed `test/exports.json` | No AWS access needed. It's a reminder, not a guard: it can be satisfied by editing the list. Its failure message explains the two-PR sequence. It can't catch a changed export value. |
| Trust layer format | Plain CloudFormation template, `bootstrap/github-oidc.yaml` | Applied with `aws cloudformation deploy`. Trust-policy tests parse the YAML. Role names that refer to the CDK bootstrap are written by hand. |
| Deploy job shape | Synth job with no credentials, then a deploy job that deploys the `cdk.out` artifact | App code and npm install scripts never run while AWS credentials exist. The build that was tested is the build that deploys. |
| Bootstrap qualifier | CDK default, `hnb659fds` | All CDK apps in one account share the bootstrap roles. See Non-Functional Requirements. |
| PR diff location | One PR comment, updated in place | Needs `pull-requests: write`. The design keeps that permission out of any job that holds AWS credentials (see "PR workflow"). |

**Choices made during drafting.** Each of these has one defensible answer given the decisions above:

*   **Test runner:** Jest, which `cdk init` sets up by default.
*   **Posting the PR comment:** the `gh` CLI that comes installed on GitHub-hosted runners. This avoids a third-party action.
*   **Region:** a value in `config/deployment.json`, not a design decision.
*   **Credentialed jobs install the CDK CLI with `npm ci --ignore-scripts`.** Dependency install scripts can't run while credentials exist.
*   **Every stack is selected with `'**'`, not `--all`.** The app wraps its stacks in a CDK `Stage`, and the CDK docs say `--all` only matches top-level stacks, so it would skip stacks inside a Stage. The Goals and The Problem use the same `'**'` selector.

### Components

```text
GitHub repository (trunk protected: PR + passing checks required)
│
├── config/deployment.json      one source for account, region, repo, app name, stage name
├── bin/app.ts + lib/           CDK app: one Stage holding SharedStack and ServiceStack
├── test/                       Jest tests, including exports.json and trust-policy tests
├── bootstrap/github-oidc.yaml  trust layer, applied by hand, never by CI
├── bootstrap/execution-policy.json  scoped CloudFormation execution policy, kept for the work rollout (not used by the personal bootstrap)
├── docs/runbook.md             failed-deploy runbook
└── .github/workflows/
    ├── build.yml               reusable: npm ci, test, synth (no AWS credentials), upload cdk.out
    ├── pr.yml                  on pull_request: lint → build → diff → comment
    └── deploy.yml              on push to trunk: build → deploy

AWS account (one region)
├── CDKToolkit stack            from `cdk bootstrap` (qualifier hnb659fds), applied by hand
│   ├── cdk-hnb659fds-lookup-role-<acct>-<region>        read-only (about ReadOnlyAccess)
│   ├── cdk-hnb659fds-deploy-role-<acct>-<region>        starts CloudFormation deploys
│   ├── cdk-hnb659fds-file-publishing-role-<acct>-<region>  uploads assets to the bucket
│   └── cdk-hnb659fds-cfn-exec-role-<acct>-<region>      CloudFormation runs as this (admin)
├── <app>-github-oidc stack     from bootstrap/github-oidc.yaml, applied by hand
│   ├── GitHub OIDC provider    created, or an existing one reused (parameter)
│   ├── <app>-github-pr         trusts repo:<owner>/<repo>:pull_request
│   │                           may only assume the lookup role
│   └── <app>-github-deploy     trusts repo:<owner>/<repo>:ref:refs/heads/trunk
│                               may only assume lookup, deploy and file-publishing roles
└── App stacks                  deployed by the pipeline
    ├── <app>-<stage>-shared    exports a value (a placeholder SNS topic ARN)
    └── <app>-<stage>-service   imports it (a placeholder Lambda function)
```

### Configuration

`config/deployment.json` is the only file a person edits to move the pattern to a new account. It holds:

*   `appName`: short and lowercase. It's used in stack and role names.
*   `stageName`: for example `personal`.
*   `account`
*   `region`
*   `githubOwner`
*   `githubRepo`
*   `defaultBranch`: `trunk`

Each part reads it differently:

*   **The CDK app** imports it through a small typed loader that checks every field is present and fails synth if one is missing.
*   **Both workflows** read it with `jq` after checkout to build the role ARNs: `arn:aws:iam::<account>:role/<appName>-github-pr` and `arn:aws:iam::<account>:role/<appName>-github-deploy`. Role names are fixed by the trust-layer template, so no GitHub secrets are needed. The account ID isn't secret.
*   **The deploy concurrency group** is the one exception to "one config file." GitHub works out the concurrency key before checkout, so it can't read `config/deployment.json`. It uses two GitHub repository variables, `AWS_ACCOUNT_ID` and `AWS_REGION`, that duplicate the config values. The deploy job's first step fails the run if either variable doesn't match `config/deployment.json`, so the duplicate can't drift unnoticed.
*   **The trust-layer template** takes `AppName`, `GitHubOwner`, `GitHubRepo` and `DefaultBranch` as parameters. The README gives the exact command, which reads those values from the same file.

### CDK app shape

*   `bin/app.ts` creates one `AppStage` with id `config.stageName` and `env` set from `config.account` and `config.region`.
*   `AppStage` creates two stacks, each with an explicit `stackName` (`<appName>-<stageName>-shared` and `<appName>-<stageName>-service`). Renaming a construct or adding stages later then doesn't change the CloudFormation stack names, which would otherwise create new stacks and orphan the old ones.
*   `SharedStack` creates a placeholder SNS topic and exposes it as a public property. A topic is chosen because it holds no data.
*   `ServiceStack` receives the topic in its props and passes the ARN to a placeholder Lambda function as an environment variable. The Lambda is built with `NodejsFunction`, using esbuild installed as a devDependency so bundling never needs Docker. Passing the topic across stacks makes CDK create the export in `SharedStack` and the import in `ServiceStack`, and makes `ServiceStack` deploy after `SharedStack`.
*   App-level tags: `app`, `stage`, `repo`. The commit SHA is not a tag, because tags propagate to resources and every deploy would then update every resource.
*   `cdk.context.json` is committed. CI synthesizes with lookups turned off, so a missing context value fails the build and is never looked up with credentials.
*   `cdk.json` feature flags are those generated by `cdk init` for the pinned version. Changing a flag is treated as a reviewed change, because some flags replace resources.

### Credential flow

```text
PR run (pull_request)                         Deploy run (push to trunk)
──────────────────────                        ──────────────────────────
GitHub OIDC token                             GitHub OIDC token
  sub = repo:O/R:pull_request                   sub = repo:O/R:ref:refs/heads/trunk
        │ AssumeRoleWithWebIdentity                     │ AssumeRoleWithWebIdentity
        ▼                                               ▼
<app>-github-pr                               <app>-github-deploy
        │ sts:AssumeRole (only)                         │ sts:AssumeRole (only)
        ▼                                               ▼
cdk-…-lookup-role (read)                      cdk-…-deploy-role ──► CloudFormation
                                              cdk-…-file-publishing-role ──► assets bucket
                                              cdk-…-lookup-role (for the pre-deploy diff)
                                                                    │ runs as
                                                                    ▼
                                                           cdk-…-cfn-exec-role (admin)
```

Both GitHub roles:

*   match `token.actions.githubusercontent.com:aud = sts.amazonaws.com` and `:sub` with `StringEquals`, never `StringLike`
*   have no permission other than `sts:AssumeRole` on named bootstrap roles
*   allow a maximum session of 1 hour, because chained role sessions are capped at 1 hour **[verify]**

### PR workflow (`.github/workflows/pr.yml`)

Trigger: `pull_request` targeting `trunk`. Default `permissions: {}` at the top; each job lists only what it needs.

1.  **lint**
    *   Permissions: `contents: read`.
    *   Runs actionlint, pinned by version and checksum, on `.github/workflows/`.
2.  **build** (calls `build.yml`)
    *   Permissions: `contents: read`. No AWS credentials.
    *   Runs `npm ci`, then `npm test` (Jest, including the export and trust-policy tests), then `npx cdk synth --no-lookups`.
    *   Uploads `cdk.out` as an artifact.
3.  **diff**
    *   Needs build. Skipped when the PR comes from a fork, because forks get no OIDC token.
    *   Permissions: `contents: read`, `id-token: write`.
    *   Steps:
        1.  Installs dependencies with `npm ci --ignore-scripts`, only to get the pinned CDK CLI.
        2.  Downloads `cdk.out`.
        3.  Assumes `<app>-github-pr` with `aws-actions/configure-aws-credentials`, pinned by commit SHA.
        4.  Runs `npx cdk diff --app cdk.out '**' --no-change-set` **[verify flag]**. Without change sets, the diff compares templates and needs only the lookup role.
        5.  Writes the output to a file and uploads it as an artifact.
4.  **comment**
    *   Needs diff. Skipped for forks.
    *   Permissions: `pull-requests: write`. No `id-token`, so it never holds AWS credentials.
    *   Downloads the diff file and posts it as one PR comment, marked with a hidden HTML tag so later runs edit the same comment.
    *   If the diff is longer than the comment limit, it posts the first part and a link to the run log.

The diff and comment jobs are separate so that no job holds both AWS credentials and write access to the PR.

### Deploy workflow (`.github/workflows/deploy.yml`)

Trigger: `push` to `trunk`.

Concurrency: `group: cdk-deploy-${{ vars.AWS_ACCOUNT_ID }}-${{ vars.AWS_REGION }}`, `cancel-in-progress: false`. The key is the target account and region, not the repository. That way, when deploy jobs for more environments in other accounts are added later, they can run at the same time, while deploys to the same account still run one at a time.

*   GitHub runs one deploy at a time.
*   If several merges land while a deploy is running, GitHub keeps only the newest waiting run and cancels the older waiting ones. Each run deploys all of `trunk` at that commit, so skipping a middle commit loses nothing.
*   GitHub concurrency groups only apply within one repository, even with an account-based key. They can't stop two different repositories from deploying to one account at the same time. Sharing an account between repos is outside this version.

1.  **build** (calls `build.yml`)
    *   The same steps as the PR build. No AWS credentials.
2.  **deploy**
    *   Needs build.
    *   Permissions: `contents: read`, `id-token: write`.
    *   Steps:
        1.  **Variable check.** After checkout, fail if `vars.AWS_ACCOUNT_ID` or `vars.AWS_REGION` is empty or differs from `config/deployment.json`.
        2.  **Stale-run guard.** Compare `github.sha` with the current head of `trunk`, using the GitHub API. If they differ, skip the deploy and say so in the log. This stops someone from re-running an old deploy and putting an older commit back over a newer one. The way to undo a change is a revert commit through the normal flow (runbook).
        3.  Install the CDK CLI with `npm ci --ignore-scripts` and download `cdk.out`.
        4.  Assume `<app>-github-deploy` with `role-session-name: gh-<run_id>-<short_sha>`, so CloudTrail entries trace to the run.
        5.  Run `npx cdk diff --app cdk.out '**'` so the log records what is about to change.
        6.  Run `npx cdk deploy --app cdk.out '**' --require-approval never --progress events`. The CLI publishes assets and then deploys the stacks one at a time in dependency order. It stops at the first stack that fails.
    *   Never used: `--hotswap`, `--no-rollback`, or `--concurrency` greater than 1.

### Failure handling

CloudFormation's rollback is the only automatic recovery. Everything else is the runbook (`docs/runbook.md`).

| What happens | What the pipeline does | What a person does |
| --- | --- | --- |
| Synth, test, or asset build fails | The build job fails. Nothing in AWS changes. | Fix through a PR. |
| One stack fails and rolls back (`UPDATE_ROLLBACK_COMPLETE`) | The run is red, the log shows the failing resource, and stacks after it are not attempted. | Merge a fix or a revert. The next deploy brings all stacks in line. |
| Earlier stack updated, later stack rolled back | The same red run. The environment is on two commits. | Don't fix by hand. Merge a fix or a revert. |
| First create of a new stack fails (`ROLLBACK_COMPLETE`) | The run is red. | **[verify]** whether the next deploy recovers on its own; otherwise delete the stack by hand. |
| Rollback itself fails (`UPDATE_ROLLBACK_FAILED`) | The run is red, and later deploys of that stack fail. | The named owner runs `continue-update-rollback`. This is a documented manual exception. |
| "Export … cannot be deleted / is in use" | The run is red. | Revert, then follow the two-PR sequence (CUJ 4). |
| Credentials expire during a long deploy | The run is red, but CloudFormation may still finish. | Check the stack status in AWS before acting. |

### Bootstrap and trust layer (manual, once per account and region)

The README records the exact commands, in order:

1.  `npx cdk bootstrap aws://<account>/<region>`, with the default qualifier and the default (admin) execution policy. The admin policy is a recorded decision for the personal account.
2.  `aws cloudformation deploy --template-file bootstrap/github-oidc.yaml --stack-name <app>-github-oidc --capabilities CAPABILITY_NAMED_IAM --parameter-overrides …`, with values read from `config/deployment.json`.
3.  In GitHub, set:
    *   the default branch to `trunk`
    *   the repository variables `AWS_ACCOUNT_ID` and `AWS_REGION`, matching `config/deployment.json`
    *   branch protection on `trunk`: PR required, the `lint`, `build` and `diff` checks required, branches up to date before merging, no force pushes, and administrators included

Re-run step 1 when a CDK upgrade needs a newer bootstrap version. Re-run step 2 when the trust layer changes. Both are the documented exception to "deploy only through the pipeline." Their owner is the repository owner.

## Alternatives Considered

Where the author picked between options without giving a separate reason, the reason recorded is the trade-off that was presented at the time of the choice.

### Overall approach

#### Alternative A: Keep deploying from a laptop

*   **Pros:**
    *   No pipeline to build or maintain.
    *   Fastest feedback for one person.
*   **Cons:**
    *   Needs standing admin credentials on a laptop.
    *   No record linking what's deployed to a commit, and no review before changes reach AWS.
    *   Doesn't work for a team.
*   **Reason for Rejection:** Rejected by author. It ties deploys to one machine and one person's credentials, which doesn't fit DevOps practice or a team of engineers.

#### Alternative B: CDK Pipelines (AWS CodePipeline)

*   **Pros:**
    *   The pipeline updates itself.
    *   No AWS credentials go to GitHub.
    *   Promotion across accounts and manual approvals are built in.
*   **Cons:**
    *   Ongoing cost and slower CodeBuild runs.
    *   Work is split between GitHub and the AWS console.
    *   PR diffs still need GitHub Actions or CodeBuild.
    *   It needs its own manual first deploy.
*   **Reason for Rejection:** Not chosen for this version. This was the reviewers' assessment, and the author has not decided against it. Reconsider when there are several accounts or a compliance need for AWS-side control.

#### Alternative C: cdk-pipelines-github (`GitHubWorkflow` from cdklabs)

*   **Pros:**
    *   Generates GitHub Actions workflows from CDK Stages, with OIDC and multi-environment support.
*   **Cons:**
    *   The generated YAML is committed and awkward to customize.
    *   No built-in PR diff.
    *   Its maintenance status is unverified.
*   **Reason for Rejection:** Not chosen for this version. This was the reviewers' assessment, and the author has not decided against it. Reconsider when multi-environment promotion is added.

#### Alternative D: AWS SAM or plain CloudFormation for the app

*   **Pros:**
    *   Simpler for a small serverless app.
*   **Cons:**
    *   Gives up CDK, which is the tool chosen for the team pattern.
    *   The pipeline would look the same either way.
*   **Reason for Rejection:** Not recommended by reviewers. Out of scope, because the project is CDK-based.

#### Alternative E: Give the GitHub role deploy permissions directly (`CliCredentialsStackSynthesizer`)

*   **Pros:**
    *   One role, with no chaining into bootstrap roles.
*   **Cons:**
    *   The GitHub role becomes the admin role.
    *   Switching back later changes every stack's synthesized output.
*   **Reason for Rejection:** Not recommended by reviewers. The role-chain model keeps the GitHub roles limited to `sts:AssumeRole`.

### Scope

#### Alternative F: Allow only one application stack

*   **Pros:**
    *   CloudFormation's per-stack rollback would cover every failure.
    *   No cross-stack export problems.
*   **Cons:**
    *   Real CDK projects often have several stacks that share values.
    *   A pattern that forbids that wouldn't be adopted.
*   **Reason for Rejection:** Rejected by author. It was proposed in the first review. Real CDK projects commonly have several stacks that export and import values, so the pipeline has to handle that from the start.

#### Alternative G: Include application-level rollback, multi-stack recovery, alerting and monitoring now

*   **Pros:**
    *   Covers deploys that succeed but break something.
    *   Covers environments left on two commits.
*   **Cons:**
    *   Several times the scope, before the basic pipeline exists.
*   **Reason for Rejection:** Rejected by author. These are deferred until the basic deploy pipeline exists.

### Decisions made while drafting

#### Alternative H: Trust a GitHub Environment instead of the branch

*   **Pros:**
    *   Deploy history in GitHub.
    *   Approvals can be added later without changing AWS.
*   **Cons:**
    *   The branch restriction lives only in GitHub's Environment settings. If that rule is missing, any branch can deploy.
    *   Environment branch rules may not be available on every plan for private repos.
*   **Reason for Rejection:** Rejected by author in favour of trusting `refs/heads/trunk`, the simplest setup. Accepted consequence: adding an Environment later changes the OIDC `sub` claim and requires rewriting the trust policy.

#### Alternative I: Customize the OIDC `sub` claim to include both the Environment and the branch

*   **Pros:**
    *   AWS checks both the branch and the Environment.
*   **Cons:**
    *   An extra GitHub API setting that isn't stored in the repo or in AWS.
    *   It changes the claim format for the PR role too.
    *   Few people know the setting exists.
*   **Reason for Rejection:** Rejected by author in favour of the branch ref.

#### Alternative J: Give the PR role a small custom read policy

*   **Pros:**
    *   PR runs can read only stack definitions and exports, not data.
    *   The same policy would be ready for a work account.
*   **Cons:**
    *   A policy file to maintain.
    *   The CLI may try the lookup role first.
    *   A future CLI version could need a new permission.
*   **Reason for Rejection:** Rejected by author in favour of CDK's standard lookup role. Accepted consequence: PR runs have broad read access to the personal account. Revisit before the work rollout.

#### Alternative K: No AWS access on PRs, diffing against the last deployed templates

*   **Pros:**
    *   PR code never runs with AWS credentials.
*   **Cons:**
    *   The diff can't see drift or a partial rollback.
    *   It depends on a saved artifact.
*   **Reason for Rejection:** Rejected by author in favour of a live diff through the lookup role.

#### Alternative L: Weak cross-stack references (`Fn::GetStackOutput`)

*   **Pros:**
    *   No lock between stacks, so removals take one PR.
*   **Cons:**
    *   The release that added it and its maturity are unverified.
    *   Nothing stops a consumer from pointing at a deleted resource.
*   **Reason for Rejection:** Rejected by author in favour of CloudFormation exports.

#### Alternative M: SSM parameters for sharing values

*   **Pros:**
    *   No lock between stacks.
    *   Works across apps and repos.
*   **Cons:**
    *   Deploy order must be set by hand.
    *   Parameter names become an interface to maintain.
    *   Deleting a producer's resource isn't blocked.
*   **Reason for Rejection:** Rejected by author in favour of CloudFormation exports.

#### Alternative N: Live export check against the account

*   **Pros:**
    *   Fails only when the deploy would actually fail.
    *   Sees imports from outside the app.
*   **Cons:**
    *   A script to maintain that depends on how CDK names exports.
    *   Needs AWS access.
*   **Reason for Rejection:** Rejected by author in favour of the offline committed-list test. Accepted consequence: the test is a reminder that can be satisfied by editing the list.

#### Alternative O: Trust layer as a separate CDK app

*   **Pros:**
    *   One language, and shared config.
    *   CDK assertion tests can check it.
*   **Cons:**
    *   It depends on the CDK bootstrap.
    *   It could be pulled into the main app by mistake.
*   **Reason for Rejection:** Rejected by author in favour of a plain CloudFormation template.

#### Alternative P: One deploy job that synthesizes and deploys

*   **Pros:**
    *   One job, the simplest option.
*   **Cons:**
    *   App code and npm install scripts run while deploy credentials exist.
    *   Each environment would synthesize again.
*   **Reason for Rejection:** Rejected by author in favour of a synth job without credentials, followed by a deploy job.

#### Alternative Q: Custom bootstrap qualifier per app

*   **Pros:**
    *   Each app's pipeline can reach only its own bootstrap roles.
*   **Cons:**
    *   One more value to keep in sync in three places.
    *   An extra bootstrap stack per app.
*   **Reason for Rejection:** Rejected by author in favour of the default `hnb659fds`. Accepted consequence: see Non-Functional Requirements.

#### Alternative R: Show the PR diff in the job summary

*   **Pros:**
    *   No extra permissions.
*   **Cons:**
    *   Reviewers have to click away from the PR to see it.
*   **Reason for Rejection:** Rejected by author in favour of a PR comment.

--------------------------------------------------------------------------------

## Non-Functional Requirements

### Security

*   **Branch protection on `trunk` is the security boundary.** The deploy role trusts any workflow that runs on `trunk`. Anyone who can push to `trunk` without a PR, or change branch protection, can deploy anything. The README setup step sets protection with administrators included.
*   **Merging is admin access to the account.** CloudFormation runs as the bootstrap execution role, which has `AdministratorAccess` by default. This is accepted for the personal account. A scoped policy is kept in the repo from day one, as `bootstrap/execution-policy.json`, but the personal bootstrap doesn't use it. It is therefore **untested against real deploys** until the work rollout. Before that rollout, create it as a managed policy, bootstrap with `--cloudformation-execution-policies` set to its ARN, add a permissions boundary, and run the acceptance checks again.
*   **PR runs can read the whole account.** The lookup role has broad read access, including data in S3 and DynamoDB. Any PR branch from someone with push access can use it. This is accepted for the personal account and must be revisited for work (see Alternative J).
*   **Shared bootstrap with the default qualifier.** Every CDK app bootstrapped with `hnb659fds` in the same account and region uses the same deploy role. This app's `<app>-github-deploy` role can therefore deploy any other CDK app's stacks in that account, and other apps' pipelines can deploy this one. This is acceptable on a personal account with one app. For work, choose one AWS account per app, or move to custom qualifiers (Alternative Q), before a second app shares the account.
*   **No job holds both AWS credentials and write access to GitHub.**
    *   The diff and comment jobs are separate.
    *   Credentialed jobs install with `--ignore-scripts` and run only the pinned CDK CLI against a pre-built `cdk.out`.
*   **Supply chain:**
    *   Every third-party action is pinned by its full commit SHA.
    *   npm uses a committed lockfile and `npm ci`.
    *   The CDK CLI (`aws-cdk`) and `aws-cdk-lib` are pinned to exact versions.
*   **No secrets.** The account ID, region and role names are in `config/deployment.json`. AWS does not treat account IDs as secret. If the repository is public, the account ID is published. The author should confirm that this is acceptable.

### Rollout and rollback

*   **First rollout:** the manual steps in "Bootstrap and trust layer," followed by a first merge to `trunk`.
*   **Undoing a change:** a revert commit through the normal PR flow. Re-running an old deploy run doesn't work, because the stale-run guard skips it.
*   **Removing the pipeline:** delete the workflow files and the `<app>-github-oidc` stack. App stacks and the bootstrap stay.

### Performance

*   Not a concern for this version. Deploys must finish within the 1-hour session limit **[verify]**. Serverless stacks without CloudFront distributions or long custom resources are expected to take minutes.

--------------------------------------------------------------------------------

### Additional Resources

*   `../brief.md`: brainstorm brief and first-round reviewer findings.
*   AWS CDK Developer Guide:
    *   CLI stack selection (`--all` and `'**'` with Stages)
    *   `cdk deploy` reference
    *   stack dependencies
*   `aws-cdk-lib` core documentation: cross-stack references, `exportValue()`, and the two-deployment process for removing them.

### Future Improvements

*   **GitHub Environment with approvals.** Add a `production` Environment with required reviewers. This requires rewriting the deploy role's trust policy to the `environment:` claim (Alternative H).
*   **Use the scoped execution policy and add a permissions boundary.** Bootstrap with `bootstrap/execution-policy.json` instead of the admin default before the work rollout, and run the acceptance checks again against it.
*   **Custom qualifier or one account per app.** Needed before a second CDK app shares the account.
*   **Live export check.** Replace or add to the offline test (Alternative N).
*   **Multiple environments.** Add a deploy job per environment that reuses the same `cdk.out` artifact, using a separate Stage per environment.
*   **Dependabot for actions and npm.** Keep SHA-pinned actions and the CDK version current.
*   **Alerting and monitoring** beyond the GitHub failure email.
*   **Automated recovery** from partial multi-stack failure and from `UPDATE_ROLLBACK_FAILED`.

--------------------------------------------------------------------------------

## Detailed Implementation Plan

The work is done test first: each step writes failing tests, then the code that makes them pass. Tests are listed before the files they cover.

**Versions.** Pin each of these to an exact version at the time of implementation:

*   Node: the current Active LTS, in `.nvmrc`
*   the `aws-cdk` CLI
*   `aws-cdk-lib`
*   `constructs`
*   `esbuild`
*   `jest`
*   `ts-jest`
*   `typescript`
*   `yaml`
*   every GitHub Action

The Lambda runtime matches the Node major version.

### Implementation order

1.  Project skeleton and tooling (files 1–8)
2.  Config loader: test, then code (files 9–10)
3.  CDK app: tests, then stacks and stage (files 11–19)
4.  Export check: test and committed list (files 20–21)
5.  Trust layer: test, then template (files 22–23)
6.  Workflows: test, then workflow files and scripts (files 24–30)
7.  Runbook and README (files 31–32)
8.  Manual setup and acceptance checks (Verification Plan)

### Target Files to Create/Modify

#### 1. `package.json` (Create)

*   **Type / Scope:** npm package manifest.
*   **Proposed Changes:**
    *   Dependencies: `aws-cdk-lib` and `constructs`, at exact versions.
    *   devDependencies:
        *   `aws-cdk` (the CLI)
        *   `typescript`, `ts-node`, `@types/node`
        *   `jest`, `ts-jest`, `@types/jest`
        *   `esbuild`, so `NodejsFunction` bundles without Docker
        *   `yaml`, to parse the trust-layer and workflow files in tests
    *   Scripts:
        *   `build` runs `tsc --noEmit`
        *   `test` runs `jest`
        *   `synth` runs `cdk synth --no-lookups` **[verify flag]**
    *   No `postinstall` or other install scripts.

#### 2. `package-lock.json` (Create)

*   **Type / Scope:** lockfile.
*   **Proposed Changes:** Generated by `npm install` and committed. CI uses `npm ci`.

#### 3. `tsconfig.json` (Create)

*   **Type / Scope:** TypeScript config.
*   **Proposed Changes:**
    *   Strict mode on.
    *   Includes `bin`, `lib`, `lambda` and `test`.
    *   Excludes `cdk.out` and `node_modules`.

#### 4. `jest.config.js` (Create)

*   **Type / Scope:** test config.
*   **Proposed Changes:**
    *   Uses the `ts-jest` preset.
    *   Test files are `test/**/*.test.ts`.

#### 5. `.nvmrc` (Create)

*   **Type / Scope:** Node version pin.
*   **Proposed Changes:** One line with the Node major version. Workflows read it through `actions/setup-node` with `node-version-file`.

#### 6. `.gitignore` (Create)

*   **Type / Scope:** VCS config.
*   **Proposed Changes:** Ignores `node_modules/`, `cdk.out/`, `*.js` produced outside `jest.config.js`, and `.cdk.staging/`.

#### 7. `cdk.json` (Create)

*   **Type / Scope:** CDK CLI config.
*   **Proposed Changes:**
    *   `"app": "npx ts-node --prefer-ts-exts bin/app.ts"`.
    *   The feature-flag `context` block generated by `cdk init` for the pinned version.
    *   No `bootstrapQualifier`, so the default `hnb659fds` applies.

#### 8. `cdk.context.json` (Create)

*   **Type / Scope:** CDK lookup cache.
*   **Proposed Changes:** Committed, starting as `{}`. The app makes no lookups in this version. The file exists so that adding a lookup later is a visible, reviewed change.

#### 9. `test/config.test.ts` (Create, written before file 10)

*   **Type / Scope:** unit test.
*   **Proposed Changes:**
    *   Loading the real `config/deployment.json` returns all seven fields with the right types.
    *   A config missing any field throws an error that names the field.
    *   `appName` must be lowercase letters, digits and hyphens. It is limited to 20 characters so that role names stay within IAM limits.
    *   `account` must be 12 digits.
    *   `defaultBranch` must not be empty.

#### 10. `lib/config.ts` and `config/deployment.json` (Create)

*   **Type / Scope:** config loader and the config file.
*   **Proposed Changes:**
    *   `config/deployment.json` holds `appName`, `stageName`, `account`, `region`, `githubOwner`, `githubRepo` and `defaultBranch` (`trunk`). The author fills in personal values.
    *   `lib/config.ts` exports `loadConfig(path?: string): DeploymentConfig`. It reads and checks the JSON, throws on any invalid field, and returns a typed object.

#### 11. `test/app-stage.test.ts` (Create, written before files 14–16)

*   **Type / Scope:** unit test with `aws-cdk-lib/assertions`.
*   **Proposed Changes:**
    *   The stage contains exactly two stacks, with the names `<appName>-<stageName>-shared` and `<appName>-<stageName>-service`.
    *   Both stacks have `env.account` and `env.region` from config.
    *   The service stack lists the shared stack as a dependency.
    *   Both stacks carry the tags `app`, `stage` and `repo`, and no tag holds a commit SHA.

#### 12. `test/shared-stack.test.ts` (Create, written before file 15)

*   **Type / Scope:** unit test.
*   **Proposed Changes:**
    *   The stack contains one `AWS::SNS::Topic`.
    *   When it is used by the service stack, its template has an `Outputs` entry with an `Export`.

#### 13. `test/service-stack.test.ts` (Create, written before file 16)

*   **Type / Scope:** unit test.
*   **Proposed Changes:**
    *   The stack contains one `AWS::Lambda::Function`, whose runtime matches the Node major version.
    *   The function has an environment variable `TOPIC_ARN` whose value is an `Fn::ImportValue`.
    *   It has no bundling that uses Docker: assert that the asset is built locally, for example by checking that synth succeeds with Docker unavailable in CI.

#### 14. `bin/app.ts` (Create)

*   **Type / Scope:** CDK entry point.
*   **Proposed Changes:**
    *   Calls `loadConfig()` and creates a `cdk.App`.
    *   Creates one `AppStage` with id `config.stageName` and `env` set from config.
    *   Adds the tags `app`, `stage` and `repo` at the app level.

#### 15. `lib/shared-stack.ts` (Create)

*   **Type / Scope:** CDK stack.
*   **Proposed Changes:**
    *   `class SharedStack extends Stack` with a public `topic: sns.ITopic`.
    *   It creates one SNS topic and nothing else.

#### 16. `lib/service-stack.ts` (Create)

*   **Type / Scope:** CDK stack.
*   **Proposed Changes:**
    *   `class ServiceStack extends Stack`, with props `{ topic: sns.ITopic }`.
    *   It creates one `NodejsFunction` from `lambda/handler.ts`, with the environment variable `TOPIC_ARN: props.topic.topicArn`.
    *   Using the topic across stacks creates the export and import.

#### 17. `lib/app-stage.ts` (Create)

*   **Type / Scope:** CDK Stage.
*   **Proposed Changes:**
    *   `class AppStage extends Stage`, with props `{ config: DeploymentConfig }`.
    *   It creates `SharedStack` and `ServiceStack`, each with an explicit `stackName`, and passes `shared.topic` into `ServiceStack`.

#### 18. `lambda/handler.ts` (Create)

*   **Type / Scope:** placeholder Lambda function.
*   **Proposed Changes:**
    *   Returns `{ statusCode: 200 }` and logs `process.env.TOPIC_ARN`.
    *   It has no application logic; it exists to prove the cross-stack reference and bundling.

#### 19. `test/__snapshots__/` (Create, generated)

*   **Type / Scope:** Jest snapshots of both synthesized templates.
*   **Proposed Changes:**
    *   Asset hashes are replaced with a fixed string before snapshotting, so code changes don't break the snapshot.
    *   A snapshot diff shows logical ID changes, which would replace resources, during review.

#### 20. `test/exports.test.ts` (Create, written before file 21)

*   **Type / Scope:** unit test, the export check.
*   **Proposed Changes:**
    *   Synthesizes the app and collects every `Outputs.*.Export.Name` from every stack in the stage.
    *   Loads `test/exports.json`.
    *   **Fails if any listed export is missing from the templates.** The failure message:
        *   names each missing export
        *   says that if any stack still imports it, the deploy will fail
        *   explains the two-PR sequence (keep it with `this.exportValue(...)`, deploy, then remove it)
        *   links to `docs/runbook.md#removing-a-shared-value`
    *   **Fails if a new export isn't in the list**, with a message to add it. This keeps the list complete.
    *   Is a plain synth test that needs no AWS access.

#### 21. `test/exports.json` (Create)

*   **Type / Scope:** committed list of export names.
*   **Proposed Changes:** A sorted JSON array of the export names the app produces today, created from the first passing synth.

#### 22. `test/trust-layer.test.ts` (Create, written before file 23)

*   **Type / Scope:** unit test that parses `bootstrap/github-oidc.yaml` with the `yaml` package.
*   **Proposed Changes:**
    *   **Parameters.** The template has the parameters `AppName`, `GitHubOwner`, `GitHubRepo`, `DefaultBranch` and `CreateOidcProvider`.
    *   **PR role trust.** The role is named `${AppName}-github-pr`. Its trust policy has:
        *   exactly one statement
        *   action `sts:AssumeRoleWithWebIdentity`
        *   a `StringEquals` condition on `:aud` = `sts.amazonaws.com`
        *   a `StringEquals` condition on `:sub` = `repo:${GitHubOwner}/${GitHubRepo}:pull_request`
    *   **Deploy role trust.** The role is named `${AppName}-github-deploy`. Its trust policy is the same, except that `:sub` = `repo:${GitHubOwner}/${GitHubRepo}:ref:refs/heads/${DefaultBranch}`.
    *   **No `StringLike` anywhere**, and no `*` in any `sub` value.
    *   **PR role permissions.** Its only permission is `sts:AssumeRole` on `arn:aws:iam::${AWS::AccountId}:role/cdk-hnb659fds-lookup-role-${AWS::AccountId}-${AWS::Region}`.
    *   **Deploy role permissions.** Its only permission is `sts:AssumeRole` on the `lookup`, `deploy` and `file-publishing` bootstrap roles. It does not include `image-publishing`, because the app uses no Docker assets.
    *   **Session length.** Both roles have `MaxSessionDuration: 3600`.
    *   **Qualifier consistency.** The qualifier in the template's role ARNs equals the qualifier the CDK app uses: `cdk.json` has no `bootstrapQualifier`, so it is `hnb659fds`.
    *   **Execution policy shape.** `bootstrap/execution-policy.json` is a valid IAM policy document. No statement has both `Action: "*"` and `Resource: "*"`. Every action prefix it lists is from a fixed allow-list of the services the app uses today: CloudFormation, SNS, Lambda, IAM (roles for Lambda only, under the app's name prefix), CloudWatch Logs, S3 and SSM read for bootstrap assets and the version parameter. A new service must be added to both the policy and the allow-list. These checks prove only the policy's shape, not that it is enough to deploy.

#### 23. `bootstrap/github-oidc.yaml` (Create)

*   **Type / Scope:** CloudFormation template for the trust layer, applied by hand.
*   **Proposed Changes:**
    *   It uses only the long-form intrinsic functions (`Fn::Sub:`, `Fn::If:`), not the `!Sub` shorthand, so a plain YAML parser can read it in tests.
    *   Contents:
        *   the parameters listed in file 22
        *   a condition `CreateProvider`
        *   an `AWS::IAM::OIDCProvider` for `https://token.actions.githubusercontent.com`, with client ID `sts.amazonaws.com`, created only when `CreateProvider` is true
        *   when the provider isn't created, its ARN is built with `Fn::Sub` from the account ID
        *   the two roles exactly as tested
        *   outputs with both role ARNs

#### 23a. `bootstrap/execution-policy.json` (Create)

*   **Type / Scope:** IAM policy document, kept for the work rollout.
*   **Proposed Changes:**
    *   A scoped policy covering only the services in the execution policy allow-list (file 22).
    *   IAM actions are limited to roles and policies whose names start with the app name, so a deploy can't change other roles.
    *   The personal bootstrap doesn't use it.
    *   A comment in the README states that it is untested against real deploys until the work rollout.

#### 24. `test/workflows.test.ts` (Create, written before files 25–29)

*   **Type / Scope:** unit test that parses the workflow YAML files.
*   **Proposed Changes:**
    *   **Top-level permissions.** Every workflow sets `permissions: {}` at the top level.
    *   **Job permissions.** No job has both `id-token: write` and `pull-requests: write`. Only the `diff` and `deploy` jobs have `id-token: write`.
    *   **Pinned actions.** Every `uses:` on a third-party action ends in a 40-character commit SHA. Local reusable workflows (`./.github/workflows/build.yml`) are exempt.
    *   **Deploy trigger and concurrency.**
        *   `deploy.yml` triggers only on `push` to `branches: [<config.defaultBranch>]`.
        *   It has `concurrency.cancel-in-progress: false`.
        *   Its `concurrency.group` is built from `vars.AWS_ACCOUNT_ID` and `vars.AWS_REGION`, not `github.repository`.
    *   **PR trigger.** `pr.yml` triggers on `pull_request` to the same branch.
    *   **Forbidden flags.** No workflow text contains `--hotswap`, `--no-rollback`, `--all` or `pull_request_target`.
    *   **Install scripts off.** Every job with `id-token: write` installs with `npm ci --ignore-scripts`.
    *   **Fork guard.** The `diff` and `comment` jobs have an `if:` that skips fork PRs.
    *   **Stale-run guard.** The `deploy` job runs the variable check and `scripts/check-stale-run.sh` before any `cdk` command.

#### 25. `.github/workflows/build.yml` (Create)

*   **Type / Scope:** reusable workflow (`workflow_call`).
*   **Proposed Changes:**
    *   One job with `contents: read`.
    *   Steps:
        1.  checkout
        2.  `setup-node` with `node-version-file: .nvmrc` and the npm cache
        3.  `npm ci`
        4.  `npm run build`
        5.  `npm test`
        6.  `npx cdk synth --no-lookups`
        7.  upload `cdk.out` as an artifact named `cdk-out`, with a short retention period
    *   No AWS credentials.

#### 26. `.github/workflows/pr.yml` (Create)

*   **Type / Scope:** PR workflow.
*   **Proposed Changes:**
    *   The jobs `lint`, `build`, `diff` and `comment`, exactly as described in the Technical Plan.
    *   The role ARN is read from `config/deployment.json` with `jq`.
    *   The diff command is `npx cdk diff --app cdk.out '**' --no-change-set` **[verify flag]**. Its output goes to `diff.txt`, which is uploaded as an artifact.
    *   The `comment` job runs `scripts/post-diff-comment.sh`.

#### 27. `.github/workflows/deploy.yml` (Create)

*   **Type / Scope:** deploy workflow.
*   **Proposed Changes:**
    *   The jobs `build` and `deploy`, the concurrency group `cdk-deploy-${{ vars.AWS_ACCOUNT_ID }}-${{ vars.AWS_REGION }}` with `cancel-in-progress: false`, and the steps exactly as described in the Technical Plan.
    *   `role-session-name` is `gh-${{ github.run_id }}-<first 7 characters of github.sha>`.

#### 28. `scripts/post-diff-comment.sh` (Create)

*   **Type / Scope:** shell script run by the `comment` job.
*   **Proposed Changes:**
    *   Reads `diff.txt`.
    *   Wraps it in a fenced code block under a hidden marker `<!-- cdk-diff -->`.
    *   Cuts the text to stay under the PR comment limit and adds a link to the run.
    *   Uses `gh api` to find an existing comment containing the marker and edit it, or to create one.
    *   Uses `set -euo pipefail`.

#### 29. `scripts/check-stale-run.sh` (Create)

*   **Type / Scope:** shell script run by the `deploy` job.
*   **Proposed Changes:**
    *   Gets the current head SHA of the default branch with `gh api repos/{owner}/{repo}/branches/<branch>`.
    *   If it differs from `GITHUB_SHA`:
        *   prints "Skipping deploy: <sha> is no longer the head of <branch> (now <head>). Undo changes with a revert commit."
        *   sets a step output `stale=true`
        *   exits 0
    *   Later steps are skipped when `stale` is true.

#### 30. `.github/actionlint.yaml` (Create, optional)

*   **Type / Scope:** actionlint config.
*   **Proposed Changes:** Only needed if actionlint has to be told about the self-hosted runner labels or config variables the workflows use. Otherwise it is left out.

#### 31. `docs/runbook.md` (Create)

*   **Type / Scope:** operational doc.
*   **Proposed Changes:**
    *   One section for each row of the failure table in the Technical Plan, each with:
        *   how to recognize it from the run log or the CloudFormation console
        *   who acts
        *   the exact commands
    *   A section `#removing-a-shared-value` describing the two-PR sequence.
    *   A section on when main (`trunk`) is red: revert first unless the fix is a one-line change.

#### 32. `README.md` (Create)

*   **Type / Scope:** project doc.
*   **Proposed Changes:**
    *   What the pattern does, with the component diagram.
    *   The manual setup steps, with exact commands, in order:
        1.  Edit `config/deployment.json`, and set the matching repository variables `AWS_ACCOUNT_ID` and `AWS_REGION`.
        2.  Run `cdk bootstrap`.
        3.  Apply `bootstrap/github-oidc.yaml`.
        4.  Set GitHub branch protection.
    *   When to re-run steps 2 and 3, who owns them, and the statement that CI never touches them.
    *   A note that `bootstrap/execution-policy.json` exists for the work rollout, isn't used by the personal bootstrap, and hasn't been tested against real deploys.
    *   The rule that nobody deploys app stacks from a laptop.
    *   A link to the runbook.

### Verification Plan

*   **Compilation/Build:** `npm run build` (`tsc --noEmit`) and `npx cdk synth --no-lookups`.
*   **Unit tests:** `npm test` runs:
    *   config
    *   stage and stacks
    *   snapshots
    *   the export check
    *   the trust layer
    *   the workflow structure
*   **Static analysis and linting:** actionlint on `.github/workflows/`, and `tsc` in strict mode.
*   **Test coverage requirement:** every goal that can be checked without AWS has a unit test:
    *   goal 2 (trust side)
    *   goal 5 (concurrency config)
    *   goal 6 (two stacks with an import)
    *   goal 7 (export check)
    *   goal 9 (trust layer as code)
    *   goal 11 (session name)
*   **Manual acceptance checks** (once, against the personal account, after setup):
    1.  **No stored keys (goal 1).** Repository and organization secrets contain no AWS keys.
    2.  **PRs can't deploy (goal 2).**
        *   In a test PR, add a step to the `diff` job that runs `cdk deploy`.
        *   It fails with an access-denied error when assuming the deploy role.
        *   Close the PR without merging.
    3.  **Diff appears (goal 3).** A PR that changes the Lambda function shows a single diff comment. A second push edits the same comment.
    4.  **Merge deploys every stack, in order (goal 4).** Merge the PR. The log shows the shared stack deploying before the service stack, and both are `UPDATE_COMPLETE` or `CREATE_COMPLETE`.
    5.  **One deploy at a time (goal 5).** Merge two PRs within a few seconds. The second run waits and then deploys. Neither is cancelled while running.
    6.  **Partial failure (goals 6 and 8).**
        *   Merge a change that breaks only the service stack, for example an invalid Lambda memory size.
        *   The shared stack updates, the service stack rolls back, the run is red, and the failure email arrives.
        *   Merge a revert. Both stacks reach one commit.
    7.  **Removed export caught (goal 7).** Remove the topic from the shared stack. `npm test` fails with the two-PR message before any push.
    8.  **Failed first create (goal 8).**
        *   Add a third stack that fails on create, and merge it. Record whether the next deploy recovers without manual deletion. This answers the open **[verify]** item.
        *   Remove the stack afterwards.
    9.  **Stale run skipped.** Re-run an older deploy run after a newer one has finished. It skips with the stale message.
    10. **Traceability (goal 11).** CloudTrail shows `AssumeRole` events with session name `gh-<run_id>-<sha>`.
    11. **Reproducible from zero (goal 10).**
        *   In a second account or region, follow the README with only `config/deployment.json` changed. The first merge deploys.
        *   This can be deferred to the work rollout if no second account is available. Record it as not yet done.

--------------------------------------------------------------------------------

*Drafted with EGM*
