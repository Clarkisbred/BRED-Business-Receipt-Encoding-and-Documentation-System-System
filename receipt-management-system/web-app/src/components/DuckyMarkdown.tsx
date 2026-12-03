import { createElement, type ReactNode } from 'react';

const inlinePattern = /(`[^`\n]+`|\*\*\*[\s\S]+?\*\*\*|___[\s\S]+?___|\*\*[\s\S]+?\*\*|__[^\n]+?__|~~[^\n]+?~~|\*[^*\n]+\*|_[^_\n]+_)/g;
const unorderedItemPattern = /^\s*[-+*]\s+(.+)$/;
const orderedItemPattern = /^\s*(\d+)[.)]\s+(.+)$/;
const headingTags = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'] as const;

function renderInline(text: string): ReactNode[] {
  const result: ReactNode[] = [];
  let cursor = 0;
  let key = 0;

  for (const match of text.matchAll(inlinePattern)) {
    const token = match[0];
    const start = match.index ?? cursor;
    if (start > cursor) result.push(text.slice(cursor, start));

    if (token.startsWith('`')) {
      result.push(<code key={key++}>{token.slice(1, -1)}</code>);
    } else if (token.startsWith('***') || token.startsWith('___')) {
      result.push(<strong key={key++}><em>{renderInline(token.slice(3, -3))}</em></strong>);
    } else if (token.startsWith('**') || token.startsWith('__')) {
      result.push(<strong key={key++}>{renderInline(token.slice(2, -2))}</strong>);
    } else if (token.startsWith('~~')) {
      result.push(<del key={key++}>{renderInline(token.slice(2, -2))}</del>);
    } else {
      result.push(<em key={key++}>{renderInline(token.slice(1, -1))}</em>);
    }

    cursor = start + token.length;
  }

  if (cursor < text.length) result.push(text.slice(cursor));
  return result;
}

function isBlockStart(line: string): boolean {
  return /^\s*```/.test(line)
    || /^\s*>/.test(line)
    || /^\s*#{1,6}\s+/.test(line)
    || unorderedItemPattern.test(line)
    || orderedItemPattern.test(line)
    || /^\s*(?:-{3,}|_{3,}|\*{3,})\s*$/.test(line);
}

function renderBlocks(lines: string[], prefix: string): ReactNode[] {
  const blocks: ReactNode[] = [];
  let cursor = 0;
  let key = 0;

  while (cursor < lines.length) {
    const line = lines[cursor] ?? '';
    if (!line.trim()) {
      cursor += 1;
      continue;
    }

    const fence = line.match(/^\s*```([A-Za-z0-9_+-]*)\s*$/);
    if (fence) {
      const codeLines: string[] = [];
      cursor += 1;
      while (cursor < lines.length && !/^\s*```\s*$/.test(lines[cursor] ?? '')) {
        codeLines.push(lines[cursor] ?? '');
        cursor += 1;
      }
      if (cursor < lines.length) cursor += 1;
      const language = fence[1];
      blocks.push(
        <pre key={`${prefix}-${key++}`}>
          <code className={language ? `language-${language}` : undefined}>{codeLines.join('\n')}</code>
        </pre>,
      );
      continue;
    }

    const quote = line.match(/^\s*>\s?(.*)$/);
    if (quote) {
      const quoteLines: string[] = [];
      while (cursor < lines.length) {
        const quoteLine = (lines[cursor] ?? '').match(/^\s*>\s?(.*)$/);
        if (!quoteLine) break;
        quoteLines.push(quoteLine[1] ?? '');
        cursor += 1;
      }
      blocks.push(
        <blockquote key={`${prefix}-${key++}`}>
          {renderBlocks(quoteLines, `${prefix}-${key}`)}
        </blockquote>,
      );
      continue;
    }

    const heading = line.match(/^\s*(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (heading) {
      const level = Math.min(heading[1]?.length ?? 1, 6);
      blocks.push(createElement(headingTags[level - 1] ?? 'h1', { key: `${prefix}-${key++}` },
        renderInline(heading[2] ?? '')));
      cursor += 1;
      continue;
    }

    if (/^\s*(?:-{3,}|_{3,}|\*{3,})\s*$/.test(line)) {
      blocks.push(<hr key={`${prefix}-${key++}`} />);
      cursor += 1;
      continue;
    }

    const unordered = line.match(unorderedItemPattern);
    const ordered = line.match(orderedItemPattern);
    if (unordered || ordered) {
      const isOrdered = ordered !== null;
      const items: ReactNode[] = [];
      let startNumber = ordered ? Number(ordered[1]) : 1;
      while (cursor < lines.length) {
        const current = lines[cursor] ?? '';
        const item = isOrdered
          ? current.match(orderedItemPattern)
          : current.match(unorderedItemPattern);
        if (item) {
          items.push(<li key={`${prefix}-${key}-${items.length}`}>{renderInline(item[isOrdered ? 2 : 1] ?? '')}</li>);
          cursor += 1;
          continue;
        }
        if (current.trim() === '' && lines.slice(cursor + 1).some((next) => next.trim())) {
          let nextItemIndex = cursor + 1;
          while (nextItemIndex < lines.length && !(lines[nextItemIndex] ?? '').trim()) nextItemIndex += 1;
          const nextLine = lines[nextItemIndex] ?? '';
          if (isOrdered ? orderedItemPattern.test(nextLine) : unorderedItemPattern.test(nextLine)) {
            cursor = nextItemIndex;
            continue;
          }
        }
        break;
      }
      const listKey = `${prefix}-${key++}`;
      if (isOrdered) {
        blocks.push(<ol key={listKey} start={startNumber}>{items}</ol>);
      } else {
        blocks.push(<ul key={listKey}>{items}</ul>);
      }
      continue;
    }

    const paragraph: string[] = [];
    while (cursor < lines.length) {
      const current = lines[cursor] ?? '';
      if (!current.trim() || (paragraph.length > 0 && isBlockStart(current))) break;
      paragraph.push(current.trim());
      cursor += 1;
    }
    if (paragraph.length === 0) {
      cursor += 1;
      continue;
    }
    blocks.push(<p key={`${prefix}-${key++}`}>{renderInline(paragraph.join(' '))}</p>);
  }

  return blocks;
}

interface DuckyMarkdownProps {
  content: string;
  variant?: 'assistant' | 'user' | 'message';
  className?: string;
  typing?: boolean;
}

export function DuckyMarkdown({ content, variant = 'assistant', className, typing = false }: DuckyMarkdownProps) {
  const lines = content.replace(/\r\n?/g, '\n').split('\n');
  return (
    <div className={`ducky-markdown is-${variant}${className ? ` ${className}` : ''}${typing ? ' is-typing' : ''}`}>
      {renderBlocks(lines, 'ducky-block')}
    </div>
  );
}

export function DuckyMarkdownInline({ content }: { content: string }) {
  return <>{renderInline(content.replace(/\s+/g, ' '))}</>;
}
