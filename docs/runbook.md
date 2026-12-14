# Runbook: failed deploys

App stacks change only through `.github/workflows/deploy.yml`. CloudFormation's
own rollback is the only automatic recovery. This page covers everything else.

Unless a section says otherwise, the fix is a commit merged to `trunk` (a fix or
a `git revert`), not a change made by hand in AWS. The **repository owner** (who
holds AWS admin access) runs the AWS commands below; nobody else needs AWS
access.

Set these first. Every command below uses them:

```bash
APP=$(jq -r .appName config/deployment.json)
STAGE=$(jq -r .stageName config/deployment.json)
REGION=$(jq -r .region config/deployment.json)
export AWS_REGION=$REGION
SHARED="$APP-$STAGE-shared"
SERVICE="$APP-$STAGE-service"
```

## A deploy failed

1.  Open the failed run: `gh run list --workflow deploy.yml --branch trunk --limit 5`,
    then `gh run view <run-id> --log-failed`.
2.  Find the stack and resource. With `--progress events` the log prints one
    line per resource event; the first `CREATE_FAILED` or `UPDATE_FAILED` line
    names the resource and the reason.
3.  Check each stack's status:

    ```bash
    for s in "$SHARED" "$SERVICE"; do
      aws cloudformation describe-stacks --stack-name "$s" \
        --query 'Stacks[0].[StackName,StackStatus]' --output text
    done
    ```

4.  Read the failure reasons:

    ```bash
    aws cloudformation describe-stack-events --stack-name "$SERVICE" --max-items 50 \
      --query 'StackEvents[?contains(ResourceStatus, `FAILED`)].[Timestamp,LogicalResourceId,ResourceStatusReason]' \
      --output table
    ```

5.  Go to the section below that matches the status or error message.

**Revert first.** If the latest deploy run on `trunk` failed, open a revert PR
(`git revert <sha>`) unless the fix is a one-line change you are sure of. A
revert puts the stacks back to a known state; a hurried fix can fail again.

## A stack failed and rolled back

**Looks like:** the stack status is `UPDATE_ROLLBACK_COMPLETE`. The run is
failed. Stacks deployed earlier in the same run (for example the shared stack)
may already be updated; stacks after the failed one were not attempted.

**Do:** nothing in AWS. The stack is healthy at its previous version. Merge a
fix or a revert. The next deploy applies every stack again, in order.

## A new stack failed to create

**Looks like:** the stack status is `ROLLBACK_COMPLETE` (a first create that
failed). CloudFormation cannot update a stack in this state.

**Do:** merge the fix, or re-run the latest deploy once the cause is fixed. The
CDK CLI deletes a stack in `ROLLBACK_COMPLETE` or `ROLLBACK_FAILED` and creates
it again on the next deploy; the log says "previously failed creation. Deleting
it before attempting to re-create it". Delete it by hand only if that delete
fails (for example a resource the stack cannot delete):

```bash
aws cloudformation delete-stack --stack-name "$SERVICE"
aws cloudformation wait stack-delete-complete --stack-name "$SERVICE"
```

## A rollback failed

**Looks like:** the stack status is `UPDATE_ROLLBACK_FAILED`. Every later deploy
of this stack fails until it is fixed. The CDK CLI may log "Stack is in a paused
fail state" and try to finish the rollback itself; if the next run still fails,
do it by hand.

**Do:**

```bash
aws cloudformation continue-update-rollback --stack-name "$SERVICE"
aws cloudformation wait stack-rollback-complete --stack-name "$SERVICE"
```

If a resource cannot roll back (the events say why), fix the cause in AWS, or
skip it with `--resources-to-skip <LogicalResourceId>`. A skipped resource no
longer matches the template; the next deploy has to put it right. Then re-run
the latest deploy:

```bash
gh run rerun "$(gh run list --workflow deploy.yml --branch trunk --limit 1 --json databaseId --jq '.[0].databaseId')" --failed
```

## Export cannot be deleted or is in use

**Looks like:** an error that names an export and says it is `in use by` another stack, while removing it (for example `Export <name> cannot be deleted as it is in use by <stack>`).
A change removed a value that another stack still imports. The producing stack
rolled back.

