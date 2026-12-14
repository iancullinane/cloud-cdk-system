# GitHub Actions Deployment for a Single CDK App

* **Author:** Ian Cullinane
* **Date:** 2026-12-13

## Overview

This project replaces running `cdk deploy` from a laptop with deployments run by GitHub Actions. The repository becomes the only normal way to change the AWS account.

The first iteration is deliberately small:

* One AWS CDK app (TypeScript) in one GitHub repository, deploying serverless resources to one AWS account and one region.
* The app may contain several stacks that share values with each other through cross-stack references (one stack exports a value, another imports it). This is common in real CDK projects, so the pipeline must handle it from the start.
* On a pull request, GitHub Actions runs `cdk synth` and `cdk diff --all`, so the reviewer sees what will change in AWS.
* On a merge to the default branch, GitHub Actions runs `cdk deploy --all`. The CDK CLI works out the stack order from the references between stacks, so stacks that export a value deploy before stacks that import it.
* GitHub signs in to AWS through OIDC and assumes an IAM role. No long-lived AWS access keys are stored in GitHub.
* If a deploy fails, CloudFormation's built-in per-stack rollback undoes it, and the workflow run turns red.
* The CDK bootstrap and the OIDC trust setup are applied by hand. This is the one documented exception to "deploy only through the pipeline."

There are two audiences. In the short term, Ian uses this on a personal AWS account. In the long term, it becomes the pattern for a team of engineers at work using GitHub Actions and AWS. The design is judged by the second audience: the pattern should move to a new account by changing configuration values, not code.

## Analysis

Seven reviewer lenses read the concept: design, codebase details, scope, comprehension, implementation readiness, structure, and inventive contradictions. The repository was empty, so they reviewed the concept text only. All seven agree:

* the scope is right for a first unit
* plain GitHub Actions workflows are the right starting point
* rollback, alerting, and monitoring should stay out of scope

Their objections fall into three groups.

> **Verification caveat:** reviewers had no documentation access. Items marked **[verify]** come from model memory and must be checked against the pinned CDK CLI version and current GitHub and AWS docs before the design relies on them.

### 1. Which identity holds which AWS power (the main risk)

**Pull requests need AWS credentials.** `cdk diff` compares against the deployed stack, so the PR job must sign in to AWS. That job also runs the PR branch's own code (`cdk synth`, `npm install` scripts) and its own copy of the workflow files. So anyone who can push a branch controls whatever the PR job's role can do. The YAML file does not protect anything; only the IAM trust policy does.

* If PR runs and main-branch runs share one role, an unmerged branch can deploy.
* The same is true if the trust policy matches wildcards like `repo:owner/*`.

**Resolution:** use two roles, each matched exactly on the OIDC `aud` and `sub` claims.

* A **PR role** trusted only for pull-request runs, with read-only access. **[verify]** Recent CLI versions may create a CloudFormation change set during `cdk diff`. That would need deploy-level access, so the PR job should run diff with the option that turns change sets off.
* A **deploy role** trusted only for the default branch, or for a GitHub Environment (see below).

**The OIDC `sub` claim format is decided now, whether on purpose or not.**

* When a job names a GitHub Environment (`environment: production`), the claim becomes `repo:O/R:environment:production` and no longer includes the branch.
* So adding an Environment later breaks a trust policy written against `ref:refs/heads/<branch>`.
* Choose one format now.
* A `production` Environment limited to the default branch is the option most reviewers prefer. It also gives a deploy history and a place to add approvals later.
* **[verify]** Check that Environment branch rules are available on the GitHub plan the repo uses.

**Merging to the default branch means admin in the account.**

* With CDK's default setup, the GitHub deploy role only assumes CDK's bootstrap roles.
* The real power sits in the CloudFormation execution role, which defaults to `AdministratorAccess`.
* So tightening the GitHub role alone does not reduce what a merge can do.
* For the personal account, accepting admin is reasonable if it is written down as a deliberate decision.
* For work, plan to bootstrap with a scoped execution policy and a permissions boundary. Keep that policy as a file in the repo from day one, so tightening it later is a small change.

**The PR diff's read access is broader than it sounds.**

