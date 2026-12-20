import { h, icon, modal, toast, guard } from './dom.js';
import { api } from './api.js';

type Field = { name: string; value: string; inline: boolean };
type Draft = {
  content: string; color: string; title: string; url: string; description: string; timestamp: boolean;
  authorName: string; authorUrl: string; authorIcon: string; thumbnail: string; image: string; footerText: string; footerIcon: string; fields: Field[];
};
const blank = (): Draft => ({ content: '', color: '#7c8cff', title: '', url: '', description: '', timestamp: false, authorName: '', authorUrl: '', authorIcon: '',
  thumbnail: '', image: '', footerText: '', footerIcon: '', fields: [] });

const toPayload = (d: Draft) => ({
  title: d.title, url: d.url, description: d.description, color: d.color, timestamp: d.timestamp, thumbnail: d.thumbnail, image: d.image,
  author: { name: d.authorName, url: d.authorUrl, icon_url: d.authorIcon }, footer: { text: d.footerText, icon_url: d.footerIcon }, fields: d.fields,
});
const fromPayload = (e: any, content = ''): Draft => ({
  content, color: typeof e.color === 'number' ? '#' + e.color.toString(16).padStart(6, '0') : (e.color || '#7c8cff'), title: e.title ?? '', url: e.url ?? '',
  description: e.description ?? '', timestamp: !!e.timestamp, authorName: e.author?.name ?? '', authorUrl: e.author?.url ?? '', authorIcon: e.author?.icon_url ?? '',
  thumbnail: typeof e.thumbnail === 'string' ? e.thumbnail : e.thumbnail?.url ?? '', image: typeof e.image === 'string' ? e.image : e.image?.url ?? '',
  footerText: e.footer?.text ?? '', footerIcon: e.footer?.icon_url ?? '', fields: (e.fields ?? []).map((f: any) => ({ name: f.name, value: f.value, inline: !!f.inline })),
});

