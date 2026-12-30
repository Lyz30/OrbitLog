import React, { useState } from "react";
import { Check, ChevronDown, ChevronUp, Copy } from "lucide-react";

type Block =
  | { type: "code"; lang: string; code: string }
  | { type: "text"; content: string };

function splitCodeBlocks(src: string): Block[] {
  const blocks: Block[] = [];
  const regex = /```([\w+-]*)\r?\n([\s\S]*?)```/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(src)) !== null) {
    if (match.index > lastIndex) {
      blocks.push({ type: "text", content: src.slice(lastIndex, match.index) });
    }
    blocks.push({
      type: "code",
      lang: match[1] || "text",
      code: match[2].replace(/\r?\n$/, ""),
    });
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < src.length) {
    blocks.push({ type: "text", content: src.slice(lastIndex) });
  }
  return blocks;
}

function highlightText(
  text: string,
  highlight: string | undefined,
  keyPrefix: string
): React.ReactNode {
  const q = highlight?.trim();
  if (!q || q.length < 1) return text;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`(${escaped})`, "gi");
  const parts = text.split(re);
  if (parts.length === 1) return text;
  return parts.map((part, i) =>
    part.toLowerCase() === q.toLowerCase() ? (
      <mark key={`${keyPrefix}-hl-${i}`} className="search-mark">
        {part}
      </mark>
    ) : (
      part
    )
  );
}

