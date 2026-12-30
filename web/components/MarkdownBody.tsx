import React, { useState } from "react";
import { Check, Copy } from "lucide-react";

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

function renderInline(line: string, keyPrefix: string): React.ReactNode[] {
  // Tokenize inline code, bold, and markdown links safely without dangerouslySetInnerHTML
  const pattern = /(`[^`\n]+`|\*\*[^*\n]+\*\*|\[[^\]]+\]\(https?:\/\/[^)\s]+\))/g;
  const parts: React.ReactNode[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  let idx = 0;

  while ((m = pattern.exec(line)) !== null) {
    if (m.index > last) {
      parts.push(line.slice(last, m.index));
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
          {tok.slice(1, -1)}
        </code>
      );
    } else if (tok.startsWith("**") && tok.endsWith("**")) {
      parts.push(
        <strong key={`${keyPrefix}-b-${idx++}`} className="font-semibold">
          {tok.slice(2, -2)}
        </strong>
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
            {lm[1]}
          </a>
        );
      } else {
        parts.push(tok);
      }
    }
    last = pattern.lastIndex;
  }

  if (last < line.length) {
    parts.push(line.slice(last));
  }
  return parts;
}

function CodeBlockCard({ lang, code }: { lang: string; code: string }) {
  const [copied, setCopied] = useState(false);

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
        <span className="code-font uppercase tracking-wider font-semibold">
          {lang}
        </span>
        <button
          onClick={handleCopy}
          className="inline-flex items-center gap-1 bg-transparent border-0 text-[11px] cursor-pointer px-1.5 py-0.5 rounded hover:bg-white/10"
          style={{ color: copied ? "#34d399" : "#cbd5e1" }}
        >
          {copied ? <Check size={12} /> : <Copy size={12} />}
          {copied ? "已复制" : "复制代码"}
        </button>
      </div>
      <pre
        className="m-0 p-3.5 overflow-x-auto text-[12.5px] leading-relaxed code-font"
        style={{ color: "#e2e8f0" }}
      >
        <code>{code}</code>
      </pre>
    </div>
  );
}

export function MarkdownBody({ content }: { content: string }) {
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
        return (
          <div key={`txt-${bIdx}`} className="flex flex-col gap-1">
            {lines.map((line, lIdx) => {
              const trimmed = line.trim();
              if (!trimmed) return <div key={lIdx} className="h-1.5" />;

              if (/^###\s+/.test(trimmed)) {
                return (
                  <h4 key={lIdx} className="text-[13.5px] font-bold mt-2 mb-0.5">
                    {renderInline(trimmed.replace(/^###\s+/, ""), `${bIdx}-${lIdx}`)}
                  </h4>
                );
              }
              if (/^##\s+/.test(trimmed)) {
                return (
                  <h3 key={lIdx} className="text-[14.5px] font-bold mt-2.5 mb-0.5">
                    {renderInline(trimmed.replace(/^##\s+/, ""), `${bIdx}-${lIdx}`)}
                  </h3>
                );
              }
              if (/^#\s+/.test(trimmed)) {
                return (
                  <h2 key={lIdx} className="text-[15.5px] font-extrabold mt-2.5 mb-1">
                    {renderInline(trimmed.replace(/^#\s+/, ""), `${bIdx}-${lIdx}`)}
                  </h2>
                );
              }
              if (/^>\s?/.test(trimmed)) {
                return (
                  <blockquote
                    key={lIdx}
                    className="m-0 pl-3 py-1 border-l-2 text-[13px]"
                    style={{
                      borderColor: "var(--accent)",
                      color: "var(--text-muted)",
                    }}
                  >
                    {renderInline(trimmed.replace(/^>\s?/, ""), `${bIdx}-${lIdx}`)}
                  </blockquote>
                );
              }
              if (/^[-*]\s+/.test(trimmed)) {
                return (
                  <div key={lIdx} className="flex items-start gap-2 pl-1">
                    <span style={{ color: "var(--accent)" }}>•</span>
                    <span className="flex-1">
                      {renderInline(trimmed.replace(/^[-*]\s+/, ""), `${bIdx}-${lIdx}`)}
                    </span>
                  </div>
                );
              }
              if (/^\d+\.\s+/.test(trimmed)) {
                const nm = trimmed.match(/^(\d+\.)\s+(.*)$/);
                if (nm) {
                  return (
                    <div key={lIdx} className="flex items-start gap-2 pl-1">
                      <span
                        className="code-font text-xs font-semibold shrink-0"
                        style={{ color: "var(--accent)" }}
                      >
                        {nm[1]}
                      </span>
                      <span className="flex-1">
                        {renderInline(nm[2], `${bIdx}-${lIdx}`)}
                      </span>
                    </div>
                  );
                }
              }
              if (/^---+$/.test(trimmed)) {
                return (
                  <hr
                    key={lIdx}
                    className="my-2 border-0 border-t"
                    style={{ borderColor: "var(--border)" }}
                  />
                );
              }

              return (
                <p key={lIdx} className="m-0">
                  {renderInline(line, `${bIdx}-${lIdx}`)}
                </p>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
