import { App } from 'aws-cdk-lib';
import { AppStage } from './app-stage';
import { DeploymentConfig } from './config';

export function buildApp(config: DeploymentConfig): { app: App; stage: AppStage } {
  const app = new App();
  const stage = new AppStage(app, config.stageName, {
    config,
    env: { account: config.account, region: config.region },
  });
  return { app, stage };
}
