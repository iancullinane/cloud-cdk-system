import { Stack, StackProps } from 'aws-cdk-lib';
import * as sns from 'aws-cdk-lib/aws-sns';
import { Construct } from 'constructs';

/** Placeholder shared resources. The topic is consumed by ServiceStack, which creates a cross-stack export. */
export class SharedStack extends Stack {
  public readonly topic: sns.ITopic;

  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);
    this.topic = new sns.Topic(this, 'Topic');
  }
}
