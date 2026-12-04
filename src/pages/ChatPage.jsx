// src/pages/ChatPage.jsx
import { useEffect, useRef, useState, useCallback } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useChat } from "../context/ChatContext";
import { useAuth } from "../context/AuthContext";

// ─── MARKDOWN-LIKE CODE RENDERER ─────────────────────────────────────────────
// Render inline markdown as React nodes (never innerHTML) so HTML/code in an
// AI response cannot be interpreted by the browser and disappear.
function renderInline(text, keyPrefix) {
  const tokens = text.split(/(\*\*[\s\S]*?\*\*|`[^`\n]+`)/g);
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

function MessageContent({ content }) {
  if (!content) return null;

  // Match closed fences AND a trailing unclosed fence. The latter happens
  // while a response is still streaming or when max_tokens truncates output;
  // it must still render as a code block instead of disappearing.
  const parts = content.split(/(```[\s\S]*?(?:```|$))/g);

  return (
    <div className="space-y-3">
      {parts.map((part, i) => {
        if (!part) return null;

        if (part.startsWith("```")) {
          const raw = part.slice(3);
          const closed = raw.endsWith("```");
          const inner = closed ? raw.slice(0, -3) : raw;
          const newlineIndex = inner.indexOf("\n");
          const lang = newlineIndex === -1 ? inner.trim() : inner.slice(0, newlineIndex).trim();
          const code = newlineIndex === -1 ? "" : inner.slice(newlineIndex + 1);

          return (
            <div key={i} className="rounded-xl overflow-hidden border border-gray-700">
              <div className="flex items-center justify-between px-4 py-2 bg-gray-800 border-b border-gray-700">
                <span className="text-xs text-gray-400 font-mono">{lang || "code"}</span>
                <button
                  onClick={() => navigator.clipboard?.writeText(code)}
                  className="text-xs text-gray-400 hover:text-white transition-colors"
                >
                  Copy
                </button>
              </div>
              <pre className="p-4 bg-gray-900 overflow-x-auto text-sm text-gray-100 font-mono leading-relaxed">
                <code>{code}</code>
              </pre>
            </div>
          );
        }

        // Regular text — handle **bold** and `inline code` safely.
        return (
          <p key={i} className="leading-relaxed text-sm whitespace-pre-wrap">
            {renderInline(part, i)}
          </p>
        );
      })}
    </div>
  );
}

// ─── CONVERSATION SIDEBAR ITEM ────────────────────────────────────────────────
function ConversationItem({ conversation, active, onClick, onDelete, onRename }) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(conversation.title);
  const inputRef = useRef(null);

  const handleRenameSubmit = () => {
    if (title.trim() && title !== conversation.title) {
      onRename(conversation._id, title.trim());
    }
    setEditing(false);
  };

  return (
    <div
      onClick={() => !editing && onClick(conversation._id)}
      className={`group flex items-center gap-2 px-3 py-2.5 rounded-xl cursor-pointer transition-colors
        ${active ? "bg-violet-600/20 border border-violet-500/30" : "hover:bg-gray-800 border border-transparent"}`}
    >
      <span className="text-lg flex-shrink-0">💬</span>
      <div className="flex-1 min-w-0">
        {editing ? (
          <input
            ref={inputRef}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={handleRenameSubmit}
            onKeyDown={(e) => { if (e.key === "Enter") handleRenameSubmit(); if (e.key === "Escape") setEditing(false); }}
            onClick={(e) => e.stopPropagation()}
            autoFocus
            className="w-full bg-gray-700 text-white text-sm px-2 py-0.5 rounded outline-none"
          />
        ) : (
          <p className="text-sm text-gray-200 truncate">{conversation.title}</p>
        )}
        <p className="text-xs text-gray-500 mt-0.5">
          {conversation.messageCount || 0} messages
        </p>
      </div>
      {/* Actions — shown on hover */}
      <div className="hidden group-hover:flex gap-1 flex-shrink-0">
        <button onClick={(e) => { e.stopPropagation(); setEditing(true); }}
          className="p-1 text-gray-400 hover:text-white rounded transition-colors" title="Rename">
          ✏️
        </button>
        <button onClick={(e) => { e.stopPropagation(); onDelete(conversation._id); }}
          className="p-1 text-gray-400 hover:text-red-400 rounded transition-colors" title="Delete">
          🗑️
        </button>
      </div>
    </div>
  );
}

