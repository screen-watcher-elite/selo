import React, { useMemo } from 'react';
import { Marked } from 'marked';
import DOMPurify from 'dompurify';
import { cn } from '../../lib/utils';

export interface MarkdownRendererProps {
  content: string;
  onWikiLinkClick?: (title: string) => void;
  editorial?: boolean;
  className?: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const markdownEngine = new Marked({
  gfm: true,
  breaks: true,
});

markdownEngine.use({
  extensions: [
    {
      name: 'wikiLink',
      level: 'inline',
      start(src: string) {
        return src.indexOf('[[');
      },
      tokenizer(src: string) {
        const match = /^\[\[([^\]\n]+?)\]\]/.exec(src);
        if (match) {
          return {
            type: 'wikiLink',
            raw: match[0],
            title: match[1].trim(),
          };
        }
        return undefined;
      },
      renderer(token) {
        const title = String((token as { title?: string }).title ?? '');
        return `<button type="button" class="wikilink-btn" data-wikilink="${escapeHtml(title)}">[[${escapeHtml(title)}]]</button>`;
      },
    },
  ],
  renderer: {
    link(token) {
      const href = token.href || '#';
      const titleAttr = token.title ? ` title="${escapeHtml(token.title)}"` : '';
      const text = this.parser.parseInline(token.tokens);
      const isExternal = /^https?:\/\//i.test(href);
      const extra = isExternal
        ? ' target="_blank" rel="noopener noreferrer"'
        : '';
      return `<a href="${escapeHtml(href)}"${titleAttr}${extra}>${text}</a>`;
    },
  },
});

export const MarkdownRenderer: React.FC<MarkdownRendererProps> = ({
  content,
  onWikiLinkClick,
  editorial = false,
  className,
}) => {
  const cleanHtml = useMemo(() => {
    const rawHtml = markdownEngine.parse(content || '', { async: false });
    return DOMPurify.sanitize(rawHtml, {
      ADD_TAGS: ['button', 'input'],
      ADD_ATTR: ['data-wikilink', 'type', 'disabled', 'checked', 'target', 'rel'],
      ALLOW_DATA_ATTR: true,
    });
  }, [content]);

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!onWikiLinkClick) return;
    const target = e.target as HTMLElement | null;
    const linkEl = target?.closest<HTMLElement>('[data-wikilink]');
    if (linkEl) {
      e.preventDefault();
      const noteTitle = linkEl.getAttribute('data-wikilink');
      if (noteTitle) {
        onWikiLinkClick(noteTitle);
      }
    }
  };

  return (
    <div
      onClick={handleClick}
      className={cn(
        'prose prose-sm max-w-none prose-editorial dark:prose-invert',
        editorial && 'font-editorial text-[15.5px]',
        className,
      )}
      dangerouslySetInnerHTML={{ __html: cleanHtml }}
    />
  );
};
