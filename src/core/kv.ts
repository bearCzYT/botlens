import * as fs from 'fs';
import * as path from 'path';

/** Tiny persisted key-value store for UI/app preferences (no secrets). */
export class KV {
  private data: Record<string, unknown> = {};
  constructor(private file: string) {
    try { this.data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* first run */ }
  }
  get<T = unknown>(key: string, fallback?: T): T { return (key in this.data ? this.data[key] : fallback) as T; }
  set(key: string, value: unknown): void {
    if (value === undefined || value === null) delete this.data[key]; else this.data[key] = value;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(this.data, null, 2));
  }
  all(): Record<string, unknown> { return { ...this.data }; }
  clear(): void { this.data = {}; fs.writeFileSync(this.file, '{}'); }
}
