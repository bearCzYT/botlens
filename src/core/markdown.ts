/** Minimal, dependency-free Markdown -> HTML (headings, emphasis, code, lists, quotes, tables, links). Input is escaped. */
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function inline(s: string): string {
  return esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2">$1</a>');
}

export function markdownToHtml(md: string): string {
  const lines = md.replace(/\r/g, '').split('\n');
  const out: string[] = [];
  let list: 'ul' | 'ol' | null = null, para: string[] = [], code = false, table: string[] = [];
  const flushPara = () => { if (para.length) { out.push(`<p>${inline(para.join(' '))}</p>`); para = []; } };
  const flushList = () => { if (list) { out.push(`</${list}>`); list = null; } };
  const flushTable = () => {
    if (!table.length) return;
    const rows = table.filter(r => !/^\s*\|?\s*:?-{2,}/.test(r)).map(r => r.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim()));
    out.push('<table>' + rows.map((r, i) => `<tr>${r.map(c => `<${i ? 'td' : 'th'}>${inline(c)}</${i ? 'td' : 'th'}>`).join('')}</tr>`).join('') + '</table>');
    table = [];
  };
  for (const raw of lines) {
    if (raw.startsWith('```')) { flushPara(); flushList(); flushTable(); out.push(code ? '</pre>' : '<pre>'); code = !code; continue; }
    if (code) { out.push(esc(raw)); continue; }
    if (/^\s*\|.*\|\s*$/.test(raw)) { flushPara(); flushList(); table.push(raw); continue; } else flushTable();
    let m: RegExpMatchArray | null;
    if (!raw.trim()) { flushPara(); flushList(); continue; }
    if ((m = raw.match(/^(#{1,6})\s+(.*)$/))) { flushPara(); flushList(); out.push(`<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`); continue; }
    if (/^(-{3,}|\*{3,})$/.test(raw.trim())) { flushPara(); flushList(); out.push('<hr>'); continue; }
    if ((m = raw.match(/^>\s?(.*)$/))) { flushPara(); flushList(); out.push(`<blockquote>${inline(m[1])}</blockquote>`); continue; }
    if ((m = raw.match(/^\s*([-*]|\d+\.)\s+(.*)$/))) {
      flushPara();
      const kind = /\d/.test(m[1]) ? 'ol' : 'ul';
      if (list !== kind) { flushList(); out.push(`<${kind}>`); list = kind; }
      out.push(`<li>${inline(m[2])}</li>`); continue;
    }
    flushList(); para.push(raw.trim());
  }
  flushPara(); flushList(); flushTable();
  if (code) out.push('</pre>');
  return out.join('\n');
}

export const PRINT_CSS = `body{font-family:Segoe UI,Arial,sans-serif;font-size:11pt;line-height:1.5;color:#111;margin:0}
h1,h2,h3{margin:1.1em 0 .4em}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ccc;padding:4px 8px;text-align:left}
pre,code{font-family:Consolas,monospace;background:#f3f3f3}pre{padding:8px;white-space:pre-wrap}blockquote{border-left:3px solid #aaa;margin-left:0;padding-left:12px;color:#444}`;