function renderInline(
  line: string,
  keyPrefix: string,
  highlight?: string
): React.ReactNode[] {
  // Tokenize inline code, bold, italic, strikethrough, and markdown links safely
  const pattern =
    /(`[^`\n]+`|\*\*[^*\n]+\*\*|~~[^~\n]+~~|\*[^*\n]+\*|\[[^\]]+\]\(https?:\/\/[^)\s]+\))/g;
  const parts: React.ReactNode[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  let idx = 0;

  while ((m = pattern.exec(line)) !== null) {
    if (m.index > last) {
      parts.push(
        highlightText(line.slice(last, m.index), highlight, `${keyPrefix}-t-${idx++}`)
      );
    }
    const tok = m[0];
    if (tok.startsWith("`") && tok.endsWith("`")) {
      parts.push(
        <code
          key={`${keyPrefix}-c-${idx++}`}
          className="code-font px-1.5 py-0.5 rounded text-[12px]"
          style={{
            background: "var(--bg-subtle)",
            border: "1px solid var(--border)",
          }}
        >
          {highlightText(tok.slice(1, -1), highlight, `${keyPrefix}-ci-${idx}`)}
        </code>
      );
    } else if (tok.startsWith("**") && tok.endsWith("**")) {
      parts.push(
        <strong key={`${keyPrefix}-b-${idx++}`} className="font-semibold">
          {highlightText(tok.slice(2, -2), highlight, `${keyPrefix}-bi-${idx}`)}
        </strong>
      );
    } else if (tok.startsWith("~~") && tok.endsWith("~~")) {
      parts.push(
        <del key={`${keyPrefix}-s-${idx++}`} style={{ opacity: 0.7 }}>
          {highlightText(tok.slice(2, -2), highlight, `${keyPrefix}-si-${idx}`)}
        </del>
      );
    } else if (tok.startsWith("*") && tok.endsWith("*")) {
      parts.push(
        <em key={`${keyPrefix}-em-${idx++}`} className="italic">
          {highlightText(tok.slice(1, -1), highlight, `${keyPrefix}-ei-${idx}`)}
        </em>
      );
    } else if (tok.startsWith("[")) {
      const lm = tok.match(/^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/);
      if (lm) {
        parts.push(
          <a
            key={`${keyPrefix}-a-${idx++}`}
            href={lm[2]}
            target="_blank"
            rel="noreferrer"
            className="underline underline-offset-2"
            style={{ color: "var(--accent)" }}
          >
            {highlightText(lm[1], highlight, `${keyPrefix}-ai-${idx}`)}
          </a>
        );
      } else {
        parts.push(tok);
      }
    }
    last = pattern.lastIndex;
  }

  if (last < line.length) {
    parts.push(
      highlightText(line.slice(last), highlight, `${keyPrefix}-e-${idx++}`)
    );
  }
  return parts;
}

const COLLAPSE_THRESHOLD_LINES = 36;
const PREVIEW_LINES = 22;

function CodeBlockCard({ lang, code }: { lang: string; code: string }) {
  const [copied, setCopied] = useState(false);
  const lines = code.split(/\r?\n/);
  const isLong = lines.length > COLLAPSE_THRESHOLD_LINES;
  const [expanded, setExpanded] = useState(!isLong);

  const visibleCode = expanded
    ? code
    : lines.slice(0, PREVIEW_LINES).join("\n");

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div
      className="my-2.5 rounded-xl overflow-hidden border"
      style={{
        background: "#0a0c12",
        borderColor: "rgba(255,255,255,0.1)",
      }}
    >
      <div
        className="flex items-center justify-between px-3 py-1.5 text-[11px] border-b"
        style={{
          background: "rgba(255,255,255,0.04)",
          borderColor: "rgba(255,255,255,0.08)",
          color: "#94a3b8",
        }}
      >
        <div className="flex items-center gap-2">
          <span className="code-font uppercase tracking-wider font-semibold">
            {lang}
          </span>
          <span className="opacity-65 code-font">{lines.length} 行</span>
        </div>
        <div className="flex items-center gap-1.5">
          {isLong && (
            <button
              onClick={() => setExpanded((v) => !v)}
              className="inline-flex items-center gap-1 bg-transparent border-0 text-[11px] cursor-pointer px-1.5 py-0.5 rounded hover:bg-white/10"
              style={{ color: "#94a3b8" }}
            >
              {expanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
              {expanded ? "折叠" : `展开全部 (${lines.length} 行)`}
            </button>
          )}
          <button
            onClick={handleCopy}
            className="inline-flex items-center gap-1 bg-transparent border-0 text-[11px] cursor-pointer px-1.5 py-0.5 rounded hover:bg-white/10"
            style={{ color: copied ? "#34d399" : "#cbd5e1" }}
          >
            {copied ? <Check size={12} /> : <Copy size={12} />}
            {copied ? "已复制" : "复制代码"}
          </button>
        </div>
      </div>
      <pre
        className="m-0 p-3.5 overflow-x-auto text-[12.5px] leading-relaxed code-font"
        style={{ color: "#e2e8f0" }}
      >
        <code>{visibleCode}</code>
      </pre>
      {isLong && !expanded && (
        <button
          onClick={() => setExpanded(true)}
          className="w-full py-1.5 text-[11px] font-medium cursor-pointer border-0 border-t flex items-center justify-center gap-1"
          style={{
            background: "rgba(255,255,255,0.03)",
            borderColor: "rgba(255,255,255,0.08)",
            color: "#94a3b8",
          }}
        >
          <ChevronDown size={12} />
          展开剩余 {lines.length - PREVIEW_LINES} 行代码
        </button>
      )}
    </div>
  );
}

function parseTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((c) => c.trim());
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes("|")) return false;
  const cells = parseTableRow(trimmed);
  return cells.length > 0 && cells.every((c) => /^:?-{3,}:?$/.test(c));
}

export function MarkdownBody({
  content,
  highlightQuery,
}: {
  content: string;
  highlightQuery?: string;
}) {
  const blocks = splitCodeBlocks(content);

  return (
    <div className="text-[13.5px] leading-relaxed break-words flex flex-col gap-1.5">
      {blocks.map((block, bIdx) => {
        if (block.type === "code") {
          return (
            <CodeBlockCard
              key={`code-${bIdx}`}
              lang={block.lang}
              code={block.code}
            />
          );
        }

        const lines = block.content.split(/\r?\n/);
        const nodes: React.ReactNode[] = [];

        for (let i = 0; i < lines.length; i++) {
          const line = lines[i];
          const trimmed = line.trim();

          // Detect GFM Markdown Table
          if (
            trimmed.includes("|") &&
            i + 1 < lines.length &&
            isTableSeparator(lines[i + 1])
          ) {
            const headers = parseTableRow(line);
            const rows: string[][] = [];
            i += 2; // skip header + separator
            while (i < lines.length && lines[i].trim().includes("|")) {
              rows.push(parseTableRow(lines[i]));
              i++;
            }
            i--; // adjust for loop increment
            nodes.push(
              <div key={`tbl-${bIdx}-${i}`} className="md-table-wrap">
                <table className="md-table">
                  <thead>
                    <tr>
                      {headers.map((h, hIdx) => (
                        <th key={hIdx}>
                          {renderInline(h, `${bIdx}-th-${i}-${hIdx}`, highlightQuery)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row, rIdx) => (
                      <tr key={rIdx}>
                        {headers.map((_, cIdx) => (
                          <td key={cIdx}>
                            {renderInline(
                              row[cIdx] ?? "",
                              `${bIdx}-td-${i}-${rIdx}-${cIdx}`,
                              highlightQuery
                            )}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
            continue;
          }

          if (!trimmed) {
            nodes.push(<div key={i} className="h-1.5" />);
            continue;
          }

          if (/^###\s+/.test(trimmed)) {
            nodes.push(
              <h4 key={i} className="text-[13.5px] font-bold mt-2 mb-0.5">
                {renderInline(
                  trimmed.replace(/^###\s+/, ""),
                  `${bIdx}-${i}`,
                  highlightQuery
                )}
              </h4>
            );
            continue;
          }
          if (/^##\s+/.test(trimmed)) {
            nodes.push(
              <h3 key={i} className="text-[14.5px] font-bold mt-2.5 mb-0.5">
                {renderInline(
                  trimmed.replace(/^##\s+/, ""),
                  `${bIdx}-${i}`,
                  highlightQuery
                )}
              </h3>
            );
            continue;
          }
          if (/^#\s+/.test(trimmed)) {
            nodes.push(
              <h2 key={i} className="text-[15.5px] font-extrabold mt-2.5 mb-1">
                {renderInline(
                  trimmed.replace(/^#\s+/, ""),
                  `${bIdx}-${i}`,
                  highlightQuery
                )}
              </h2>
            );
            continue;
          }
          if (/^>\s?/.test(trimmed)) {
            nodes.push(
              <blockquote
                key={i}
                className="m-0 pl-3 py-1 border-l-2 text-[13px]"
                style={{
                  borderColor: "var(--accent)",
                  color: "var(--text-muted)",
                }}
              >
                {renderInline(
                  trimmed.replace(/^>\s?/, ""),
                  `${bIdx}-${i}`,
                  highlightQuery
                )}
              </blockquote>
            );
            continue;
          }
          const taskMatch = trimmed.match(/^[-*]\s+\[([ xX])\]\s+(.*)$/);
          if (taskMatch) {
            const done = taskMatch[1].toLowerCase() === "x";
            nodes.push(
              <div key={i} className="flex items-start gap-2 pl-1">
                <span
                  className="inline-flex items-center justify-center w-4 h-4 rounded mt-0.5 text-[10px] shrink-0 font-bold"
                  style={{
                    background: done ? "var(--accent)" : "var(--bg-subtle)",
                    color: done ? "#fff" : "var(--text-muted)",
                    border: done ? "none" : "1px solid var(--border-strong)",
                  }}
                >
                  {done ? "✓" : ""}
                </span>
                <span
                  className="flex-1"
                  style={{
                    textDecoration: done ? "line-through" : "none",
                    opacity: done ? 0.78 : 1,
                  }}
                >
                  {renderInline(taskMatch[2], `${bIdx}-${i}`, highlightQuery)}
                </span>
              </div>
            );
            continue;
          }
          if (/^[-*]\s+/.test(trimmed)) {
            nodes.push(
              <div key={i} className="flex items-start gap-2 pl-1">
                <span style={{ color: "var(--accent)" }}>•</span>
                <span className="flex-1">
                  {renderInline(
                    trimmed.replace(/^[-*]\s+/, ""),
                    `${bIdx}-${i}`,
                    highlightQuery
                  )}
                </span>
              </div>
            );
            continue;
          }
          if (/^\d+\.\s+/.test(trimmed)) {
            const nm = trimmed.match(/^(\d+\.)\s+(.*)$/);
            if (nm) {
              nodes.push(
                <div key={i} className="flex items-start gap-2 pl-1">
                  <span
                    className="code-font text-xs font-semibold shrink-0"
                    style={{ color: "var(--accent)" }}
                  >
                    {nm[1]}
                  </span>
                  <span className="flex-1">
                    {renderInline(nm[2], `${bIdx}-${i}`, highlightQuery)}
                  </span>
                </div>
              );
              continue;
            }
          }
          if (/^---+$/.test(trimmed)) {
            nodes.push(
              <hr
                key={i}
                className="my-2 border-0 border-t"
                style={{ borderColor: "var(--border)" }}
              />
            );
            continue;
          }

          nodes.push(
            <p key={i} className="m-0">
              {renderInline(line, `${bIdx}-${i}`, highlightQuery)}
            </p>
          );
        }

        return (
          <div key={`txt-${bIdx}`} className="flex flex-col gap-1">
            {nodes}
          </div>
        );
      })}
    </div>
  );
}
