# GitHub Actions Deployment for a Multi-Stack CDK App

*   **Author:** Ian Cullinane
*   **Status:** Implemented (review findings resolved 2026-12-13; implemented 2026-12-13, not yet deployed)
*   **Date:** 2026-12-13

--------------------------------------------------------------------------------

## Overview

This design replaces running `cdk deploy` from a laptop with deployments run by GitHub Actions. Routine changes to the AWS account then go only through the repository. The few manual steps that remain are listed under "Manual setup and exceptions".

*   **On a pull request:** GitHub Actions shows what would change in AWS.
*   **On a merge to `trunk`:** GitHub Actions deploys every stack in the CDK app.
*   **Authentication:** GitHub signs in to AWS through OIDC. No AWS access keys are stored in GitHub.
*   **Failed deploys:** CloudFormation's built-in rollback undoes the stack that failed, and the workflow run is marked failed in GitHub.

The first version covers:

*   one CDK app written in TypeScript, in one GitHub repository
*   one AWS account and one region
*   serverless resources
*   several stacks in the app that share values with each other

It is built first on a personal AWS account. It is meant to become the pattern a team of engineers at work copies for their own CDK projects. The design is judged by that later use: moving the pattern to a new account should mean changing configuration values, not code.

## The Problem

Today, deploys run with `cdk deploy` from a laptop. That ties every deployment to one person and one machine:

*   **Credentials.** The laptop needs standing write access to the AWS account.
*   **No record.** Nothing ties what is running in AWS to a commit. A deploy can include uncommitted files, a different Node or CDK version, or the wrong AWS profile.
*   **No review.** A change can reach AWS before anyone sees what it will do. On the personal repository the reviewer is the author, so here "review" means the `cdk diff` is visible on the PR before merge. Requiring an approving review is a GitHub setting turned on for the work rollout.
*   **Several engineers.** With a team, several people would hold admin credentials, nobody would know which commit is deployed, and two people could update the same stack at once.

There has been no incident. The motivation is to have the pattern in place before a team depends on it. The project is greenfield, so nothing has to be migrated. Several early choices are still hard to undo later: role trust rules, stack names, how stacks share values, and bootstrap settings.

A workflow that only runs `cdk deploy` on merge leaves three gaps:

*   **The PR job holds AWS credentials and runs the PR's own code.** If it shares a role with the deploy job, an unmerged branch can deploy.
*   **Several stacks bring two problems:**
    *   CloudFormation will not remove an export that another stack still imports, so some changes need two deploys in a set order.
    *   A failure partway through leaves some stacks updated and others rolled back.
*   **A quick second merge or a re-run can start a second deploy** of the same stacks while the first is still running.

This design handles those gaps with:

*   two roles, one per workflow
*   one deploy at a time
*   a guard against re-running old deploys
*   a runbook

It does not automate recovery.

## Goals

Each goal is a pass/fail check, verified by a unit test or a one-time manual acceptance check (see "Verification Plan" under "Detailed Implementation Plan").

1.  **No stored AWS keys.** GitHub has no AWS access keys in repository or organization secrets. Workflows get short-lived credentials only through OIDC.
2.  **Pull requests can't deploy.** The role used by PR runs can't create, update or delete CloudFormation stacks. AWS enforces this through the role's trust policy and permissions.
3.  **PRs show their changes.** Each PR from a branch in this repository gets one comment holding the `cdk diff` for every stack. The comment is updated in place on each push and names the commit it describes. PRs from forks get no diff, because forks receive no OIDC token.
4.  **Merges deploy every stack, in order.** A push to `trunk` deploys every stack in the app, with stacks that export a value deployed before the stacks that import it.
5.  **Deploys never overlap, and the latest commit on `trunk` is the one deployed.** If several merges land close together, older runs skip their deploy. That loses nothing, because each deploy includes everything on `trunk`.
6.  **Several stacks with shared values work in the first version.** The app has at least two stacks where one uses a value from the other, and the pipeline deploys them.
7.  **Removing a shared value is visible before merge.**
    *   A PR that removes an export changes the committed template snapshot.
    *   It also shows the removed output in the PR's diff comment.
    *   The snapshot test and the runbook explain the two-PR sequence this needs.
    *   This makes the change visible. It doesn't block the merge.
8.  **Failures are visible and explained.** When a deploy fails:
    *   CloudFormation rolls back the failed stack.
    *   The run is marked failed, and GitHub notifies the person who merged (depending on their notification settings).
    *   The log names the failing resource and the reason.
    *   The runbook says what to do for each failure state.
9.  **The trust setup is code.**
    *   The OIDC provider and both roles are in a committed CloudFormation template.
    *   The commands to apply it and to bootstrap CDK are in the README.
    *   CI never applies them. This is a convention, not something AWS enforces (see "Security risks and accepted trade-offs").
10. **Reproducible from zero.** A person who follows the README can stand up the whole pattern in a fresh AWS account. They edit only `config/deployment.json` and the GitHub settings, not code.
11. **Every pipeline session can be traced to a run.**
    *   The session that assumes the deploy role is named `gh-<run_id>-<short_sha>`.
    *   The CDK CLI's later sessions on the bootstrap roles, and CloudFormation's actions, are linked to that session in CloudTrail through the `AssumeRole` events it made.

## Non-Goals

*   **Automated recovery from partial multi-stack failure.** If one stack fails after others updated, the environment stays mixed. The next successful deploy of a fixed commit brings every stack to the same commit.
*   **Automated handling of a stuck rollback** (`UPDATE_ROLLBACK_FAILED`). The runbook names the manual steps.
*   **Automating the two-deploy sequence for removing a shared value.** It stays a documented sequence of two PRs.
*   **Blocking the merge of an export removal.** Goal 7 makes it visible. It doesn't block it.
*   **Alerting and monitoring** beyond GitHub's failure notification.
*   **Application-level rollback**, such as Lambda alias traffic shifting or CodeDeploy canaries.
*   **More than one environment.** That means no dev, staging and prod promotion and no manual approval gates.
*   **Coordinating several engineers** beyond one deploy at a time. That includes required approvals, CODEOWNERS and merge queues (see Future Improvements).
*   **Deploying only the stacks a PR changed.** Every deploy selects every stack. CDK skips stacks with no changes.
*   **Running stacks in parallel** with `--concurrency`.
*   **Stateful resources** holding data in the first version.
*   **A least-privilege CloudFormation execution policy.** CDK's default admin execution role is accepted for the personal account. No scoped policy is written in this version.
*   **Re-bootstrapping from CI.**
*   **CDK Pipelines and the cdk-pipelines-github workflow generator.**

