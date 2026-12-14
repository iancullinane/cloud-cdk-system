# cloud-cdk-system

One CDK app (TypeScript) with two stacks that share a value through a
CloudFormation export, deployed to one AWS account by GitHub Actions.

*   **Pull requests** build and test with no AWS credentials, then post a
    `cdk diff` against the account as one PR comment. PR runs can read the
    account but cannot change it.
*   **Merges to `trunk`** build the app once with no credentials, then deploy
    that exact build (`cdk.out`) with a role only `trunk` can assume. Stacks
    deploy one at a time, shared before service. Deploys never overlap, and a
    run for a commit that is no longer the head of `trunk` skips itself.
*   **A failed deploy** is rolled back by CloudFormation. Everything else is in
    the [runbook](docs/runbook.md).

App stacks are deployed only by the deploy workflow. Nobody runs
`cdk deploy` for them from a laptop. The manual steps below are the only
exceptions, and they touch only the CDK bootstrap and the trust layer.

Design: [docs/designs/github-actions-cdk-deployment/design.md](docs/designs/github-actions-cdk-deployment/design.md). All designs: [docs/designs/](docs/designs/README.md).

## What is where

```text
GitHub repository (trunk protected)
├── config/deployment.json        account, region, GitHub owner/repo, app and stage names
├── bin/app.ts                    entry point: buildApp(loadConfig())
├── lib/                          config loader, buildApp, AppStage, SharedStack, ServiceStack
├── lambda/handler.ts             placeholder Lambda function
├── test/                         Jest: config, app, snapshot, trust layer, workflows, scripts, docs
├── bootstrap/github-oidc.yaml    trust layer, applied by hand, never by CI
├── scripts/                      post-diff-comment.sh, check-stale-run.sh
├── docs/runbook.md               failed-deploy runbook
├── docs/designs/                 one folder per design: brief, design, review reports
└── .github/workflows/
    ├── build.yml                 reusable: npm ci, build, test, synth (no AWS credentials), upload cdk.out
    ├── pr.yml                    on pull_request: lint → build → diff → comment
    └── deploy.yml                on push to trunk: build → deploy

AWS account (one region)
├── CDKToolkit stack              from `cdk bootstrap` (default qualifier hnb659fds)
├── <app>-github-oidc stack       from bootstrap/github-oidc.yaml
│   ├── <app>-github-pr           trusts pull_request runs; may assume the CDK lookup role only
│   └── <app>-github-deploy       trusts refs/heads/trunk; may assume lookup, deploy, file-publishing
└── App stacks (deployed by the pipeline)
    ├── <app>-<stage>-shared      SNS topic, exported
    └── <app>-<stage>-service     Lambda function that imports the topic ARN
```

## Working locally

```bash
npm ci
npm run build      # type-check
npm test           # unit tests and template snapshots
npm run synth      # writes cdk.out; never looks anything up in AWS
```

If a change alters a template on purpose, update the snapshots with
`npx jest -u` and read the snapshot diff in the PR. A removed `Export` means
the change needs two PRs: see [Removing a shared value](docs/runbook.md#removing-a-shared-value).

## Setup (once per account, region and repository)

You need: Node (version in `.nvmrc`), the AWS CLI v2 with admin credentials
for the target account, the GitHub CLI (`gh`) logged in as the repository
owner, and `jq`.

**Private repositories:** branch protection, which is what stops anyone
deploying without a PR, needs GitHub Pro, Team or Enterprise for a private
repository. On GitHub Free, make the repository public or accept that anyone
with push access can deploy.

### 1. Fill in the config

Replace the placeholders in `config/deployment.json`: `appName` and
`stageName` (lowercase, start with a letter, up to 20 characters), the 12-digit
`account`, the `region`, and `githubOwner` / `githubRepo`. Run `npm test` and
`npm run synth` to check it, then update the snapshots (`npx jest -u`), because
the names and tags change.

Load the values for the commands below:

```bash
ACCOUNT=$(jq -r .account config/deployment.json)
REGION=$(jq -r .region config/deployment.json)
APP=$(jq -r .appName config/deployment.json)
OWNER=$(jq -r .githubOwner config/deployment.json)
REPO=$(jq -r .githubRepo config/deployment.json)
```

### 2. Check the AWS account

```bash
aws sts get-caller-identity --query Account --output text   # must print $ACCOUNT
```

### 3. Bootstrap CDK

```bash
npx cdk bootstrap "aws://$ACCOUNT/$REGION"
```

This uses the default qualifier (`hnb659fds`) and the default execution policy
(admin), which the trust layer expects. Re-run it when a CDK upgrade asks for a
newer bootstrap version.

### 4. Check for an existing GitHub OIDC provider

An account can have only one provider for `token.actions.githubusercontent.com`.

```bash
EXISTING=$(aws iam list-open-id-connect-providers \
  --query "OpenIDConnectProviderList[?ends_with(Arn, '/token.actions.githubusercontent.com')].Arn" \
  --output text)
if [ -n "$EXISTING" ]; then CREATE=false; else CREATE=true; fi
echo "CreateOidcProvider=$CREATE"
```

If `CREATE=false`, the provider belongs to something else (another app's
trust stack, for example). Deleting that owner removes the provider and breaks
this app's deploys too.

### 5. Apply the trust layer

```bash
aws cloudformation deploy --template-file bootstrap/github-oidc.yaml \
  --stack-name "$APP-github-oidc" --capabilities CAPABILITY_NAMED_IAM \
  --region "$REGION" \
  --parameter-overrides AppName="$APP" GitHubOwner="$OWNER" GitHubRepo="$REPO" CreateOidcProvider="$CREATE"
```

The workflows build the role ARNs from `config/deployment.json`; there are no
GitHub secrets or variables to set. Re-run this step when
`bootstrap/github-oidc.yaml` changes, or after the repository is renamed or
transferred.

### 6. Push `trunk` and make it the default branch

The first push to `trunk` runs the first deploy.

```bash
git push -u origin trunk          # or: gh repo create "$OWNER/$REPO" --source . --push
gh repo edit "$OWNER/$REPO" --default-branch trunk
```

Watch it with `gh run watch`. Both stacks should end `CREATE_COMPLETE`.

### 7. Protect `trunk`

Required status checks: `lint`, `build / build` and `diff`. A `diff` job
skipped for a pull request from a fork counts as passing.

```bash
gh api -X PUT "repos/$OWNER/$REPO/branches/trunk/protection" --input - <<'EOF'
{
  "required_status_checks": { "strict": true, "contexts": ["lint", "build / build", "diff"] },
  "enforce_admins": true,
  "required_pull_request_reviews": { "required_approving_review_count": 0 },
  "restrictions": null,
  "allow_force_pushes": false,
  "allow_deletions": false
}
EOF
```

`required_approving_review_count` is 0 so a single owner can merge their own
PRs. For a team, raise it to 1 or more.

## After setup

*   Every change goes through a PR. The PR comment shows what will change in
    AWS; the deploy log shows it again just before deploying.
*   To undo a change, merge a revert. Re-running an old deploy run does nothing:
    it skips because it is no longer the head of `trunk`.
*   When a deploy fails, follow the [runbook](docs/runbook.md).
*   The manual acceptance checks (PRs cannot deploy, one deploy at a time,
    partial failure and revert, traceability) are listed under "Verification
    Plan" in the design.
