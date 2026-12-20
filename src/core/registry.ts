import * as fs from 'fs';
import * as path from 'path';
import { createHash } from 'crypto';

/** Official plugin catalogue (a separate repository, so the core download stays small). */
export const DEFAULT_REGISTRY = 'https://raw.githubusercontent.com/bearCzYT/botlens-plugins/main';

export interface RegistryPlugin {
  id: string; name: string; version: string; description: string; apiVersion: number;
  requires?: string[];
  files: { path: string; sha256: string }[];
}
export interface Registry { version: 1; plugins: RegistryPlugin[] }
export interface InstalledMeta { id: string; version: string; source: string; installedAt: number; files: { path: string; sha256: string }[] }

export const sha256 = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');
const isUrl = (s: string) => /^https?:\/\//i.test(s);

/** `base` is an https URL (raw GitHub) or a local directory (for development). */
async function readSource(base: string, rel: string): Promise<Buffer> {
  if (isUrl(base)) {
    const r = await fetch(`${base.replace(/\/+$/, '')}/${rel}`, { headers: { 'user-agent': 'botlens' } });
    if (!r.ok) throw new Error(`Download failed (${r.status}): ${rel}`);
    return Buffer.from(await r.arrayBuffer());
  }
  return fs.readFileSync(path.join(base, rel));
}

export async function fetchRegistry(base: string): Promise<Registry> {
  const r = JSON.parse((await readSource(base, 'registry.json')).toString('utf8')) as Registry;
  if (r.version !== 1 || !Array.isArray(r.plugins)) throw new Error('Unsupported registry format');
  return r;
}

const SAFE_PATH = /^[\w.-]+(\/[\w.-]+)*$/;

/** Downloads every file, verifies its SHA-256 against the registry, then atomically moves it into place. */
export async function installFromRegistry(base: string, entry: RegistryPlugin, pluginsRoot: string): Promise<void> {
  const tmp = path.join(pluginsRoot, `.tmp-${entry.id}-${Date.now()}`);
  fs.mkdirSync(tmp, { recursive: true });
  try {
    for (const f of entry.files) {
      if (!SAFE_PATH.test(f.path) || f.path.includes('..')) throw new Error(`Unsafe path in registry: ${f.path}`);
      const data = await readSource(base, `plugins/${entry.id}/${f.path}`);
      if (sha256(data) !== f.sha256) throw new Error(`Checksum mismatch for ${entry.id}/${f.path}; install aborted`);
      const dest = path.join(tmp, f.path);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, data);
    }
    const meta: InstalledMeta = { id: entry.id, version: entry.version, source: base, installedAt: Date.now(), files: entry.files };
    fs.writeFileSync(path.join(tmp, '.installed.json'), JSON.stringify(meta, null, 2));
    const final = path.join(pluginsRoot, entry.id);
    fs.rmSync(final, { recursive: true, force: true });
    fs.renameSync(tmp, final);
  } catch (e) {
    fs.rmSync(tmp, { recursive: true, force: true });
    throw e;
  }
}

/** True when the installed files still match the hashes recorded at install time. */
export function verifyInstalled(dir: string): { ok: boolean; meta?: InstalledMeta } {
  try {
    const meta: InstalledMeta = JSON.parse(fs.readFileSync(path.join(dir, '.installed.json'), 'utf8'));
    const ok = meta.files.every(f => sha256(fs.readFileSync(path.join(dir, f.path))) === f.sha256);
    return { ok, meta };
  } catch { return { ok: false }; }
}