## Open Questions

*   **Public or private repository.** A public repository publishes the account ID, the PR diff comments, the deploy logs and the `cdk.out` artifacts (templates, IAM policies, bundles). A private repository needs a GitHub plan that offers branch protection **[verify plan]**. See "Security risks and accepted trade-offs".
*   **`appName` and `stageName` values.** `config/deployment.json` ships with placeholders. Both values become part of stack and role names, which are hard to change later, so pick them before the first deploy.
*   **Stateful stack boundary.** Where stateful resources go when the first one is added. Moving a resource between stacks later replaces it.
*   **Account layout for the work rollout.** With the default bootstrap qualifier, every CDK pipeline in one account can deploy every other app's stacks. Choose one account per app, or custom qualifiers, before a second app shares the account.

**Still to verify. Each item is marked [verify] where the design relies on it:**

*   the lookup role's managed policy (believed to be close to `ReadOnlyAccess`)
*   the 1-hour cap on chained role sessions
*   the one-OIDC-provider-per-issuer limit per account
*   whether the CDK CLI recovers a stack in `ROLLBACK_COMPLETE` on its own (the runbook assumes it doesn't)
*   the default of `cdk deploy --concurrency` (believed to be 1) and that the CLI stops at the first failed stack
*   that `cdk diff` and `cdk deploy` with `--app cdk.out` need nothing beyond the CDK CLI
*   which stream `cdk diff` writes to (the design captures both)

Confirmed against docs on 2026-12-13:

*   `cdk diff --method=template` compares templates using only the lookup role.
*   `--lookups=false` makes synth fail instead of performing a lookup.
*   Job-level `concurrency` can use `github`, `needs` and `vars`.
*   The OIDC `sub` formats are `repo:<owner>/<repo>:pull_request` and `repo:<owner>/<repo>:ref:refs/heads/<branch>`.

## Critical User Journeys (CUJs)

### CUJ 1: Change infrastructure through a pull request

*   **Given:** The pipeline is set up. The engineer has no AWS write credentials for routine changes.
*   **When:** The engineer pushes a branch that changes a stack and opens a PR.
*   **Then:**
    *   The PR workflow lints, tests and synthesizes the app without AWS credentials.
    *   It diffs every stack against the account using the PR role.
    *   One PR comment shows the diff for the head commit.
    *   No AWS resource changes.

### CUJ 2: Merge and deploy

*   **Given:** A PR with passing checks.
*   **When:** The engineer merges it into `trunk`.
*   **Then:**
    *   The deploy workflow builds `cdk.out` without credentials.
    *   It deploys that artifact with the deploy role, one stack at a time in dependency order.
    *   The run is green.

### CUJ 3: A deploy fails

*   **Given:** A merged change that CloudFormation rejects in the second stack.
*   **When:** The deploy workflow runs.
*   **Then:**
    *   CloudFormation rolls back the failing stack. The stack that already updated stays updated.
    *   The run is marked failed, and the log names the failing resource and reason.
    *   The engineer merges a fix or a revert, and the next deploy brings both stacks to the same commit.

### CUJ 4: Remove a value another stack uses

*   **Given:** Stack A exports a value that stack B imports.
*   **When:** The engineer wants to delete the resource behind it.
*   **Then:** They make two PRs, following the runbook:
    1.  **PR 1** removes B's use of the value and keeps A's export with `this.exportValue(...)`. The snapshot changes for B only. It merges and deploys.
    2.  **PR 2** removes the resource and the `exportValue()` call. The snapshot changes for A. It merges and deploys.

    If they try this in one PR, the snapshot and the PR diff both show the export disappearing, and the deploy fails with "export … is in use". The runbook tells them to revert and split the change.

### CUJ 5: Stand up the pattern in a new account

*   **Given:** A fresh AWS account and a new GitHub repository created from this one.
*   **When:** A person follows the steps in "Manual setup and exceptions".
*   **Then:** The first merge to `trunk` deploys the app. No code changes are needed.

## Technical Plan (Architecture)

### Decisions

| Decision | Choice | Consequence |
| --- | --- | --- |
| Default branch | `trunk`, fixed by convention | It's written into the trust template and both workflow triggers. Changing it means editing those three files. |
| Deploy role trust | Branch ref: `repo:<owner>/<repo>:ref:refs/heads/trunk` | No GitHub Environment. Any workflow that runs on `trunk` with `id-token: write` can deploy, so branch protection on `trunk` is the security boundary. Adding `environment:` to the deploy job later changes the `sub` claim and breaks deploys until the trust policy is rewritten. |
| PR role access | Assume CDK's bootstrap lookup role | PR runs can read the whole account, data included **[verify policy]**. Accepted for the personal account. Revisit before the work rollout. |
| Sharing values between stacks | CloudFormation exports (CDK's default strong references) | Removing or changing an export in use takes two PRs (CUJ 4). |
| Export removal visibility | Template snapshot plus the PR diff comment | No separate list to maintain. Visible in review, but not blocking. |
| Trust layer format | Plain CloudFormation template, `bootstrap/github-oidc.yaml` | Applied by hand. The bootstrap role ARNs in it are written out using the default qualifier `hnb659fds`. |
| Deploy job shape | A synth job with no credentials, then a deploy job that deploys the `cdk.out` artifact | App code and npm install scripts never run in a job that holds deploy credentials. |
| Bootstrap qualifier | CDK default, `hnb659fds` | All CDK apps in one account share the bootstrap roles. See "Security risks and accepted trade-offs". |
| PR diff location | One PR comment, updated in place | The comment is posted by a separate job that has no AWS credentials. |
| Deploy concurrency | Job-level group `cdk-deploy-${{ github.repository }}`, never cancelling a deploy in progress | Deploys from this repository never overlap. Rekey per account when multiple environments are added. |

Choices made to implement the above:

*   **Test runner:** Jest, from `cdk init`.
*   **Posting the comment:** the `gh` CLI that comes installed on GitHub-hosted runners.
*   **Stack selection:** `'**'`, not `--all`. The stacks sit inside a CDK `Stage`, and `--all` only matches top-level stacks ([CDK docs](https://docs.aws.amazon.com/cdk/v2/guide/ref-cli-cmd-deploy.html)).
*   **Installs in credentialed jobs:** `npm ci --ignore-scripts`.
*   **Generic linting:** actionlint for workflows and cfn-lint for the template. Project-specific rules are unit tests.

### Components

```text
GitHub repository (trunk protected)
├── config/deployment.json        account, region, GitHub owner/repo, app and stage names
├── bin/app.ts                    entry point: buildApp(loadConfig())
├── lib/                          config loader, buildApp, AppStage, SharedStack, ServiceStack
├── lambda/handler.ts             placeholder Lambda function
├── test/                         Jest: config, app, snapshot, trust layer, workflows
├── bootstrap/github-oidc.yaml    trust layer, applied by hand, never by CI
├── scripts/                      post-diff-comment.sh, check-stale-run.sh
├── docs/runbook.md               failed-deploy runbook
├── README.md                     setup steps and commands
├── cdk.json, cdk.context.json, package.json, package-lock.json, tsconfig.json, jest.config.js, .nvmrc
└── .github/workflows/
    ├── build.yml                 reusable: npm ci, build, test, synth (no AWS credentials), upload cdk.out
    ├── pr.yml                    on pull_request: lint → build → diff → comment
    └── deploy.yml                on push to trunk: build → deploy

AWS account (one region)
├── CDKToolkit stack              from `cdk bootstrap`, qualifier hnb659fds, applied by hand
│   ├── cdk-hnb659fds-lookup-role-<acct>-<region>           read-only
│   ├── cdk-hnb659fds-deploy-role-<acct>-<region>           starts CloudFormation deploys
│   ├── cdk-hnb659fds-file-publishing-role-<acct>-<region>  uploads assets
│   └── cdk-hnb659fds-cfn-exec-role-<acct>-<region>         CloudFormation runs as this (admin)
├── <app>-github-oidc stack       from bootstrap/github-oidc.yaml, applied by hand
│   ├── GitHub OIDC provider      created, or an existing one reused
│   ├── <app>-github-pr           trusts repo:<owner>/<repo>:pull_request; may assume the lookup role only
│   └── <app>-github-deploy       trusts repo:<owner>/<repo>:ref:refs/heads/trunk; may assume lookup, deploy, file-publishing
└── App stacks (deployed by the pipeline)
    ├── <app>-<stage>-shared      placeholder SNS topic, exported
    └── <app>-<stage>-service     placeholder Lambda function that imports the topic ARN
```

### Configuration

`config/deployment.json` holds six string fields:

*   `appName`
*   `stageName`
*   `account`
*   `region`
*   `githubOwner`
*   `githubRepo`

It is the only file a person edits to move the pattern to a new account.

*   **The CDK app** reads it through `lib/config.ts`. That module validates every field and fails synth on an invalid one.
*   **Both workflows** read it with `jq` after checkout. They build the role ARNs from it, `arn:aws:iam::<account>:role/<appName>-github-pr` and `…-github-deploy`, and read the region. No GitHub secrets or variables are used.
*   **The trust template** takes `AppName`, `GitHubOwner` and `GitHubRepo` as parameters. The README command reads them from the same file.

### CDK app shape

*   `lib/build-app.ts` exports `buildApp(config)`.
    *   It creates the `App` and one `AppStage` with id `config.stageName`, and `env` set from config.
    *   `bin/app.ts` and the tests both call it, so tests never import the entry point.
*   `AppStage` contains:
    *   `SharedStack` and `ServiceStack`, each with an explicit `stackName` (`<appName>-<stageName>-shared` and `<appName>-<stageName>-service`), so CloudFormation stack names never depend on construct paths
    *   the tags `app`, `stage` and `repo` (`<owner>/<repo>`), applied with `Tags.of(this)`
    *   no commit-SHA tag, because tags propagate to resources and every deploy would update every resource
*   `SharedStack` creates one SNS topic and exposes it. A topic holds no data.
*   `ServiceStack`:
    *   gets the topic through its props and passes `topicArn` to a `NodejsFunction` as `TOPIC_ARN`, which makes CDK create the export and the import
    *   sets the function's runtime explicitly to the Node major in `.nvmrc`
    *   bundles with local esbuild (`forceDockerBundling: false`)
*   `cdk.context.json` is committed. CI synthesizes with `--lookups=false`.

### Credential flow

```text
PR run (pull_request)                        Deploy run (push to trunk)
GitHub OIDC token                            GitHub OIDC token
  sub = repo:O/R:pull_request                  sub = repo:O/R:ref:refs/heads/trunk
      │ AssumeRoleWithWebIdentity                  │ AssumeRoleWithWebIdentity
      ▼                                            ▼
<app>-github-pr                              <app>-github-deploy  (session gh-<run_id>-<short_sha>)
      │ sts:AssumeRole only                        │ sts:AssumeRole only
      ▼                                            ├──► cdk-…-lookup-role (pre-deploy diff)
cdk-…-lookup-role (read)                           ├──► cdk-…-file-publishing-role ──► assets bucket
                                                   └──► cdk-…-deploy-role ──► CloudFormation
                                                                                  │ runs as
                                                                                  ▼
                                                                           cdk-…-cfn-exec-role (admin)
```

Both GitHub roles:

*   match `aud = sts.amazonaws.com` and the exact `sub` with `StringEquals`
*   have no permission except `sts:AssumeRole` on named bootstrap roles
*   allow a 1-hour maximum session **[verify chain cap]**

### PR workflow (`.github/workflows/pr.yml`)

**Trigger:** `pull_request` targeting `trunk`.

**Concurrency:** `pr-${{ github.event.pull_request.number }}` with `cancel-in-progress: true`, so an older run never overwrites the comment.

**Permissions:** none at the top level. Each job lists its own.

**Jobs:**

1.  **lint** (`contents: read`)
    *   actionlint, installed from its GitHub release at a pinned version and checked against the release checksum
    *   cfn-lint on `bootstrap/github-oidc.yaml`, at a pinned version
2.  **build** (calls `build.yml`; `contents: read`; no AWS credentials)
    *   Runs `npm ci`, `npm run build`, `npm test` and `npx cdk synth --lookups=false`.
    *   Uploads `cdk.out` as the `cdk-out` artifact.
3.  **diff**
    *   Needs build. Runs only if `github.event.pull_request.head.repo.full_name == github.repository`.
    *   Permissions: `contents: read`, `id-token: write`.
    *   Steps:
        1.  Checkout.
        2.  `setup-node` from `.nvmrc`.
        3.  `npm ci --ignore-scripts`.
        4.  Download `cdk-out`.
        5.  `id: cfg`: read the account, region and app name with `jq`.
        6.  Assume `<app>-github-pr`.
        7.  `npx cdk diff --app cdk.out '**' --method=template --no-color > diff.txt 2>&1`.
        8.  Upload `diff.txt` as the `diff-txt` artifact.
4.  **comment**
    *   Needs diff, with the same fork condition.
    *   Permissions: `contents: read`, `pull-requests: write`. No `id-token`, so it never holds AWS credentials.
    *   Steps:
        1.  Checkout.
        2.  Download `diff-txt`.
        3.  Run `bash scripts/post-diff-comment.sh diff.txt` with `GH_TOKEN`, `GH_REPO`, `PR_NUMBER`, `HEAD_SHA` and `RUN_URL` set from the `github` context.

### Deploy workflow (`.github/workflows/deploy.yml`)

**Trigger:** `push` to `trunk`.

**Jobs:**

1.  **build** (calls `build.yml`): the same as the PR build.
2.  **deploy**
    *   Needs build.
    *   Concurrency: `group: cdk-deploy-${{ github.repository }}`, `cancel-in-progress: false`. GitHub runs one deploy job at a time per repository, keeps only the newest waiting one, and never cancels one that is running.
    *   Permissions: `contents: read`, `id-token: write`.
    *   Steps:
        1.  Checkout.
        2.  `id: stale`: run `bash scripts/check-stale-run.sh`. If `github.sha` is no longer the head of `trunk`, it writes `stale=true` and a "Skipped: <sha> superseded by <head>" line to the job summary, and every later step is skipped. This also stops a re-run of an old deploy from putting an older commit back. Undoing a change is always a revert commit.
        3.  `setup-node`, then `npm ci --ignore-scripts`, then download `cdk-out`.
        4.  `id: cfg` (`jq`) and `id: sha` (`echo "short=${GITHUB_SHA::7}" >> "$GITHUB_OUTPUT"`).
        5.  Assume `<app>-github-deploy` with `role-session-name: gh-${{ github.run_id }}-${{ steps.sha.outputs.short }}`.
        6.  `npx cdk diff --app cdk.out '**'`, so the log records what is about to change.
        7.  `npx cdk deploy --app cdk.out '**' --require-approval never --progress events`. It deploys stacks one at a time in dependency order and stops at the first failure **[verify]**.
    *   Never used: `--hotswap`, `--no-rollback`, `--all`, `--concurrency`.

### Failure handling

CloudFormation's rollback is the only automatic recovery. Everything else is in `docs/runbook.md`.

| What happens | What the pipeline does | What a person does |
| --- | --- | --- |
| Synth, test or asset build fails | The build job fails. Nothing in AWS changes. | Fix it through a PR. |
| A stack fails and rolls back. Stacks before it may already be updated. | The run is marked failed, the log shows the resource, and later stacks are not attempted. | Merge a fix or a revert. Don't fix anything by hand. |
| First create of a new stack fails (`ROLLBACK_COMPLETE`) | The run is marked failed. The next deploy deletes the stack and creates it again (verified in the aws-cdk 2.1150.0 CLI source: "previously failed creation. Deleting it before attempting to re-create it"). | Merge the fix, or re-run the latest deploy. Delete by hand only if that delete fails. |
| Rollback fails (`UPDATE_ROLLBACK_FAILED`) | The run is marked failed. Later deploys of that stack fail. | The repository owner runs `aws cloudformation continue-update-rollback`. |
| "Export … cannot be deleted / is in use" | The run is marked failed. | Revert, then follow the two-PR sequence (CUJ 4). |
| An export's value changes while it's in use (for example, a replaced resource) | The run is marked failed. | Revert. Add a new export under a new name, move importers to it, then remove the old one in a later PR. |
| The newest run's build fails after older runs were skipped as stale | `trunk` head stays undeployed. | Merge a fix. A `[skip ci]` head commit has the same effect. |
| Credentials expire during a long deploy | The run is marked failed, but CloudFormation may still finish. | Check the stack status in AWS before merging a fix or re-running. |

### Manual setup and exceptions

These are the documented exceptions to "deploy only through the pipeline". The repository owner holds AWS admin access for these steps only. How the account grants that access (for example IAM Identity Center with MFA) is a prerequisite for the work rollout and is not designed here.

**Setup, once per account, region and repository.** The README gives the exact commands:

1.  Replace the placeholders in `config/deployment.json`.
2.  In GitHub, set the default branch to `trunk`.
3.  Run `npx cdk bootstrap aws://<account>/<region>`, with the default qualifier and the default admin execution policy.
4.  Check for an existing GitHub OIDC provider (`aws iam list-open-id-connect-providers`).
5.  Apply the trust layer:

    ```
    aws cloudformation deploy --template-file bootstrap/github-oidc.yaml \
      --stack-name <app>-github-oidc --capabilities CAPABILITY_NAMED_IAM \
      --parameter-overrides …
    ```

    The overrides take `AppName`, `GitHubOwner` and `GitHubRepo` from config, and `CreateOidcProvider=true|false` from step 4.
6.  Set branch protection on `trunk`:
    *   PR required
    *   required checks `lint`, `build / build` and `diff`
    *   branches up to date before merging
    *   no force pushes
    *   administrators included

    A `diff` job skipped for a fork PR counts as passing.

**Later exceptions:**

*   Re-run step 3 when a CDK upgrade needs a newer bootstrap version.
*   Re-run step 5 when the trust layer changes, or after the repository is renamed or transferred.
*   Run `continue-update-rollback`, or delete a `ROLLBACK_COMPLETE` stack, as the runbook directs.

## Alternatives Considered

### Overall approach

#### Alternative A: Keep deploying from a laptop

*   **Pros:** No pipeline to build or maintain.
*   **Cons:**
    *   Standing admin credentials on a laptop.
    *   No record tying the deployed state to a commit.
    *   No review before changes reach AWS.
*   **Reason for Rejection:** Rejected by author. It ties deploys to one machine and one person's credentials, which doesn't work for a team.

#### Alternative B: CDK Pipelines (AWS CodePipeline)

*   **Pros:**
    *   The pipeline updates itself.
    *   No AWS credentials go to GitHub.
    *   Cross-account promotion and approvals are built in.
*   **Cons:**
    *   CodePipeline and CodeBuild costs.
    *   Work is split between GitHub and the AWS console.
    *   PR diffs still need a separate mechanism.
*   **Reason for Rejection:** Deferred, not rejected. Its main benefit, promotion across accounts, is out of scope for one account with one environment. Reconsider when multiple environments are added.

#### Alternative C: cdk-pipelines-github (`GitHubWorkflow` from cdklabs)

*   **Pros:** Generates workflows from CDK Stages, with OIDC and multi-environment support.
*   **Cons:**
    *   The generated YAML is committed and has to be regenerated whenever it changes.
    *   No built-in PR diff.
    *   Maintenance status unverified.
*   **Reason for Rejection:** Deferred, not rejected, for the same reason as B.

#### Alternative D: AWS SAM or plain CloudFormation for the app

*   **Pros:** Fewer tools for a single small serverless app.
*   **Cons:** Gives up CDK.
*   **Reason for Rejection:** Rejected. The project standardizes on CDK.

#### Alternative E: Give the GitHub role deploy permissions directly (`CliCredentialsStackSynthesizer`)

*   **Pros:** One role, with no chaining.
*   **Cons:**
    *   The GitHub role becomes the admin role.
    *   Switching back later changes every stack's synthesized output.
*   **Reason for Rejection:** Rejected. The role chain keeps the GitHub roles limited to `sts:AssumeRole`.

### Scope

#### Alternative F: Allow only one application stack

*   **Pros:**
    *   Per-stack rollback would cover every failure.
    *   No export problems.
*   **Cons:** Real CDK projects commonly have several stacks that share values.
*   **Reason for Rejection:** Rejected by author. The pipeline has to handle several stacks from the start.

#### Alternative G: Include application-level rollback, multi-stack recovery, alerting and monitoring now

*   **Pros:**
    *   Covers deploys that succeed but break something.
    *   Covers environments left on two commits.
*   **Cons:** A much larger first version.
*   **Reason for Rejection:** Rejected by author. Deferred until the basic pipeline exists.

### Design-level alternatives

#### Alternative H: Trust a GitHub Environment instead of the branch

*   **Pros:**
    *   Deploy history in GitHub.
    *   Approvals can be added later without changing AWS.
*   **Cons:**
    *   A second GitHub setting, the Environment's branch rule, has to be kept correct alongside branch protection.
    *   Environment branch rules may need a paid plan for private repos **[verify]**.
*   **Reason for Rejection:** Rejected by author in favour of the branch ref, which needs no Environment settings.

#### Alternative I: Customize the OIDC `sub` claim

*   **Pros:**
    *   AWS could enforce both the branch and the Environment.
    *   Including `repository_id` or `job_workflow_ref` would also let AWS enforce repository identity, which protects against renames and freed owner names, and which workflow may deploy.
*   **Cons:**
    *   A GitHub API setting that isn't stored in the repo or in AWS.
    *   It changes the claim format for both roles.
*   **Reason for Rejection:** Rejected by author for now, because it's an extra setting outside both the repo and AWS. Reconsider before the work rollout.

#### Alternative J: Give the PR role a small custom read policy

*   **Pros:**
    *   PR runs can read only stack definitions and exports, not data.
    *   Ready for a work account.
*   **Cons:** A custom policy to keep in step with the CLI's needs.
*   **Reason for Rejection:** Rejected by author for the personal account. The lookup role needs no custom policy. Revisit before the work rollout, because on PRs the role is the only enforced boundary.

#### Alternative K: No AWS access on PRs, diffing against the last deployed templates

*   **Pros:** PR code never runs with AWS credentials.
*   **Cons:** It can't see drift or partial rollbacks.
*   **Reason for Rejection:** Rejected by author in favour of a live diff, which shows the actual deployed state.

#### Alternative L: Weak cross-stack references (`Fn::GetStackOutput`)

*   **Pros:** No lock between stacks.
*   **Cons:**
    *   Release and maturity unverified.
    *   A consumer can point at a deleted resource.
*   **Reason for Rejection:** Rejected by author because the feature's release and maturity are unverified.

#### Alternative M: SSM parameters for sharing values

*   **Pros:**
    *   No lock between stacks.
    *   Works across apps.
*   **Cons:**
    *   Deploy order set by hand.
    *   Parameter names become an interface.
*   **Reason for Rejection:** Rejected by author. With exports, CDK works out the deploy order and CloudFormation blocks deleting a value that's in use.

#### Alternative N: Guard export removals (offline list or live account check)

*   **Pros:**
    *   Fails the PR instead of the deploy.
    *   A live check sees importers outside the app.
*   **Cons:**
    *   An offline list repeats what the snapshot already shows, and can be satisfied by editing it.
    *   A live check is a script to maintain.
*   **Reason for Rejection:** Rejected in review resolution. The snapshot and the PR diff already make the removal visible, and a failed deploy reverts safely.

#### Alternative O: Trust layer as a separate CDK app

*   **Pros:**
    *   One language.
    *   CDK assertion tests.
*   **Cons:**
    *   Depends on the CDK bootstrap.
    *   Could be imported into the main app by mistake.
*   **Reason for Rejection:** Rejected by author. A template can't be imported or deployed by CI by accident.

#### Alternative P: One deploy job that synthesizes and deploys

*   **Pros:** One job.
*   **Cons:** App code and install scripts run with deploy credentials.
*   **Reason for Rejection:** Rejected by author so that app code never runs in a job that holds deploy credentials.

#### Alternative Q: Custom bootstrap qualifier per app

*   **Pros:** Each app's pipeline can reach only its own bootstrap roles.
*   **Cons:**
    *   The qualifier must match in three places: `cdk.json`, the bootstrap command and the trust template.
    *   An extra bootstrap stack per app.
*   **Reason for Rejection:** Rejected by author for a personal account with one app. Revisit before a second app shares an account.

#### Alternative R: Show the PR diff in the job summary

*   **Pros:** No PR write permission.
*   **Cons:** Reviewers have to leave the PR to see it.
*   **Reason for Rejection:** Rejected by author. A PR comment puts IAM changes in front of reviewers.

## Risks, Limits and Non-Functional Requirements

### Security risks and accepted trade-offs

*   **Branch protection on `trunk` is the boundary for deploys.** Anyone who can push to `trunk` without a PR, or change branch protection, can deploy. Setup step 6 includes administrators.
*   **Prerequisite: branch protection must be available.** That means a public repository, or a private one on a plan with branch protection **[verify]**. See Open Questions.
*   **On pull requests, the only enforced boundary is the PR role's AWS permissions.**
    *   A person with push access can change `pr.yml` and the lockfile in their PR.
    *   The split between the diff and comment jobs, and `--ignore-scripts`, protect against compromised third-party dependencies, not against a PR author.
*   **Merging is admin access to the account.** CloudFormation runs as the bootstrap execution role, which has `AdministratorAccess` by default. That also means a merged change could modify the trust layer. Accepted for the personal account. Before the work rollout, bootstrap with a scoped execution policy and a permissions boundary.
*   **PR runs can read the whole account** through the lookup role **[verify policy]**. Accepted for the personal account. See Alternative J.
*   **Shared bootstrap with the default qualifier.** Every CDK app bootstrapped in the same account and region shares the deploy role. See Alternative Q and Open Questions.
*   **Repository identity.** The trust policies name `<owner>/<repo>`. Renaming or transferring the repository breaks deploys until the trust layer is re-applied. Never rename the owner account: someone else could register the freed name and match the trust policy.
*   **Trunk-context workflows.** Only the `deploy` and `diff` jobs may request `id-token: write`, and a unit test enforces this. Any new workflow on `trunk` with that permission could deploy.
*   **Supply chain:**
    *   every remote action is pinned by commit SHA
    *   `npm ci` from a committed lockfile
    *   exact versions for `aws-cdk` and `aws-cdk-lib`

### Limits

*   **Concurrency groups are per repository.** Two repositories deploying to one account are not serialized.
*   **Every deploy runs every stack, one at a time.** Deploy time grows with the number of stacks. It is bounded by the GitHub role's 1-hour session **[verify]**.
*   **CloudFormation's per-stack resource limit** applies **[verify the current limit]**.

### Rollout and rollback

*   **Rollout:** the steps in "Manual setup and exceptions", then a first merge to `trunk`.
*   **Undoing a change:** a revert commit through the normal PR flow. Re-running an old deploy skips, because of the stale-run guard.
*   **Removing the pipeline:** delete the workflow files and the `<app>-github-oidc` stack. If another app reuses the OIDC provider this stack created, pass `CreateOidcProvider=false` to that app's stack first.

### Cost

GitHub Actions minutes (free for public repositories), a few cents a month for the bootstrap assets bucket, and CloudTrail's default free trail. All negligible.

## Additional Resources

*   [Brainstorm brief](brief.md) and the [review reports](reviews/consolidated.md). The reviews cite line numbers in [the version they reviewed](reviews/design-as-reviewed.md); [the resolution](reviews/resolution.md) records what changed.
*   [AWS CDK CLI reference](https://docs.aws.amazon.com/cdk/v2/guide/ref-cli-cmd.html), [`cdk diff`](https://docs.aws.amazon.com/cdk/v2/guide/ref-cli-cmd-diff.html), [`cdk deploy`](https://docs.aws.amazon.com/cdk/v2/guide/ref-cli-cmd-deploy.html)
*   [GitHub Actions OIDC reference](https://docs.github.com/en/actions/reference/security/oidc)
*   [GitHub workflow syntax: concurrency](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax)
*   `aws-cdk-lib` core README: cross-stack references and `exportValue()`

## Future Improvements

*   **GitHub Environment with approvals,** including rewriting the deploy role's trust policy (Alternative H).
*   **Required approving reviews, dismissal of stale approvals, and CODEOWNERS** for `.github/workflows/`, `bootstrap/` and `config/`, once the repo has more than one maintainer.
*   **A scoped execution policy and a permissions boundary** before the work rollout.
*   **A custom qualifier or one account per app** before a second app shares an account.
*   **A narrow PR read policy** (Alternative J) and a **customized `sub` claim** (Alternative I) for the work rollout.
*   **Multiple environments:** a deploy job per environment reusing the same `cdk.out`, with concurrency rekeyed per account.
*   **Dependabot** for actions and npm, and a workflow security linter such as zizmor.
*   **Alerting and monitoring,** and a failure step that reports each stack's final state.

--------------------------------------------------------------------------------

## Detailed Implementation Plan

The work is test-first. In each code phase (2–5), the tests are written first and must fail, then the code makes them pass. Each phase ends with `npm run build && npm test` passing.

**Versions.** Pin every dependency and devDependency to an exact version at implementation time.

*   **Node:** the newest major that is an LTS release and is supported as a Lambda runtime by the pinned `aws-cdk-lib`. It goes in `.nvmrc`, and the Lambda runtime uses the same major.
*   **`aws-cdk` (CLI):** released on or after the pinned `aws-cdk-lib`, so it reads the library's cloud assembly schema.
*   **TypeScript:** a major supported by the pinned `ts-node` and `ts-jest`.
*   **Actions:** `actions/checkout`, `actions/setup-node`, `actions/upload-artifact`, `actions/download-artifact` and `aws-actions/configure-aws-credentials`, each pinned by commit SHA.
*   **Linters:** actionlint (release tarball plus checksum) and cfn-lint (`pip install cfn-lint==<version>`).

### Phase 1: Skeleton

Run `npx aws-cdk@<pinned> init app --language typescript` in an empty temporary directory, then copy `package.json`, `tsconfig.json`, `jest.config.js`, `.gitignore` and `cdk.json` into the repo. `cdk init` refuses to run in a non-empty directory. Then apply these differences:

#### 1. `package.json` (Create)

*   Exact versions.
*   Add the devDependencies `esbuild` and `yaml`.
*   Scripts:
    *   `build`: `tsc --noEmit`
    *   `test`: `jest`
    *   `synth`: `cdk synth --lookups=false`
*   No install scripts.

#### 2. `package-lock.json` (Create)

Generated and committed. CI uses `npm ci`.

#### 3. `jest.config.js` (Modify the generated file)

Add `passWithNoTests: true`, so phase 1 passes. Remove it in phase 2.

#### 4. `.nvmrc` (Create)

The Node major.

#### 5. `.gitignore` (Modify the generated file)

Make sure it contains these lines: `*.js`, `!jest.config.js`, `*.d.ts`, `node_modules/`, `cdk.out/`, `diff.txt`.

#### 6. `cdk.json` (Generated)

Keep the generated `context` feature flags. Don't set `@aws-cdk/core:bootstrapQualifier`, so the default `hnb659fds` applies. Treat any change to a feature flag as reviewed: some flags replace resources.

#### 7. `cdk.context.json` (Create)

`{}`, committed.

Delete the generated sample `bin/`, `lib/` and `test/` files. Phases 2–3 replace them.

### Phase 2: Config

#### 8. `test/config.test.ts` (Create, first)

Cases for `validateConfig(raw: unknown)`:

*   Accepts a valid object.
*   Rejects a missing field, with an error that names it.
*   Rejects unknown fields.
*   Rejects any non-string value.
*   Per-field rules:
    *   `account`: `^\d{12}$`
    *   `region`: `^[a-z]{2}(-[a-z]+)+-\d$`
    *   `appName` and `stageName`: `^[a-z][a-z0-9-]{0,19}$`. Role names stay within IAM's 64-character limit.
    *   `githubOwner` and `githubRepo`: non-empty
*   `loadConfig()` reads the real `config/deployment.json`.

#### 9. `lib/config.ts` (Create)

*   Exports `DeploymentConfig` (six string fields), `validateConfig(raw: unknown): DeploymentConfig`, and `loadConfig(path = join(__dirname, '../config/deployment.json'))`.

#### 10. `config/deployment.json` (Create)

Valid placeholders, which setup step 1 replaces:

*   `"appName": "cdkapp"`
*   `"stageName": "personal"`
*   `"account": "000000000000"`
*   `"region": "us-east-1"`
*   `"githubOwner": "OWNER"`
*   `"githubRepo": "REPO"`

### Phase 3: CDK app

#### 11. `test/app.test.ts` (Create, first)

Uses `buildApp(testConfig)`, never `bin/app.ts`. Asserts:

*   **Stack names.** The stage has exactly two stacks, named `<appName>-<stageName>-shared` and `-service`. Both have `env` from config.
*   **Dependency.** The service stack depends on the shared stack.
*   **Export and import.** The shared template has one `AWS::SNS::Topic` and an `Outputs` entry with an `Export`. The service template has one `AWS::Lambda::Function` with `TOPIC_ARN` set to an `Fn::ImportValue`.
*   **Runtime.** The function's `Runtime` is `nodejs<major from .nvmrc>.x`.
*   **Tags.** The topic and the function carry exactly the tags `app`, `stage` and `repo` (`<owner>/<repo>`), with no other tag keys.

#### 12. `test/snapshot.test.ts` (Create, first)

*   Snapshots both synthesized templates.
*   Before snapshotting, replaces every 64-character hex string in `S3Key` values and `aws:asset:*` metadata with `ASSET_HASH`. Handler code changes then don't change the snapshot, but stack changes do.
*   A comment at the top explains how to read the snapshot:
    *   a removed `Export` means the two-PR sequence (`docs/runbook.md#removing-a-shared-value`)
    *   a changed logical ID means the resource will be replaced
*   Snapshots are generated locally with `jest -u` and committed. CI fails if one is missing.

#### 13. `lib/build-app.ts` (Create)

`export function buildApp(config: DeploymentConfig): { app: App; stage: AppStage }`

#### 14. `lib/app-stage.ts` (Create)

*   `AppStage extends Stage`, with props `StageProps & { config: DeploymentConfig }`.
*   It creates both stacks with explicit `stackName`s, passes `shared.topic` to `ServiceStack`, and applies the three tags with `Tags.of(this)`.

#### 15. `lib/shared-stack.ts` (Create)

`SharedStack extends Stack`, with a public `topic: sns.ITopic`.

#### 16. `lib/service-stack.ts` (Create)

*   `ServiceStack extends Stack`, with props `StackProps & { topic: sns.ITopic }`.
*   It creates a `NodejsFunction` with:
    *   `entry: 'lambda/handler.ts'`
    *   `handler: 'handler'`
    *   the explicit `runtime`
    *   `bundling: { forceDockerBundling: false }`
    *   `environment: { TOPIC_ARN: props.topic.topicArn }`

#### 17. `lambda/handler.ts` (Create)

Exports `handler`, which logs `TOPIC_ARN` and returns `{ statusCode: 200 }`.

#### 18. `bin/app.ts` (Create)

`buildApp(loadConfig())`.

### Phase 4: Trust layer

#### 19. `test/trust-layer.test.ts` (Create, first)

Parses `bootstrap/github-oidc.yaml` with the `yaml` package, with CloudFormation short-form tags (`!Sub`, `!If`, `!Equals`, `!Ref`, `!GetAtt`) registered as custom tags. Asserts:

*   **Parameters.** `AppName`, `GitHubOwner` and `GitHubRepo` are strings. `CreateOidcProvider` is a string with `AllowedValues` `true`/`false`.
*   **Role names.** `<AppName>-github-pr` and `<AppName>-github-deploy`.
*   **Trust policy.** Each role's trust policy has exactly one statement with action `sts:AssumeRoleWithWebIdentity` and two `StringEquals` conditions:
    *   `token.actions.githubusercontent.com:aud` = `sts.amazonaws.com`
    *   `:sub` = `repo:${GitHubOwner}/${GitHubRepo}:pull_request` for the PR role, or `…:ref:refs/heads/trunk` for the deploy role
*   **No wildcards in trust.** No `StringLike` anywhere, and no `*` in any `sub`.
*   **Permissions.** Each role's only permission is inline `sts:AssumeRole` on the bootstrap role ARNs:
    *   PR role: `cdk-hnb659fds-lookup-role-${AWS::AccountId}-${AWS::Region}`
    *   deploy role: the lookup, deploy and file-publishing roles
*   **Session.** `MaxSessionDuration: 3600`.
*   **Qualifier consistency.** `cdk.json` has no `@aws-cdk/core:bootstrapQualifier`, which matches the `hnb659fds` used in the ARNs.

#### 20. `bootstrap/github-oidc.yaml` (Create)

*   The parameters above.
*   The condition `CreateProvider: !Equals [!Ref CreateOidcProvider, 'true']`.
*   The `GitHubOidcProvider` resource: `AWS::IAM::OIDCProvider`, URL `https://token.actions.githubusercontent.com`, client ID `sts.amazonaws.com`, created only under the condition.
*   The provider ARN, through `!If`, either from that resource or built with `!Sub` from the account ID.
*   The `PrRole` and `DeployRole` resources, exactly as tested.
*   The outputs `PrRoleArn` and `DeployRoleArn`.

### Phase 5: Workflows

#### 21. `test/workflows.test.ts` (Create, first)

Parses the three workflow files. Asserts:

*   **Permissions.** Each workflow has `permissions: {}` at the top level.
*   **OIDC jobs.** `id-token: write` appears only on `pr.yml` `diff` and `deploy.yml` `deploy`. No job has both `id-token: write` and `pull-requests: write`.
*   **Pinning.** Every non-local `uses:` is pinned to a 40-character SHA.
*   **Triggers.** `deploy.yml` triggers only on `push` to `trunk`. `pr.yml` triggers only on `pull_request` to `trunk`.
*   **Concurrency.**
    *   The `deploy` job has `concurrency.cancel-in-progress: false`.
    *   `pr.yml` has `concurrency.cancel-in-progress: true`.
*   **Forbidden strings.** No workflow contains `--hotswap`, `--no-rollback`, `--all`, `--concurrency` or `pull_request_target`.
*   **Install.** Jobs with `id-token: write` install with `npm ci --ignore-scripts`.
*   **Fork guard.** `diff` and `comment` have the fork-guard `if:`.
*   **Deploy step order.** In `deploy`:
    *   the `stale` step comes before any step that runs `cdk`, and every later step has `if: steps.stale.outputs.stale == 'false'`
    *   the credentials step's `role-session-name` uses `github.run_id` and `steps.sha.outputs.short`

#### 22. `.github/workflows/build.yml` (Create)

*   `workflow_call`, with job id `build` and `contents: read`.
*   Steps:
    1.  Checkout.
    2.  `setup-node` (`.nvmrc`, npm cache).
    3.  `npm ci`.
    4.  `npm run build`.
    5.  `npm test`.
    6.  `npm run synth`.
    7.  Upload `cdk.out` as `cdk-out`, kept for 3 days.

#### 23. `.github/workflows/pr.yml` (Create)

As in "PR workflow" above.

#### 24. `.github/workflows/deploy.yml` (Create)

As in "Deploy workflow" above.

#### 25. `scripts/post-diff-comment.sh` (Create)

*   Runs as `bash scripts/post-diff-comment.sh <file>`, with `set -euo pipefail`.
*   Env: `GH_TOKEN`, `GH_REPO`, `PR_NUMBER`, `HEAD_SHA`, `RUN_URL`.
*   Builds the body:
    *   the marker `<!-- cdk-diff -->`
    *   `Diff for <HEAD_SHA>`
    *   the diff inside a four-backtick fence, cut to 60,000 characters, with a link to `RUN_URL` if cut
*   Lists comments with `gh api --paginate repos/$GH_REPO/issues/$PR_NUMBER/comments`.
*   Edits the first comment by `github-actions[bot]` that contains the marker. If none exists, creates one.

#### 26. `scripts/check-stale-run.sh` (Create)

*   Runs as `bash scripts/check-stale-run.sh`, with `set -euo pipefail`.
*   Env: `GH_TOKEN`, `GH_REPO`, `GITHUB_SHA`.
*   Reads the head of `trunk` with `gh api repos/$GH_REPO/branches/trunk --jq .commit.sha`.
*   Always writes `stale=true` or `stale=false` to `$GITHUB_OUTPUT`. When stale, it also writes the skip line to `$GITHUB_STEP_SUMMARY`.
*   Exits 1 if the API call fails, so the guard fails closed and nothing deploys.

### Phase 6: Docs

#### 27. `docs/runbook.md` (Create)

*   One section for each row of the failure table:
    *   how to recognize it in the run log or the CloudFormation console
    *   that the repository owner acts
    *   the exact `aws cloudformation` commands
*   The sections `## Removing a shared value` (CUJ 4) and `## Tracing a change` (Goal 11).
*   A section on renaming or transferring the repository.
*   A section on when the latest deploy run on the default branch (`trunk`) failed: revert first, unless the fix is a one-line change.

#### 28. `README.md` (Create)

*   What the pattern does, with the component diagram.
*   The steps in "Manual setup and exceptions", with exact commands.
*   The rule that app stacks are deployed only by the deploy workflow.
*   A link to the runbook.

### Verification Plan

*   **Build:** `npm run build`, then `npm run synth`.
*   **Unit tests:** `npm test` (config, app, snapshot, trust layer, workflows).
*   **Lint:** actionlint, and `cfn-lint bootstrap/github-oidc.yaml`.
*   **Unit coverage of goals:**
    *   2, trust side (file 19)
    *   5, concurrency and guard (file 21)
    *   6, two stacks with an import (file 11)
    *   7, snapshot (file 12)
    *   9, trust layer as code (file 19)
    *   11, session name (file 21)
*   **Manual acceptance checks.** Run once against the personal account after setup. Record the results in a comment on the PR that adds the README.
    1.  **No stored keys (goal 1).** Repository and organization secrets contain no AWS keys.
    2.  **PRs can't deploy (goal 2).**
        *   In a test PR, add a `cdk deploy` step to the `diff` job.
        *   The CLI may log that it is proceeding with the PR role's credentials, then fails with AccessDenied.
        *   No stack changes. Close the PR.
    3.  **Diff comment (goal 3).** A PR that changes the Lambda function gets one diff comment naming the head SHA. A second push edits the same comment.
    4.  **Deploy order (goal 4).** After merge, the log shows the shared stack before the service stack, and both are `CREATE_COMPLETE` or `UPDATE_COMPLETE`.
    5.  **One deploy at a time (goal 5).**
        *   Merge a second PR before the first run's deploy job starts.
        *   The first run's deploy job skips with the superseded message.
        *   The second run deploys.
        *   The two never run at the same time.
    6.  **Partial failure (goals 6 and 8).**
        *   Merge one change that changes the shared stack, for example a new tag value on the topic, and also gives the service stack a property value that synth accepts but CloudFormation rejects. Choose that property during implementation **[verify]**.
        *   The shared stack updates, the service stack rolls back, and the run is marked failed.
        *   Merge a revert. Both stacks report `UPDATE_COMPLETE` from the revert commit.
    7.  **Export removal visible (goal 7).** Remove `ServiceStack`'s use of the topic and the topic itself in one PR.
        *   The snapshot test fails until it is updated.
        *   The PR diff shows the removed output.
        *   If merged, the deploy fails with "export … in use", and the runbook revert works.
    8.  **Stale re-run.** Re-running an older deploy run after a newer one has finished skips.
    9.  **Traceability (goal 11).** CloudTrail shows `AssumeRoleWithWebIdentity` for `<app>-github-deploy` with session `gh-<run_id>-<short_sha>`, followed by `AssumeRole` into the bootstrap roles.
    10. **Reproducible from zero (goal 10).** Follow the README in a second account or region, changing only config. If no second account is available, record this as not done. It isn't passed.

--------------------------------------------------------------------------------

*Drafted with EGM*
