import { join } from 'path';
import { Stack, StackProps } from 'aws-cdk-lib';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import * as sns from 'aws-cdk-lib/aws-sns';
import { Construct } from 'constructs';

export interface ServiceStackProps extends StackProps {
  readonly topic: sns.ITopic;
}

/** Placeholder service. Must match the Node major in .nvmrc (enforced by test/app.test.ts). */
export const LAMBDA_RUNTIME = lambda.Runtime.NODEJS_26_X;

export class ServiceStack extends Stack {
  constructor(scope: Construct, id: string, props: ServiceStackProps) {
    super(scope, id, props);

    new NodejsFunction(this, 'Handler', {
      entry: join(__dirname, '..', 'lambda', 'handler.ts'),
      handler: 'handler',
      runtime: LAMBDA_RUNTIME,
      bundling: { forceDockerBundling: false },
      environment: { TOPIC_ARN: props.topic.topicArn },
    });
  }
}
