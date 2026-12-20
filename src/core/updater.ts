import { autoUpdater } from 'electron-updater';
import type { EventBus } from './eventBus';

export interface UpdateState {
  status: 'idle' | 'checking' | 'available' | 'downloading' | 'ready' | 'none' | 'error' | 'unsupported';
  version?: string; percent?: number; error?: string; notes?: string; current: string;
}

/**
 * Updates come from GitHub Releases (latest.yml carries the SHA-512 of the installer, which
 * electron-updater verifies). Nothing is downloaded without the user pressing "Download".
 * The portable exe and dev runs cannot self-update, so they only report.
 */
export class Updater {
  state: UpdateState;
  private supported: boolean;
  constructor(private bus: EventBus, current: string, packaged: boolean) {
    this.state = { status: 'idle', current };
    this.supported = packaged && !process.env.PORTABLE_EXECUTABLE_DIR;
    if (!this.supported) this.state.status = 'unsupported';
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = false;
    autoUpdater.on('checking-for-update', () => this.set({ status: 'checking' }));
    autoUpdater.on('update-available', i => this.set({ status: 'available', version: i.version, notes: typeof i.releaseNotes === 'string' ? i.releaseNotes : undefined }));
    autoUpdater.on('update-not-available', () => this.set({ status: 'none' }));
    autoUpdater.on('download-progress', p => this.set({ status: 'downloading', percent: Math.round(p.percent) }));
    autoUpdater.on('update-downloaded', i => this.set({ status: 'ready', version: i.version }));
    autoUpdater.on('error', e => this.set({ status: 'error', error: String(e?.message ?? e).slice(0, 300) }));
  }
  private set(p: Partial<UpdateState>) { this.state = { ...this.state, error: undefined, ...p }; this.bus.emit('update.state', this.state); }
  async check(): Promise<UpdateState> {
    if (!this.supported) return this.state;
    try { await autoUpdater.checkForUpdates(); } catch (e) { this.set({ status: 'error', error: String((e as Error).message) }); }
    return this.state;
  }
  async download(): Promise<void> {
    if (this.supported && this.state.status === 'available') await autoUpdater.downloadUpdate();
  }
  install(): void { if (this.state.status === 'ready') autoUpdater.quitAndInstall(); }
}
