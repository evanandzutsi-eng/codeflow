// src/components/AppSidebar.jsx — Unified persistent left navigation for all
// authenticated pages. Desktop: fixed rail. Mobile: off-canvas drawer.
// On chat routes the conversation history lives in this same sidebar so there
// is only ever one navigation surface.

import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useMatch, useNavigate } from "react-router-dom";
import {
  CreditCard,
  Image as ImageIcon,
  LayoutDashboard,
  LogOut,
  MessageSquare,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useBilling } from "../context/BillingContext";
import { useChat } from "../context/ChatContext";
import ConfirmModal from "./ConfirmModal";

const NAV_LINKS = [
  { label: "Chat", href: "/chat", icon: MessageSquare },
  { label: "Images", href: "/image", icon: ImageIcon },
  { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
  { label: "Billing", href: "/billing", icon: CreditCard },
];

function isActivePath(pathname, href) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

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
      className={`group flex items-center gap-2 rounded-xl px-3 py-2.5 cursor-pointer transition-colors border
        ${active
          ? "bg-violet-600/20 border-violet-500/30"
          : "border-transparent hover:bg-gray-800"}`}
    >
      <MessageSquare className="h-4 w-4 flex-shrink-0 text-gray-500" />
      <div className="flex-1 min-w-0">
        {editing ? (
          <input
            ref={inputRef}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={handleRenameSubmit}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleRenameSubmit();
              if (e.key === "Escape") setEditing(false);
            }}
            onClick={(e) => e.stopPropagation()}
            autoFocus
            className="w-full rounded bg-gray-700 px-2 py-0.5 text-sm text-white outline-none"
          />
        ) : (
          <p className="truncate text-sm text-gray-200">{conversation.title}</p>
        )}
        <p className="mt-0.5 text-xs text-gray-500">
          {conversation.messageCount || 0} messages
        </p>
      </div>
      <div className="hidden flex-shrink-0 gap-1 group-hover:flex">
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); setEditing(true); }}
          className="rounded p-1 text-gray-400 transition-colors hover:text-white"
          aria-label={`Rename ${conversation.title || "conversation"}`}
        >
          <Pencil className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); onDelete(conversation._id); }}
          className="rounded p-1 text-gray-400 transition-colors hover:text-red-400"
          aria-label={`Delete ${conversation.title || "conversation"}`}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

