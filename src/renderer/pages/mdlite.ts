/** Tiny, escaping Markdown renderer for transcripts/reports (headings, lists, bold, italics, code). */
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export function markdownToHtmlLite(md: string): string {
  const inl = (s: string) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/\*([^*]+)\*/g, '<em>$1</em>');
  const out: string[] = []; let list = false;
  for (const line of md.split(/\r?\n/)) {
    const li = line.match(/^\s*[-*]\s+(.*)/);
    if (li) { if (!list) { out.push('<ul>'); list = true; } out.push(`<li>${inl(li[1])}</li>`); continue; }
    if (list) { out.push('</ul>'); list = false; }
    const hd = line.match(/^(#{1,4})\s+(.*)/);
    if (hd) out.push(`<h${hd[1].length + 1}>${inl(hd[2])}</h${hd[1].length + 1}>`);
    else if (line.trim()) out.push(`<p>${inl(line)}</p>`);
  }
  if (list) out.push('</ul>');
  return out.join('\n');
}
