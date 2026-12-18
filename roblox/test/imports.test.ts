import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import ts from 'typescript';
import { expect, it } from 'vitest';

const SRC = join(__dirname, '../src');
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : f.endsWith('.ts') ? [join(dir, f)] : []));

/** Files this one needs before it can load. Imports used only as types are dropped by the compiler. */
function needs(file: string): string[] {
  const src = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const body = src.statements.filter((s) => !ts.isImportDeclaration(s));
  const used = new Set<string>();
  const walk = (n: ts.Node): void => {
    if (ts.isTypeNode(n) && !ts.isExpressionWithTypeArguments(n)) return;
    if (ts.isInterfaceDeclaration(n)) return;
    if (ts.isIdentifier(n)) used.add(n.text);
    ts.forEachChild(n, walk);
  };
  body.forEach(walk);
  const out: string[] = [];
  for (const s of src.statements) {
    let spec: string | undefined;
    if (ts.isImportDeclaration(s)) {
      const c = s.importClause;
      const named = c?.namedBindings && ts.isNamedImports(c.namedBindings) ? c.namedBindings.elements : undefined;
      if (c?.isTypeOnly || (named && !c?.name && !named.some((e) => !e.isTypeOnly && used.has(e.name.text)))) continue;
      spec = (s.moduleSpecifier as ts.StringLiteral).text;
    } else if (ts.isExportDeclaration(s) && s.moduleSpecifier && !s.isTypeOnly) spec = (s.moduleSpecifier as ts.StringLiteral).text;
    if (spec === undefined) continue;
    const at = spec.startsWith('.') ? join(dirname(file), spec) : join(SRC, spec);
    for (const f of [`${at}.ts`, join(at, 'index.ts')]) if (existsSync(f)) out.push(f);
  }
  return out;
}

// Roblox refuses to load two modules that import each other, and everything that needs them with it.
it('has no modules that import each other in a circle', () => {
  const state = new Map<string, 'open' | 'done'>();
  const loops: string[] = [];
  const visit = (f: string, path: string[]): void => {
    if (state.get(f) === 'done') return;
    if (state.get(f) === 'open') {
      loops.push([...path.slice(path.indexOf(f)), f].map((x) => relative(SRC, x)).join(' -> '));
      return;
    }
    state.set(f, 'open');
    for (const n of needs(f)) visit(n, [...path, f]);
    state.set(f, 'done');
  };
  for (const f of files(SRC)) visit(f, []);
  expect(loops).toEqual([]);
});
