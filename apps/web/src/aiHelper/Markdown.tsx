import { Fragment, type ReactNode } from 'react';
import { cn } from '../ui/cn';

/*
 * The Markdown models answer with: paragraphs, headings, lists, tables, code, bold, italics, and links.
 * It builds elements, never HTML, and what it does not know stays as it was written.
 */

type Block =
  | { type: 'text' | 'heading' | 'code'; text: string }
  | { type: 'list'; ordered: boolean; start: number; items: { text: string; depth: number }[] }
  | { type: 'table'; rows: string[][] }
  | { type: 'rule' };

const FENCE = /^\s*```/;
const HEADING = /^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/;
const RULE = /^\s{0,3}(?:-{3,}|\*{3,}|_{3,})\s*$/;
const ITEM = /^(\s*)(?:[-*+•]|(\d{1,3})[.)])\s+(.*)$/;
const TABLE_ROW = /^\s*\|.*\|\s*$/;
const TABLE_DIVIDER = /^\s*\|(?:\s*:?-+:?\s*\|)+\s*$/;

const cellsOf = (line: string): string[] => line.trim().slice(1, -1).split('|').map((cell) => cell.trim());

const parseBlocks = (source: string): Block[] => {
  const blocks: Block[] = [];
  const lines = source.split(/\r?\n/);
  // A blank line closes a paragraph, but not a list: models leave them between items.
  let open = false;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const last = blocks.at(-1);
    if (FENCE.test(line)) {
      const end = lines.findIndex((other, at) => at > index && FENCE.test(other));
      const to = end < 0 ? lines.length : end;
      blocks.push({ type: 'code', text: lines.slice(index + 1, to).join('\n') });
      index = to;
      open = false;
      continue;
    }
    if (!line.trim()) {
      open = false;
      continue;
    }
    const heading = HEADING.exec(line);
    const item = ITEM.exec(line);
    if (heading) {
      blocks.push({ type: 'heading', text: heading[1] });
      open = false;
    } else if (RULE.test(line)) {
      blocks.push({ type: 'rule' });
      open = false;
    } else if (TABLE_ROW.test(line) && TABLE_DIVIDER.test(lines[index + 1] ?? '')) {
      const rows = [cellsOf(line)];
      for (index += 2; index < lines.length && TABLE_ROW.test(lines[index]); index += 1) rows.push(cellsOf(lines[index]));
      index -= 1;
      blocks.push({ type: 'table', rows });
      open = false;
    } else if (item) {
      const [, indent, number, text] = item;
      const depth = Math.min(2, Math.floor(indent.length / 2));
      if (last?.type === 'list' && (last.ordered === !!number || depth > 0)) last.items.push({ text, depth });
      else blocks.push({ type: 'list', ordered: !!number, start: Number(number ?? 1), items: [{ text, depth }] });
      open = true;
    } else if (open && last?.type === 'list') {
      last.items[last.items.length - 1].text += `\n${line.trim()}`;
    } else if (open && last?.type === 'text') {
      last.text += `\n${line}`;
    } else {
      blocks.push({ type: 'text', text: line });
      open = true;
    }
  }
  return blocks;
};

// Not _italics_: names here have underscores.
const INLINE = /`([^`\n]+)`|\*\*(?=\S)([\s\S]*?\S)\*\*|\*(?=[^\s*])([^*\n]*[^\s*])\*|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g;

const renderInline = (text: string): ReactNode[] => {
  const parts: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(INLINE)) {
    const [whole, code, bold, italic, label, url] = match;
    if (match.index > last) parts.push(text.slice(last, match.index));
    last = match.index + whole.length;
    const key = match.index;
    if (code !== undefined) parts.push(<code key={key} className="rounded bg-bg px-1 py-0.5 font-mono text-[0.92em]">{code}</code>);
    else if (bold !== undefined) parts.push(<strong key={key}>{renderInline(bold)}</strong>);
    else if (italic !== undefined) parts.push(<em key={key}>{renderInline(italic)}</em>);
    else parts.push(<a key={key} href={url} target="_blank" rel="noopener noreferrer" className="underline">{label}</a>);
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
};

const DEPTHS = ['', 'ml-4', 'ml-8'];

const renderBlock = (block: Block): ReactNode => {
  switch (block.type) {
  case 'text': return <p className="m-0 whitespace-pre-wrap">{renderInline(block.text)}</p>;
  case 'heading': return <p className="m-0 font-bold">{renderInline(block.text)}</p>;
  case 'rule': return <hr className="my-0.5 w-full border-line-strong" />;
  case 'code': return <pre className="m-0 overflow-x-auto rounded-lg bg-bg p-2 font-mono text-xs">{block.text}</pre>;
  case 'list': {
    const List = block.ordered ? 'ol' : 'ul';
    return (
      <List start={block.ordered ? block.start : undefined} className={cn('m-0 flex flex-col gap-1 pl-5', block.ordered ? 'list-decimal' : 'list-disc')}>
        {block.items.map(({ text, depth }, index) => <li key={index} className={cn('whitespace-pre-wrap', DEPTHS[depth])}>{renderInline(text)}</li>)}
      </List>
    );
  }
  case 'table': {
    const [head, ...rows] = block.rows;
    return (
      <div className="overflow-x-auto">
        <table className="border-collapse text-left text-[13px]">
          <thead><tr>{head.map((cell, index) => <th key={index} className="border border-line-strong px-2 py-1">{renderInline(cell)}</th>)}</tr></thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={index}>{row.map((cell, column) => <td key={column} className="border border-line-strong px-2 py-1 align-top">{renderInline(cell)}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  }
};

export const Markdown = ({ text }: { text: string }) => (
  <div className="flex min-w-0 flex-col gap-2">
    {parseBlocks(text).map((block, index) => <Fragment key={index}>{renderBlock(block)}</Fragment>)}
  </div>
);
