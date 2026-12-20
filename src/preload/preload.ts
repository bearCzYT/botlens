import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('botlens', {
  async call(name: string, args?: unknown): Promise<any> {
    const r = await ipcRenderer.invoke('core', name, args);
    if (!r.ok) throw new Error(r.error);
    return r.value;
  },
  onEvent(fn: (event: string, payload: any) => void): void {
    ipcRenderer.on('bus', (_e, ev, payload) => fn(ev, payload));
  },
});