* CDK's default lookup role carries roughly `ReadOnlyAccess` **[verify]**. That role can read data in S3 and DynamoDB, not just stack definitions.
* That is acceptable on a personal account, and likely to be rejected in a shared work account.
* The alternative is a small custom policy: read the stack template and status, plus the bootstrap version parameter. This needs a committed `cdk.context.json`, so CI never has to look anything up.

### 2. The manual setup can't be repeated as written and won't stay one-time

"Created manually once" usually becomes console clicks that nobody can reproduce in the work account. It also comes back:

* CDK upgrades can require a newer bootstrap version.
* Bootstrap is per account and per region.
* Changes to role permissions are also manual.

If the OIDC roles live in the same CDK app as the workload, a deploy can change the role that grants its own access. That can either lock the pipeline out or let it widen its own permissions.

**Resolution:**

* Keep the trust layer as code in its own directory: OIDC provider, PR role, deploy role.
* Apply it by hand with a documented command.
* Never deploy it from CI or import it into the main app.
* Record the exact `cdk bootstrap` command and flags: qualifier, execution policy, regions.

The exception becomes "bootstrap, trust layer, and their upgrades," with a named owner.

### 3. Small guards that cost almost nothing now

**Overlapping deploys happen even with one engineer.**

* Two quick merges, a re-run, or a Dependabot merge can start two deploys of the same stack.
* The second one fails, or the older commit finishes last.
* Prevent this with one workflow `concurrency` group keyed on account and region, with `cancel-in-progress: false`.
* Cancelling a GitHub job does not stop CloudFormation. It only hides the result.

**Names chosen now are hard to change later.**

* CDK builds resource IDs from the construct path.
* Renaming a stack, or wrapping it in a `Stage` later, can replace resources.
* Wrap the app in one `Stage` and use a fixed naming pattern now, even with one environment.

**"Fails visibly" needs a definition.** It should mean all three of:

* a red run on the default branch
* GitHub's default failure email, which works as alerting for one person
* `--progress events`, so the failing resource and its reason appear in the log

Also set the AWS role session name to include the run ID and commit SHA, so CloudTrail entries trace back to a run.

**A short failed-deploy runbook is in scope.** Handling broken stack states is out of scope, but they will still happen. One page should say what to do for each status:

| Stack status | Action |
| --- | --- |
| `UPDATE_ROLLBACK_COMPLETE` | Fix forward, or revert the merge commit and let the pipeline redeploy. |
| `ROLLBACK_COMPLETE` (failed first create) | Reviewers disagree on whether the CLI recovers this on its own. Settle it with a test. |
| `UPDATE_ROLLBACK_FAILED` | Every later deploy is blocked. A named person runs `continue-update-rollback` by hand. |
| Some stacks updated, a later stack rolled back | Expected with several stacks. Don't fix by hand. Merge a fix or a revert, and the next deploy brings all stacks to one commit. |
| Deploy fails with "export cannot be removed / is in use" | A removed or changed export is still imported. Revert, then split the change into the two-deploy sequence (Analysis section 4). |

**Supply chain.** The deploy job has admin-level reach, so it needs these guards:

* least-privilege job `permissions:`
* third-party actions pinned to a commit SHA
* `npm ci` with a lockfile
* the `aws-cdk` CLI pinned as a devDependency and run with `npx` (the CLI now versions separately from `aws-cdk-lib`)
* Node pinned with `.nvmrc`
* esbuild as a devDependency, so Lambda bundling doesn't need Docker

Fork PRs get no OIDC token, so the diff step should skip them. Never use `pull_request_target` with a checkout of the PR branch.

### 4. Several stacks with exports and imports

The first review allowed only one stack, which avoided cross-stack problems. The author rejected that rule: real CDK projects often have several stacks that share values. These are the problems that come with it.

**Plain `cdk deploy` is not enough.** With more than one stack, `cdk deploy` with no arguments stops and asks for stack names or `--all`. The pipeline uses `--all`, and the CLI deploys in dependency order: a stack that exports a value goes before the stacks that import it.

**Removing or changing an export takes two deploys.**

