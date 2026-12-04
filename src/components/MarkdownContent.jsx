// src/components/MarkdownContent.jsx
// Lightweight, dependency-free markdown renderer used by chat messages and
// document previews. It intentionally renders React nodes (never innerHTML)
// so HTML-like model output cannot be interpreted by the browser.

function renderInline(text, keyPrefix) {
  const tokens = String(text).split(/(\*\*[\s\S]*?\*\*|`[^`\n]+`)/g);
  return tokens.map((token, i) => {
    if (token.startsWith("**") && token.endsWith("**") && token.length > 4) {
      return <strong key={`${keyPrefix}-b-${i}`}>{token.slice(2, -2)}</strong>;
    }
    if (token.startsWith("`") && token.endsWith("`") && token.length > 2) {
      return (
        <code
          key={`${keyPrefix}-c-${i}`}
          className="px-1 py-0.5 bg-gray-800 rounded text-violet-300 text-xs font-mono"
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    return token;
  });
}

// Split markdown into text and fenced-code blocks. A fence only opens at the
// start of a line, and an unclosed fence (still streaming, or truncated by the
// provider) is rendered as a code block instead of leaking raw backticks.
export function splitMarkdownBlocks(content) {
  const text = String(content || "").replace(/\r\n/g, "\n");
  const blocks = [];
  const fence = /(?:^|\n)```([^\n`]*)(?:\n|$)([\s\S]*?)(?:```|$)/g;
  let lastIndex = 0;
  let match;

  while ((match = fence.exec(text)) !== null) {
    const fenceStart = match[0].startsWith("\n") ? match.index + 1 : match.index;
    if (fenceStart > lastIndex) {
      blocks.push({ type: "text", content: text.slice(lastIndex, fenceStart) });
    }
    blocks.push({
      type: "code",
      lang: (match[1] || "").trim(),
      code: match[2] || "",
    });
    lastIndex = fence.lastIndex;
    if (match[0].length === 0) break;
  }

  if (lastIndex < text.length) {
    blocks.push({ type: "text", content: text.slice(lastIndex) });
  }

  return blocks;
}

function parseTableRow(line) {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

function isTableSeparator(cells) {
  return cells.length > 0 && cells.every((cell) => /^:?-{2,}:?$/.test(cell) || cell === "");
}

function TableBlock({ lines, keyPrefix }) {
  const parsed = lines.map(parseTableRow);
  const headers = parsed[0] || [];
  let rows = parsed.slice(1);
  if (rows.length && isTableSeparator(rows[0])) rows = rows.slice(1);

  if (!headers.length) return null;

  return (
    <div className="overflow-x-auto rounded-lg border border-gray-700">
      <table className="min-w-full text-xs">
        <thead className="bg-gray-800 text-gray-300">
          <tr>
            {headers.map((header, i) => (
              <th key={`${keyPrefix}-h-${i}`} className="px-3 py-2 text-left font-semibold">
                {renderInline(header, `${keyPrefix}-h-${i}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-800">
          {rows.map((row, r) => (
            <tr key={`${keyPrefix}-r-${r}`}>
              {headers.map((_, c) => (
                <td key={`${keyPrefix}-r-${r}-c-${c}`} className="px-3 py-2 text-gray-300">
                  {renderInline(row[c] ?? "", `${keyPrefix}-r-${r}-c-${c}`)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const HEADING_CLASSES = {
  1: "text-lg font-bold text-white mt-2",
  2: "text-base font-semibold text-violet-300 mt-2",
  3: "text-sm font-semibold text-gray-200 mt-1.5",
  4: "text-sm font-medium text-gray-300 mt-1",
};

// Render a text block line-by-line so headings, lists, tables, and paragraphs
// inside edited documents look the same as the structured preview.
function renderTextBlock(content, keyPrefix) {
  const lines = String(content).replace(/\r\n/g, "\n").split("\n");
  const nodes = [];
  let paragraph = [];
  let list = null;
  let nodeKey = 0;

  const flushParagraph = () => {
    if (!paragraph.length) return;
    nodes.push(
      <p key={`${keyPrefix}-p-${nodeKey++}`} className="leading-relaxed text-sm whitespace-pre-wrap">
        {renderInline(paragraph.join("\n"), `${keyPrefix}-p-${nodeKey}`)}
      </p>
    );
    paragraph = [];
  };

  const flushList = () => {
    if (!list) return;
    const Tag = list.ordered ? "ol" : "ul";
    nodes.push(
      <Tag
        key={`${keyPrefix}-l-${nodeKey++}`}
        className={`text-sm text-gray-300 space-y-1 ${list.ordered ? "list-decimal" : "list-disc"} list-inside`}
      >
        {list.items.map((item, i) => (
          <li key={`${keyPrefix}-li-${i}`}>{renderInline(item, `${keyPrefix}-li-${i}`)}</li>
        ))}
      </Tag>
    );
    list = null;
  };

  const flushAll = () => {
    flushParagraph();
    flushList();
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];

    // Table: a run of lines that start and end with a pipe.
    if (/^\s*\|.*\|\s*$/.test(line)) {
      flushAll();
      const tableLines = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) {
        tableLines.push(lines[i]);
        i++;
      }
      nodes.push(<TableBlock key={`${keyPrefix}-t-${nodeKey++}`} lines={tableLines} keyPrefix={`${keyPrefix}-t`} />);
      continue;
    }

    const heading = line.match(/^(#{1,4})\s+(.+?)\s*#*\s*$/);
    if (heading) {
      flushAll();
      const level = heading[1].length;
      const Tag = `h${level}`;
      nodes.push(
        <Tag key={`${keyPrefix}-h-${nodeKey++}`} className={HEADING_CLASSES[level]}>
          {renderInline(heading[2], `${keyPrefix}-h-${nodeKey}`)}
        </Tag>
      );
      i++;
      continue;
    }

    const bullet = line.match(/^\s*[-*+]\s+(.+)$/);
    if (bullet) {
      flushParagraph();
      if (!list || list.ordered) {
        flushList();
        list = { ordered: false, items: [] };
      }
      list.items.push(bullet[1]);
      i++;
      continue;
    }

    const ordered = line.match(/^\s*\d+[.)]\s+(.+)$/);
    if (ordered) {
      flushParagraph();
      if (!list || !list.ordered) {
        flushList();
        list = { ordered: true, items: [] };
      }
      list.items.push(ordered[1]);
      i++;
      continue;
    }

    const quote = line.match(/^\s*>\s?(.*)$/);
    if (quote) {
      flushAll();
      nodes.push(
        <blockquote
          key={`${keyPrefix}-q-${nodeKey++}`}
          className="border-l-2 border-violet-500/60 pl-3 text-sm text-gray-400 italic"
        >
          {renderInline(quote[1], `${keyPrefix}-q-${nodeKey}`)}
        </blockquote>
      );
      i++;
      continue;
    }

    if (!line.trim()) {
      flushAll();
      i++;
      continue;
    }

    flushList();
    paragraph.push(line);
    i++;
  }

  flushAll();
  return nodes;
}

export default function MarkdownContent({ content }) {
  if (!content) return null;

  const blocks = splitMarkdownBlocks(content);

  return (
    <div className="space-y-3">
      {blocks.map((block, i) => {
        if (block.type === "code") {
          return (
            <div key={i} className="rounded-xl overflow-hidden border border-gray-700">
              <div className="flex items-center justify-between px-4 py-2 bg-gray-800 border-b border-gray-700">
                <span className="text-xs text-gray-400 font-mono">{block.lang || "code"}</span>
                <button
                  onClick={() => navigator.clipboard?.writeText(block.code)}
                  className="text-xs text-gray-400 hover:text-white transition-colors"
                >
                  Copy
                </button>
              </div>
              <pre className="p-4 bg-gray-900 overflow-x-auto text-sm text-gray-100 font-mono leading-relaxed">
                <code>{block.code}</code>
              </pre>
            </div>
          );
        }

        if (!block.content) return null;
        const nodes = renderTextBlock(block.content, `b-${i}`);
        if (!nodes.length) return null;
        return <div key={i} className="space-y-2">{nodes}</div>;
      })}
    </div>
  );
}
