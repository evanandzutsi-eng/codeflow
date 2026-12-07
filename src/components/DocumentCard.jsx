// src/components/DocumentCard.jsx
// In-chat preview for a generated document with Download, Edit, Regenerate,
// and Delete actions. The editor edits the portable markdown rendering; the
// PDF exporter falls back to markdown when structuredContent is cleared.

import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import MarkdownContent from "./MarkdownContent";

const DOC_ICONS = {
  cv: "📄",
  resume: "📑",
  report: "📊",
  invoice: "🧾",
  brief: "📝",
  guide: "🧭",
  summary: "📌",
};

function StructuredPreview({ content }) {
  if (!content?.sections?.length) return null;

  return (
    <div className="space-y-4">
      {content.summary && (
        <p className="text-sm text-gray-300 leading-relaxed">{content.summary}</p>
      )}
      {content.sections.map((section, i) => (
        <div key={i} className="space-y-1.5">
          <h4 className="text-sm font-semibold text-violet-300">{section.heading}</h4>
          {section.body && (
            <p className="text-sm text-gray-300 leading-relaxed whitespace-pre-wrap">
              {section.body}
            </p>
          )}
          {section.bullets?.length > 0 && (
            <ul className="list-disc list-inside text-sm text-gray-300 space-y-1">
              {section.bullets.map((bullet, j) => (
                <li key={j}>{bullet}</li>
              ))}
            </ul>
          )}
          {section.table?.headers?.length > 0 && (
            <div className="overflow-x-auto rounded-lg border border-gray-700 mt-2">
              <table className="min-w-full text-xs">
                <thead className="bg-gray-800 text-gray-300">
                  <tr>
                    {section.table.headers.map((header, j) => (
                      <th key={j} className="px-3 py-2 text-left font-semibold">
                        {header}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-800">
                  {(section.table.rows || []).map((row, r) => (
                    <tr key={r}>
                      {section.table.headers.map((_, c) => (
                        <td key={c} className="px-3 py-2 text-gray-300">
                          {row[c] ?? ""}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

export default function DocumentCard({ doc, onDownload, onRegenerate, onUpdate, onDelete }) {
  const { user } = useAuth();
  const plan = user?.plan || "free";
  const isPaid = Boolean(plan && plan !== "free");
  const [editing, setEditing] = useState(false);
  const [draftTitle, setDraftTitle] = useState(doc.title || "");
  const [draftMarkdown, setDraftMarkdown] = useState(doc.markdownContent || "");

  useEffect(() => {
    setDraftTitle(doc.title || "");
    setDraftMarkdown(doc.markdownContent || "");
  }, [doc]);

  const handleSave = () => {
    onUpdate?.({
      ...doc,
      title: draftTitle.trim() || doc.title,
      markdownContent: draftMarkdown,
      // Once edited, the markdown is the source of truth for preview + PDF.
      structuredContent: null,
    });
    setEditing(false);
  };

  return (
    <div className="rounded-2xl border border-violet-500/30 bg-gray-900/80 overflow-hidden">
      <div className="flex items-start justify-between gap-3 px-4 py-3 bg-violet-600/10 border-b border-violet-500/20">
        <div className="flex items-center gap-3 min-w-0">
          <span className="text-2xl flex-shrink-0">{DOC_ICONS[doc.docType] || "📄"}</span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-white truncate">{doc.title}</p>
            <p className="text-xs text-gray-400 capitalize">
              {doc.docType} · {doc.creditsUsed ?? 1} credit
            </p>
          </div>
        </div>
        <div className="flex flex-col items-end gap-1 flex-shrink-0">
          <span className="text-xs text-violet-300 bg-violet-600/20 px-2 py-0.5 rounded-full">
            Document
          </span>
          {isPaid && (
            <span
              className="text-[11px] font-medium text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 rounded-full"
              title="PDFs export without any CodeFlow branding"
            >
              White-label PDF
            </span>
          )}
        </div>
      </div>

      <div className="max-h-80 overflow-y-auto px-4 py-4">
        {doc.structuredContent?.sections?.length ? (
          <StructuredPreview content={doc.structuredContent} />
        ) : (
          <MarkdownContent content={doc.markdownContent} />
        )}
      </div>

      <div className="flex flex-wrap gap-2 px-4 py-3 border-t border-gray-800 bg-gray-950/40">
        <button
          onClick={() => onDownload?.(doc)}
          className="px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium transition-colors"
        >
          ⬇ Download PDF
        </button>
        <button
          onClick={() => setEditing(true)}
          className="px-3 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-200 text-xs font-medium transition-colors"
        >
          ✏️ Edit
        </button>
        <button
          onClick={() => onRegenerate?.(doc)}
          className="px-3 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-200 text-xs font-medium transition-colors"
        >
          ↻ Regenerate
        </button>
        <button
          onClick={() => onDelete?.(doc)}
          className="px-3 py-1.5 rounded-lg bg-red-600/20 hover:bg-red-600/30 text-red-300 text-xs font-medium transition-colors ml-auto"
        >
          🗑️ Delete
        </button>
        {!isPaid && (
          <p className="w-full text-[11px] leading-relaxed text-gray-500">
            Includes CodeFlow branding —{" "}
            <Link to="/billing" className="text-violet-400 hover:text-violet-300">
              upgrade for white-label PDFs
            </Link>
          </p>
        )}
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-2xl bg-gray-900 border border-gray-800 rounded-2xl shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-gray-800">
              <h3 className="text-lg font-semibold text-white">Edit before export</h3>
              <p className="text-xs text-gray-400 mt-1">
                Markdown is the source of truth once you save edits.
              </p>
            </div>
            <div className="p-5 space-y-3">
              <input
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                placeholder="Document title"
                className="w-full px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-white text-sm focus:outline-none focus:ring-2 focus:ring-violet-500"
              />
              <textarea
                value={draftMarkdown}
                onChange={(e) => setDraftMarkdown(e.target.value)}
                rows={16}
                className="w-full px-3 py-2 bg-gray-950 border border-gray-700 rounded-lg text-gray-100 text-xs font-mono leading-relaxed focus:outline-none focus:ring-2 focus:ring-violet-500 resize-y"
              />
            </div>
            <div className="flex justify-end gap-2 px-5 py-4 border-t border-gray-800">
              <button
                onClick={() => setEditing(false)}
                className="px-4 py-2 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-200 text-sm"
              >
                Cancel
              </button>
              <button
                onClick={handleSave}
                className="px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-sm font-medium"
              >
                Save changes
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
