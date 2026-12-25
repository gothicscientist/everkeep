// Fills an email or page template. Copy this into the app, or follow the same three rules in any language:
//   {{name}}                                  a value, always escaped for HTML
//   <!-- if:name -->…<!-- end:name -->        kept only when the value is there (not empty, 0, false or an empty list)
//   <!-- each:name -->…<!-- end:name -->      repeated for each item; the item's own values win over the outer ones
// One pass, so a camera called "{{stop_url}}" stays plain text. A missing value throws instead of sending a broken email.
const html = (text) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const plain = (text) => text;

function findEnd(template, name, from) {
  const tag = new RegExp(`<!-- (?:(?:each|if)|end):${name} -->\\n?`, 'g');
  tag.lastIndex = from;
  for (let depth = 1, m; (m = tag.exec(template));) {
    depth += m[0].startsWith('<!-- end:') ? -1 : 1;
    if (depth === 0) return [m.index, tag.lastIndex];
  }
  throw new Error(`Unclosed block: ${name}`);
}

export function fill(template, data, escape = html) {
  const token = /<!-- (each|if):(\w+) -->\n?|\{\{(\w+)\}\}/g;
  let out = '';
  let at = 0;
  for (let m; (m = token.exec(template));) {
    out += template.slice(at, m.index);
    const [, kind, block, name] = m;
    const key = block ?? name;
    if (data[key] === undefined) throw new Error(`Missing value: ${key}`);
    if (name) {
      out += escape(String(data[key]));
      at = token.lastIndex;
    } else {
      const [bodyEnd, afterEnd] = findEnd(template, block, token.lastIndex);
      const part = template.slice(token.lastIndex, bodyEnd);
      if (kind === 'each') out += data[key].map((item) => fill(part, { ...data, ...item }, escape)).join('');
      else if (data[key] && data[key].length !== 0) out += fill(part, data, escape);
      at = token.lastIndex = afterEnd;
    }
  }
  return out + template.slice(at);
}
export const fillText = (template, data) => fill(template, data, plain);
/** The subject line is the template's <title>, so the two can never differ. Line breaks are removed: they could add mail headers. */
export const subject = (template, data) => fillText(/<title>([\s\S]*?)<\/title>/.exec(template)[1], data).replace(/\s+/g, ' ').trim();
