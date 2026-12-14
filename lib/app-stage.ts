import { Stage, StageProps, Tags } from 'aws-cdk-lib';
import { Construct } from 'constructs';
import { DeploymentConfig } from './config';
import { ServiceStack } from './service-stack';
import { SharedStack } from './shared-stack';

export interface AppStageProps extends StageProps {
  readonly config: DeploymentConfig;
}

export class AppStage extends Stage {
  constructor(scope: Construct, id: string, props: AppStageProps) {
    super(scope, id, props);
    const { appName, stageName, githubOwner, githubRepo } = props.config;

    // Explicit stack names: CloudFormation names never depend on construct paths.
    const shared = new SharedStack(this, 'Shared', { stackName: `${appName}-${stageName}-shared` });
    new ServiceStack(this, 'Service', {
      stackName: `${appName}-${stageName}-service`,
      topic: shared.topic,
    });

    // No commit-SHA tag: tags propagate to resources, so a per-commit tag would update every resource on every deploy.
    Tags.of(this).add('app', appName);
    Tags.of(this).add('stage', stageName);
    Tags.of(this).add('repo', `${githubOwner}/${githubRepo}`);
  }
}
