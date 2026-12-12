/* ✨ Muse's answers drawn (contract §3.2): paragraphs, headings, lists, bold, italics, code, quotes and small tables, as
   Preact nodes. Never `innerHTML`: whatever the answer holds (a customer's words quoted, « <img onerror> ») is text on the
   screen. A link never becomes one: « [mots](adresse) » and a bare address stay plain words (Muse writes no links, a
   customer's text may). Pure blocks (blocksOf) tested in markdown.test.tsx with the drawing. */
import type { ComponentChildren } from 'preact';
import { lang } from '../../lib/i18n';
import { screenWords } from '../../shared/muse/cards/words';

export { screenWords };

export type Block =
  | { t: 'p'; lines: string[] }
  | { t: 'h'; text: string }
  | { t: 'list'; ordered: boolean; start: number; items: { text: string; sub: string[] }[] }
  | { t: 'table'; head: string[]; rows: string[][] }
  | { t: 'code'; text: string }
  | { t: 'quote'; lines: string[] }
  | { t: 'hr' };

const ITEM = /^(\s*)([-*•]|(\d{1,3})[.)])\s+(.*)$/;
const RULE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
const HR = /^\s*([-*_])(\s*\1){2,}\s*$/;
const HEAD = /^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/;
const FENCE = /^\s*(```|~~~)/;
/** a table holds at most this many columns and rows (a phone's width; the rest is dropped, never the layout broken) */
const MAX_COLS = 8, MAX_ROWS = 60;

const cells = (line: string) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim()).slice(0, MAX_COLS);

/** the answer cut into blocks */
export function blocksOf(md: string): Block[] {
  const lines = String(md || '').replace(/\r\n?/g, '\n').split('\n');
  const out: Block[] = [];
  let i = 0;
  const blank = (k: number) => k >= lines.length || !lines[k].trim();
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    if (FENCE.test(line)) {
      const mark = line.trim().slice(0, 3), body: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(mark)) body.push(lines[i++]);
      i++;
      out.push({ t: 'code', text: body.join('\n') });
      continue;
    }
    const h = HEAD.exec(line);
    if (h) { out.push({ t: 'h', text: h[1] }); i++; continue; }
    if (HR.test(line)) { out.push({ t: 'hr' }); i++; continue; }
    if (line.trim().startsWith('|') && i + 1 < lines.length && RULE.test(lines[i + 1])) {
      const head = cells(line), rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i].trim().startsWith('|')) { if (rows.length < MAX_ROWS) rows.push(cells(lines[i])); i++; }
      out.push({ t: 'table', head, rows });
      continue;
    }
    if (/^\s*>/.test(line)) {
      const q: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) q.push(lines[i++].replace(/^\s*>\s?/, ''));
      out.push({ t: 'quote', lines: q });
      continue;
    }
    const first = ITEM.exec(line);
    if (first) {
      const ordered = !!first[3];
      const list: Extract<Block, { t: 'list' }> = { t: 'list', ordered, start: ordered ? Number(first[3]) : 1, items: [] };
      while (i < lines.length) {
        const m = ITEM.exec(lines[i]);
        if (m && m[1].length >= 2 && list.items.length) { list.items[list.items.length - 1].sub.push(m[4]); i++; continue; }
        if (m && !!m[3] === ordered) { list.items.push({ text: m[4], sub: [] }); i++; continue; }
        // a blank line between two items of the same list keeps it going
        if (blank(i) && !blank(i + 1)) { const n = ITEM.exec(lines[i + 1]); if (n && (!!n[3] === ordered || n[1].length >= 2)) { i++; continue; } }
        break;
      }
      out.push(list);
      continue;
    }
    const p: string[] = [];
    while (i < lines.length && lines[i].trim() && !ITEM.exec(lines[i]) && !HEAD.test(lines[i]) && !FENCE.test(lines[i]) && !/^\s*>/.test(lines[i])
      && !HR.test(lines[i]) && !(lines[i].trim().startsWith('|') && i + 1 < lines.length && RULE.test(lines[i + 1]))) p.push(lines[i++].trim());
    out.push({ t: 'p', lines: p });
  }
  return out;
}

/** bold, italics, code; a link « [mots](adresse) » stays words: « mots (adresse) » */
const INLINE = /\*\*(?=\S)([\s\S]+?)(?<=\S)\*\*|__(?=\S)([\s\S]+?)(?<=\S)__|`([^`]+)`|(?<![\w*])\*(?=[^\s*])([^*]+?)(?<=\S)\*(?![\w*])|\[([^\]]+)\]\(([^)\s]+)\)/g;
/** the screen's typography (ERRATA 89) on everything but code (`…` stays as written), before the marks are read: a
    number and its word on both sides of a bold mark stay together */
const onScreen = (text: string): string => text.split(/(`[^`]+`)/).map((x, i) => (i % 2 ? x : screenWords(x, lang.value))).join('');
export function inline(text: string): ComponentChildren[] {
  return marks(onScreen(text));
}
function marks(text: string): ComponentChildren[] {
  const out: ComponentChildren[] = [];
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    const at = m.index ?? 0;
    if (at > last) out.push(text.slice(last, at));
    if (m[1] ?? m[2]) out.push(<strong>{marks(m[1] ?? m[2])}</strong>);
    else if (m[3] !== undefined) out.push(<code>{m[3]}</code>);
    else if (m[4] !== undefined) out.push(<em>{marks(m[4])}</em>);
    else out.push(`${m[5]} (${m[6]})`);
    last = at + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}
const linesOf = (lines: string[]) => lines.flatMap((l, k) => (k ? [<br />, ...inline(l)] : inline(l)));

function draw(b: Block, k: number) {
  switch (b.t) {
    case 'p': return <p key={k}>{linesOf(b.lines)}</p>;
    case 'h': return <h4 key={k} class="muse-md-h">{inline(b.text)}</h4>;
    case 'hr': return <hr key={k} />;
    case 'code': return <pre key={k}><code>{b.text}</code></pre>;
    case 'quote': return <blockquote key={k}>{linesOf(b.lines)}</blockquote>;
    case 'table': return (
      <div key={k} class="muse-md-table">
        <table>
          <thead><tr>{b.head.map((c, j) => <th key={j}>{inline(c)}</th>)}</tr></thead>
          <tbody>{b.rows.map((r, j) => <tr key={j}>{b.head.map((_, x) => <td key={x}>{inline(r[x] ?? '')}</td>)}</tr>)}</tbody>
        </table>
      </div>
    );
    case 'list': {
      const items = b.items.map((it, j) => <li key={j}>{inline(it.text)}{it.sub.length > 0 && <ul>{it.sub.map((s, x) => <li key={x}>{inline(s)}</li>)}</ul>}</li>);
      return b.ordered ? <ol key={k} start={b.start}>{items}</ol> : <ul key={k}>{items}</ul>;
    }
  }
}

/** an answer in one run of words (a row of « Questions de l'équipe »): bold, code and links drawn as in the panel, the
    marks of headings, quotes and tables dropped, a list's mark a bullet (review-app F10: « **demain** » was printed) */
export function Plain(p: { text: string }) {
  const lines = p.text.split('\n')
    .filter((l) => !/^\s*\|?\s*:?-{3,}/.test(l))
    .map((l) => l.replace(/^\s*(?:#{1,6}\s+|>\s?)/, '').replace(/^\s*[-*•]\s+/, '• ').replace(/^\s*\|\s*|\s*\|\s*$/g, '').replace(/\s*\|\s*/g, ' · '));
  return <>{linesOf(lines)}</>;
}

/** an answer of Muse, drawn */
export function Markdown(p: { text: string }) {
  return <div class="muse-md">{blocksOf(p.text).map(draw)}</div>;
}
