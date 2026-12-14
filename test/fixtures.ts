import { DeploymentConfig } from '../lib/config';

export const testConfig: DeploymentConfig = {
  appName: 'testapp',
  stageName: 'test',
  account: '123456789012',
  region: 'eu-west-2',
  githubOwner: 'some-owner',
  githubRepo: 'some-repo',
};