// ─── MAIN CHAT PAGE ────────────────────────────────────────────────────────────
const MODELS = [
  { id: "gpt-4o-mini", label: "GPT-4o Mini", cost: "1 credit/msg", badge: "Fast" },
  { id: "gpt-4o",      label: "GPT-4o",      cost: "5 credits/msg", badge: "Smart" },
];

export default function ChatPage() {
  const { id: conversationId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();

  const {
    conversations, activeConversation, messages,
    isStreaming, streamingContent, isLoadingMessages, isLoadingConversations,
    error,
    loadConversations, openConversation, startNewChat,
    renameConversation, deleteConversation, sendMessage, stopStream,
  } = useChat();

  const [input, setInput] = useState("");
  const [model, setModel] = useState("gpt-4o-mini");
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const messagesEndRef = useRef(null);
  const textareaRef = useRef(null);

  // Load conversations on mount
  useEffect(() => { loadConversations(); }, [loadConversations]);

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
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
      textareaRef.current.style.height = Math.min(textareaRef.current.scrollHeight, 160) + "px";
    }
  }, [input]);

  const handleSend = useCallback(async () => {
    const text = input.trim();
    if (!text || isStreaming || isLoadingMessages) return;
    setInput("");
    await sendMessage(text, { model, conversationId: activeConversation?._id });
  }, [input, isStreaming, isLoadingMessages, sendMessage, model, activeConversation]);

  const handleKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleSend(); }
  };

  const handleNewChat = () => {
    // Clear the active thread immediately. The server conversation is created
    // on the first message so it gets an auto-generated title.
    startNewChat();
    navigate("/chat");
  };

  const handleDelete = async (id) => {
    if (!window.confirm("Delete this conversation?")) return;
    await deleteConversation(id);
    if (conversationId === id) navigate("/chat");
  };

  const allMessages = [
    ...messages,
    ...(isStreaming && streamingContent
      ? [{ _id: "streaming", role: "assistant", content: streamingContent, streaming: true }]
      : []),
  ];

  return (
    <div className="flex h-screen bg-gray-950 text-white overflow-hidden">
      {/* ── SIDEBAR ─────────────────────────────────────────────────────────── */}
      <aside className={`${sidebarOpen ? "w-72" : "w-0"} flex-shrink-0 transition-all duration-300 overflow-hidden border-r border-gray-800 flex flex-col bg-gray-900`}>
        <div className="p-4 border-b border-gray-800 flex items-center justify-between">
          <span className="font-bold text-lg">⚡ CodeFlow</span>
          <button onClick={handleNewChat}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-violet-600 hover:bg-violet-500 rounded-lg text-sm font-medium transition-colors">
            + New
          </button>
        </div>

        {/* Credits badge */}
        <div className="px-4 py-3 border-b border-gray-800">
          <div className="flex items-center justify-between text-sm">
            <span className="text-gray-400">Credits remaining</span>
            <span className={`font-bold ${user?.credits <= 5 ? "text-red-400" : "text-violet-400"}`}>
              {user?.credits ?? "—"}
            </span>
          </div>
          {user?.credits <= 5 && (
            <a href="/billing" className="mt-2 block text-xs text-center py-1.5 bg-violet-600/20 border border-violet-500/30 rounded-lg text-violet-400 hover:bg-violet-600/30 transition-colors">
              Buy more credits →
            </a>
          )}
        </div>

        {/* Conversations list */}
        <div className="flex-1 overflow-y-auto p-3 space-y-1">
          {isLoadingConversations ? (
            <div className="flex items-center justify-center py-8">
              <div className="animate-spin h-5 w-5 border-2 border-violet-500 border-t-transparent rounded-full" />
            </div>
          ) : conversations.length === 0 ? (
            <div className="text-center py-8 text-gray-500 text-sm">
              <p className="text-2xl mb-2">💬</p>
              <p>No conversations yet</p>
              <p className="text-xs mt-1">Start a new chat above</p>
            </div>
          ) : (
            conversations.map((c) => (
              <ConversationItem key={c._id} conversation={c}
                active={c._id === (activeConversation?._id || conversationId)}
                onClick={(id) => navigate(`/chat/${id}`)}
                onDelete={handleDelete}
                onRename={renameConversation}
              />
            ))
          )}
        </div>

        {/* Sidebar footer nav */}
        <div className="p-3 border-t border-gray-800 space-y-1">
          {[
            { href: "/image",   icon: "🖼️",  label: "Image Generation" },
            { href: "/billing", icon: "💳",  label: "Billing & Credits" },
            { href: "/profile", icon: "👤",  label: user?.name || "Profile" },
          ].map((item) => (
            <a key={item.href} href={item.href}
              className="flex items-center gap-3 px-3 py-2 rounded-xl text-sm text-gray-400 hover:text-white hover:bg-gray-800 transition-colors">
              <span>{item.icon}</span> {item.label}
            </a>
          ))}
        </div>
      </aside>

      {/* ── MAIN CONTENT ─────────────────────────────────────────────────────── */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top bar */}
        <header className="flex items-center gap-3 px-4 py-3 border-b border-gray-800 bg-gray-900/50 backdrop-blur-sm">
          <button onClick={() => setSidebarOpen((o) => !o)}
            className="p-2 text-gray-400 hover:text-white hover:bg-gray-800 rounded-lg transition-colors">
            ☰
          </button>
          <span className="text-sm font-medium text-gray-200 truncate flex-1">
            {activeConversation?.title || "New conversation"}
          </span>
          {/* Model selector */}
          <select value={model} onChange={(e) => setModel(e.target.value)}
            className="text-xs bg-gray-800 border border-gray-700 text-gray-300 rounded-lg px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-violet-500">
            {MODELS.map((m) => (
              <option key={m.id} value={m.id}>{m.label} — {m.cost}</option>
            ))}
          </select>
        </header>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto">
          {isLoadingMessages ? (
            <div className="flex items-center justify-center h-full">
              <div className="animate-spin h-8 w-8 border-2 border-violet-500 border-t-transparent rounded-full" />
            </div>
          ) : allMessages.length === 0 ? (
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
                    <MessageContent content={msg.content} />
                    {msg.streaming && (
                      <span className="inline-block w-2 h-4 bg-violet-400 rounded-sm animate-pulse ml-1" />
                    )}
                    {msg.tokensUsed && (
                      <p className="text-xs text-gray-500 mt-2">{msg.tokensUsed} tokens</p>
                    )}
                  </div>
                </div>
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
              {isStreaming ? (
                <button onClick={stopStream}
                  className="flex-shrink-0 p-2 bg-red-600 hover:bg-red-500 text-white rounded-xl transition-colors"
                  title="Stop generating">
                  ⏹
                </button>
              ) : (
                <button onClick={handleSend} disabled={!input.trim() || isLoadingMessages}
                  className="flex-shrink-0 p-2 bg-violet-600 hover:bg-violet-500 disabled:opacity-40
                  disabled:cursor-not-allowed text-white rounded-xl transition-colors"
                  title="Send (Enter)">
                  ➤
                </button>
              )}
            </div>
            <p className="text-xs text-gray-600 text-center mt-2">
              Press Enter to send · Shift+Enter for new line · {user?.credits ?? 0} credits left
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