**Do:** revert the change, then follow [Removing a shared value](#removing-a-shared-value).

## An export's value changed while in use

**Looks like:** an error that names an export and says it is `in use by` another stack, while updating it (for example `Cannot update export <name> as it is in use by <stack>`). A
change replaced a shared resource (for example a new logical ID or a property
that forces replacement), so its exported value changed.

**Do:** revert. Then, in separate PRs:

1.  Add the new resource next to the old one (new logical ID, so a new export)
    and point the consumer at the new one.
2.  After that deploys, remove the old resource and its export, following
    [Removing a shared value](#removing-a-shared-value).

## Trunk head was never deployed

**Looks like:** the newest deploy run failed in the build job, and older runs
were skipped as stale ("Skipped: <sha> superseded by <head>" in the job
summary). The latest commits on `trunk` are not in AWS.

**Do:** merge a fix. Every push to `trunk` deploys the head.

## Credentials expired during a deploy

**Looks like:** the run failed with `ExpiredToken` or similar after about an
hour, but CloudFormation may still be working.

**Do:** check the status before doing anything else. If it ends in
`_IN_PROGRESS`, wait:

```bash
aws cloudformation describe-stacks --stack-name "$SERVICE" --query 'Stacks[0].StackStatus' --output text
aws cloudformation wait stack-update-complete --stack-name "$SERVICE"
```

Then re-run the latest deploy (command in [A rollback failed](#a-rollback-failed))
to check that every stack matches `trunk`. If deploys keep running past an
hour, split the change into smaller PRs.

## Removing a shared value

A value one stack exports and another imports (here, the topic ARN that
`SharedStack` passes to `ServiceStack`) cannot be removed in one deploy.
CloudFormation refuses to delete an export that is still imported, and the
shared stack deploys first. Use two PRs:

1.  **PR 1: stop importing, keep exporting.**
    *   Remove the consumer's use of the value (for example, stop passing
        `topic` to `ServiceStack`).
    *   In `SharedStack`, keep the export alive explicitly:
        `this.exportValue(this.topic.topicArn);`
    *   The snapshot test fails because the service template no longer has the
        `Fn::ImportValue`. Check that the shared template's `Outputs` is
        unchanged, then update snapshots with `npx jest -u`.
    *   Merge. The deploy updates the service stack; the export stays.
2.  **PR 2: remove the export.**
    *   Delete the `exportValue` line (and the resource, if it is going away).
    *   The snapshot diff shows the `Outputs` entry removed. Update snapshots.
    *   Merge. Nothing imports the value now, so the export is deleted.

How to spot a missed step in review: a removed `Export` in the snapshot diff or
the PR diff comment, in a PR that does not also show an earlier PR having
removed the matching `Fn::ImportValue`.

## Tracing a change

Every AWS change made by a deploy can be traced to a commit, and back.

*   **AWS to commit.** CloudTrail records the deploy role's session name as
    `gh-<run_id>-<short_sha>`:

    ```bash
    aws cloudtrail lookup-events \
      --lookup-attributes AttributeKey=EventName,AttributeValue=AssumeRoleWithWebIdentity \
      --max-results 20 \
      --query 'Events[].CloudTrailEvent' --output text \
      | jq -r 'select(.requestParameters.roleArn | test("-github-deploy$")) | [.eventTime, .requestParameters.roleSessionName] | @tsv'
    ```

    Then `gh run view <run_id>` shows the commit, and the commit links to its PR.
*   **Commit to AWS.** `gh run list --workflow deploy.yml --commit <sha>` shows
    the deploy run for a commit. Its log has the `cdk diff` and the stack
    events.
*   **Stack events.** `describe-stack-events` (see [A deploy failed](#a-deploy-failed))
    timestamps line up with the run's deploy step.

## Renaming or transferring the repository

The deploy and PR roles trust one exact repository
(`repo:<owner>/<repo>:...`). After a rename or transfer, every PR diff and
deploy fails with `Not authorized to perform sts:AssumeRoleWithWebIdentity`
until the trust layer is updated.

1.  Rename or transfer the repository on GitHub.
2.  The repository owner re-applies the trust layer with the new names (README,
    setup step 5), using the new `GitHubOwner` and `GitHubRepo` values.
3.  Open a PR that updates `githubOwner` and `githubRepo` in
    `config/deployment.json`. The `repo` tag on every resource changes, so the
    snapshot test needs updating, and the deploy updates every stack's tags.
4.  Check that branch protection on `trunk` survived the move.