* With the default ("strong") cross-stack references, CDK creates a CloudFormation export in the producing stack and an `Fn::ImportValue` in the consuming stack.
* CloudFormation refuses to remove an export while any stack still imports it. The CDK docs call this the "deadly embrace."
* Example: an engineer deletes a bucket from stack A that stack B references, and removes B's use of it in the same PR. The PR looks correct and synth passes. The deploy then fails, because A deploys first and tries to remove an export that B still imports.
* The documented fix is two separate deploys:
  1. Stop the consumer from importing the value, while keeping the export alive with `this.exportValue(...)` in the producer.
  2. Remove the resource and the `exportValue` call.
* In a pipeline that deploys every merge, this means two PRs, merged in order, with a successful deploy between them.

**Ways to share values between stacks:**

| Mechanism | How it works | Lock between stacks | Cost |
| --- | --- | --- | --- |
| Strong reference (CDK default) | CloudFormation export plus `Fn::ImportValue` | Yes. Exports in use can't be removed or changed. | Two-deploy sequence for every removal or rename. |
| Weak reference **[verify]** | Consumer reads the producer's output with `Fn::GetStackOutput` | No | Consumer can briefly point at a deleted resource until it is redeployed. Recent feature; confirm the pinned `aws-cdk-lib` version supports it. |
| SSM Parameter Store | Producer writes a parameter, consumer reads it at deploy time | No | CDK no longer sees the dependency, so deploy order must be set by hand with `addDependency`. A new parameter must exist before its first reader deploys. |

The brief does not pick one. That is an open decision below. The choice affects every stack, so it should be made before the second stack is written.

**A failure partway through leaves the environment on two commits.**

* CloudFormation rolls back each stack separately.
* If stack A updates and stack B then fails, only B rolls back. A stays on the new commit.
* Recovery stays out of scope, as the author decided. The design accepts this state: the next successful deploy of a fixed commit brings all stacks back in line.
* The runbook should list this case so the person on call doesn't try to fix it by hand.
* If strong references are used, a commit that adds a new export to A and its first import in B is safe in this state. A deployed with the export, and B rolled back to not importing it.

**Catching a removed export before merge.** A merge that removes an export still in use fails in the deploy job, after review. There are two ways to catch it at PR time:

* **Offline test:** a unit test lists the exports in the synthesized templates and compares them to a committed list. Removing an export fails the test and forces the author to update the list on purpose. This needs no AWS access but is only a reminder.
* **Live check:** a PR job compares exports in the new templates with the exports and their importers currently in the account (`cloudformation list-exports` and `list-imports`). It fails if an export that something still imports would disappear. This is the accurate version, and the PR role needs those two read permissions.

**Deploy order and speed.** `cdk deploy --all` deploys one stack at a time by default **[verify]**. The `--concurrency` option can run independent stacks in parallel. Sequential is easier to read in logs, and stops at the first failure.

### Inventive contradictions and the Ideal Final Result

| Contradiction | Resolution |
| --- | --- |
| The PR diff needs AWS access, but PR code must not be able to change AWS. | Two roles enforced by IAM trust policy. Optionally, run synth with no credentials, then run the diff against the built `cdk.out`, so PR code never runs while credentials are present. |
| "Deploy only through the pipeline," but the pipeline's own trust setup must exist first. | A real contradiction. A pipeline that can edit its own role can escalate itself. Make the exception a reviewed file in the repo, applied by hand. |
| "Bootstrap once," but CDK upgrades move the required bootstrap version. | Pin versions exactly. Optionally, a PR check compares the deployed bootstrap version with what the app needs and fails before merge. |
| Least-privilege GitHub role vs. CDK's admin execution role. | The GitHub role can only assume other roles. Scope is set in the execution policy: admin now, scoped policy already written as a file. |
| Concurrency is out of scope, but one engineer still collides with themselves. | One queueing concurrency group. |
| Stacks need to share values, but CloudFormation exports lock the producer stack in place. | Pick a sharing mechanism without the lock (weak references or SSM parameters), or keep strong references and catch removals at PR time with an export check. |
| Partial multi-stack failure recovery is out of scope, but several stacks make partial failure normal. | Accept the mixed state on purpose. Recovery is always the next good commit through the same pipeline. Make each change safe to land one stack at a time. |

