import * as fs from 'fs';
import * as path from 'path';

/** Writes JSON atomically (temp file + rename) so a crash never leaves a half-written file. */
export function writeJsonAtomic(file: string, data: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

/** Reads JSON; a corrupt file is moved aside (never silently overwritten) and `fallback` is returned. */
export function readJson<T>(file: string, fallback: T): T {
  let raw: string;
  try { raw = fs.readFileSync(file, 'utf8'); } catch { return fallback; }
  try { return JSON.parse(raw) as T; }
  catch {
    try { fs.renameSync(file, `${file}.corrupt-${Date.now()}`); } catch { /* ignore */ }
    return fallback;
  }
}

/** All files below `dir` (relative, forward slashes, sorted). */
export function listFiles(dir: string, base = ''): string[] {
  return fs.readdirSync(path.join(dir, base), { withFileTypes: true })
    .flatMap(e => e.isDirectory() ? listFiles(dir, `${base}${e.name}/`) : [`${base}${e.name}`]).sort();
}
