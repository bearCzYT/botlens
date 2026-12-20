import type { BusHandler, EventBusApi } from './types';

export class EventBus implements EventBusApi {
  private handlers = new Map<string, Set<BusHandler>>();
  private any = new Set<(event: string, payload: unknown) => void>();

  on(event: string, handler: BusHandler): () => void {
    let set = this.handlers.get(event);
    if (!set) this.handlers.set(event, (set = new Set()));
    set.add(handler);
    return () => set!.delete(handler);
  }

  /** Observe every event (used to forward events to the UI). */
  onAny(fn: (event: string, payload: unknown) => void): () => void {
    this.any.add(fn);
    return () => this.any.delete(fn);
  }

  emit(event: string, payload?: unknown): void {
    for (const h of this.handlers.get(event) ?? []) {
      try { h(payload); } catch (e) { console.error(`[bus] handler for ${event} failed`, e); }
    }
    for (const fn of this.any) {
      try { fn(event, payload); } catch { /* ignore */ }
    }
  }
}