**Ideal Final Result:**

* The repository is the only path into the account, including the pipeline's own trust setup, which is a reviewed file applied by hand.
* PR runs can read stack metadata but cannot deploy.
* Main-branch runs deploy one at a time through a scoped execution role.
* After any failure, the account matches a known commit, and recovery is a revert through the same pipeline.
* Moving the pattern to another account means changing variables, not code.

## Goals vs. Non-Goals

* **In-Scope Goals:**
  * **App:**
    * one CDK TypeScript app wrapped in a `Stage`, with at least two stacks where one uses a value from the other, so the pipeline is proven on a cross-stack reference from day one
    * a stateless placeholder workload, such as one Lambda function
    * one written rule for how stacks share values (strong references, weak references, or SSM parameters)
    * an export check at PR time (offline test or live check) that catches removing an export still in use
  * **Configuration:**
    * account, region, resource names, and default branch in one typed config file or in GitHub variables, with no literals elsewhere
    * `cdk.context.json` committed
  * **Pinned toolchain:** Node, npm lockfile, `aws-cdk` CLI, `aws-cdk-lib`, esbuild.
  * **Trust layer:**
    * code in its own directory: OIDC provider (create or import), PR role, deploy role
    * applied by hand and never by CI
    * the exact bootstrap command written down
  * **PR workflow:**
    * lint the workflows
    * unit tests
    * synth
    * diff using the PR role, shown in the PR or the job summary
    * skip the diff on fork PRs
  * **Deploy workflow:**
    * runs on push to the default branch, using the deploy role
    * `cdk deploy --all`, with stack order taken from cross-stack references
    * one concurrency group with `cancel-in-progress: false`
    * `--require-approval never --progress events`
    * a role session name that includes the run ID and SHA
  * **Repo safety:**
    * branch protection and required checks listed
    * least-privilege job permissions
    * actions pinned by SHA
  * **Failure handling:**
    * CloudFormation rollback, a red run, and GitHub's failure email
    * a one-page runbook covering the three stack states above
  * **Tests written first:**
    * trust-policy assertion tests
    * a snapshot test that catches resource-ID changes
  * **Acceptance checks, run once by hand:**
    * the PR role cannot deploy
    * a merge deploys all stacks in dependency order
    * a deliberately broken resource rolls back and turns the run red
    * a failure in the second stack leaves the first stack updated, and the next good commit brings both in line
    * removing an export still in use fails at PR time, not at deploy
    * two quick merges deploy one after the other
    * no AWS access keys exist in GitHub secrets
  * **Reproducibility:** the README stands the whole pattern up from zero in a fresh account.
* **Out-of-Scope Non-Goals:**
  * automated recovery from partial multi-stack failure (the mixed state is accepted and fixed by the next good commit)
  * automating the two-deploy sequence for removing exports (it stays a documented manual sequence of two PRs)
  * running stacks in parallel with `--concurrency`
  * deploying only the stacks a PR changed (every deploy runs `--all`)
  * automated handling of `UPDATE_ROLLBACK_FAILED`, or drift detection on the app
  * alerting and monitoring beyond GitHub's built-in failure email
  * application-level rollback (Lambda aliases, CodeDeploy traffic shifting)
  * multiple environments, promotion between them, or manual approval gates
  * coordination between several engineers beyond one concurrency group, or merge queues
  * stateful resources such as DynamoDB tables and S3 buckets holding data
  * a least-privilege execution policy and permissions boundary (deferred but recorded)
  * automatic re-bootstrapping from CI

## Alternatives Weighed

