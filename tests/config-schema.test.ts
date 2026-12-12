import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import ts from 'typescript';

const schemaPath = '../schemas/pageprobe.config.schema.json';
function readConfigKeys(): string[] {
  const text = readFileSync(new URL('../src/types.ts', import.meta.url), 'utf8');
  const source = ts.createSourceFile('types.ts', text, ts.ScriptTarget.Latest);
  const config = source.statements.find(
    (node): node is ts.InterfaceDeclaration =>
      ts.isInterfaceDeclaration(node) && node.name.text === 'PageprobeConfig',
  );
  if (!config) throw new Error('PageprobeConfig interface not found');
  return config.members.filter(ts.isPropertySignature).map((member) => member.name.getText(source));
}

describe('editor configuration schema', () => {
  it('ships a schema covering the full configuration type', () => {
    const schema = JSON.parse(readFileSync(new URL(schemaPath, import.meta.url), 'utf8'));
    const manifest = JSON.parse(
      readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
    );
    expect(schema.type).toBe('object');
    expect(Object.keys(schema.properties).sort()).toEqual(
      ['$schema', ...readConfigKeys()].sort(),
    );
    expect(manifest.files).toContain('schemas');
  });
});
