'use client';

import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { SafeMermaidDiagram } from './SafeMermaidDiagram';

export type MarkdownBlock =
  | { type: 'mermaid'; content: string; closed: boolean }
  | { type: 'code'; language: string; content: string; closed: boolean }
  | { type: 'heading'; level: number; content: string }
  | { type: 'blockquote'; content: string }
  | { type: 'hr' }
  | { type: 'list'; ordered: boolean; items: string[] }
  | { type: 'table'; headers: string[]; rows: string[][] }
  | { type: 'paragraph'; content: string };

const SAFE_URL_RE = /^(?:https?:\/\/|\/(?!\/))/i;

export function hasMermaidBlock(markdown: string): boolean {
  if (!markdown) return false;
  return /```mermaid\b/i.test(markdown);
}

/**
 * Converts Markdown (including fenced Mermaid and code blocks) into clean plain text
 * for compact chat card previews.
 */
export function stripMarkdownForPreview(markdown: string): string {
  if (!markdown) return '';
  return markdown
    .replace(/```mermaid[\s\S]*?(?:```|$)/gi, ' ')
    .replace(/```[a-zA-Z0-9_-]*\n?[\s\S]*?(?:```|$)/g, ' ')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/^>\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  return /^\|?(\s*:?-{2,}:?\s*\|)+\s*:?-{2,}:?\s*\|?$/.test(trimmed);
}

export function parseMarkdownBlocks(markdown: string): MarkdownBlock[] {
  if (!markdown || !markdown.trim()) return [];

  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Fenced code or Mermaid block
    const fenceMatch = trimmed.match(/^(```+|~~~+)\s*([a-zA-Z0-9_-]*)\s*$/);
    if (fenceMatch) {
      const fence = fenceMatch[1];
      const fenceChar = fence[0];
      const lang = (fenceMatch[2] || '').toLowerCase();
      const bodyLines: string[] = [];
      let closed = false;
      i++;

      while (i < lines.length) {
        const current = lines[i];
        const closeRe = new RegExp(`^\\s*${fenceChar}{${fence.length},}\\s*$`);
        if (closeRe.test(current)) {
          closed = true;
          i++;
          break;
        }
        bodyLines.push(current);
        i++;
      }

      const content = bodyLines.join('\n').trimEnd();
      if (lang === 'mermaid') {
        blocks.push({ type: 'mermaid', content, closed });
      } else {
        blocks.push({ type: 'code', language: lang || 'text', content, closed });
      }
      continue;
    }

    // Horizontal rule
    if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ type: 'hr' });
      i++;
      continue;
    }

    // Heading
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      blocks.push({
        type: 'heading',
        level: headingMatch[1].length,
        content: headingMatch[2].trim(),
      });
      i++;
      continue;
    }

    // Blockquote
    if (/^>\s?/.test(trimmed)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      blocks.push({ type: 'blockquote', content: quoteLines.join('\n') });
      continue;
    }

    // Markdown table
    if (trimmed.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = splitTableRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes('|')) {
        rows.push(splitTableRow(lines[i]));
        i++;
      }
      blocks.push({ type: 'table', headers, rows });
      continue;
    }

    // Unordered or ordered list
    const ulMatch = trimmed.match(/^[-*]\s+(.+)$/);
    const olMatch = trimmed.match(/^\d+\.\s+(.+)$/);
    if (ulMatch || olMatch) {
      const ordered = Boolean(olMatch);
      const items: string[] = [];
      const itemRe = ordered ? /^\d+\.\s+(.+)$/ : /^[-*]\s+(.+)$/;
      while (i < lines.length) {
        const m = lines[i].trim().match(itemRe);
        if (!m) break;
        items.push(m[1].trim());
        i++;
      }
      blocks.push({ type: 'list', ordered, items });
      continue;
    }

    // Paragraph (stop before another block construct)
    const paraLines: string[] = [];
    while (i < lines.length) {
      const curTrimmed = lines[i].trim();
      if (
        !curTrimmed ||
        /^(```+|~~~+)/.test(curTrimmed) ||
        /^#{1,4}\s+/.test(curTrimmed) ||
        /^>\s?/.test(curTrimmed) ||
        /^(?:-{3,}|\*{3,}|_{3,})$/.test(curTrimmed) ||
        /^[-*]\s+/.test(curTrimmed) ||
        /^\d+\.\s+/.test(curTrimmed) ||
        (curTrimmed.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
      ) {
        break;
      }
      paraLines.push(lines[i]);
      i++;
    }
    if (paraLines.length > 0) {
      blocks.push({ type: 'paragraph', content: paraLines.join('\n') });
    }
  }

  return blocks;
}

function renderInlineMarkdown(text: string): React.ReactNode[] {
  const tokens: React.ReactNode[] = [];
  const pattern = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*\n]+\*|\[[^\]]+\]\([^)]+\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push(text.slice(lastIndex, match.index));
    }

    const token = match[0];
    if (token.startsWith('`') && token.endsWith('`')) {
      tokens.push(
        <code
          key={key++}
          className="px-1.5 py-0.5 rounded bg-[#23232b] text-[#f4f4f5] font-mono text-[0.9em] border border-[#2f2f39]"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('**') && token.endsWith('**')) {
      tokens.push(
        <strong key={key++} className="font-semibold text-[#f4f4f5]">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      tokens.push(
        <em key={key++} className="italic text-[#d4d4d8]">
          {token.slice(1, -1)}
        </em>
      );
    } else if (token.startsWith('[')) {
      const linkMatch = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (linkMatch) {
        const [, label, rawUrl] = linkMatch;
        const url = rawUrl.trim();
        if (SAFE_URL_RE.test(url)) {
          tokens.push(
            <a
              key={key++}
              href={url}
              target={url.startsWith('/') ? undefined : '_blank'}
              rel={url.startsWith('/') ? undefined : 'noopener noreferrer'}
              className="text-[#38bdf8] hover:underline break-all"
            >
              {label}
            </a>
          );
        } else {
          tokens.push(`${label}`);
        }
      } else {
        tokens.push(token);
      }
    }

    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    tokens.push(text.slice(lastIndex));
  }

  return tokens;
}

const CodeBlock: React.FC<{ language: string; content: string }> = ({ language, content }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    if (typeof navigator === 'undefined' || !navigator.clipboard) return;
    navigator.clipboard.writeText(content).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }).catch(() => {});
  };

  return (
    <div className="my-2 rounded-xl border border-[#27272a] bg-[#0d0d11] overflow-hidden">
      <div className="px-3 py-1.5 bg-[#16161b] border-b border-[#222228] flex items-center justify-between">
        <span className="text-[10px] font-mono uppercase tracking-wider text-[#a1a1aa]">
          {language || 'code'}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className="compact inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#1f1f26] hover:bg-[#27272f] border border-[#2e2e38] text-[10px] text-[#a1a1aa] hover:text-[#f4f4f5] cursor-pointer transition-colors"
        >
          {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="m-0 p-3 text-[12px] font-mono text-[#e4e4e7] overflow-x-auto leading-relaxed">
        <code>{content}</code>
      </pre>
    </div>
  );
};

export interface DiagnosisMarkdownProps {
  content: string;
  isStreaming?: boolean;
  className?: string;
}

export const DiagnosisMarkdown: React.FC<DiagnosisMarkdownProps> = ({
  content,
  isStreaming = false,
  className = '',
}) => {
  const blocks = parseMarkdownBlocks(content);

  if (blocks.length === 0) {
    return null;
  }

  // Deduplicate identical Mermaid diagrams within the same response
  const seenMermaidSources = new Set<string>();
  const dedupedBlocks = blocks.filter((block) => {
    if (block.type !== 'mermaid') return true;
    const normalized = block.content.replace(/\s+/g, ' ').trim();
    if (!normalized) return false;
    if (seenMermaidSources.has(normalized)) return false;
    seenMermaidSources.add(normalized);
    return true;
  });

  return (
    <div className={`flex flex-col gap-2.5 leading-relaxed text-[#e4e4e7] min-w-0 max-w-full break-words ${className || 'text-sm'}`}>
      {dedupedBlocks.map((block, idx) => {
        switch (block.type) {
          case 'mermaid':
            if (!block.closed && isStreaming) {
              return (
                <div
                  key={idx}
                  className="my-2 rounded-xl border border-[#27272a] bg-[#101014] p-4 text-xs text-[#71717a]"
                >
                  Generating Mermaid diagram...
                </div>
              );
            }
            return <SafeMermaidDiagram key={idx} code={block.content} />;

          case 'code':
            return <CodeBlock key={idx} language={block.language} content={block.content} />;

          case 'heading': {
            const cls =
              block.level === 1
                ? 'text-base font-bold text-[#f4f4f5] mt-1'
                : block.level === 2
                ? 'text-sm font-bold text-[#f4f4f5] mt-1'
                : 'text-xs font-bold uppercase tracking-wider text-[#d4d4d8] mt-1';
            return (
              <div key={idx} className={cls}>
                {renderInlineMarkdown(block.content)}
              </div>
            );
          }

          case 'blockquote':
            return (
              <blockquote
                key={idx}
                className="m-0 pl-3 border-l-2 border-[#ff5f52]/60 text-[#a1a1aa] italic whitespace-pre-line"
              >
                {renderInlineMarkdown(block.content)}
              </blockquote>
            );

          case 'hr':
            return <hr key={idx} className="border-0 border-t border-[#27272a] my-1" />;

          case 'list':
            return block.ordered ? (
              <ol key={idx} className="m-0 pl-5 list-decimal flex flex-col gap-1">
                {block.items.map((item, itemIdx) => (
                  <li key={itemIdx} className="leading-relaxed">
                    {renderInlineMarkdown(item)}
                  </li>
                ))}
              </ol>
            ) : (
              <ul key={idx} className="m-0 pl-5 list-disc flex flex-col gap-1">
                {block.items.map((item, itemIdx) => (
                  <li key={itemIdx} className="leading-relaxed">
                    {renderInlineMarkdown(item)}
                  </li>
                ))}
              </ul>
            );

          case 'table':
            return (
              <div key={idx} className="my-1 overflow-x-auto rounded-lg border border-[#27272a]">
                <table className="w-full border-collapse text-xs">
                  <thead className="bg-[#18181d] text-[#f4f4f5]">
                    <tr>
                      {block.headers.map((header, hIdx) => (
                        <th
                          key={hIdx}
                          className="px-3 py-2 text-left font-semibold border-b border-[#27272a]"
                        >
                          {renderInlineMarkdown(header)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, rIdx) => (
                      <tr key={rIdx} className="border-b border-[#1f1f26] last:border-b-0">
                        {row.map((cell, cIdx) => (
                          <td key={cIdx} className="px-3 py-2 text-[#d4d4d8]">
                            {renderInlineMarkdown(cell)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );

          case 'paragraph':
          default:
            return (
              <p key={idx} className="m-0 whitespace-pre-line">
                {renderInlineMarkdown(block.content)}
              </p>
            );
        }
      })}
    </div>
  );
};
