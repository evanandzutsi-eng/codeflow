// src/pages/DashboardPage.jsx
// Authenticated home: credits snapshot, quick actions, document/image
// templates, and a real recent-history feed built from the user's own
// conversations, documents, and images (no placeholder data).

import { useEffect, useMemo, useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { useChat } from "../context/ChatContext";
import { useImage } from "../context/ImageContext";
import { useBilling } from "../context/BillingContext";
import { documentApi } from "../utils/api";
import {
  DASHBOARD_FORMAT_GROUPS,
  exportDocument,
  exportItemsZip,
} from "../utils/multiFormatExport";

const DOCUMENT_TEMPLATES = [
  {
    id: "cv",
    icon: "📄",
    title: "Professional CV",
    desc: "Tailored CV with experience, skills, and education.",
    prompt: "Write a professional CV for a software engineer with 4 years of experience building React and Node.js products.",
  },
  {
    id: "report",
    icon: "📊",
    title: "Project Report",
    desc: "Structured status report with metrics and next steps.",
    prompt: "Write a project status report for a web app launch, including progress, risks, and next steps.",
  },
  {
    id: "invoice",
    icon: "🧾",
    title: "Invoice",
    desc: "Clean invoice with line items and totals.",
    prompt: "Create an invoice for a freelance web development project with three line items and a 7.5% VAT.",
  },
  {
    id: "brief",
    icon: "📝",
    title: "Project Brief",
    desc: "Scope, audience, goals, and deliverables.",
    prompt: "Write a project brief for a fintech mobile app MVP aimed at small business owners in Nigeria.",
  },
];

const IMAGE_TEMPLATES = [
  {
    icon: "🌆",
    title: "Neon City",
    desc: "Futuristic city at dusk.",
    prompt: "A futuristic African city skyline at sunset with neon lights and flying vehicles",
    style: "cinematic",
  },
  {
    icon: "🧑🏾‍💻",
    title: "Product Mockup",
    desc: "Clean UI product shot.",
    prompt: "A minimal dashboard UI mockup on a floating glass panel, soft studio lighting",
    style: "ui-product",
  },
  {
    icon: "🎨",
    title: "Concept Art",
    desc: "Dramatic illustrated scene.",
    prompt: "A lone traveler crossing a glowing desert under two moons, concept art",
    style: "concept-art",
  },
];

const DOC_ICONS = {
  cv: "📄",
  resume: "📑",
  report: "📊",
  invoice: "🧾",
  brief: "📝",
  guide: "🧭",
  summary: "📌",
};

function timeAgo(value) {
  if (!value) return "";
  const diff = Date.now() - new Date(value).getTime();
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(value).toLocaleDateString("en-NG", { day: "numeric", month: "short" });
}

function StatCard({ icon, label, value, hint }) {
  return (
    <div className="rounded-2xl border border-gray-800 bg-gray-900 p-5">
      <div className="flex items-center justify-between">
        <span className="text-2xl">{icon}</span>
        {hint && <span className="text-xs text-gray-500">{hint}</span>}
      </div>
      <p className="mt-3 text-2xl font-bold text-white">{value}</p>
      <p className="text-sm text-gray-400">{label}</p>
    </div>
  );
}

export default function DashboardPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { conversations, loadConversations } = useChat();
  const { images, loadHistory } = useImage();
  const { usage } = useBilling();

  const [documents, setDocuments] = useState([]);
  const [loadingDocs, setLoadingDocs] = useState(true);
  const [selectedDocs, setSelectedDocs] = useState(() => new Set());
  const [selectedImages, setSelectedImages] = useState(() => new Set());
  const [zipping, setZipping] = useState(false);
  const [exportingDoc, setExportingDoc] = useState("");
  const [exportNotice, setExportNotice] = useState("");

  useEffect(() => {
    loadConversations();
    loadHistory(1);
  }, [loadConversations, loadHistory]);

  useEffect(() => {
    let active = true;
    documentApi
      .list({ limit: 6, sort: "createdAt", order: "desc" })
      .then(({ data }) => {
        if (active) setDocuments(data.data.documents || []);
      })
      .catch(() => {
        if (active) setDocuments([]);
      })
      .finally(() => {
        if (active) setLoadingDocs(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const recentConversations = useMemo(
    () => [...(conversations || [])].slice(0, 5),
    [conversations]
  );
  const recentImages = useMemo(() => [...(images || [])].slice(0, 6), [images]);
  const recentDocuments = documents;
  const selectedCount = selectedDocs.size + selectedImages.size;

  const toggleDoc = (id) => {
    setSelectedDocs((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleImage = (id) => {
    setSelectedImages((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleExportDoc = async (doc, format) => {
    if (!format || exportingDoc) return;
    setExportNotice("");
    setExportingDoc(doc._id);
    try {
      await exportDocument(doc, format, { plan: user?.plan });
      setExportNotice(`Exported ${doc.title || "document"} as ${format.toUpperCase()}, free.`);
    } catch (err) {
      setExportNotice(err?.message || "Could not export this document.");
    } finally {
      setExportingDoc("");
    }
  };

  const handleDownloadSelected = async () => {
    if (!selectedCount || zipping) return;
    const items = [
      ...documents
        .filter((doc) => selectedDocs.has(doc._id))
        .map((doc) => ({ kind: "document", doc })),
      ...recentImages
        .filter((image) => selectedImages.has(image._id))
        .map((image) => ({ kind: "image", image })),
    ];
    if (!items.length) return;

    setZipping(true);
    setExportNotice("");
    try {
      await exportItemsZip(items, { plan: user?.plan });
      setExportNotice(`Bundled ${items.length} item(s) into one ZIP, free.`);
    } catch (err) {
      setExportNotice(err?.message || "Could not build the ZIP archive.");
    } finally {
      setZipping(false);
    }
  };

  const openDocumentTemplate = (template) => {
    const params = new URLSearchParams({ doc: template.id, prompt: template.prompt });
    navigate(`/chat?${params.toString()}`);
  };

  const openImageTemplate = (template) => {
    const params = new URLSearchParams({ prompt: template.prompt });
    if (template.style) params.set("style", template.style);
    navigate(`/image?${params.toString()}`);
  };

  return (
    <div className="min-h-full bg-gray-950 text-white">
      <div className="mx-auto max-w-6xl px-4 py-10">
        {/* Header */}
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold">
              Welcome back, {user?.name?.split(" ")[0] || "there"} 👋
            </h1>
            <p className="mt-1 text-gray-400">
              {user?.credits ?? 0} credits remaining ·{" "}
              <span className="capitalize">{user?.plan || "free"}</span> plan
            </p>
          </div>
          <div className="flex gap-2">
            <Link
              to="/chat"
              className="rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-violet-500"
            >
              💬 New chat
            </Link>
            <Link
              to="/image"
              className="rounded-xl border border-gray-700 bg-gray-900 px-4 py-2.5 text-sm font-semibold text-gray-200 transition-colors hover:border-violet-500/60"
            >
              🖼️ Generate image
            </Link>
          </div>
        </div>

        {/* Stats */}
        <div className="mb-8 grid grid-cols-2 gap-4 lg:grid-cols-4">
          <StatCard icon="💬" label="Conversations" value={conversations?.length ?? 0} />
          <StatCard
            icon="📄"
            label="Documents"
            value={usage?.pdfsGenerated ?? documents.length}
            hint="this month"
          />
          <StatCard
            icon="🖼️"
            label="Images"
            value={usage?.imagesGenerated ?? images.length}
            hint="this month"
          />
          <StatCard
            icon="⚡"
            label="Credits left"
            value={user?.credits ?? 0}
            hint={usage?.creditsUsed ? `${usage.creditsUsed} used` : undefined}
          />
        </div>

        {/* Templates */}
        <section className="mb-10">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-lg font-semibold">Document templates</h2>
            <Link to="/chat" className="text-sm text-violet-400 hover:text-violet-300">
              Open chat →
            </Link>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {DOCUMENT_TEMPLATES.map((template) => (
              <button
                key={template.id}
                onClick={() => openDocumentTemplate(template)}
                className="group rounded-2xl border border-gray-800 bg-gray-900 p-5 text-left transition-all hover:border-violet-500/50 hover:bg-gray-800"
              >
                <div className="mb-2 text-3xl">{template.icon}</div>
                <p className="font-semibold text-white group-hover:text-violet-300">
                  {template.title}
                </p>
                <p className="mt-1 text-xs text-gray-500">{template.desc}</p>
              </button>
            ))}
          </div>
        </section>

        <section className="mb-10">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-lg font-semibold">Image templates</h2>
            <Link to="/image" className="text-sm text-violet-400 hover:text-violet-300">
              Open image studio →
            </Link>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {IMAGE_TEMPLATES.map((template) => (
              <button
                key={template.title}
                onClick={() => openImageTemplate(template)}
                className="group rounded-2xl border border-gray-800 bg-gray-900 p-5 text-left transition-all hover:border-violet-500/50 hover:bg-gray-800"
              >
                <div className="mb-2 text-3xl">{template.icon}</div>
                <p className="font-semibold text-white group-hover:text-violet-300">
                  {template.title}
                </p>
                <p className="mt-1 text-xs text-gray-500">{template.desc}</p>
              </button>
            ))}
          </div>
        </section>

        {/* Recent activity */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gray-800 bg-gray-900 px-4 py-3">
          <div>
            <p className="text-sm font-medium text-gray-200">Batch export</p>
            <p className="text-xs text-gray-500">
              Select documents or images, then download one ZIP. Conversions are free, 0 credits.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {exportNotice && (
              <span className="text-xs text-emerald-300">{exportNotice}</span>
            )}
            <button
              type="button"
              onClick={handleDownloadSelected}
              disabled={!selectedCount || zipping}
              className="rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {zipping ? "Building ZIP" : `Download selected as ZIP (${selectedCount})`}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          {/* Conversations */}
          <section className="rounded-2xl border border-gray-800 bg-gray-900 p-5 lg:col-span-1">
            <h2 className="mb-4 font-semibold">Recent chats</h2>
            {recentConversations.length === 0 ? (
              <p className="text-sm text-gray-500">No conversations yet.</p>
            ) : (
              <div className="space-y-2">
                {recentConversations.map((conversation) => (
                  <Link
                    key={conversation._id}
                    to={`/chat/${conversation._id}`}
                    className="block rounded-xl px-3 py-2.5 transition-colors hover:bg-gray-800"
                  >
                    <p className="truncate text-sm text-gray-200">
                      {conversation.title || "New conversation"}
                    </p>
                    <p className="text-xs text-gray-500">
                      {timeAgo(conversation.updatedAt || conversation.createdAt)}
                    </p>
                  </Link>
                ))}
              </div>
            )}
          </section>

          {/* Documents */}
          <section className="rounded-2xl border border-gray-800 bg-gray-900 p-5 lg:col-span-1">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-semibold">Recent documents</h2>
              <Link to="/chat" className="text-xs text-violet-400 hover:text-violet-300">
                Create →
              </Link>
            </div>
            {loadingDocs ? (
              <p className="text-sm text-gray-500">Loading…</p>
            ) : recentDocuments.length === 0 ? (
              <p className="text-sm text-gray-500">No documents yet.</p>
            ) : (
              <div className="space-y-2">
                {recentDocuments.map((doc) => (
                  <div key={doc._id} className="flex items-start gap-2 rounded-xl px-3 py-2.5 hover:bg-gray-800">
                    <input
                      type="checkbox"
                      checked={selectedDocs.has(doc._id)}
                      onChange={() => toggleDoc(doc._id)}
                      aria-label={`Select ${doc.title}`}
                      className="mt-1 h-4 w-4 flex-shrink-0 rounded border-gray-600 bg-gray-800 text-violet-500 focus:ring-violet-500"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-2 truncate text-sm text-gray-200">
                        <span>{DOC_ICONS[doc.docType] || "📄"}</span>
                        {doc.title}
                      </p>
                      <p className="text-xs capitalize text-gray-500">
                        {doc.docType} · {timeAgo(doc.createdAt)}
                      </p>
                    </div>
                    <select
                      value=""
                      onChange={(event) => {
                        const format = event.target.value;
                        event.target.value = "";
                        handleExportDoc(doc, format);
                      }}
                      disabled={exportingDoc === doc._id}
                      aria-label={`Export ${doc.title}`}
                      title="Export document format"
                      className="rounded-lg border border-gray-700 bg-gray-800 px-1.5 py-1 text-[11px] text-gray-300 focus:outline-none focus:ring-2 focus:ring-violet-500 disabled:opacity-60"
                    >
                      <option value="">Export</option>
                      {DASHBOARD_FORMAT_GROUPS[0].formats.map((format) => (
                        <option key={format.id} value={format.id}>
                          {format.label}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Images */}
          <section className="rounded-2xl border border-gray-800 bg-gray-900 p-5 lg:col-span-1">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-semibold">Recent images</h2>
              <Link to="/image" className="text-xs text-violet-400 hover:text-violet-300">
                Gallery →
              </Link>
            </div>
            {recentImages.length === 0 ? (
              <p className="text-sm text-gray-500">No images yet.</p>
            ) : (
              <div className="grid grid-cols-3 gap-2">
                {recentImages.map((image) => (
                  <div
                    key={image._id}
                    className="relative aspect-square overflow-hidden rounded-lg bg-gray-800"
                  >
                    <Link
                      to="/image"
                      className="block h-full w-full"
                      title={image.prompt}
                    >
                      <img
                        src={image.url}
                        alt={image.prompt}
                        loading="lazy"
                        className="h-full w-full object-cover transition-transform hover:scale-105"
                      />
                    </Link>
                    <input
                      type="checkbox"
                      checked={selectedImages.has(image._id)}
                      onChange={() => toggleImage(image._id)}
                      aria-label={`Select image ${image.prompt}`}
                      className="absolute left-1 top-1 h-4 w-4 rounded border-gray-500 bg-gray-900/90 text-violet-500 focus:ring-violet-500"
                    />
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
