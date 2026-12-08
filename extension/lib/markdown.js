// Renderizador de Markdown mínimo e seguro: gera nós do DOM com textContent,
// nunca innerHTML. Suporta títulos, parágrafos, listas, citações, blocos de
// código, negrito, itálico, código inline e links http(s).

// ---------- parsing (puro, testável no Node) ----------

export function parseInline(text) {
  const out = [];
  const re = /(\*\*([^*]+)\*\*|__([^_]+)__|`([^`]+)`|\*([^*\s][^*]*?)\*|_([^_\s][^_]*?)_|\[([^\]]+)\]\(([^)\s]+)\))/g;
  let last = 0;
  let m;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push({ type: 'text', text: text.slice(last, m.index) });
    if (m[2] ?? m[3]) out.push({ type: 'strong', text: m[2] ?? m[3] });
    else if (m[4]) out.push({ type: 'code', text: m[4] });
    else if (m[5] ?? m[6]) out.push({ type: 'em', text: m[5] ?? m[6] });
    else if (m[7]) {
      const href = /^https?:\/\//i.test(m[8]) ? m[8] : null;
      out.push(href ? { type: 'link', text: m[7], href } : { type: 'text', text: m[0] });
    }
    last = re.lastIndex;
  }
  if (last < text.length) out.push({ type: 'text', text: text.slice(last) });
  return out;
}

export function parseMarkdown(source) {
  const lines = String(source ?? '').replace(/\r\n?/g, '\n').split('\n');
  const blocks = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }

    const fence = line.match(/^\s*```/);
    if (fence) {
      const code = [];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i])) code.push(lines[i++]);
      i++;
      blocks.push({ type: 'code', text: code.join('\n') });
      continue;
    }

    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      blocks.push({ type: 'heading', level: heading[1].length, inline: parseInline(heading[2].trim()) });
      i++;
      continue;
    }

    if (/^\s*([-*_])\s*\1\s*\1[\s\-*_]*$/.test(line)) { blocks.push({ type: 'hr' }); i++; continue; }

    const listItem = (l) => l.match(/^\s*([-*+]|\d+[.)])\s+(.*)$/);
    if (listItem(line)) {
      const ordered = /^\s*\d/.test(line);
      const items = [];
      while (i < lines.length && listItem(lines[i])) {
        let text = listItem(lines[i])[2];
        i++;
        // continuação indentada do mesmo item
        while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !listItem(lines[i])) text += ' ' + lines[i++].trim();
        items.push(parseInline(text));
      }
      blocks.push({ type: 'list', ordered, items });
      continue;
    }

    if (/^\s*>/.test(line)) {
      const quote = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) quote.push(lines[i++].replace(/^\s*>\s?/, ''));
      blocks.push({ type: 'quote', inline: parseInline(quote.join(' ')) });
      continue;
    }

    const para = [];
    while (
      i < lines.length && lines[i].trim() &&
      !/^(#{1,6})\s|^\s*```|^\s*>|^\s*([-*+]|\d+[.)])\s/.test(lines[i])
    ) para.push(lines[i++].trim());
    blocks.push({ type: 'paragraph', inline: parseInline(para.join(' ')) });
  }
  return blocks;
}

// ---------- DOM ----------

function renderInline(doc, parent, nodes) {
  for (const n of nodes) {
    if (n.type === 'text') parent.append(doc.createTextNode(n.text));
    else if (n.type === 'link') {
      const a = doc.createElement('a');
      a.href = n.href;
      a.textContent = n.text;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      parent.append(a);
    } else {
      const el = doc.createElement({ strong: 'strong', em: 'em', code: 'code' }[n.type]);
      el.textContent = n.text;
      parent.append(el);
    }
  }
}

export function renderMarkdown(source, doc = document) {
  const frag = doc.createDocumentFragment();
  for (const b of parseMarkdown(source)) {
    let el;
    if (b.type === 'heading') {
      el = doc.createElement(`h${Math.min(b.level + 1, 6)}`); // h1 da página fica para o título da tela
      renderInline(doc, el, b.inline);
    } else if (b.type === 'paragraph' || b.type === 'quote') {
      el = doc.createElement(b.type === 'quote' ? 'blockquote' : 'p');
      renderInline(doc, el, b.inline);
    } else if (b.type === 'list') {
      el = doc.createElement(b.ordered ? 'ol' : 'ul');
      for (const item of b.items) {
        const li = doc.createElement('li');
        renderInline(doc, li, item);
        el.append(li);
      }
    } else if (b.type === 'code') {
      el = doc.createElement('pre');
      const code = doc.createElement('code');
      code.textContent = b.text;
      el.append(code);
    } else if (b.type === 'hr') {
      el = doc.createElement('hr');
    }
    frag.append(el);
  }
  return frag;
}
