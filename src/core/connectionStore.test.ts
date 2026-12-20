import { test } from 'node:test';
import * as assert from 'node:assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ConnectionStore } from './connectionStore';

const cipher = { encrypt: (s: string) => 'enc:' + s.split('').reverse().join(''), decrypt: (s: string) => s.slice(4).split('').reverse().join('') };
const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'botlens-')), 'c.json');

test('secret is encrypted on disk and hidden from public view', () => {
  const f = tmp();
  const s = new ConnectionStore(f, cipher);
  const c = s.create({ kind: 'discord-bot', name: 'Bot', secret: 'TOKEN123' });
  assert.equal(c.hasSecret, true);
  assert.ok(!('secret' in c));
  assert.ok(!fs.readFileSync(f, 'utf8').includes('TOKEN123'));
  assert.equal(s.secret(c.id), 'TOKEN123');
});

test('persists, updates and removes', () => {
  const f = tmp();
  const s = new ConnectionStore(f, cipher);
  const c = s.create({ kind: 'llm', name: 'A', config: { model: 'x' } });
  s.update(c.id, { name: 'B', config: { vendor: 'openai' } });
  const s2 = new ConnectionStore(f, cipher);
  assert.equal(s2.get(c.id)?.name, 'B');
  assert.deepEqual(s2.get(c.id)?.config, { model: 'x', vendor: 'openai' });
  assert.equal(s2.remove(c.id), true);
  assert.equal(s2.list().length, 0);
});
