type Api = { call(name: string, args?: unknown): Promise<any>; onEvent(fn: (e: string, p: any) => void): void };

export let api: Api = (window as any).botlens;
/** Demo mode swaps the backend for fake data. */
export const setApi = (a: Api) => { api = a; };

const listeners: Record<string, ((p: any) => void)[]> = {};
export const on = (e: string, f: (p: any) => void) => { (listeners[e] ??= []).push(f); };
export const startEvents = () => (window as any).botlens?.onEvent((e: string, p: any) => (listeners[e] ?? []).forEach(f => f(p)));
export const emitLocal = (e: string, p?: any) => (listeners[e] ?? []).forEach(f => f(p));

export const ui = {
  get: <T>(key: string, fallback?: T): Promise<T> => api.call('ui.get', { key, fallback }),
  set: (key: string, value: unknown) => api.call('ui.set', { key, value }),
};
