import { test } from 'node:test';
import * as assert from 'node:assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { repairWav, wavHeader } from './audio';
import { searchRecordings } from './search';
import { renderTemplate, DEFAULT_TEMPLATES, buildValues } from './exports';
import { markdownToHtml } from './markdown';
import { installFromRegistry, sha256, verifyFiles, fetchRegistry } from './registry';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'botlens-'));

test('repairWav derives data length from file size after a crash', () => {
  const f = path.join(tmp(), 'a.wav');
  fs.writeFileSync(f, Buffer.concat([wavHeader(0), Buffer.alloc(4800 * 4 + 3)]));
  assert.equal(repairWav(f), 4800 * 4);
  assert.equal(fs.readFileSync(f).readUInt32LE(40), 4800 * 4);
});

test('search ignores case and diacritics and needs all words', () => {
  const root = tmp(); const d = path.join(root, '2026-01-01');
  fs.mkdirSync(d);
  fs.writeFileSync(path.join(d, 'meeting.json'), JSON.stringify({ channel: 'Schůze', startedAt: 1 }));
  fs.writeFileSync(path.join(d, 'transcript.md'), '[00:00:01] **Ann:** Domluvili jsme termín schůzky.\n\n[00:00:09] **Bob:** Rozpočet je schválen.');
  assert.equal(searchRecordings(root, 'SCHUZKY termin').length, 1);
  assert.equal(searchRecordings(root, 'rozpocet termin').length, 0);
});

test('templates fill placeholders; unknown ones become empty', () => {
  assert.equal(renderTemplate('{{a}}-{{b}}', { a: '1' }), '1-');
  assert.ok(DEFAULT_TEMPLATES.length >= 3);
  const d = tmp(); fs.writeFileSync(path.join(d, 'meeting.json'), JSON.stringify({ channel: 'X', startedAt: 0, durationMs: 120000, tracks: [{ name: 'Ann' }] }));
  assert.equal(buildValues(d).speakers, 'Ann');
});

test('markdown renderer escapes HTML', () => {
  const h = markdownToHtml('# T\n\n<script>x</script> **b**\n\n- a\n- b');
  assert.ok(!h.includes('<script>') && h.includes('<h1>T</h1>') && h.includes('<li>a</li>') && h.includes('<strong>b</strong>'));
});

test('plugin install verifies checksums and refuses tampered files', async () => {
  const src = tmp(), dst = tmp();
  const pdir = path.join(src, 'plugins', 'demo'); fs.mkdirSync(pdir, { recursive: true });
  fs.writeFileSync(path.join(pdir, 'plugin.json'), '{"id":"demo"}'); fs.writeFileSync(path.join(pdir, 'index.js'), 'exports.activate=()=>{}');
  const files = ['plugin.json', 'index.js'].map(p => ({ path: p, sha256: sha256(fs.readFileSync(path.join(pdir, p))) }));
  fs.writeFileSync(path.join(src, 'registry.json'), JSON.stringify({ version: 1, plugins: [{ id: 'demo', name: 'd', version: '1', description: '', apiVersion: 1, files }] }));
  const reg = await fetchRegistry(src);
  const meta = await installFromRegistry(src, reg.plugins[0], dst);
  assert.ok(verifyFiles(path.join(dst, 'demo'), meta.files));
  fs.writeFileSync(path.join(dst, 'demo', 'extra.js'), 'x');
  assert.equal(verifyFiles(path.join(dst, 'demo'), meta.files), false, 'extra files are detected');
  fs.rmSync(path.join(dst, 'demo', 'extra.js'));
  fs.appendFileSync(path.join(dst, 'demo', 'index.js'), '//evil');
  assert.equal(verifyFiles(path.join(dst, 'demo'), meta.files), false);
  fs.appendFileSync(path.join(pdir, 'index.js'), '//changed after registry was built');
  await assert.rejects(installFromRegistry(src, reg.plugins[0], tmp()), /Checksum mismatch/);
});

import { PluginHost } from './pluginHost';
import { EventBus } from './eventBus';
import { ConnectionStore } from './connectionStore';
import { readJson } from './fsutil';

function hostIn(dataDir: string) {
  const store = new ConnectionStore(path.join(dataDir, 'c.json'), { encrypt: s => s, decrypt: s => s });
  return new PluginHost({ bus: new EventBus(), store, dataDir, outputDir: dataDir }, path.join(dataDir, 'state.json'));
}
const mkPlugin = (root: string, id: string, extra: Record<string, string> = {}) => {
  const d = path.join(root, 'plugins', id); fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'plugin.json'), JSON.stringify({ id, name: id, version: '1', apiVersion: 1 }));
  fs.writeFileSync(path.join(d, 'index.js'), 'exports.activate=()=>{ globalThis.__ran=(globalThis.__ran||[]).concat("' + id + '"); }');
  for (const [k, v] of Object.entries(extra)) fs.writeFileSync(path.join(d, k), v);
  return d;
};

test('a hand-copied plugin cannot vouch for itself with a forged .installed.json', async () => {
  const root = tmp(); (globalThis as any).__ran = [];
  mkPlugin(root, 'forged', { '.installed.json': JSON.stringify({ id: 'forged', files: [] }) });
  const h = hostIn(root); h.loadExternal();
  const p = h.list().find(x => x.id === 'forged')!;
  assert.equal(p.untrusted, true);
  await h.setEnabled('forged', true);
  assert.ok(!(globalThis as any).__ran.includes('forged'), 'untrusted code must not run');
});

test('trusting a plugin hashes every file; later changes make it untrusted again', async () => {
  const root = tmp(); (globalThis as any).__ran = [];
  const dir = mkPlugin(root, 'hand', { 'helper.js': 'exports.x=1' });
  let h = hostIn(root); h.loadExternal(); await h.trust('hand');
  h = hostIn(root); h.loadExternal();
  assert.equal(h.list().find(x => x.id === 'hand')!.untrusted, false);
  fs.writeFileSync(path.join(dir, 'helper.js'), 'exports.x=2');   // not the main file
  h = hostIn(root); h.loadExternal();
  assert.equal(h.list().find(x => x.id === 'hand')!.untrusted, true);
});

test('settings cannot be written for unknown plugin ids (path traversal)', () => {
  const root = tmp(); const h = hostIn(root);
  assert.throws(() => h.setSettings('../../evil', { a: 1 }), /Unknown plugin/);
});

test('registry rejects ids that are not plain folder names', async () => {
  await assert.rejects(installFromRegistry(tmp(), { id: '../x', name: '', version: '1', description: '', apiVersion: 1, files: [{ path: 'plugin.json', sha256: '' }] }, tmp()), /Invalid plugin id/);
});

test('a corrupt connections file is moved aside instead of being overwritten', () => {
  const d = tmp(); const f = path.join(d, 'c.json'); fs.writeFileSync(f, '{broken');
  const s = new ConnectionStore(f, { encrypt: x => x, decrypt: x => x });
  assert.equal(s.list().length, 0);
  assert.ok(fs.readdirSync(d).some(n => n.includes('.corrupt-')));
  assert.deepEqual(readJson(path.join(d, 'none.json'), { a: 1 }), { a: 1 });
});

test('markdown escapes quotes so links cannot break out of the href attribute', () => {
  const h = markdownToHtml('[x](https://a.b/"onmouseover="alert(1))');
  assert.ok(!h.includes('"onmouseover="'));
});
