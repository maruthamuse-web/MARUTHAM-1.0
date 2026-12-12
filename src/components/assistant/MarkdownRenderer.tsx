import { Check, Copy, Terminal } from "lucide-react";
import { Fragment, useState, type ReactNode } from "react";

interface MarkdownRendererProps {
  content: string;
  streaming?: boolean;
  dark?: boolean;
}

const CODE_KEYWORDS = new Set([
  "const",
  "let",
  "var",
  "function",
  "return",
  "if",
  "else",
  "for",
  "while",
  "import",
  "from",
  "export",
  "default",
  "async",
  "await",
  "try",
  "catch",
  "def",
  "class",
  "SELECT",
  "FROM",
  "WHERE",
  "JOIN",
  "GROUP",
  "ORDER",
  "BY",
  "INSERT",
  "UPDATE",
  "true",
  "false",
  "null",
  "None",
  "True",
  "False",
]);

function highlightCodeLine(line: string, lineIdx: number): ReactNode {
  // Simple single-pass tokenizer for strings, comments, numbers, and keywords in pure JSX
  const tokenRegex =
    /(\/\/.*$|#.*$|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/g;

  const parts: ReactNode[] = [];
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let tokenCounter = 0;

  while ((match = tokenRegex.exec(line)) !== null) {
    if (match.index > lastIdx) {
      parts.push(line.slice(lastIdx, match.index));
    }
    const token = match[0];
    const key = `${lineIdx}-${tokenCounter++}`;
    if (token.startsWith("//") || token.startsWith("#")) {
      parts.push(
        <span key={key} className="text-slate-400 italic">
          {token}
        </span>
      );
    } else if (
      (token.startsWith('"') && token.endsWith('"')) ||
      (token.startsWith("'") && token.endsWith("'")) ||
      (token.startsWith("`") && token.endsWith("`"))
    ) {
      parts.push(
        <span key={key} className="text-emerald-300">
          {token}
        </span>
      );
    } else if (/^\d/.test(token)) {
      parts.push(
        <span key={key} className="text-amber-300">
          {token}
        </span>
      );
    } else if (CODE_KEYWORDS.has(token)) {
      parts.push(
        <span key={key} className="text-sky-300 font-semibold">
          {token}
        </span>
      );
    } else {
      parts.push(token);
    }
    lastIdx = match.index + token.length;
  }
  if (lastIdx < line.length) {
    parts.push(line.slice(lastIdx));
  }
  return parts.length > 0 ? parts : " ";
}

function CodeBlock({ code, language }: { code: string; language: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const lines = code.split("\n");

  return (
    <div className="my-3 rounded-xl overflow-hidden border border-[#1E293B] bg-[#0F172A] text-slate-100 shadow-sm">
      <div className="flex items-center justify-between px-3.5 py-2 bg-[#1E293B] text-xs text-slate-300">
        <span className="inline-flex items-center gap-1.5 font-mono uppercase tracking-wider text-[11px]">
          <Terminal className="w-3.5 h-3.5 text-emerald-400" />
          <span>{language || "code"}</span>
        </span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-md hover:bg-slate-700/70 text-[11px] font-medium text-slate-200 transition-colors"
        >
          {copied ? (
            <>
              <Check className="w-3.5 h-3.5 text-emerald-400" />
              <span>Copied</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" />
              <span>Copy code</span>
            </>
          )}
        </button>
      </div>
      <pre className="p-3.5 overflow-x-auto text-[13px] leading-relaxed font-mono">
        <code>
          {lines.map((line, i) => (
            <div key={i} className="whitespace-pre">
              {highlightCodeLine(line, i)}
            </div>
          ))}
        </code>
      </pre>
    </div>
  );
}

function isSafeExternalUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  return trimmed.startsWith("https://") || trimmed.startsWith("http://");
}

function renderInline(text: string): ReactNode[] {
  // Parse inline tokens safely: **bold**, *italic*, ~~strike~~, `code`, [label](url)
  const pattern =
    /(\*\*[^*\n]+?\*\*|`[^`\n]+?`|~~[^~\n]+?~~|\[[^\]]+?\]\([^)\s]+?\)|\*[^*\n]+?\*)/g;

  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    const key = `inl-${idx++}`;

    if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push(
        <strong key={key} className="font-semibold">
          {renderInline(token.slice(2, -2))}
        </strong>
      );
    } else if (token.startsWith("`") && token.endsWith("`")) {
      nodes.push(
        <code
          key={key}
          className="px-1.5 py-0.5 rounded bg-black/5 dark:bg-white/10 font-mono text-[0.86em] text-[#14532D] dark:text-emerald-300"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith("~~") && token.endsWith("~~")) {
      nodes.push(
        <del key={key} className="opacity-75">
          {token.slice(2, -2)}
        </del>
      );
    } else if (token.startsWith("[")) {
      const linkMatch = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(token);
      if (linkMatch) {
        const [, label, href] = linkMatch;
        if (isSafeExternalUrl(href)) {
          nodes.push(
            <a
              key={key}
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="underline decoration-[#16A34A]/60 underline-offset-2 font-medium text-[#15803D] dark:text-emerald-400 hover:text-[#166534] dark:hover:text-emerald-300"
            >
              {label}
            </a>
          );
        } else {
          nodes.push(
            <span key={key} className="font-medium">
              {label}
            </span>
          );
        }
      } else {
        nodes.push(token);
      }
    } else if (token.startsWith("*") && token.endsWith("*")) {
      nodes.push(
        <em key={key} className="italic">
          {token.slice(1, -1)}
        </em>
      );
    } else {
      nodes.push(token);
    }

    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

function isTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes("|") || !trimmed.includes("-")) return false;
  const cells = trimmed
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

function parseTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

export function MarkdownRenderer({ content, streaming = false }: MarkdownRendererProps) {
  const normalized = content.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  const blocks: ReactNode[] = [];

  let i = 0;
  let blockKey = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // 1. Fenced Code Block (```lang ... ```)
    if (trimmed.startsWith("```")) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length && lines[i].trim().startsWith("```")) {
        i += 1;
      }
      blocks.push(<CodeBlock key={`b-${blockKey++}`} code={codeLines.join("\n")} language={lang} />);
      continue;
    }

    // 2. Headings (#, ##, ###, ####)
    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2];
      const cls =
        level === 1
          ? "text-lg font-bold mt-4 mb-2 text-[#0F1F14] dark:text-slate-100"
          : level === 2
          ? "text-base font-bold mt-3.5 mb-1.5 text-[#14532D] dark:text-emerald-300"
          : "text-sm font-bold mt-3 mb-1 text-[#14532D] dark:text-emerald-200";
      blocks.push(
        <div key={`b-${blockKey++}`} className={cls}>
          {renderInline(text)}
        </div>
      );
      i += 1;
      continue;
    }

    // 3. Horizontal Rule
    if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
      blocks.push(
        <hr
          key={`b-${blockKey++}`}
          className="my-3 border-[#DCE8DC] dark:border-slate-700"
        />
      );
      i += 1;
      continue;
    }

    // 4. GFM Table
    if (
      trimmed.includes("|") &&
      i + 1 < lines.length &&
      isTableSeparatorLine(lines[i + 1])
    ) {
      const headers = parseTableRow(lines[i]);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes("|") && !lines[i].trim().startsWith("```")) {
        rows.push(parseTableRow(lines[i]));
        i += 1;
      }

      blocks.push(
        <div
          key={`b-${blockKey++}`}
          className="my-3 overflow-x-auto rounded-xl border border-[#DCE8DC] dark:border-slate-700"
        >
          <table className="w-full text-left border-collapse text-xs sm:text-[13px]">
            <thead>
              <tr className="bg-[#EAF5EC] dark:bg-slate-800/90 text-[#14532D] dark:text-emerald-300">
                {headers.map((h, hIdx) => (
                  <th
                    key={hIdx}
                    className="px-3.5 py-2.5 font-semibold border-b border-[#DCE8DC] dark:border-slate-700 whitespace-nowrap"
                  >
                    {renderInline(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF4EE] dark:divide-slate-800 bg-white dark:bg-slate-900/60">
              {rows.map((row, rIdx) => (
                <tr key={rIdx} className="hover:bg-[#FAFDF9] dark:hover:bg-slate-800/40">
                  {headers.map((_, cIdx) => (
                    <td
                      key={cIdx}
                      className="px-3.5 py-2 text-[#1F2E23] dark:text-slate-200 align-top"
                    >
                      {renderInline(row[cIdx] || "")}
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

    // 5. Blockquote (> ...)
    if (trimmed.startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i += 1;
      }
      blocks.push(
        <blockquote
          key={`b-${blockKey++}`}
          className="my-2.5 rounded-xl bg-[#EAF5EC]/70 dark:bg-emerald-950/35 border border-[#CFE4D0] dark:border-emerald-900/60 px-3.5 py-2.5 text-[13.5px] text-[#1D3B26] dark:text-emerald-100 space-y-1"
        >
          {quoteLines.map((ql, idx) => (
            <p key={idx}>{renderInline(ql)}</p>
          ))}
        </blockquote>
      );
      continue;
    }

    // 6. Unordered List (- or *)
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*+]\s+/, ""));
        i += 1;
      }
      blocks.push(
        <ul key={`b-${blockKey++}`} className="my-2 pl-5 list-disc space-y-1.5">
          {items.map((item, idx) => (
            <li key={idx} className="leading-relaxed">
              {renderInline(item)}
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // 7. Ordered List (1. 2. ...)
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ""));
        i += 1;
      }
      blocks.push(
        <ol key={`b-${blockKey++}`} className="my-2 pl-5 list-decimal space-y-1.5">
          {items.map((item, idx) => (
            <li key={idx} className="leading-relaxed">
              {renderInline(item)}
            </li>
          ))}
        </ol>
      );
      continue;
    }

    // 8. Paragraph
    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i];
      const curTrim = cur.trim();
      if (
        !curTrim ||
        curTrim.startsWith("```") ||
        /^(#{1,4})\s+/.test(curTrim) ||
        curTrim.startsWith(">") ||
        /^[-*+]\s+/.test(curTrim) ||
        /^\d+\.\s+/.test(curTrim) ||
        /^(-{3,}|\*{3,})$/.test(curTrim) ||
        (curTrim.includes("|") && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1]))
      ) {
        break;
      }
      paraLines.push(cur);
      i += 1;
    }

    blocks.push(
      <p key={`b-${blockKey++}`} className="my-1.5 leading-relaxed">
        {paraLines.map((pl, idx) => (
          <Fragment key={idx}>
            {idx > 0 && <br />}
            {renderInline(pl)}
          </Fragment>
        ))}
      </p>
    );
  }

  return (
    <div className="text-[14.5px] leading-relaxed break-words">
      {blocks}
      {streaming && (
        <span
          aria-hidden="true"
          className="inline-block w-2 h-4 ml-1 align-middle bg-[#16A34A] dark:bg-emerald-400 animate-pulse rounded-[2px]"
        />
      )}
    </div>
  );
}
