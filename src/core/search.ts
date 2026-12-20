import * as fs from 'fs';
import * as path from 'path';

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export interface SearchHit { dir: string; file: string; snippet: string; channel: string; startedAt: number }

/** Case- and diacritics-insensitive search; a paragraph matches when it contains every word of the query. */
export function searchRecordings(root: string, query: string, limit = 100): SearchHit[] {
  const terms = norm(query).split(/\s+/).filter(Boolean);
  if (!terms.length || !fs.existsSync(root)) return [];
  const hits: SearchHit[] = [];
  for (const name of fs.readdirSync(root).sort().reverse()) {
    const dir = path.join(root, name);
    let meta: any = {};
    try { meta = JSON.parse(fs.readFileSync(path.join(dir, 'meeting.json'), 'utf8')); } catch { continue; }
    for (const file of ['transcript.md', 'report.md']) {
      let text = '';
      try { text = fs.readFileSync(path.join(dir, file), 'utf8'); } catch { continue; }
      for (const para of text.split(/\n\s*\n/)) {
        const n = norm(para);
        if (terms.every(t => n.includes(t))) {
          hits.push({ dir, file, snippet: para.trim().slice(0, 400), channel: meta.channel ?? '', startedAt: meta.startedAt ?? 0 });
          if (hits.length >= limit) return hits;
        }
      }
    }
  }
  return hits;
}
