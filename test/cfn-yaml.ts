import { readFileSync } from 'fs';
import { parse, Tags } from 'yaml';

/** CloudFormation short-form intrinsics, mapped to their long JSON form. */
const scalar = (name: string, key: string) => ({
  tag: `!${name}`,
  resolve: (value: string) => ({ [key]: name === 'GetAtt' ? value.split('.') : value }),
});
const seq = (name: string, key: string) => ({
  tag: `!${name}`,
  collection: 'seq' as const,
  resolve: (value: { toJSON(): unknown }) => ({ [key]: value.toJSON() }),
});

const CFN_TAGS = [
  scalar('Ref', 'Ref'),
  scalar('Sub', 'Fn::Sub'),
  scalar('GetAtt', 'Fn::GetAtt'),
  seq('Sub', 'Fn::Sub'),
  seq('If', 'Fn::If'),
  seq('Equals', 'Fn::Equals'),
  seq('Join', 'Fn::Join'),
] as unknown as Tags;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function loadCfnYaml(path: string): any {
  return parse(readFileSync(path, 'utf8'), { customTags: CFN_TAGS });
}
