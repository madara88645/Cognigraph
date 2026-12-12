import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from "node:path";
import { tmpdir } from 'node:os';
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
test('build.py produces a single-file bundle with no local imports/exports left', () => {
  execFileSync('python3', [path.join(root, 'build.py')], { stdio: 'pipe' });
  const html = readFileSync(path.join(root, 'dist/index.html'), 'utf8');
  assert.ok(html.includes('<script type="importmap">'));
  assert.ok(!/^\s*import .* from ['"]\./m.test(html), 'local import survived');
  assert.ok(!/^\s*export /m.test(html), 'export survived');
  assert.ok(!html.includes('<!doctype') && !html.includes('<html'), 'must be body-only for the Artifact wrapper');
  assert.ok(html.length < 16 * 1024 * 1024);
});

test('the app and tour embed the same brain mark in the header and browser tab', (t) => {
  const out = mkdtempSync(path.join(tmpdir(), 'cognigraph-brand-'));
  t.after(() => rmSync(out, { recursive: true, force: true }));
  execFileSync('python3', [path.join(root, 'demo/build_demo.py'), '--out', out]);
  const mark = readFileSync(path.join(root, 'src/assets/cognigraph.svg'), 'base64');
  const src = 'data:image/svg+xml;base64,' + mark;
  for (const file of ['index.html', 'tour.html']) {
    const html = readFileSync(path.join(out, file), 'utf8');
    assert.equal(html.match(/<link rel="icon"[^>]*href="([^"]+)"/)?.[1], src, file);
    assert.equal(html.match(/<img class="(?:brand-)?mark"[^>]*src="([^"]+)"/)?.[1], src, file);
    assert.ok(!html.includes('{{cognigraph-mark}}'));
  }
});

test('bundle parses and has no duplicate top-level declarations (single shared scope)', () => {
  const html = readFileSync(path.join(root, 'dist/index.html'), 'utf8');
  const m = html.match(/<script type="module">\n([\s\S]*?)\n<\/script>\s*$/);
  assert.ok(m, 'module script not found');
  const js = m[1];
  const tmp = path.join(root, 'dist', '.bundle-check.mjs');
  require('node:fs').writeFileSync(tmp, js);
  execFileSync('node', ['--check', tmp], { stdio: 'pipe' });
  require('node:fs').unlinkSync(tmp);
  const names = new Map();
  for (const line of js.split('\n')) {
    const d = line.match(/^(?:async\s+)?(?:const|let|var|function|class)\s+([A-Za-z_$][\w$]*)/);
    if (d) names.set(d[1], (names.get(d[1]) || 0) + 1);
  }
  const dups = [...names].filter(([, n]) => n > 1).map(([k]) => k);
  assert.deepEqual(dups, [], `duplicate top-level names: ${dups.join(', ')}`);
  assert.ok(names.size > 100, `only ${names.size} top-level declarations found — detector broken?`);
});

test('build.py collapses multi-line local imports (no import survives)', () => {
  const html = readFileSync(path.join(root, 'dist/index.html'), 'utf8');
  assert.ok(!/^\s*import\s*\{[^}]*$/m.test(html), 'a multi-line import survived into the bundle');
});

test('build omits exported function docs but keeps notices, inline notes and shader text', () => {
  const sample = [
    '// SPDX-License-Identifier: MIT',
    '/** Remove this API description. */',
    'export function a() { /* keep the note */ }',
    '/** Another\n * description. */',
    'export async function b() {}',
    '/** Copyright (c) the author */',
    'export function c() {}',
    'const shader = `',
    '/** a shader description */',
    'void main() {}',
    '`;',
  ].join('\n');
  const result = execFileSync('python3', ['-B', '-c', [
    'import build, sys',
    'from unittest.mock import Mock',
    'source = Mock()',
    'source.read_text.return_value = sys.stdin.read()',
    'print(build.process_js(source)[1])',
  ].join('\n')], { cwd: root, input: sample, encoding: 'utf8' });
  assert.doesNotMatch(result, /Remove this API|Another/);
  assert.match(result, /SPDX-License-Identifier: MIT/);
  assert.match(result, /function a\(\).*keep the note/);
  assert.match(result, /async function b\(\)/);
  assert.match(result, /Copyright \(c\) the author/);
  assert.match(result, /a shader description/);
});
