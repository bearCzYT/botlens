import { writeJsonAtomic, readJson } from './fsutil';

/** Tiny persisted key-value store for UI/app preferences (no secrets). */
export class KV {
  private data: Record<string, unknown> = {};
  constructor(private file: string) {
    this.data = readJson<Record<string, unknown>>(file, {});
  }
  get<T = unknown>(key: string, fallback?: T): T { return (key in this.data ? this.data[key] : fallback) as T; }
  set(key: string, value: unknown): void {
    if (value === undefined || value === null) delete this.data[key]; else this.data[key] = value;
    writeJsonAtomic(this.file, this.data);
  }
  all(): Record<string, unknown> { return { ...this.data }; }
  clear(): void { this.data = {}; writeJsonAtomic(this.file, {}); }
}
