// 마크다운을 읽기 화면으로 바꾼다. 문서 속 HTML은 그대로 글자로 보이고, 그림은 내려받지 않는다(문서를 연 것이 밖에 알려지지 않게).
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const SAFE = /^(https?:\/\/|mailto:|#)[^\s]*$/i;
const open = (url) => (SAFE.test(url) ? `<a data-url="${esc(url)}" role="link" tabindex="0" title="${esc(url)}">` : '<span class="otx-dead">');
const shut = (url) => (SAFE.test(url) ? '</a>' : '</span>');
/** 제목 → 문서 안 링크(#…)의 이름 */
export const slug = (t) => t.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s/g, '-');

export function inline(src, refs = new Map()) {
  if (src.length > 50000) return esc(src);
  const kept = [], keep = (h) => `\u0000${kept.push(h) - 1}\u0000`, link = (url, t) => `${keep(open(url))}${t}${keep(shut(url))}`;
  const pic = (alt, url) => link(url, keep(`<span class="otx-pic">그림${alt ? `: ${esc(alt)}` : ''}</span>`));
  let s = src.replace(/\u0000/g, '')
    .replace(/\\([!-/:-@[-`{-~])|(`+)(?!`)([\s\S]*?[^`])\2(?!`)/g, (_, ch, t, code) => keep(ch ? esc(ch) : `<code>${esc(code.replace(/\n/g, ' ').replace(/^ (.*\S.*) $/, '$1'))}</code>`))
    .replace(/<(https?:\/\/[^\s<>]+|[\w.+-]+@[\w-]+\.[\w.-]+)>/gi, (_, u) => link(/^http/i.test(u) ? u : `mailto:${u}`, keep(esc(u))))
    .replace(/<br\s*\/?>/gi, () => keep('<br>'))
    .replace(/!\[([^\]]*)\]\(\s*<?([^\s<>()]*(?:\([^\s()]*\)[^\s<>()]*)*)>?(?:\s+["'(][^\n]*?["')])?\s*\)/g, (_, alt, u) => pic(alt, u))
    .replace(/\[((?:[^[\]]|\[[^\]]*\])*)\]\(\s*<?([^\s<>()]*(?:\([^\s()]*\)[^\s<>()]*)*)>?(?:\s+["'(][^\n]*?["')])?\s*\)/g, (_, t, u) => link(u, t))
    .replace(/(!?)\[([^\]]+)\](?:\[([^\]]*)\])?/g, (all, bang, t, id) => { const u = refs.get((id || t).toLowerCase()); return u == null ? all : bang ? pic(t, u) : link(u, t); })
    .replace(/https?:\/\/[^\s<>"\u0000]*[^\s<>"\u0000.,;:!?'()[\]{}*_~]/gi, (u) => link(u, keep(esc(u))));
  s = esc(s)
    .replace(/\*\*\*(?=\S)(.+?)(?<=\S)\*\*\*/gs, '<b><i>$1</i></b>').replace(/\*\*(?=\S)(.+?)(?<=\S)\*\*/gs, '<b>$1</b>')
    .replace(/(?<![\p{L}\p{N}_])__(?=\S)(.+?)(?<=\S)__(?![\p{L}\p{N}_])/gsu, '<b>$1</b>').replace(/\*(?=[^\s*])(.+?)(?<=[^\s*])\*/gs, '<i>$1</i>')
    .replace(/(?<![\p{L}\p{N}_])_(?=[^\s_])(.+?)(?<=[^\s_])_(?![\p{L}\p{N}_])/gsu, '<i>$1</i>').replace(/~~(?=\S)(.+?)(?<=\S)~~/gs, '<s>$1</s>')
    .replace(/(?: {2,}|\u0000)?\n/g, (m) => (m[0] === '\u0000' ? '\u0000<br>' : '<br>'));
  for (let n = 0; n < 4 && s.includes('\u0000'); n++) s = s.replace(/\u0000(\d+)\u0000/g, (_, i) => kept[i]);
  return s;
}

const HEAD = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/, RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/, FENCE = /^( {0,3})(`{3,}|~{3,})([^`]*)$/, QUOTE = /^ {0,3}> ?/, ITEM = /^( *)([-*+]|\d{1,9}[.)])( +|$)(.*)$/;
const ROW = /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/, blank = (l) => !l.trim(), indent = (l) => l.length - l.trimStart().length;
const cells = (l) => l.trim().replace(/^\||(?<!\\)\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
const starts = (l) => HEAD.test(l) || RULE.test(l) || FENCE.test(l) || QUOTE.test(l) || /^ {0,3}([-*+]|1[.)]) +\S/.test(l);

function blocks(lines, refs, tight = false, deep = 0) {
  if (deep > 30) return `<p>${esc(lines.join('\n'))}</p>`;
  let out = '';
  for (let i = 0; i < lines.length;) {
    const l = lines[i]; let m;
    if (blank(l)) { i++; continue; }
    if ((m = FENCE.exec(l))) {
      const end = new RegExp(`^ {0,3}${m[2][0]}{${m[2].length},}[ \\t]*$`), body = []; i++;
      while (i < lines.length && !end.test(lines[i])) body.push(lines[i++].replace(new RegExp(`^ {0,${m[1].length}}`), ''));
      i++; out += `<pre><code>${esc(body.join('\n'))}</code></pre>`; continue;
    }
    if ((m = HEAD.exec(l))) { out += `<h${m[1].length} data-h="${esc(slug(m[2] || ''))}">${inline(m[2] || '', refs)}</h${m[1].length}>`; i++; continue; }
    if (RULE.test(l)) { out += '<hr>'; i++; continue; }
    if (/^ {0,3}<!--/.test(l)) { while (i < lines.length && !lines[i++].includes('-->')); continue; }
    if (QUOTE.test(l)) {
      const body = []; while (i < lines.length && (QUOTE.test(lines[i]) || (!blank(lines[i]) && !starts(lines[i])))) body.push(lines[i++].replace(QUOTE, ''));
      out += `<blockquote>${blocks(body, refs, false, deep + 1)}</blockquote>`; continue;
    }
    if ((m = ITEM.exec(l)) && m[1].length < 4) {
      const kind = m[2].at(-1), base = m[1].length, items = []; let loose = false;
      while (i < lines.length) {
        const h = ITEM.exec(lines[i]); if (!h || h[2].at(-1) !== kind || h[1].length > base + 1 || RULE.test(lines[i])) break;
        const w = h[1].length + h[2].length + (h[3].length > 4 || !h[3] ? 1 : h[3].length), body = [`${h[3].length > 4 ? h[3].slice(1) : ''}${h[4]}`]; i++;
        while (i < lines.length) {
          const x = lines[i], n = indent(x);
          if (blank(x)) { let k = i; while (k < lines.length && blank(lines[k])) k++; const next = lines[k], sib = next != null && ITEM.exec(next); if (next == null || (indent(next) < Math.min(w, base + 2) && !(sib && sib[2].at(-1) === kind && sib[1].length <= base + 1))) break; loose = true; if (indent(next) < Math.min(w, base + 2)) { i = k; break; } body.push(''); i = k; continue; }
          if (n >= w || (n >= base + 2 && ITEM.test(x))) { body.push(x.slice(Math.min(n, w))); i++; continue; }
          if (ITEM.test(x) || starts(x) || blank(lines[i - 1])) break;
          body.push(x.trimStart()); i++; // 들여 쓰지 않고 이어 쓴 줄
        }
        items.push(body);
      }
      const tag = /\d/.test(m[2]) ? 'ol' : 'ul', from = parseInt(m[2], 10);
      out += `<${tag}${tag === 'ol' && from !== 1 ? ` start="${from}"` : ''}>${items.map((b) => {
        const t = /^\[([ xX])\] +/.exec(b[0]); if (t) b[0] = b[0].slice(t[0].length); const body = blocks(b, refs, !loose, deep + 1);
        return `<li${t ? ' class="otx-todo"' : ''}>${t ? body.replace(/^(<p>)?/, `$1<input type="checkbox" disabled${t[1] === ' ' ? '' : ' checked'}>`) : body}</li>`;
      }).join('')}</${tag}>`; continue;
    }
    if (l.includes('|') && i + 1 < lines.length && ROW.test(lines[i + 1]) && cells(l).length === cells(lines[i + 1]).length) {
      const side = cells(lines[i + 1]).map((c) => (/^:-+:$/.test(c) ? 'center' : /-:$/.test(c) ? 'right' : /^:-/.test(c) ? 'left' : '')), line = (r, t) => `<tr>${side.map((a, k) => `<${t}${a ? ` style="text-align:${a}"` : ''}>${inline(r[k] || '', refs)}</${t}>`).join('')}</tr>`;
      out += `<div class="otx-table"><table><thead>${line(cells(l), 'th')}</thead><tbody>`; i += 2;
      while (i < lines.length && !blank(lines[i]) && !starts(lines[i])) out += line(cells(lines[i++]), 'td');
      out += '</tbody></table></div>'; continue;
    }
    if (/^ {4}/.test(l)) { const body = []; while (i < lines.length && (/^ {4}/.test(lines[i]) || blank(lines[i]))) body.push(lines[i++].slice(4)); out += `<pre><code>${esc(body.join('\n').trimEnd())}</code></pre>`; continue; }
    const body = [l]; i++; let level = 0;
    while (i < lines.length && !blank(lines[i])) {
      if ((m = /^ {0,3}(=+|-+)[ \t]*$/.exec(lines[i]))) { level = m[1][0] === '=' ? 1 : 2; i++; break; }
      if (starts(lines[i])) break;
      body.push(lines[i++]);
    }
    const t = body.map((x) => x.trimStart()).join('\n').trimEnd();
    out += level ? `<h${level} data-h="${esc(slug(t))}">${inline(t, refs)}</h${level}>` : tight ? inline(t, refs) : `<p>${inline(t, refs)}</p>`;
  }
  return out;
}

/** 마크다운 글 → 안전한 HTML */
export function mdToHtml(text) {
  let lines = text.replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/^[ \t]+/, (s) => { let n = 0; for (const c of s) n += c === '\t' ? 4 - (n % 4) : 1; return ' '.repeat(n); })), head = '';
  if (lines[0] === '---') { const end = lines.indexOf('---', 1); if (end > 1 && lines.slice(1, end).every((l) => !l.trim() || /^[\s#-]|^[\w가-힣 -]+:/.test(l))) { head = `<pre><code>${esc(lines.slice(1, end).join('\n'))}</code></pre>`; lines = lines.slice(end + 1); } } // 앞머리의 문서 정보
  const refs = new Map(); let code = '';
  lines = lines.filter((l) => {
    const f = /^ {0,3}(`{3,}|~{3,})/.exec(l); if (f && !code) code = f[1][0]; else if (f && f[1][0] === code) code = '';
    const m = code ? null : /^ {0,3}\[([^\]]+)\]:\s*<?(\S+?)>?(?:\s+["'(].*)?\s*$/.exec(l); if (m) refs.set(m[1].toLowerCase(), m[2]); return !m;
  });
  return head + blocks(lines, refs);
}
