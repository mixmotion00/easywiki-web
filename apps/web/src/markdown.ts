import type { Wiki } from '@easywiki/contracts';
import DOMPurify from 'dompurify';
import { Marked } from 'marked';
import type { Token, TokenizerExtension, Tokens } from 'marked';
import { highlightCode } from './code-highlighting';
import { resolveContentPath } from './content-paths';
import { toSlug } from './slug';
import { resolveVisual } from './visuals/registry';
import type { VisualBlock } from './visuals/registry';

export type Heading = { id: string; title: string; depth: number };
type MarkdownBlock = { kind: 'html'; html: string };
type Context = {
  wiki: Wiki;
  pagePath: string;
  pageTitle: string;
  pageRoute: string;
  wikiRoute: string;
  pendingUrls: ReadonlyMap<string, string>;
  resolveAsset: (path: string) => string | undefined;
};

const escape = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const headingId = (value: string) => 'section-' + (toSlug(value) || 'heading');
const previewOrigin = `blob:${globalThis.location.origin}/`;
const allowedUris = new RegExp(
  '^(?:(?:https?://|mailto:)|/(?:api/wikis/|wiki/|guide/|media/wiki-layout(?:-[a-z0-9]+)?\\.svg$)|' +
    previewOrigin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'i',
);

const highlightPattern = /(?<![=\\])==(?=[^\s=])((?:\\.|[^\\=\r\n]|=(?!=))*?)==(?!=)/;
const highlightText: TokenizerExtension = {
  name: 'highlightText',
  level: 'inline',
  start: source => highlightPattern.exec(source)?.index,
  tokenizer(source) {
    if (!source.startsWith('==')) return;
    const match = highlightPattern.exec(source);
    if (!match || match.index !== 0 || match[1] !== match[1].trimEnd()) return;
    // Reuse the strong token's children so Marked's text-only renderer can handle headings and alt text.
    return { type: 'strong', raw: match[0], text: match[1], tokens: this.lexer.inlineTokens(match[1]), highlight: true };
  },
};

function safeHref(href: string, context: Context, paths: Map<string, string>): string | undefined {
  if (href.startsWith('#')) return context.pageRoute + '#' + headingId(href.slice(1));
  if (/^(?:https?:\/\/|mailto:)[^\s]+$/i.test(href)) {
    try {
      const url = new URL(href);
      if (!url.username && !url.password) return url.href;
    } catch {
      return undefined;
    }
  }
  const [path, fragment, extra] = href.split('#');
  if (extra !== undefined) return undefined;
  const resolved = resolveContentPath(context.pagePath, path);
  const pageId = resolved && paths.get(resolved);
  if (pageId) return `${context.wikiRoute}/${pageId}` + (fragment ? '#' + headingId(fragment) : '');
  return undefined;
}

export function renderMarkdown(markdown: string, context: Context) {
  const blocks: Array<MarkdownBlock | VisualBlock> = [];
  const headings: Heading[] = [];
  const headingCounts = new Map<string, number>();
  const paths = new Map(context.wiki.chapters.flatMap(chapter => chapter.pages.map(page => [page.path, page.id] as const)));
  const marked = new Marked({ gfm: true });
  marked.use({ extensions: [highlightText] });
  const tokens = marked.lexer(markdown);
  const firstToken = tokens.find(token => token.type !== 'space' && token.type !== 'def');

  marked.use({
    renderer: {
      strong(token) {
        return 'highlight' in token ? `<mark>${this.parser.parseInline(token.tokens)}</mark>` : false;
      },
      heading(token) {
        const title = this.parser.parseInline(token.tokens, this.parser.textRenderer).trim();
        if (token === firstToken && token.depth === 1 && title === context.pageTitle) return '';
        const base = headingId(title);
        const ordinal = (headingCounts.get(base) ?? 0) + 1;
        headingCounts.set(base, ordinal);
        // Use two separators for repeats so a literal heading slug can never collide with them.
        const id = ordinal === 1 ? base : `${base}--${ordinal}`;
        const depth = Math.max(2, token.depth);
        headings.push({ id, title, depth });
        return `<h${depth} id="${id}">${this.parser.parseInline(token.tokens)}</h${depth}>`;
      },
      html(token) {
        return token.block ? `<pre class="raw-markup"><code>${escape(token.raw)}</code></pre>` : escape(token.raw);
      },
      link(token) {
        const title = token.title ? ` title="${escape(token.title)}"` : '';
        const href = safeHref(token.href, context, paths);
        const text = this.parser.parseInline(token.tokens);
        return href ? `<a href="${escape(href)}"${title}>${text}</a>` : text;
      },
      image(token) {
        const alt = this.parser.parseInline(token.tokens, this.parser.textRenderer);
        const path = resolveContentPath(context.pagePath, token.href);
        const local = path && context.resolveAsset(path);
        const preview = local && context.pendingUrls.get(token.href);
        const src = preview && preview.startsWith(previewOrigin) ? preview : local;
        if (!src) return `<span class="image-unavailable">Image unavailable${alt ? ': ' + escape(alt) : ''}</span>`;
        const title = token.title ? ` title="${escape(token.title)}"` : '';
        return `<img src="${escape(src)}" alt="${escape(alt)}"${title} loading="lazy" decoding="async">`;
      },
      code(token) {
        const language = token.lang?.trim().split(/\s+/)[0]?.toLowerCase();
        const { label, html } = highlightCode(token.text, language || undefined);
        return `<div class="code-block">
          <div class="code-toolbar">
            <span>${escape(label)}</span>
            <div class="code-actions">
              <span class="copy-status" role="status"></span>
              <button type="button" class="copy-code">Copy code</button>
            </div>
          </div>
          <pre><code class="hljs">${html ?? escape(token.text)}</code></pre>
        </div>`;
      },
      checkbox(token) {
        return token.checked ? '☑ ' : '☐ ';
      },
    },
  });

  let chunk: Token[] = [];
  const appendChunk = () => {
    if (!chunk.length) return;
    const html = DOMPurify.sanitize(marked.parser(chunk), {
      ALLOWED_TAGS: ['a', 'blockquote', 'br', 'button', 'code', 'del', 'div', 'em', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'img',
        'li', 'mark', 'ol', 'p', 'pre', 'span', 'strong', 'table', 'tbody', 'td', 'th', 'thead', 'tr', 'ul'],
      ALLOWED_ATTR: ['alt', 'class', 'decoding', 'href', 'id', 'loading', 'role', 'src', 'start', 'title', 'type', 'align'],
      ALLOW_DATA_ATTR: false,
      ALLOW_ARIA_ATTR: false,
      ALLOWED_URI_REGEXP: allowedUris,
    });
    if (html.trim()) blocks.push({ kind: 'html', html });
    chunk = [];
  };
  for (const token of tokens) {
    if (token.type === 'code' && (token as Tokens.Code).lang?.trim() === 'visual') {
      appendChunk();
      blocks.push(resolveVisual((token as Tokens.Code).text));
    } else {
      chunk.push(token);
    }
  }
  appendChunk();
  return { blocks, headings };
}
