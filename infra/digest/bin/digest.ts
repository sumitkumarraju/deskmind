// CDK app for the Deskmind digest. Context values (no secrets):
//   backendUrl  the environment's backend URL (aws amplifygen3 backend info -e <env> --output json -> BackendUrl)
//   sender      a verified SES email identity
//   backendArn  optional: the backend branch ARN (aws amplifygen3 branch get --name <branch> -e <env>);
//               default: every branch of app/<app>/environment/<env> in this account and region
//   app, env    optional, default deskmind / preview
import { App } from 'aws-cdk-lib';
import { DigestStack } from '../lib/digest-stack.ts';

const app = new App();
const ctx = (k: string) => {
  const v: unknown = app.node.tryGetContext(k);
  return typeof v === 'string' && v.trim() ? v.trim() : undefined;
};

const backendUrl = ctx('backendUrl');
const sender = ctx('sender');
if (!backendUrl || !/^https:\/\/[^/\s]+\/?$/.test(backendUrl)) {
  throw new Error('Pass the backend URL: -c backendUrl=https://<backend host> (aws amplifygen3 backend info -e <env> --output json)');
}
if (!sender || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(sender)) {
  throw new Error('Pass a verified SES sender address: -c sender=<address>');
}

const region = process.env.CDK_DEFAULT_REGION ?? 'us-east-1';
const account = process.env.CDK_DEFAULT_ACCOUNT;

new DigestStack(app, 'DeskmindDigest', {
  env: { account, region },
  description: 'Deskmind daily accountability digest (EventBridge Scheduler, Lambda, SES)',
  backendUrl,
  sender,
  backendArn: ctx('backendArn'),
  appName: ctx('app'),
  envName: ctx('env'),
});
