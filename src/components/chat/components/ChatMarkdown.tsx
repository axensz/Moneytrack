'use client';

import React, { useState } from 'react';
import { Info } from 'lucide-react';
import type { TokenUsage } from '../../../lib/gemini';

function formatInline(str: string): React.ReactNode {
  const parts: React.ReactNode[] = [];
  const regex = /(\*\*\*(.+?)\*\*\*)|(\*\*(.+?)\*\*)|(\*(.+?)\*)|(`(.+?)`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = regex.exec(str)) !== null) {
    if (match.index > lastIndex) {
      parts.push(str.slice(lastIndex, match.index));
    }
    if (match[1]) {
      parts.push(<strong key={key++} className="font-semibold"><em>{match[2]}</em></strong>);
    } else if (match[3]) {
      parts.push(<strong key={key++} className="font-semibold">{match[4]}</strong>);
    } else if (match[5]) {
      parts.push(<em key={key++}>{match[6]}</em>);
    } else if (match[7]) {
      parts.push(
        <code key={key++} className="bg-black/10 dark:bg-white/10 px-1 rounded text-xs">
          {match[8]}
        </code>
      );
    }
    lastIndex = regex.lastIndex;
  }
  if (lastIndex < str.length) parts.push(str.slice(lastIndex));
  return parts.length === 1 ? parts[0] : parts;
}

const isTableLine = (line: string): boolean => {
  const trimmed = line.trim();
  return trimmed.startsWith('|') && trimmed.endsWith('|');
};

function renderMarkdownTable(tableLines: string[], tableKey: string): React.ReactNode | null {
  const rows = tableLines
    .filter(row => !/^\|[\s:-]+(\|[\s:-]+)*\|$/.test(row))
    .map(row => row.slice(1, -1).split('|').map(cell => cell.trim()));

  if (rows.length === 0) return null;
  const [header, ...body] = rows;

  return (
    <div key={tableKey} className="my-2 overflow-x-auto rounded-lg border border-border">
      <table className="w-full text-left text-xs">
        <thead className="bg-muted text-muted-foreground border-b border-border">
          <tr>
            {header.map((cell, idx) => (
              <th key={idx} className="px-2 py-1.5 font-semibold">{formatInline(cell)}</th>
            ))}
          </tr>
        </thead>
        {body.length > 0 && (
          <tbody className="divide-y divide-border">
            {body.map((row, rIdx) => (
              <tr key={rIdx} className="bg-card">
                {row.map((cell, cIdx) => (
                  <td key={cIdx} className="px-2 py-1.5">{formatInline(cell)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        )}
      </table>
    </div>
  );
}

function renderNonListLine(
  line: string,
  index: number,
  hasPreviousElements: boolean
): React.ReactNode | null {
  const headerMatch = line.match(/^(#{1,3})\s+(.+)/);
  if (headerMatch) {
    const level = headerMatch[1].length;
    const cls = level === 1
      ? 'font-bold text-base'
      : level === 2
        ? 'font-bold text-sm'
        : 'font-semibold text-sm';
    return <p key={`h-${index}`} className={`${cls} mt-1`}>{formatInline(headerMatch[2])}</p>;
  }
  if (line.trim() === '') {
    return hasPreviousElements ? <span key={`br-${index}`} className="block h-1" /> : null;
  }
  return <span key={`p-${index}`} className="block">{formatInline(line)}</span>;
}

/**
 * Renderizador ligero de Markdown para respuestas del asistente.
 */
export function renderMarkdown(text: string): React.ReactNode {
  const lines = text.split('\n');
  const elements: React.ReactNode[] = [];
  let listItems: React.ReactNode[] = [];
  let listType: 'ul' | 'ol' | null = null;

  const flushList = () => {
    if (listItems.length === 0 || !listType) return;
    const ListTag = listType;
    elements.push(
      <ListTag
        key={`list-${elements.length}`}
        className={listType === 'ul' ? 'list-disc pl-4 my-1' : 'list-decimal pl-4 my-1'}
      >
        {listItems}
      </ListTag>
    );
    listItems = [];
    listType = null;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (isTableLine(line)) {
      flushList();
      const tableLines: string[] = [];
      while (i < lines.length && isTableLine(lines[i])) {
        tableLines.push(lines[i].trim());
        i++;
      }
      i--;
      const tableNode = renderMarkdownTable(tableLines, `tbl-${i}`);
      if (tableNode) elements.push(tableNode);
      continue;
    }

    const ulMatch = line.match(/^\s*[-*+]\s+(.+)/);
    const olMatch = line.match(/^\s*\d+\.\s+(.+)/);
    const nextListType = ulMatch ? 'ul' : olMatch ? 'ol' : null;
    const listMatch = ulMatch ?? olMatch;

    if (nextListType && listMatch) {
      if (listType !== nextListType) flushList();
      listType = nextListType;
      listItems.push(<li key={`li-${i}`}>{formatInline(listMatch[1])}</li>);
      continue;
    }

    flushList();
    const block = renderNonListLine(line, i, elements.length > 0);
    if (block) elements.push(block);
  }

  flushList();
  return elements;
}

/**
 * Insignia expandible con el desglose de consumo de tokens de una respuesta.
 */
export const TokenBadge: React.FC<{ tokenUsage: TokenUsage }> = ({ tokenUsage }) => {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="mt-2 select-none">
      <button
        type="button"
        onClick={() => setExpanded(!expanded)}
        aria-expanded={expanded}
        className="inline-flex items-center gap-1.5 text-[10px] text-muted-foreground hover:text-primary-on-surface transition-colors px-2 py-1 rounded-md hover:bg-surface-primary"
        aria-label="Ver uso de tokens"
      >
        <Info size={12} />
        <span className="font-medium">{tokenUsage.totalTokens.toLocaleString()} tokens</span>
      </button>
      {expanded && (
        <div className="mt-1.5 p-2.5 bg-muted rounded-lg text-[10px] text-foreground space-y-1 border border-border animate-in fade-in duration-200">
          <div className="flex justify-between gap-4 items-center">
            <span className="flex items-center gap-1">
              <span className="text-primary-on-surface">↗</span>
              <span>Entrada</span>
            </span>
            <span className="font-mono font-semibold">{tokenUsage.promptTokens.toLocaleString()}</span>
          </div>
          <div className="flex justify-between gap-4 items-center">
            <span className="flex items-center gap-1">
              <span className="text-primary-on-surface">↙</span>
              <span>Respuesta</span>
            </span>
            <span className="font-mono font-semibold">{tokenUsage.responseTokens.toLocaleString()}</span>
          </div>
          {(tokenUsage.thinkingTokens ?? 0) > 0 && (
            <div className="flex justify-between gap-4 items-center">
              <span className="flex items-center gap-1">
                <span>🧠</span>
                <span>Razonamiento</span>
              </span>
              <span className="font-mono font-semibold">{tokenUsage.thinkingTokens!.toLocaleString()}</span>
            </div>
          )}
          <div className="flex justify-between gap-4 items-center border-t border-border pt-1 mt-1">
            <span className="font-semibold flex items-center gap-1">
              <span className="text-primary-on-surface">Σ</span>
              <span>Total</span>
            </span>
            <span className="font-mono font-bold text-primary-on-surface">{tokenUsage.totalTokens.toLocaleString()}</span>
          </div>
        </div>
      )}
    </div>
  );
};
