import * as fs from 'fs';
import * as path from 'path';
import { randomUUID } from 'crypto';
import type { ConnectionInfo, ConnectionKind } from './types';

/** Encrypts secrets at rest. In the app this is backed by the OS keystore. */
export interface Cipher {
  encrypt(plain: string): string;
  decrypt(enc: string): string;
}

interface StoredConnection extends Omit<ConnectionInfo, 'hasSecret'> {
  secret?: string; // encrypted
}

export class ConnectionStore {
  private items: StoredConnection[] = [];

  constructor(private file: string, private cipher: Cipher) {
    if (fs.existsSync(file)) {
      try { this.items = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { this.items = []; }
    }
  }

  private save(): void {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(this.items, null, 2), 'utf8');
  }

  private pub(c: StoredConnection): ConnectionInfo {
    const { secret, ...rest } = c;
    return { ...rest, hasSecret: !!secret };
  }

  list(kind?: ConnectionKind): ConnectionInfo[] {
    return this.items.filter(c => !kind || c.kind === kind).map(c => this.pub(c));
  }

  get(id: string): ConnectionInfo | undefined {
    const c = this.items.find(i => i.id === id);
    return c && this.pub(c);
  }

  secret(id: string): string | undefined {
    const c = this.items.find(i => i.id === id);
    return c?.secret ? this.cipher.decrypt(c.secret) : undefined;
  }

  create(input: { kind: ConnectionKind; name: string; config?: Record<string, string>; secret?: string }): ConnectionInfo {
    const c: StoredConnection = {
      id: randomUUID(),
      kind: input.kind,
      name: input.name.trim() || 'Unnamed',
      config: input.config ?? {},
      createdAt: Date.now(),
      secret: input.secret ? this.cipher.encrypt(input.secret) : undefined,
    };
    this.items.push(c);
    this.save();
    return this.pub(c);
  }

  /** Update name/config; secret is replaced only when provided (non-empty). */
  update(id: string, patch: { name?: string; config?: Record<string, string>; secret?: string }): ConnectionInfo | undefined {
    const c = this.items.find(i => i.id === id);
    if (!c) return undefined;
    if (patch.name !== undefined) c.name = patch.name.trim() || c.name;
    if (patch.config) c.config = { ...c.config, ...patch.config };
    if (patch.secret) c.secret = this.cipher.encrypt(patch.secret);
    this.save();
    return this.pub(c);
  }

  remove(id: string): boolean {
    const n = this.items.length;
    this.items = this.items.filter(i => i.id !== id);
    if (this.items.length !== n) this.save();
    return this.items.length !== n;
  }

  clear(): void {
    this.items = [];
    this.save();
  }
}
