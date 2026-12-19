// D-4: the accountability digest as its own CDK stack, separate from the Amplify app (Amplify Gen 3
// runs nothing on a schedule: troubleshooting-runtime.md). Daily EventBridge Scheduler -> Lambda ->
// backend Data API (service_role via amplifygen3:Connect) -> Amazon SES. No public endpoint.
import { join } from 'node:path';
import { CfnOutput, Duration, RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib';
import { Effect, PolicyStatement, Role, ServicePrincipal } from 'aws-cdk-lib/aws-iam';
import { Architecture, Runtime } from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction, OutputFormat } from 'aws-cdk-lib/aws-lambda-nodejs';
import { LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs';
import { CfnSchedule } from 'aws-cdk-lib/aws-scheduler';
import type { Construct } from 'constructs';

export type DigestStackProps = StackProps & {
  /** The backend URL (AMPLIFY_BACKEND_URL of the environment), from `aws amplifygen3 backend info`. */
  backendUrl: string;
  /** A verified SES identity (email address) the digest is sent from. */
  sender: string;
  /**
   * amplifygen3:Connect is allowed on this ARN (the backend branch, from
   * `aws amplifygen3 branch get --name <branch> -e <env>`). Default: every branch of
   * app/<appName>/environment/<envName> in this stack's account and region.
   */
  backendArn?: string;
  appName?: string;
  envName?: string;
  /** Daily schedule, UTC. */
  scheduleExpression?: string;
};

export class DigestStack extends Stack {
  constructor(scope: Construct, id: string, props: DigestStackProps) {
    super(scope, id, props);
    const { backendUrl, sender } = props;
    const backendArn =
      props.backendArn ??
      this.formatArn({
        service: 'amplifygen3',
        resource: 'app',
        resourceName: `${props.appName ?? 'deskmind'}/environment/${props.envName ?? 'preview'}/branch/*`,
      });

    const logGroup = new LogGroup(this, 'DigestLogs', {
      retention: RetentionDays.ONE_MONTH,
      removalPolicy: RemovalPolicy.DESTROY,
    });

    const fn = new NodejsFunction(this, 'DigestFunction', {
      entry: join(import.meta.dirname, '..', 'src', 'handler.ts'),
      handler: 'handler',
      runtime: Runtime.NODEJS_24_X,
      architecture: Architecture.ARM_64,
      timeout: Duration.seconds(60),
      memorySize: 256,
      logGroup,
      description: 'Deskmind daily digest: overdue, slipped and blocked tasks by email',
      environment: { BACKEND_URL: backendUrl, SENDER: sender },
      bundling: {
        format: OutputFormat.ESM,
        target: 'node24',
        minify: true,
        sourceMap: false,
        externalModules: [], // bundle the AWS SDK too, so the deployed code is the tested version
        banner: "import { createRequire } from 'module'; const require = createRequire(import.meta.url);",
      },
    });

    // service_role on the Deskmind backend only (T-04-20)
    fn.addToRolePolicy(new PolicyStatement({ effect: Effect.ALLOW, actions: ['amplifygen3:Connect'], resources: [backendArn] }));
    // Send only from the configured sender. The SES sandbox also authorizes each recipient identity,
    // so the resource is the account's identities and the condition pins the From address.
    fn.addToRolePolicy(
      new PolicyStatement({
        effect: Effect.ALLOW,
        actions: ['ses:SendEmail'],
        resources: [this.formatArn({ service: 'ses', resource: 'identity', resourceName: sender }), this.formatArn({ service: 'ses', resource: 'identity', resourceName: '*' })],
        conditions: { StringEquals: { 'ses:FromAddress': sender } },
      }),
    );
    // Read-only checks: sandbox status and whether a recipient is a verified identity
    fn.addToRolePolicy(new PolicyStatement({ effect: Effect.ALLOW, actions: ['ses:GetAccount'], resources: ['*'] }));
    fn.addToRolePolicy(
      new PolicyStatement({ effect: Effect.ALLOW, actions: ['ses:GetEmailIdentity'], resources: [this.formatArn({ service: 'ses', resource: 'identity', resourceName: '*' })] }),
    );

    // The scheduler's own role can invoke this function and nothing else
    const schedulerRole = new Role(this, 'DigestSchedulerRole', {
      assumedBy: new ServicePrincipal('scheduler.amazonaws.com', { conditions: { StringEquals: { 'aws:SourceAccount': this.account } } }),
      description: 'Lets EventBridge Scheduler invoke the Deskmind digest function only',
    });
    schedulerRole.addToPolicy(new PolicyStatement({ effect: Effect.ALLOW, actions: ['lambda:InvokeFunction'], resources: [fn.functionArn] }));

    const schedule = new CfnSchedule(this, 'DailyDigest', {
      description: 'Deskmind accountability digest, daily at 13:00 UTC',
      scheduleExpression: props.scheduleExpression ?? 'cron(0 13 * * ? *)',
      scheduleExpressionTimezone: 'UTC',
      flexibleTimeWindow: { mode: 'OFF' },
      state: 'ENABLED',
      target: {
        arn: fn.functionArn,
        roleArn: schedulerRole.roleArn,
        retryPolicy: { maximumRetryAttempts: 2, maximumEventAgeInSeconds: 3600 },
      },
    });

    new CfnOutput(this, 'FunctionName', { value: fn.functionName });
    new CfnOutput(this, 'ScheduleName', { value: schedule.ref });
    new CfnOutput(this, 'LogGroupName', { value: logGroup.logGroupName });
  }
}