/** Modal for composing and sending a rich embed (header, title, description, fields, image, footer, colour). */
export function openEmbedBuilder(channelId: string, channelName: string) {
  const d = blank();
  const { body, close } = modal(`Send embed to #${channelName}`, true);
  const preview = h('div', { class: 'embed-preview' });
  const form = h('div', { class: 'embed-form' });
  const jsonBox = h('textarea', { rows: 8, spellcheck: false, placeholder: 'Embed JSON (Discord API format) – edit and click "Apply JSON"' }) as HTMLTextAreaElement;

  const input = (label: string, key: keyof Draft, opts: { textarea?: boolean; ph?: string; type?: string } = {}) => {
    const el = (opts.textarea ? h('textarea', { rows: 4, placeholder: opts.ph ?? '' }) : h('input', { placeholder: opts.ph ?? '', type: opts.type ?? 'text' })) as HTMLInputElement;
    el.value = String(d[key] ?? '');
    el.oninput = () => { (d as any)[key] = el.value; draw(); };
    return h('div', {}, h('label', {}, label), el);
  };
  const fieldsBox = h('div');
  const drawFields = () => {
    fieldsBox.replaceChildren(...d.fields.map((f, i) => {
      const n = h('input', { placeholder: 'Field name', value: f.name }) as HTMLInputElement;
      const v = h('input', { placeholder: 'Field value', value: f.value }) as HTMLInputElement;
      const inl = h('input', { type: 'checkbox', checked: f.inline }) as HTMLInputElement;
      n.oninput = () => { f.name = n.value; draw(); }; v.oninput = () => { f.value = v.value; draw(); }; inl.onchange = () => { f.inline = inl.checked; draw(); };
      return h('div', { class: 'row', style: 'margin-bottom:6px' }, h('div', { class: 'grow' }, n), h('div', { class: 'grow' }, v),
        h('label', { class: 'check', style: 'margin:0' }, inl, 'inline'),
        h('button', { class: 'ghost', onclick: () => { d.fields.splice(i, 1); drawFields(); draw(); } }, icon('trash', 14)));
    }));
  };
  const color = h('input', { type: 'color', value: d.color, style: 'width:60px;padding:2px;height:36px' }) as HTMLInputElement;
  color.oninput = () => { d.color = color.value; draw(); };
  const ts = h('input', { type: 'checkbox' }) as HTMLInputElement;
  ts.onchange = () => { d.timestamp = ts.checked; draw(); };

  function draw() {
    const e = d;
    preview.replaceChildren(
      e.content ? h('div', { class: 'text', style: 'margin-bottom:8px' }, e.content) : "",
      h('div', { class: 'embed', style: `border-color:${e.color}` },
        e.authorName ? h('div', { class: 'ea' }, e.authorIcon ? h('img', { src: e.authorIcon, class: 'ei' }) : null, e.authorName) : null,
        e.title ? h('div', { class: 'et' }, e.title) : null,
        e.description ? h('div', { class: 'ed' }, e.description) : null,
        e.fields.length ? h('div', { class: 'efields' }, ...e.fields.filter(f => f.name || f.value).map(f =>
          h('div', { class: f.inline ? 'ef inline' : 'ef' }, h('b', {}, f.name), h('div', {}, f.value)))) : null,
        e.image ? h('img', { class: 'att', src: e.image }) : null,
        e.footerText || e.timestamp ? h('div', { class: 'efoot' }, e.footerIcon ? h('img', { src: e.footerIcon, class: 'ei' }) : null,
          [e.footerText, e.timestamp ? new Date().toLocaleString() : ''].filter(Boolean).join(' • ')) : null));
    jsonBox.value = JSON.stringify(toPayload(e), (_k, v) => (v === '' || v === false || (Array.isArray(v) && !v.length) ? undefined : v), 2);
  }

  form.append(input('Message text (optional)', 'content', { textarea: true }),
    h('div', { class: 'row' }, h('div', { class: 'grow' }, input('Title', 'title')), h('div', {}, h('label', {}, 'Colour'), color)),
    input('Title link (URL)', 'url'), input('Description (Markdown)', 'description', { textarea: true }),
    h('div', { class: 'row' }, h('div', { class: 'grow' }, input('Author name (header)', 'authorName')), h('div', { class: 'grow' }, input('Author icon URL', 'authorIcon'))),
    input('Author link (URL)', 'authorUrl'),
    h('div', { class: 'row' }, h('div', { class: 'grow' }, input('Image URL', 'image')), h('div', { class: 'grow' }, input('Thumbnail URL', 'thumbnail'))),
    h('label', {}, 'Fields (payload)'), fieldsBox,
    h('button', { class: 'ghost', onclick: () => { d.fields.push({ name: '', value: '', inline: false }); drawFields(); } }, icon('plus', 14), ' Add field'),
    h('div', { class: 'row' }, h('div', { class: 'grow' }, input('Footer text', 'footerText')), h('div', { class: 'grow' }, input('Footer icon URL', 'footerIcon'))),
    h('label', { class: 'check' }, ts, 'Add timestamp'));

  const jsonRow = h('div', {}, h('label', {}, 'JSON'), jsonBox,
    h('div', { class: 'row', style: 'margin-top:6px' }, h('button', { class: 'ghost', onclick: () => {
      try { const j = JSON.parse(jsonBox.value); Object.assign(d, fromPayload(j.embeds?.[0] ?? j, d.content)); color.value = d.color; ts.checked = d.timestamp; drawFields(); draw(); toast('JSON applied'); }
      catch { toast('Invalid JSON', true); }
    } }, 'Apply JSON')));

  const send = h('button', { onclick: () => guard(async () => {
    await api.call('discord.sendMessage', { channelId, content: d.content, embeds: [toPayload(d)] });
    toast('Embed sent'); close();
  }) }, icon('send', 16), ' Send embed');

  body.append(h('div', { class: 'embed-grid' }, h('div', {}, form), h('div', {}, h('label', {}, 'Preview'), preview, jsonRow)), h('div', { class: 'row', style: 'justify-content:flex-end;margin-top:12px' }, send));
  drawFields(); draw();
}
