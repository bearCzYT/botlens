import { h, icon } from './dom.js';
import { api } from './api.js';
import { hooks } from './hooks.js';
import type { Maps } from './types.js';

function fmtTimestamp(unix: number, style: string): string {
  const d = new Date(unix * 1000);
  const o = (x: Intl.DateTimeFormatOptions) => d.toLocaleString(undefined, x);
  switch (style) {
    case 't': return o({ timeStyle: 'short' });
    case 'T': return o({ timeStyle: 'medium' });
    case 'd': return o({ dateStyle: 'short' });
    case 'D': return o({ dateStyle: 'long' });
    case 'F': return o({ dateStyle: 'full', timeStyle: 'short' });
    case 'R': {
      const s = Math.round((d.getTime() - Date.now()) / 1000);
      const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
      for (const [u, n] of [['year', 31536000], ['month', 2592000], ['day', 86400], ['hour', 3600], ['minute', 60]] as const)
        if (Math.abs(s) >= n) return rtf.format(Math.round(s / n), u);
      return rtf.format(s, 'second');
    }
    default: return o({ dateStyle: 'long', timeStyle: 'short' });
  }
}

const INLINE = /(<@!?\d+>|<@&\d+>|<#\d+>|<a?:\w+:\d+>|<t:\d+(?::[tTdDfFR])?>|https?:\/\/[^\s<>]+|`[^`\n]+`|\*\*[^*\n]+\*\*|__[^_\n]+__|~~[^~\n]+~~|\*[^*\n]+\*|_[^_\n]+_|@everyone|@here)/g;

function inline(text: string, m: Maps, into: Node) {
  let last = 0;
  for (const x of text.matchAll(INLINE)) {
    const i = x.index ?? 0, t = x[0];
    if (i > last) into.appendChild(document.createTextNode(text.slice(last, i)));
    last = i + t.length;
    let mm: RegExpMatchArray | null;
    if ((mm = t.match(/^<@!?(\d+)>$/))) {
      const id = mm[1];
      into.appendChild(h('span', { class: 'mention user', title: 'Click to mention', onclick: () => hooks.insertIntoComposer(`<@${id}> `) }, '@' + (m.users[id] ?? 'unknown-user')));
    } else if ((mm = t.match(/^<@&(\d+)>$/))) {
      const r = m.roles[mm[1]];
      into.appendChild(h('span', { class: 'mention role', style: r?.color ? `color:${r.color};background:${r.color}22` : '' }, '@' + (r?.name ?? 'unknown-role')));
    } else if ((mm = t.match(/^<#(\d+)>$/))) {
      const id = mm[1], c = m.channels[id];
      into.appendChild(h('a', { class: 'mention channel', href: '#', title: 'Open channel', onclick: (e: Event) => { e.preventDefault(); hooks.goChannel(id); } },
        icon(c?.voice ? 'volume' : 'hash', 13), c?.name ?? 'unknown-channel'));
    } else if ((mm = t.match(/^<(a?):\w+:(\d+)>$/))) {
      into.appendChild(h('img', { class: 'emoji', src: `https://cdn.discordapp.com/emojis/${mm[2]}.${mm[1] ? 'gif' : 'webp'}?size=48`, alt: ':emoji:' }));
    } else if ((mm = t.match(/^<t:(\d+)(?::([tTdDfFR]))?>$/))) {
      into.appendChild(h('span', { class: 'mention ts' }, fmtTimestamp(Number(mm[1]), mm[2] ?? 'f')));
    } else if (t === '@everyone' || t === '@here') {
      into.appendChild(h('span', { class: 'mention role' }, t));
    } else if (t.startsWith('http')) {
      const url = t.replace(/[.,;:!?)\]]+$/, ''), rest = t.slice(url.length);
      into.appendChild(h('a', { class: 'link', href: url, title: url, onclick: (e: Event) => { e.preventDefault(); api.call('shell.openExternal', { url }).catch(() => {}); } }, url));
      if (rest) into.appendChild(document.createTextNode(rest));
    } else if (t.startsWith('`')) {
      into.appendChild(h('code', {}, t.slice(1, -1)));
    } else {
      const wrap = t.startsWith('**') ? 'strong' : t.startsWith('__') ? 'u' : t.startsWith('~~') ? 's' : 'em';
      const n = wrap === 'em' ? 1 : 2;
      const el = h(wrap); inline(t.slice(n, -n), m, el); into.appendChild(el);
    }
  }
  if (last < text.length) into.appendChild(document.createTextNode(text.slice(last)));
}

/** Discord-flavoured Markdown to DOM (never innerHTML, so message text cannot inject markup). */
export function renderContent(text: string, m: Maps): DocumentFragment {
  const frag = document.createDocumentFragment();
  let last = 0;
  for (const x of text.matchAll(/```(?:[\w+-]*\n)?([\s\S]*?)```/g)) {
    const i = x.index ?? 0;
    if (i > last) inline(text.slice(last, i), m, frag);
    frag.appendChild(h('pre', { class: 'codeblock' }, x[1].replace(/\n$/, '')));
    last = i + x[0].length;
  }
  if (last < text.length) inline(text.slice(last), m, frag);
  return frag;
}

export const emptyMaps = (): Maps => ({ users: {}, channels: {}, roles: {} });
