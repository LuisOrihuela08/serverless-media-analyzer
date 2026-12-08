import { Amplify } from 'aws-amplify';

const rawApiUrl = (import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '');
const userPoolId = (import.meta.env.VITE_COGNITO_USER_POOL_ID || '').trim();
const userPoolClientId = (import.meta.env.VITE_COGNITO_CLIENT_ID || '').trim();
const awsRegion = (import.meta.env.VITE_AWS_REGION || 'us-east-1').trim();

export const ENV = {
  apiUrl: rawApiUrl,
  userPoolId,
  userPoolClientId,
  awsRegion,
};

export const missingEnvVars = [
  !rawApiUrl && 'VITE_API_URL',
  !userPoolId && 'VITE_COGNITO_USER_POOL_ID',
  !userPoolClientId && 'VITE_COGNITO_CLIENT_ID',
].filter(Boolean);

export const isConfigured = missingEnvVars.length === 0;

let configured = false;

export function configureAmplify() {
  if (configured || !isConfigured) return;
  Amplify.configure({
    Auth: {
      Cognito: {
        userPoolId: ENV.userPoolId,
        userPoolClientId: ENV.userPoolClientId,
        loginWith: { email: true },
      },
    },
  });
  configured = true;
}
