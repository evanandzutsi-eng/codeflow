// src/pages/ImagePage.jsx — with Pollinations AI (free) + DALL-E 3 (paid)
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useImage } from "../context/ImageContext";
import { useAuth } from "../context/AuthContext";
import api from "../utils/api";
import ConfirmModal from "../components/ConfirmModal";
import { IMAGE_CONVERT_FORMATS, downloadConvertedImage } from "../utils/imageConvert";

const SIZES = [
  { id: "1024x1024", label: "Square 1:1",     icon: "⬛" },
  { id: "1792x1024", label: "Landscape 16:9", icon: "▬" },
  { id: "1024x1792", label: "Portrait 9:16",  icon: "▮" },
];

const QUALITY = [
  { id: "standard", label: "Standard", cost: "1-2 credits" },
  { id: "hd",       label: "HD",       cost: "4 credits" },
];

const STYLES = [
  { id: "photorealistic",    label: "Photorealistic" },
  { id: "ui-product",        label: "UI / Product Asset" },
  { id: "concept-art",       label: "Concept Art" },
  { id: "minimalist-vector", label: "Minimalist Vector" },
  { id: "cinematic",         label: "Cinematic" },
];

export default function ImagePage() {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const {
    images, isGenerating, isLoadingHistory, error,
    generateImage, loadHistory, deleteImage, cleanupPlaceholders,
  } = useImage();

  const [prompt, setPrompt]           = useState("");
  const [size, setSize]               = useState("1024x1024");
  const [quality, setQuality]         = useState("standard");
  const [n, setN]                     = useState(1);
  const [style, setStyle]             = useState("photorealistic");
  const [seed, setSeed]               = useState("");
  const [negativePrompt, setNegativePrompt] = useState("");
  const [providers, setProviders]     = useState([]);
  const [selectedModel, setSelectedModel] = useState("");
  const [lightbox, setLightbox]       = useState(null);
  const [deleteConfirm, setDeleteConfirm] = useState(null);
  const [notice, setNotice]           = useState("");
  const [cleaning, setCleaning]       = useState(false);
  const [cleanupStage, setCleanupStage] = useState(null);
  const [cleanupMessage, setCleanupMessage] = useState("");
  const [convertMenu, setConvertMenu] = useState(null);
  const [converting, setConverting] = useState("");

  useEffect(() => {
    loadHistory();
    api.get("/image/providers").then(({ data }) => {
      const p = data.data.providers;
      setProviders(p);
      if (p.length > 0) setSelectedModel(p[0].id);
    }).catch(() => {
      const defaults = [
        { id: "flux",         label: "Flux",         badge: "Free", cost: "1 credit", provider: "pollinations" },
        { id: "flux-realism", label: "Flux Realism", badge: "Free", cost: "1 credit", provider: "pollinations" },
      ];
      setProviders(defaults);
      setSelectedModel("flux");
    });
  }, [loadHistory]);

  // Pre-fill from dashboard template links (?prompt=...&style=...).
  useEffect(() => {
    const templatePrompt = searchParams.get("prompt");
    const templateStyle = searchParams.get("style");
    if (templatePrompt) setPrompt(templatePrompt);
    if (templateStyle && STYLES.some((s) => s.id === templateStyle)) {
      setStyle(templateStyle);
    }
  }, [searchParams]);

  const currentProvider = providers.find((p) => p.id === selectedModel);
  const isPaid = ["starter", "pro", "enterprise"].includes(user?.plan);
  const isOpenAISelected = currentProvider?.provider === "openai";
  const hasOpenAIProvider = providers.some((p) => p.provider === "openai");
  const hasHFProvider = providers.some((p) => p.provider === "huggingface");
  // Free providers (Hugging Face / Pollinations) generate one image at a time;
  // the backend rejects batches for them.
  const effectiveN = isOpenAISelected ? n : 1;
  const creditCost = isOpenAISelected ? effectiveN * (quality === "hd" ? 4 : 2) : effectiveN * 1;
  const canGenerate = prompt.trim().length >= 3 && !isGenerating && (user?.credits ?? 0) >= creditCost && selectedModel;
  const providerTagline = hasOpenAIProvider
    ? "OpenAI Images · premium quality, no shared-IP rate limits"
    : hasHFProvider
      ? "Hugging Face FLUX (free) with Pollinations fallback"
      : "Powered by Pollinations AI (free)";

  useEffect(() => {
    if (!isOpenAISelected && n > 1) setN(1);
    if (!isOpenAISelected && quality !== "standard") setQuality("standard");
  }, [isOpenAISelected, n, quality]);

  const buildPayload = (overrides = {}) => {
    const payload = {
      prompt: prompt.trim(),
      size,
      quality,
      n: effectiveN,
      model: selectedModel,
      style,
      ...overrides,
    };
    const seedValue = seed.trim();
    if (seedValue !== "" && Number.isFinite(Number(seedValue))) {
      payload.seed = Number(seedValue);
    }
    if (negativePrompt.trim()) payload.negativePrompt = negativePrompt.trim();
    return payload;
  };

  const handleGenerate = async () => {
    if (!canGenerate) return;
    setNotice("");
    const result = await generateImage(buildPayload());
    if (result.success) {
      setPrompt("");
      if (result.fallback) {
        setNotice(
          "OpenAI was unavailable, so a free provider generated the remaining image(s)."
        );
      }
    }
  };

  const handleRegenerate = async (img) => {
    if ((user?.credits ?? 0) < 1) return;
    const pollinationsModel = (img.provider || "")
      .replace("pollinations-", "")
      .replace("-fallback", "");
    let model;
    if (img.provider === "openai") {
      model = "dalle3";
    } else if ((img.provider || "").startsWith("huggingface-")) {
      model = "hf-flux";
    } else if ((img.provider || "").startsWith("pollinations-")) {
      model = pollinationsModel === "fallback" || !pollinationsModel ? "flux" : pollinationsModel;
    } else {
      model = selectedModel;
    }

    const result = await generateImage({
      prompt: img.prompt,
      size: img.size || size,
      quality: img.quality || "standard",
      n: 1,
      model,
      style: img.style || style,
      ...(img.seed != null ? { seed: img.seed } : {}),
      ...(img.negativePrompt ? { negativePrompt: img.negativePrompt } : {}),
    });
    if (result.success) setLightbox(null);
  };

  const handleDelete = async (id) => {
    await deleteImage(id);
    setDeleteConfirm(null);
    if (lightbox?._id === id) setLightbox(null);
  };

  const handleConvert = async (img, format) => {
    if (converting) return;
    setConvertMenu(null);
    setNotice("");
    setConverting(`${img._id}:${format}`);
    const result = await downloadConvertedImage(img.url, format, { filename: img.prompt });
    setConverting("");
    if (!result.success) {
      setNotice(result.error);
      return;
    }
    const sizeKb = Math.max(1, Math.round(result.size / 1024));
    setNotice(`Free conversion · ${result.filename} · ${sizeKb} KB · 0 credits`);
  };

  const handleCleanup = () => {
    if (!cleaning) setCleanupStage("start");
  };

  const runCleanup = async (force) => {
    if (cleaning) return;
    setCleanupStage(null);
    setCleaning(true);
    setCleanupMessage("");

    const result = await cleanupPlaceholders({ force });
    setCleaning(false);
    if (!result.success) return;

    const more = result.timedOut ? " Run cleanup again to check the rest." : "";
    const forceNote = result.forced ? " (force mode)" : "";
    setCleanupMessage(
      `Checked ${result.scanned} image${result.scanned === 1 ? "" : "s"}${forceNote} · removed ${result.removed} · refunded ${result.refundedCredits} credit${result.refundedCredits === 1 ? "" : "s"}.${more}`
    );

    // A legacy placeholder URL that is rate-limited right now cannot be
    // byte-verified. Offer an explicit force pass in that case.
    if (!force && result.removed === 0) setCleanupStage("force");
  };

  return (
    <div className="min-h-full bg-gray-950 text-white">
      <div className="max-w-5xl mx-auto px-4 py-10">
        <div className="mb-8">
          <h1 className="text-3xl font-bold">🖼️ AI Image Generation</h1>
          <p className="text-gray-400 mt-1">
            {providerTagline} · {user?.credits ?? 0} credits remaining
          </p>
          {isPaid && !hasOpenAIProvider && (
            <p className="text-xs text-amber-400/80 mt-1">
              Paid plan active. Add OPENAI_API_KEY on the server to unlock OpenAI Images.
            </p>
          )}
        </div>

        <div className="bg-gray-900 border border-gray-800 rounded-2xl p-6 mb-8">
          {/* Prompt */}
          <div className="mb-5">
            <label className="block text-sm font-medium text-gray-300 mb-2">Describe your image</label>
            <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)}
              placeholder="A futuristic African city at sunset with neon lights..."
              rows={3} maxLength={1000}
              className="w-full px-4 py-3 bg-gray-800 border border-gray-700 rounded-xl text-white placeholder-gray-500 text-sm focus:outline-none focus:ring-2 focus:ring-violet-500 resize-none" />
            <div className="flex justify-between mt-1">
              <span className={`text-xs ${prompt.length > 900 ? "text-red-400" : "text-gray-500"}`}>{prompt.length}/1000</span>
            </div>
          </div>

          {/* AI Model selector */}
          <div className="mb-5">
            <label className="block text-xs font-medium text-gray-400 mb-2 uppercase tracking-wider">AI Model</label>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
              {providers.map((p) => (
                <button key={p.id} onClick={() => setSelectedModel(p.id)}
                  className={`flex flex-col items-start p-3 rounded-xl text-sm border transition-colors
                    ${selectedModel === p.id ? "bg-violet-600/20 border-violet-500/60 text-violet-300" : "bg-gray-800 border-gray-700 text-gray-300 hover:border-gray-600"}`}>
                  <span className="font-medium">{p.label}</span>
                  <span className={`text-xs mt-0.5 ${p.provider === "openai" ? "text-amber-400" : "text-green-400"}`}>
                    {p.badge} · {p.cost}
                  </span>
                </button>
              ))}
            </div>
            {currentProvider && (
              <p className="text-xs text-gray-500 mt-2">
                {currentProvider.provider === "openai"
                  ? "🔥 OpenAI Images — premium quality, no shared-IP rate limits"
                  : currentProvider.provider === "huggingface"
                    ? "🤗 Hugging Face — free primary, Pollinations fallback"
                    : "✨ Pollinations AI — free fallback"}
              </p>
            )}
          </div>

          {/* Options grid */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
            {/* Size */}
            <div>
              <label className="block text-xs font-medium text-gray-400 mb-2 uppercase tracking-wider">Size</label>
              <div className="space-y-2">
                {SIZES.map((s) => (
                  <button key={s.id} onClick={() => setSize(s.id)}
                    className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm transition-colors
                      ${size === s.id ? "bg-violet-600/20 border border-violet-500/50 text-violet-300" : "bg-gray-800 border border-gray-700 text-gray-300 hover:border-gray-600"}`}>
                    <span>{s.icon}</span> {s.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Quality (only for OpenAI) */}
            <div>
              <label className="block text-xs font-medium text-gray-400 mb-2 uppercase tracking-wider">
                Quality {!isOpenAISelected && <span className="text-gray-600 normal-case">(OpenAI only)</span>}
              </label>
              <div className="space-y-2">
                {QUALITY.map((q) => (
                  <button key={q.id} onClick={() => setQuality(q.id)}
                    disabled={!isOpenAISelected}
                    className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm transition-colors
                      disabled:opacity-40 disabled:cursor-not-allowed
                      ${quality === q.id && isOpenAISelected ? "bg-violet-600/20 border border-violet-500/50 text-violet-300" : "bg-gray-800 border border-gray-700 text-gray-300 hover:border-gray-600"}`}>
                    <span>{q.label}</span>
                    <span className="text-xs text-gray-500">{q.cost}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Count */}
            <div>
              <label className="block text-xs font-medium text-gray-400 mb-2 uppercase tracking-wider">Count</label>
              <div className="flex gap-2">
                {[1, 2, 3, 4].map((num) => (
                  <button key={num} onClick={() => setN(num)}
                    disabled={!isOpenAISelected && num > 1}
                    className={`flex-1 py-2 rounded-lg text-sm font-medium transition-colors disabled:opacity-30 disabled:cursor-not-allowed
                      ${n === num ? "bg-violet-600 text-white" : "bg-gray-800 text-gray-300 hover:bg-gray-700"}`}>
                    {num}
                  </button>
                ))}
              </div>
              {!isOpenAISelected && (
                <p className="text-xs text-amber-400/80 mt-2">
                  Free providers generate one image at a time.
                </p>
              )}
            </div>
          </div>

          {/* Style, seed & negative prompt */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
            <div>
              <label className="block text-xs font-medium text-gray-400 mb-2 uppercase tracking-wider">Style</label>
              <select value={style} onChange={(e) => setStyle(e.target.value)}
                className="w-full px-3 py-2.5 bg-gray-800 border border-gray-700 rounded-lg text-sm text-gray-200 focus:outline-none focus:ring-2 focus:ring-violet-500">
                {STYLES.map((s) => (
                  <option key={s.id} value={s.id}>{s.label}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-400 mb-2 uppercase tracking-wider">Seed (optional)</label>
              <div className="flex gap-2">
                <input value={seed} onChange={(e) => setSeed(e.target.value.replace(/[^0-9]/g, ""))}
                  placeholder="Random"
                  inputMode="numeric"
                  className="flex-1 min-w-0 px-3 py-2.5 bg-gray-800 border border-gray-700 rounded-lg text-sm text-gray-200 placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-violet-500" />
                <button onClick={() => setSeed(String(Math.floor(Math.random() * 1_000_000)))}
                  className="px-3 py-2.5 rounded-lg bg-gray-800 border border-gray-700 text-gray-300 hover:border-violet-500/60 transition-colors"
                  title="Randomize seed">
                  🎲
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-400 mb-2 uppercase tracking-wider">Negative prompt</label>
              <input value={negativePrompt} onChange={(e) => setNegativePrompt(e.target.value)}
                placeholder="What to avoid..."
                maxLength={500}
                className="w-full px-3 py-2.5 bg-gray-800 border border-gray-700 rounded-lg text-sm text-gray-200 placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-violet-500" />
            </div>
          </div>

          {/* Generate button */}
          <div className="flex items-center gap-4">
            <button onClick={handleGenerate} disabled={!canGenerate}
              className="flex items-center gap-2 px-6 py-3 bg-violet-600 hover:bg-violet-500 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold rounded-xl transition-colors">
              {isGenerating ? (
                <><svg className="animate-spin h-4 w-4" viewBox="0 0 24 24" fill="none">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"/>
                </svg>Generating...</>
              ) : <>✨ Generate {effectiveN > 1 ? `${effectiveN} images` : "image"}</>}
            </button>
            <span className="text-sm text-gray-400">
              Cost: <strong className="text-violet-400">{creditCost} credit{creditCost !== 1 ? "s" : ""}</strong>
              {" · "}You have: <strong className={(user?.credits ?? 0) < creditCost ? "text-red-400" : "text-gray-200"}>
                {user?.credits ?? 0}
              </strong>
            </span>
          </div>

          {error && (
            <div className="mt-4 p-3 bg-red-500/10 border border-red-500/30 rounded-xl text-sm text-red-400">{error}</div>
          )}
          {notice && (
            <div className="mt-4 p-3 bg-amber-500/10 border border-amber-500/30 rounded-xl text-sm text-amber-300">{notice}</div>
          )}
        </div>

        {/* Gallery */}
        {isLoadingHistory && images.length === 0 ? (
          <div className="flex items-center justify-center py-20">
            <div className="animate-spin h-8 w-8 border-2 border-violet-500 border-t-transparent rounded-full" />
          </div>
        ) : images.length === 0 ? (
          <div className="text-center py-20 text-gray-500">
            <p className="text-4xl mb-3">🖼️</p>
            <p>No images yet. Generate your first one above!</p>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <h2 className="text-xl font-semibold">Your gallery ({images.length})</h2>
              <button
                type="button"
                onClick={handleCleanup}
                disabled={cleaning}
                className="px-3 py-2 rounded-xl border border-gray-700 bg-gray-900 text-xs font-medium text-gray-300 transition-colors hover:border-violet-500/60 hover:text-violet-300 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {cleaning ? "Checking gallery..." : "Clean up placeholders"}
              </button>
            </div>
            {cleanupMessage && (
              <p className="text-xs text-green-400 mb-4">{cleanupMessage}</p>
            )}
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
              {images.map((img) => (
                <div key={img._id} className="group relative aspect-square rounded-xl overflow-hidden bg-gray-800 cursor-pointer"
                  onClick={() => setLightbox(img)}>
                  <img src={img.url} alt={img.prompt} className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105" loading="lazy" />
                  <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col justify-between p-3">
                    <div className="flex justify-end gap-1.5">
                      <a href={img.url} download target="_blank" rel="noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="p-1.5 bg-gray-900/80 hover:bg-violet-600 rounded-lg text-white text-sm transition-colors"
                        title="Download image">⬇</a>
                      <button onClick={(e) => { e.stopPropagation(); setConvertMenu(convertMenu === img._id ? null : img._id); }}
                        className="p-1.5 bg-gray-900/80 hover:bg-emerald-600 rounded-lg text-white text-sm transition-colors"
                        title="Convert format (free, 0 credits)">⇄</button>
                      <button onClick={(e) => { e.stopPropagation(); handleRegenerate(img); }}
                        className="p-1.5 bg-gray-900/80 hover:bg-violet-600 rounded-lg text-white text-sm transition-colors"
                        title="Regenerate with same settings">↻</button>
                      <button onClick={(e) => { e.stopPropagation(); setDeleteConfirm(img._id); }}
                        className="p-1.5 bg-red-600/80 hover:bg-red-600 rounded-lg text-white text-sm">🗑️</button>
                    </div>
                    <p className="text-xs text-gray-200 line-clamp-2">{img.prompt}</p>
                  </div>
                  {convertMenu === img._id && (
                    <div
                      className="absolute inset-x-2 bottom-2 z-20 rounded-xl border border-gray-700 bg-gray-900/95 p-2 shadow-2xl"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <p className="px-1 pb-1 text-[10px] font-semibold uppercase tracking-wide text-emerald-300">
                        Free conversion · 0 credits
                      </p>
                      <div className="grid grid-cols-3 gap-1">
                        {IMAGE_CONVERT_FORMATS.map((format) => (
                          <button
                            key={format.id}
                            type="button"
                            disabled={Boolean(converting)}
                            onClick={() => handleConvert(img, format.id)}
                            className="rounded-md bg-gray-800 px-1.5 py-1 text-[10px] font-medium text-gray-200 transition-colors hover:bg-emerald-600/30 hover:text-emerald-200 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {format.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Lightbox */}
      {lightbox && (
        <div className="fixed inset-0 bg-black/90 flex items-center justify-center z-50 p-4" onClick={() => setLightbox(null)}>
          <div className="max-w-3xl w-full" onClick={(e) => e.stopPropagation()}>
            <img src={lightbox.url} alt={lightbox.prompt} className="w-full rounded-2xl shadow-2xl" />
            <div className="mt-4 space-y-2">
              <p className="text-sm text-gray-300"><strong className="text-white">Prompt:</strong> {lightbox.prompt}</p>
              {(lightbox.style || lightbox.seed != null) && (
                <p className="text-xs text-gray-500">
                  {lightbox.style ? `Style: ${lightbox.style}` : ""}
                  {lightbox.seed != null ? ` · Seed: ${lightbox.seed}` : ""}
                </p>
              )}
              <div className="flex flex-wrap gap-3 mt-4">
                <a href={lightbox.url} download target="_blank" rel="noreferrer"
                  className="px-4 py-2 bg-violet-600 hover:bg-violet-500 text-white text-sm font-medium rounded-xl transition-colors">⬇ Download</a>
                <button onClick={() => handleRegenerate(lightbox)}
                  className="px-4 py-2 bg-gray-800 hover:bg-gray-700 text-gray-300 text-sm font-medium rounded-xl transition-colors">↻ Regenerate</button>
                <button onClick={() => setLightbox(null)}
                  className="px-4 py-2 bg-gray-800 hover:bg-gray-700 text-gray-300 text-sm font-medium rounded-xl transition-colors">Close</button>
              </div>
              <div className="mt-4 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-300">
                  Convert &amp; Download · Free conversion · 0 credits
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {IMAGE_CONVERT_FORMATS.map((format) => {
                    const busy = converting === `${lightbox._id}:${format.id}`;
                    return (
                      <button
                        key={format.id}
                        type="button"
                        disabled={Boolean(converting)}
                        onClick={() => handleConvert(lightbox, format.id)}
                        className="px-3 py-1.5 rounded-lg bg-gray-800 hover:bg-emerald-600 text-gray-200 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {busy ? "Converting" : format.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete confirm */}
      <ConfirmModal
        open={Boolean(deleteConfirm)}
        variant="danger"
        title="Delete image?"
        message="This will permanently remove the image."
        confirmLabel="Delete"
        onConfirm={() => handleDelete(deleteConfirm)}
        onClose={() => setDeleteConfirm(null)}
      />

      {/* Cleanup confirm */}
      <ConfirmModal
        open={Boolean(cleanupStage)}
        variant={cleanupStage === "force" ? "danger" : "primary"}
        title={cleanupStage === "force" ? "Force cleanup?" : "Clean up placeholders?"}
        message={
          cleanupStage === "force"
            ? "No byte-verified placeholders were found. Force-remove images whose stored URL currently returns a rate-limit response? Their credits will be refunded."
            : "Check your gallery for rate-limit placeholder images? Any placeholders found will be removed and their credits refunded."
        }
        confirmLabel={cleanupStage === "force" ? "Force remove" : "Check gallery"}
        loading={cleaning}
        onConfirm={() => runCleanup(cleanupStage === "force")}
        onClose={() => { if (!cleaning) setCleanupStage(null); }}
      />
    </div>
  );
}