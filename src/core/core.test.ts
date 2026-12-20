import { test } from 'node:test';
import * as assert from 'node:assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { repairWav, wavHeader } from './audio';
import { searchRecordings } from './search';
import { renderTemplate, DEFAULT_TEMPLATES, buildValues } from './exports';
import { markdownToHtml } from './markdown';
import { installFromRegistry, sha256, verifyInstalled, fetchRegistry } from './registry';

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
  await installFromRegistry(src, reg.plugins[0], dst);
  assert.ok(verifyInstalled(path.join(dst, 'demo')).ok);
  fs.appendFileSync(path.join(dst, 'demo', 'index.js'), '//evil');
  assert.equal(verifyInstalled(path.join(dst, 'demo')).ok, false);
  fs.appendFileSync(path.join(pdir, 'index.js'), '//changed after registry was built');
  await assert.rejects(installFromRegistry(src, reg.plugins[0], tmp()), /Checksum mismatch/);
});
