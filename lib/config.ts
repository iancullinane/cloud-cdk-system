import { readFileSync } from 'fs';
import { join } from 'path';

export interface DeploymentConfig {
  readonly appName: string;
  readonly stageName: string;
  readonly account: string;
  readonly region: string;
  readonly githubOwner: string;
  readonly githubRepo: string;
}

const NAME = /^[a-z][a-z0-9-]{0,19}$/;

const RULES: Record<keyof DeploymentConfig, RegExp> = {
  appName: NAME,
  stageName: NAME,
  account: /^\d{12}$/,
  region: /^[a-z]{2}(-[a-z]+)+-\d$/,
  githubOwner: /^.+$/,
  githubRepo: /^.+$/,
};

export function validateConfig(raw: unknown): DeploymentConfig {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error('Deployment config must be a JSON object');
  }
  const obj = raw as Record<string, unknown>;

  const unknown = Object.keys(obj).filter((k) => !(k in RULES));
  if (unknown.length > 0) {
    throw new Error(`Unknown deployment config field(s): ${unknown.join(', ')}`);
  }

  for (const [field, rule] of Object.entries(RULES)) {
    const value = obj[field];
    if (value === undefined) {
      throw new Error(`Deployment config is missing field: ${field}`);
    }
    if (typeof value !== 'string' || !rule.test(value)) {
      throw new Error(`Deployment config field ${field} is invalid: ${JSON.stringify(value)} (must match ${rule})`);
    }
  }

  return obj as unknown as DeploymentConfig;
}

export function loadConfig(path: string = join(__dirname, '..', 'config', 'deployment.json')): DeploymentConfig {
  return validateConfig(JSON.parse(readFileSync(path, 'utf8')));
}