* **Running `cdk deploy` from a laptop.** Rejected by author: this ties deployments to one machine and one person's credentials, which doesn't fit good DevOps practice or a team of engineers.
* **Automated rollback of Lambda code and data in this iteration.** Rejected by author: too early. This iteration only covers infrastructure deploy failures, which CloudFormation already rolls back.
* **Recovery from multi-stack partial failures, alerting, and monitoring in this iteration.** Rejected by author: deferred until the basic deploy pipeline exists.
* **Allowing only one application stack (proposed in the first review).** Rejected by author: real CDK projects commonly have several stacks that export and import values, so the pipeline must handle that from the start.
* **CDK Pipelines (AWS CodePipeline).**
  * Not chosen for this iteration. This was the reviewers' assessment; the author has not decided.
  * It updates its own pipeline and keeps AWS credentials out of GitHub.
  * It has an ongoing cost, slower CodeBuild runs, and work split between GitHub and the AWS console.
  * It still needs GitHub Actions or CodeBuild to show the diff on PRs.
  * Fits later, when there are several accounts or a compliance need for AWS-side control.
* **cdk-pipelines-github (`GitHubWorkflow` from cdklabs).**
  * Not chosen for this iteration. This was the reviewers' assessment; the author has not decided.
  * It generates workflow YAML from CDK Stages, but the generated files are committed and awkward to customize.
  * It has no built-in PR diff.
  * **[verify]** Its maintenance status.
  * Worth another look when multi-environment promotion arrives.
* **AWS SAM or plain CloudFormation.**
  * Not recommended by reviewers.
  * It would be simpler for one serverless stack, but it gives up CDK, which was chosen for the team pattern.
* **Giving the GitHub role direct deploy permissions (`CliCredentialsStackSynthesizer`).**
  * Not recommended by reviewers.
  * Switching back later changes every stack's generated output.

## Key Decisions & Staging for Next Steps

**Decided during ideation:**

1. The scope is the most basic unit: one CDK app, GitHub Actions, one account, and CloudFormation's own rollback.
2. Deployment runs on GitHub Actions and signs in to AWS through OIDC with no stored keys.
3. Deploy failures are handled only by CloudFormation's per-stack rollback, plus a red run.
4. Bootstrap and trust setup are applied by hand as the documented exception.
5. The pattern is designed to be copied by a team, and the personal account is one instance of it.
6. One app may contain several stacks with cross-stack references. Deploys run `cdk deploy --all`. A partial failure across stacks is accepted and fixed by the next good commit.

**Open decisions to settle before or during `/egm-draft`:**

1. **Default branch name.** The repo is currently on `trunk`, while the concept says `main`. The workflow trigger and the trust policy must use the real name.
2. **Trust claim format.** A GitHub Environment (`environment:production`) or a branch ref (`ref:refs/heads/<branch>`).
3. **PR role access.** Use CDK's broad lookup role, or a small custom read policy.
4. **Trust layer format.** A plain CloudFormation template or a separate small CDK app.
5. **Bootstrap settings.** The qualifier (default `hnb659fds` or a custom one) and the execution policy (admin now, recorded in an ADR).
6. **Region.**
7. **Synth on deploy.** Re-run synth on the default branch, or deploy the exact `cdk.out` built earlier.
8. **Where the PR diff appears.** A PR comment or the job summary.
9. **Test runner.** Jest or Vitest.
10. **Recovering a failed first create.** Whether a stack in `ROLLBACK_COMPLETE` recovers on the next deploy without manual cleanup. Settle this with an acceptance test.
11. **Boundary for stateful resources.** With several stacks allowed, stateful resources can go in their own stack from the start. Moving a resource between stacks later means replacing it. Decide before adding the first stateful resource.
12. **How stacks share values.** Strong references (the CDK default, with the two-deploy cost), weak references (if the pinned CDK version supports them), or SSM parameters. Decide before the second stack is written.
13. **Export check.** An offline test against a committed list, or a live check against the account's exports and imports.

**To verify against current docs:**

* the `cdk diff` change-set default and the flags to turn off change sets and lookups
* the lookup role's managed policy
* the GitHub OIDC `sub` formats and Environment availability on the repo's plan
* the 1-hour cap on chained role sessions
* the one-OIDC-provider-per-issuer limit per account
* the CloudFormation per-stack resource limit
* how the CLI handles a stack in `ROLLBACK_COMPLETE`
* the maintenance status of cdk-pipelines-github and existing diff-comment actions
* which `aws-cdk-lib` release added weak cross-stack references (`Fn::GetStackOutput`, `ReferenceStrength`)
* the default value of `cdk deploy --concurrency`