export default function AppSidebar({ open = false, onClose = () => {} }) {
  const { user, logout } = useAuth();
  const { credits, plan } = useBilling();
  const {
    conversations, activeConversation, isLoadingConversations,
    startNewChat, renameConversation, deleteConversation,
  } = useChat();
  const navigate = useNavigate();
  const location = useLocation();
  const chatMatch = useMatch("/chat/:id");
  const [signingOut, setSigningOut] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const onChatRoute = isActivePath(location.pathname, "/chat");
  const remaining = user?.credits ?? credits ?? 0;
  const planLabel = String(user?.plan || plan || "free");
  const initials = (user?.name || user?.email || "?")
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  // Close the mobile drawer on navigation and on Escape.
  useEffect(() => {
    onClose();
  }, [location.pathname, onClose]);

  useEffect(() => {
    if (!open) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  const handleNewChat = () => {
    startNewChat();
    navigate("/chat");
    onClose();
  };

  const handleOpenConversation = (id) => {
    navigate(`/chat/${id}`);
    onClose();
  };

  const handleDeleteConversation = (id) => {
    const target = conversations.find((conversation) => conversation._id === id) || { _id: id };
    setDeleteTarget(target);
  };

  const confirmDeleteConversation = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const id = deleteTarget._id;
      await deleteConversation(id);
      if (chatMatch?.params?.id === id) navigate("/chat");
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const handleLogout = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await logout();
    } finally {
      setSigningOut(false);
      onClose();
      navigate("/login", { replace: true });
    }
  };

  return (
    <>
      {open && (
        <div
          className="fixed inset-0 z-40 bg-black/60 lg:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      <aside
        id="app-sidebar"
        aria-label="Primary navigation"
        className={`fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col border-r border-gray-800 bg-gray-900 transition-transform duration-300 ease-out lg:z-30 lg:translate-x-0 lg:visible ${
          open ? "translate-x-0" : "-translate-x-full invisible"
        }`}
      >
        {/* Brand */}
        <div className="flex items-center justify-between border-b border-gray-800 p-4">
          <Link to="/dashboard" onClick={onClose} className="flex items-center gap-2">
            <span className="text-xl">⚡</span>
            <span className="text-lg font-bold tracking-tight text-white">CodeFlow</span>
          </Link>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-gray-400 transition-colors hover:bg-gray-800 hover:text-white lg:hidden"
            aria-label="Close navigation menu"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Primary navigation */}
        <nav className="space-y-1 px-3 py-3" aria-label="Main">
          {NAV_LINKS.map((link) => {
            const active = isActivePath(location.pathname, link.href);
            const Icon = link.icon;
            return (
              <Link
                key={link.href}
                to={link.href}
                onClick={onClose}
                aria-current={active ? "page" : undefined}
                className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 text-sm font-medium transition-colors ${
                  active
                    ? "border-violet-500/30 bg-violet-600/20 text-violet-200"
                    : "border-transparent text-gray-400 hover:bg-gray-800 hover:text-white"
                }`}
              >
                <Icon className="h-4 w-4 flex-shrink-0" />
                {link.label}
              </Link>
            );
          })}
        </nav>

        {/* Chat history — only on chat routes, inside the same sidebar */}
        {onChatRoute ? (
          <>
            <div className="flex items-center justify-between border-t border-gray-800 px-4 pb-1 pt-3">
              <span className="text-xs font-semibold uppercase tracking-wider text-gray-500">
                Recent chats
              </span>
              <button
                type="button"
                onClick={handleNewChat}
                className="inline-flex items-center gap-1 rounded-lg bg-violet-600 px-2 py-1 text-xs font-semibold text-white transition-colors hover:bg-violet-500"
                aria-label="Start a new chat"
              >
                <Plus className="h-3.5 w-3.5" />
                New
              </button>
            </div>
            <div className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3 pb-3">
              {isLoadingConversations ? (
                <div className="flex items-center justify-center py-8">
                  <div className="h-5 w-5 animate-spin rounded-full border-2 border-violet-500 border-t-transparent" />
                </div>
              ) : conversations.length === 0 ? (
                <div className="py-8 text-center text-sm text-gray-500">
                  <p className="mb-2 text-2xl">💬</p>
                  <p>No conversations yet</p>
                  <p className="mt-1 text-xs">Start a new chat above</p>
                </div>
              ) : (
                conversations.map((conversation) => (
                  <ConversationItem
                    key={conversation._id}
                    conversation={conversation}
                    active={conversation._id === (activeConversation?._id || chatMatch?.params?.id)}
                    onClick={handleOpenConversation}
                    onDelete={handleDeleteConversation}
                    onRename={renameConversation}
                  />
                ))
              )}
            </div>
          </>
        ) : (
          <div className="flex-1" />
        )}

        {/* Footer: account, plan/credit summary, logout */}
        <div className="border-t border-gray-800 p-3">
          <div className="rounded-xl border border-gray-800 bg-gray-950/60 p-3">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-violet-600 text-xs font-semibold text-white">
                {initials}
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-white">{user?.name || "Account"}</p>
                <p className="truncate text-xs text-gray-500">{user?.email}</p>
              </div>
            </div>
            <dl className="mt-3 space-y-1 text-xs">
              <div className="flex items-center justify-between">
                <dt className="text-gray-500">Plan</dt>
                <dd className="capitalize text-gray-300">{planLabel}</dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-gray-500">Credits</dt>
                <dd className={remaining <= 5 ? "font-semibold text-red-400" : "font-semibold text-violet-300"}>
                  {remaining}
                </dd>
              </div>
            </dl>
            {remaining <= 5 && (
              <Link
                to="/billing"
                onClick={onClose}
                className="mt-2 block rounded-lg border border-violet-500/30 bg-violet-600/20 py-1.5 text-center text-xs text-violet-300 transition-colors hover:bg-violet-600/30"
              >
                Buy more credits →
              </Link>
            )}
          </div>

          <button
            type="button"
            onClick={handleLogout}
            disabled={signingOut}
            className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-sm font-medium text-red-300 transition-colors hover:bg-red-500/20 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <LogOut className="h-4 w-4" />
            {signingOut ? "Signing out..." : "Log out"}
          </button>

          <p className="mt-3 text-center text-[11px] text-gray-600">
            &copy; {new Date().getFullYear()}{" "}
            <a
              href="https://george-andzutsi.vercel.app/"
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-gray-500 transition-colors hover:text-violet-400"
            >
              GeorgeDev
            </a>
            . All rights reserved.
          </p>
        </div>
      </aside>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        variant="danger"
        title="Delete conversation?"
        message={
          deleteTarget?.title
            ? `"${deleteTarget.title}" and its messages will be permanently removed.`
            : "This conversation and its messages will be permanently removed."
        }
        confirmLabel="Delete"
        loading={deleting}
        onConfirm={confirmDeleteConversation}
        onClose={() => { if (!deleting) setDeleteTarget(null); }}
      />
    </>
  );
}
