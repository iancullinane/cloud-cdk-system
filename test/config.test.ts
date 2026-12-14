import { loadConfig, validateConfig } from '../lib/config';

const valid = {
  appName: 'cdkapp',
  stageName: 'personal',
  account: '123456789012',
  region: 'us-east-1',
  githubOwner: 'some-owner',
  githubRepo: 'some-repo',
};

describe('validateConfig', () => {
  test('accepts a valid config and returns it typed', () => {
    expect(validateConfig({ ...valid })).toEqual(valid);
  });

  test.each(Object.keys(valid))('rejects a config missing %s, naming the field', (field) => {
    const raw: Record<string, unknown> = { ...valid };
    delete raw[field];
    expect(() => validateConfig(raw)).toThrow(field);
  });

  test('rejects unknown fields, naming them', () => {
    expect(() => validateConfig({ ...valid, defaultBranch: 'trunk' })).toThrow('defaultBranch');
  });

  test('rejects a non-object', () => {
    expect(() => validateConfig('nope')).toThrow();
    expect(() => validateConfig(null)).toThrow();
  });

  test('rejects account given as a number (leading zeros would be lost)', () => {
    expect(() => validateConfig({ ...valid, account: 123456789012 })).toThrow('account');
  });

  test.each([
    ['account', '12345678901'],
    ['account', '1234567890123'],
    ['account', '12345678901a'],
    ['region', 'useast1'],
    ['region', 'US-EAST-1'],
    ['appName', 'CdkApp'],
    ['appName', '1app'],
    ['appName', 'a'.repeat(21)],
    ['stageName', 'Personal'],
    ['stageName', 'has_underscore'],
    ['githubOwner', ''],
    ['githubRepo', ''],
  ])('rejects invalid %s value %p', (field, value) => {
    expect(() => validateConfig({ ...valid, [field]: value })).toThrow(field);
  });

  test.each([
    ['region', 'eu-west-2'],
    ['region', 'ap-southeast-1'],
    ['region', 'us-gov-west-1'],
    ['appName', 'a'.repeat(20)],
    ['stageName', 'dev-1'],
  ])('accepts valid %s value %p', (field, value) => {
    expect(validateConfig({ ...valid, [field]: value })).toEqual({ ...valid, [field]: value });
  });
});

describe('loadConfig', () => {
  test('reads and validates the committed config/deployment.json', () => {
    const config = loadConfig();
    expect(Object.keys(config).sort()).toEqual(Object.keys(valid).sort());
  });
});
