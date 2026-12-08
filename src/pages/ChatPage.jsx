// src/pages/ChatPage.jsx
import { useEffect, useRef, useState, useCallback, useMemo } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { useChat } from "../context/ChatContext";
import { useAuth } from "../context/AuthContext";
import { useBilling } from "../context/BillingContext";
import { documentApi, chatApi } from "../utils/api";
import { exportDocumentPdf } from "../utils/pdfExport";
import { exportDocument } from "../utils/multiFormatExport";
import MarkdownContent from "../components/MarkdownContent";
import DocumentCard from "../components/DocumentCard";
import VoiceInput from "../components/VoiceInput";
import ConfirmModal from "../components/ConfirmModal";
import { getVoiceCapabilities } from "../hooks/useVoiceInput";

const DOCUMENT_TYPES = [
  { id: "cv", label: "CV", icon: "📄" },
  { id: "resume", label: "Resume", icon: "📑" },
  { id: "report", label: "Report", icon: "📊" },
  { id: "invoice", label: "Invoice", icon: "🧾" },
  { id: "brief", label: "Project Brief", icon: "📝" },
  { id: "guide", label: "Role Guide", icon: "🧭" },
  { id: "summary", label: "Summary", icon: "📌" },
];

// ─── MAIN CHAT PAGE ────────────────────────────────────────────────────────────
// Static fallback catalog. The server's GET /api/chat/models response replaces
// this with live provider groups, plan availability, and credit costs.
const MODEL_GROUPS_FALLBACK = [
  {
    id: "gemini",
    label: "Google Gemini",
    models: [
      { id: "gemini-3.5-flash", label: "Gemini 3.5 Flash", cost: 1, badge: "Free" },
      { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash Lite", cost: 1, badge: "Free" },
    ],
  },
  {
    id: "groq",
    label: "Groq",
    models: [
      { id: "openai/gpt-oss-20b", label: "GPT-OSS 20B", cost: 1, badge: "Free" },
      { id: "qwen/qwen3.8-27b", label: "Qwen 3.8 27B", cost: 1, badge: "Free" },
    ],
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    models: [
      { id: "openrouter/auto", label: "OpenRouter Auto", cost: 1, badge: "Free" },
      { id: "meta-llama/llama-3.3-70b-instruct:free", label: "Llama 3.3 70B Free", cost: 1, badge: "Free" },
      { id: "anthropic/claude-3.5-sonnet", label: "Claude 3.5 Sonnet", cost: 3, badge: "Paid", paidOnly: true },
    ],
  },
  {
    id: "openai",
    label: "OpenAI",
    models: [
      { id: "gpt-4o-mini", label: "GPT-4o Mini", cost: 2, badge: "Paid", paidOnly: true },
      { id: "gpt-4o", label: "GPT-4o", cost: 5, badge: "Paid", paidOnly: true },
    ],
  },
];

const DEFAULT_MODEL = "gemini-3.5-flash";

export default function ChatPage() {
  const { id: conversationId } = useParams();
  const [searchParams] = useSearchParams();
  const { user, updateUser } = useAuth();
  const { syncCredits } = useBilling();

  const {
    activeConversation, messages,
    isStreaming, streamingContent, isLoadingMessages,
    error,
    loadConversations, openConversation, startNewChat,
    sendMessage, stopStream,
  } = useChat();

  const [input, setInput] = useState("");
  const [model, setModel] = useState(DEFAULT_MODEL);
  const [modelGroups, setModelGroups] = useState(MODEL_GROUPS_FALLBACK);
  const [deleteDocTarget, setDeleteDocTarget] = useState(null);
  const [deletingDoc, setDeletingDoc] = useState(false);
  const [docMode, setDocMode] = useState(false);
  const [docType, setDocType] = useState("cv");
  const [docTitle, setDocTitle] = useState("");
  const [docPrompt, setDocPrompt] = useState("");
  const [docLoading, setDocLoading] = useState(false);
  const [docError, setDocError] = useState(null);
  const [docCards, setDocCards] = useState([]);
  const [voiceAutoSend, setVoiceAutoSend] = useState(() => {
    try {
      return localStorage.getItem("codeflow.voiceAutoSend") === "1";
    } catch {
      return false;
    }
  });
  const [voiceResetKey, setVoiceResetKey] = useState(0);
  const voiceCapabilities = useMemo(() => getVoiceCapabilities(), []);
  const isPaid = ["starter", "pro", "enterprise"].includes(user?.plan);
  const voiceBaseRef = useRef("");
  const inputRef = useRef("");
  const messagesEndRef = useRef(null);
  const textareaRef = useRef(null);

  // Load conversations on mount
  useEffect(() => { loadConversations(); }, [loadConversations]);

  // Load the provider-grouped model catalog for the current plan. Falls back
  // silently to the static catalog when the request fails.
  useEffect(() => {
    let cancelled = false;
    chatApi
      .getModels()
      .then(({ data }) => {
        if (cancelled) return;
        const payload = data?.data;
        const providers = payload?.providers;
        if (!Array.isArray(providers) || providers.length === 0) return;

        const paid = (user?.plan || "free") !== "free";
        const cleaned = providers
          .map((provider) => ({
            ...provider,
            models: (provider.models || []).map((m) => ({
              ...m,
              locked: m.available === false || (m.paidOnly && !paid),
            })),
          }))
          .filter((provider) => provider.models.length > 0);
        if (!cleaned.length) return;

        setModelGroups(cleaned);
        const usableIds = cleaned.flatMap((provider) =>
          provider.models.filter((m) => !m.locked).map((m) => m.id)
        );
        const preferred = payload?.defaultModel || DEFAULT_MODEL;
        setModel((current) => {
          if (usableIds.includes(current)) return current;
          return usableIds.includes(preferred) ? preferred : usableIds[0];
        });
      })
      .catch(() => {
        // Keep the static fallback catalog.
      });
    return () => { cancelled = true; };
  }, [user?.plan]);

  // Open conversation from URL param; /chat with no id is always a fresh thread.
  useEffect(() => {
    if (conversationId) openConversation(conversationId);
    else startNewChat();
  }, [conversationId, openConversation, startNewChat]);

  // Auto-scroll to bottom
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streamingContent]);

  // Auto-resize textarea
  useEffect(() => {
    inputRef.current = input;
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
      textareaRef.current.style.height = Math.min(textareaRef.current.scrollHeight, 160) + "px";
    }
  }, [input]);

  // Persist the auto-send preference between sessions.
  useEffect(() => {
    try {
      localStorage.setItem("codeflow.voiceAutoSend", voiceAutoSend ? "1" : "0");
    } catch {
      // localStorage can be unavailable in private modes.
    }
  }, [voiceAutoSend]);

  // Pre-fill Document Mode from dashboard template links (?doc=cv&prompt=...).
  useEffect(() => {
    const requestedType = searchParams.get("doc");
    const requestedPrompt = searchParams.get("prompt");
    if (!requestedType && !requestedPrompt) return;
    if (requestedType && DOCUMENT_TYPES.some((t) => t.id === requestedType)) {
      setDocType(requestedType);
      setDocMode(true);
    }
    if (requestedPrompt) {
      setDocPrompt(requestedPrompt);
      setDocMode(true);
    }
  }, [searchParams]);

  // Document cards and voice notes are thread-local UI state. Clear them when
  // the user opens another conversation so nothing leaks between threads.
  useEffect(() => {
    setDocCards([]);
    setDocError(null);
    setVoiceResetKey((key) => key + 1);
  }, [conversationId]);

  const requestDocument = useCallback(
    async ({ prompt, docType: type, title, replaceId = null }) => {
      const cleanPrompt = String(prompt || "").trim();
      if (cleanPrompt.length < 10) {
        setDocError("Describe the document in at least 10 characters.");
        return;
      }

      setDocLoading(true);
      setDocError(null);
      try {
        const payload = { prompt: cleanPrompt, docType: type };
        if (title?.trim()) payload.title = title.trim();

        const { data } = await documentApi.generate(payload);
        const created = data.data.document;
        setDocCards((prev) =>
          replaceId
            ? prev.map((doc) => (doc._id === replaceId ? created : doc))
            : [created, ...prev]
        );

        if (typeof data.data.creditsRemaining === "number") {
          updateUser({ credits: data.data.creditsRemaining });
          syncCredits(data.data.creditsRemaining);
        }

        setDocMode(false);
        setDocPrompt("");
        setDocTitle("");
      } catch (err) {
        setDocError(err.message || "Document generation failed.");
      } finally {
        setDocLoading(false);
      }
    },
    [syncCredits, updateUser]
  );

  const handleGenerateDocument = useCallback(() => {
    requestDocument({ prompt: docPrompt, docType, title: docTitle });
  }, [requestDocument, docPrompt, docType, docTitle]);

  const handleRegenerateDocument = useCallback(
    (doc) => {
      requestDocument({
        prompt: doc.prompt,
        docType: doc.docType,
        title: doc.title,
        replaceId: doc._id,
      });
    },
    [requestDocument]
  );

  const handleUpdateDocument = useCallback((updated) => {
    setDocCards((prev) => prev.map((doc) => (doc._id === updated._id ? updated : doc)));
  }, []);

  const handleDownloadDocument = useCallback(async (doc) => {
    try {
      await exportDocumentPdf(doc, { plan: user?.plan });
    } catch (err) {
      setDocError(err.message || "Could not export PDF.");
    }
  }, [user?.plan]);

  const handleExportDocument = useCallback(async (doc, format) => {
    try {
      await exportDocument(doc, format, { plan: user?.plan });
    } catch (err) {
      setDocError(err.message || "Could not export this format.");
      throw err;
    }
  }, [user?.plan]);

  const handleDeleteDocumentCard = useCallback((doc) => {
    setDeleteDocTarget(doc);
  }, []);

  const confirmDeleteDocumentCard = useCallback(async () => {
    if (!deleteDocTarget) return;
    setDeletingDoc(true);
    try {
      await documentApi.remove(deleteDocTarget._id);
      setDocCards((prev) => prev.filter((item) => item._id !== deleteDocTarget._id));
      setDeleteDocTarget(null);
    } catch (err) {
      setDocError(err.message || "Could not delete document.");
    } finally {
      setDeletingDoc(false);
    }
  }, [deleteDocTarget]);

  const handleSend = useCallback(async (overrideText) => {
    const source = typeof overrideText === "string" ? overrideText : input;
    const text = source.trim();
    if (!text || isStreaming || isLoadingMessages) return;

    setInput("");
    // Revoke any in-memory voice recording as soon as a message is sent.
    setVoiceResetKey((key) => key + 1);
    await sendMessage(text, { model, conversationId: activeConversation?._id });
  }, [input, isStreaming, isLoadingMessages, sendMessage, model, activeConversation]);

  const handleVoiceStart = useCallback(() => {
    const existing = inputRef.current;
    voiceBaseRef.current = existing.trim() ? `${existing.trimEnd()} ` : "";
  }, []);

  const handleVoiceTranscript = useCallback((transcript) => {
    setInput(`${voiceBaseRef.current}${transcript}`);
  }, []);

  const handleVoiceAutoSubmit = useCallback((transcript) => {
    const text = `${voiceBaseRef.current}${transcript}`.trim();
    if (text) handleSend(text);
  }, [handleSend]);

  const handleKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleSend(); }
  };

  const allMessages = [
    ...messages,
    ...(isStreaming && streamingContent
      ? [{ _id: "streaming", role: "assistant", content: streamingContent, streaming: true }]
      : []),
  ];

  return (
    <div className="flex h-full flex-col bg-gray-950 text-white overflow-hidden">
      {/* Top bar */}
      <header className="flex items-center gap-3 px-4 py-3 border-b border-gray-800 bg-gray-900/50 backdrop-blur-sm">
        <span className="text-sm font-medium text-gray-200 truncate flex-1">
          {activeConversation?.title || "New conversation"}
        </span>
        <button
          onClick={() => setDocMode((open) => !open)}
          className={`text-xs px-3 py-1.5 rounded-lg border transition-colors ${
            docMode
              ? "bg-violet-600 border-violet-500 text-white"
              : "bg-gray-800 border-gray-700 text-gray-300 hover:border-violet-500/60 hover:text-violet-300"
          }`}
          title="Create a document"
        >
          📄 Create Document
        </button>
        {/* Model selector: provider groups with cost and plan badge */}
        <select value={model} onChange={(e) => setModel(e.target.value)}
          aria-label="Select AI model"
          title="Choose an AI provider and model"
          className="text-xs bg-gray-800 border border-gray-700 text-gray-300 rounded-lg px-2 py-1.5 max-w-[15rem] focus:outline-none focus:ring-1 focus:ring-violet-500">
          {modelGroups.map((group) => (
            <optgroup key={group.id} label={group.label}>
              {group.models.map((m) => {
                const locked = m.locked || (m.paidOnly && !isPaid);
                return (
                  <option key={m.id} value={m.id} disabled={locked}>
                    {m.label} · {m.cost} {m.cost === 1 ? "credit" : "credits"} · {m.badge}
                    {locked ? " (upgrade)" : ""}
                  </option>
                );
              })}
            </optgroup>
          ))}
        </select>
      </header>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto">
          {isLoadingMessages ? (
            <div className="flex items-center justify-center h-full">
              <div className="animate-spin h-8 w-8 border-2 border-violet-500 border-t-transparent rounded-full" />
            </div>
          ) : allMessages.length === 0 && docCards.length === 0 ? (
            /* Empty state */
            <div className="flex flex-col items-center justify-center h-full gap-6 px-4 text-center">
              <div className="text-6xl">⚡</div>
              <div>
                <h2 className="text-2xl font-bold text-white">How can I help you code today?</h2>
                <p className="text-gray-400 mt-2">Ask me anything — I can write, debug, explain, and review code.</p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full max-w-xl">
                {[
                  "Write a React hook for debouncing",
                  "Explain async/await vs promises",
                  "Debug this Python error: TypeError...",
                  "Create a REST API with Express.js",
                ].map((s) => (
                  <button key={s} onClick={() => setInput(s)}
                    className="p-3 bg-gray-800 hover:bg-gray-700 border border-gray-700 rounded-xl text-sm text-left text-gray-300 transition-colors">
                    {s}
                  </button>
                ))}
              </div>
              <button
                onClick={() => setDocMode(true)}
                className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-violet-500/40 bg-violet-600/10 text-violet-300 text-sm font-medium hover:bg-violet-600/20 transition-colors"
              >
                📄 Create a document instead
              </button>
            </div>
          ) : (
            <div className="max-w-3xl mx-auto px-4 py-6 space-y-6">
              {allMessages.map((msg) => (
                <div key={msg._id}
                  className={`flex gap-3 ${msg.role === "user" ? "flex-row-reverse" : "flex-row"}`}>
                  {/* Avatar */}
                  <div className={`flex-shrink-0 w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold
                    ${msg.role === "user" ? "bg-violet-600" : "bg-gray-700"}`}>
                    {msg.role === "user" ? (user?.name?.[0] || "U") : "⚡"}
                  </div>
                  {/* Bubble */}
                  <div className={`max-w-[80%] rounded-2xl px-4 py-3
                    ${msg.role === "user"
                      ? "bg-violet-600 text-white rounded-tr-sm"
                      : "bg-gray-800 text-gray-100 rounded-tl-sm"}`}>
                    <MarkdownContent content={msg.content} />
                    {msg.streaming && (
                      <span className="inline-block w-2 h-4 bg-violet-400 rounded-sm animate-pulse ml-1" />
                    )}
                    {msg.tokensUsed && (
                      <p className="text-xs text-gray-500 mt-2">{msg.tokensUsed} tokens</p>
                    )}
                  </div>
                </div>
              ))}
              {docCards.map((doc) => (
                <DocumentCard
                  key={doc._id}
                  doc={doc}
                  onDownload={handleDownloadDocument}
                  onExport={handleExportDocument}
                  onRegenerate={handleRegenerateDocument}
                  onUpdate={handleUpdateDocument}
                  onDelete={handleDeleteDocumentCard}
                />
              ))}
              {error && (
                <div className="p-3 bg-red-500/10 border border-red-500/30 rounded-xl text-sm text-red-400 text-center">
                  {error}
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>
          )}
        </div>

        {/* ── DOCUMENT MODE ─────────────────────────────────────────────────── */}
        {docMode && (
          <div className="border-t border-violet-500/20 bg-gray-900 px-4 py-4">
            <div className="max-w-3xl mx-auto space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-white">📄 Create a document</h3>
                <button
                  onClick={() => setDocMode(false)}
                  className="text-gray-400 hover:text-white text-sm"
                  title="Close document mode"
                >
                  ✕
                </button>
              </div>

              <div className="flex flex-wrap gap-2">
                {DOCUMENT_TYPES.map((type) => (
                  <button
                    key={type.id}
                    onClick={() => setDocType(type.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                      docType === type.id
                        ? "bg-violet-600 border-violet-500 text-white"
                        : "bg-gray-800 border-gray-700 text-gray-300 hover:border-gray-600"
                    }`}
                  >
                    {type.icon} {type.label}
                  </button>
                ))}
              </div>

              <input
                value={docTitle}
                onChange={(e) => setDocTitle(e.target.value)}
                placeholder="Optional title (AI suggests one if blank)"
                maxLength={200}
                className="w-full px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-white text-sm placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-violet-500"
              />

              <textarea
                value={docPrompt}
                onChange={(e) => setDocPrompt(e.target.value)}
                placeholder="Describe the document — role, audience, key details, tone..."
                rows={3}
                maxLength={4000}
                className="w-full px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-white text-sm placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-violet-500 resize-none"
              />

              {docError && <p className="text-xs text-red-400">{docError}</p>}

              <div className="flex items-center justify-between gap-3">
                <p className="text-xs text-gray-500">
                  Uses 1 credit · {user?.credits ?? 0} left
                </p>
                <button
                  onClick={handleGenerateDocument}
                  disabled={docLoading || docPrompt.trim().length < 10 || (user?.credits ?? 0) < 1}
                  className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold transition-colors"
                >
                  {docLoading ? "Generating..." : "Generate document"}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ── INPUT BAR ──────────────────────────────────────────────────────── */}
        <div className="border-t border-gray-800 bg-gray-900/50 backdrop-blur-sm p-4">
          <div className="max-w-3xl mx-auto">
            <div className="flex gap-3 items-end bg-gray-800 border border-gray-700 rounded-2xl p-3
              focus-within:border-violet-500 transition-colors">
              <textarea
                ref={textareaRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Ask me anything about code..."
                rows={1}
                disabled={isStreaming || isLoadingMessages}
                className="flex-1 bg-transparent text-white placeholder-gray-500 text-sm resize-none
                  outline-none min-h-[24px] max-h-40 leading-relaxed disabled:opacity-50"
              />
              <VoiceInput
                onTranscript={handleVoiceTranscript}
                onStart={handleVoiceStart}
                onAutoSubmit={handleVoiceAutoSubmit}
                autoSubmit={voiceAutoSend}
                disabled={isStreaming || isLoadingMessages}
                resetKey={voiceResetKey}
              />
              {isStreaming ? (
                <button onClick={stopStream}
                  className="flex-shrink-0 p-2 bg-red-600 hover:bg-red-500 text-white rounded-xl transition-colors"
                  title="Stop generating">
                  ⏹
                </button>
              ) : (
                <button onClick={() => handleSend()} disabled={!input.trim() || isLoadingMessages}
                  className="flex-shrink-0 p-2 bg-violet-600 hover:bg-violet-500 disabled:opacity-40
                  disabled:cursor-not-allowed text-white rounded-xl transition-colors"
                  title="Send (Enter)">
                  ➤
                </button>
              )}
            </div>
            <div className="text-xs text-gray-600 text-center mt-2">
              <span>Press Enter to send · Shift+Enter for new line · {user?.credits ?? 0} credits left</span>
              {voiceCapabilities.speechRecognition && (
                <button
                  type="button"
                  onClick={() => setVoiceAutoSend((value) => !value)}
                  className={`ml-2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 align-middle transition-colors ${
                    voiceAutoSend
                      ? "bg-violet-600/20 text-violet-300"
                      : "text-gray-500 hover:text-gray-300"
                  }`}
                  title="Automatically send the transcribed text when you stop speaking"
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${voiceAutoSend ? "bg-violet-400" : "bg-gray-600"}`} />
                  Auto-send {voiceAutoSend ? "on" : "off"}
                </button>
              )}
            </div>
          </div>
        </div>

      <ConfirmModal
        open={Boolean(deleteDocTarget)}
        variant="danger"
        title="Delete document?"
        message={
          deleteDocTarget?.title
            ? `"${deleteDocTarget.title}" will be permanently deleted.`
            : "This document will be permanently deleted."
        }
        confirmLabel="Delete"
        loading={deletingDoc}
        onConfirm={confirmDeleteDocumentCard}
        onClose={() => { if (!deletingDoc) setDeleteDocTarget(null); }}
      />
    </div>
  );
}
