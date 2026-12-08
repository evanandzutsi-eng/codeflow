// src/utils/imageConvert.js
// Zero-credit, browser-native image conversion using HTML5 canvas and Blob.
// No server call, no credits, no native binaries.
//
// Supported: PNG, JPEG, WEBP, ICO (32x32 / 64x64 favicon), and SVG (a scalable
// SVG wrapper around the raster image). Images are fetched with CORS first and
// fall back to a direct <img> load when the host allows canvas access.

export const IMAGE_CONVERT_FORMATS = [
  { id: "png", label: "PNG", mime: "image/png" },
  { id: "jpeg", label: "JPEG", mime: "image/jpeg" },
  { id: "webp", label: "WEBP", mime: "image/webp" },
  { id: "ico32", label: "ICO 32x32", mime: "image/x-icon" },
  { id: "ico64", label: "ICO 64x64", mime: "image/x-icon" },
  { id: "svg", label: "SVG", mime: "image/svg+xml" },
];

const FORMAT_MIME = {
  png: "image/png",
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  webp: "image/webp",
  ico: "image/x-icon",
  ico32: "image/x-icon",
  ico64: "image/x-icon",
  svg: "image/svg+xml",
};

function slugify(value, fallback = "codeflow-image") {
  const slug = String(value || fallback)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return slug || fallback;
}

function extensionFor(format) {
  if (format === "jpeg" || format === "jpg") return "jpg";
  if (format === "ico" || format === "ico32" || format === "ico64") return "ico";
  return format;
}

function loadImageElement(source) {
  return new Promise((resolve, reject) => {
    const objectUrl = source instanceof Blob ? URL.createObjectURL(source) : null;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.onload = () => {
      resolve({
        img,
        cleanup: () => {
          if (objectUrl) URL.revokeObjectURL(objectUrl);
        },
      });
    };
    img.onerror = () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      reject(new Error("Could not load the image."));
    };
    img.src = objectUrl || source;
  });
}

async function resolveSource(url) {
  // Fetch first: a CORS-enabled response gives a clean Blob the canvas can
  // always read. If the host blocks CORS, fall back to the direct URL.
  try {
    const response = await fetch(url, { mode: "cors", credentials: "omit" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const blob = await response.blob();
    if (!blob.type.startsWith("image/") && !url.startsWith("data:image/")) {
      throw new Error("The URL did not return an image.");
    }
    return { source: blob };
  } catch {
    return { source: url };
  }
}

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error("The browser could not encode this image."));
      },
      type,
      quality
    );
  });
}

function fitWithin(sourceWidth, sourceHeight, maxWidth, maxHeight) {
  if (!maxWidth && !maxHeight) return { width: sourceWidth, height: sourceHeight };
  const ratio = Math.min(
    (maxWidth || Infinity) / sourceWidth,
    (maxHeight || Infinity) / sourceHeight,
    1
  );
  return {
    width: Math.max(1, Math.round(sourceWidth * ratio)),
    height: Math.max(1, Math.round(sourceHeight * ratio)),
  };
}

function drawImageToCanvas(img, { width, height, background, square } = {}) {
  const canvas = document.createElement("canvas");

  if (square) {
    const size = square;
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext("2d");
    if (background) {
      context.fillStyle = background;
      context.fillRect(0, 0, size, size);
    }
    const scale = Math.min(size / img.naturalWidth, size / img.naturalHeight);
    const drawWidth = Math.max(1, Math.round(img.naturalWidth * scale));
    const drawHeight = Math.max(1, Math.round(img.naturalHeight * scale));
    const x = Math.round((size - drawWidth) / 2);
    const y = Math.round((size - drawHeight) / 2);
    context.drawImage(img, x, y, drawWidth, drawHeight);
    return canvas;
  }

  const target = fitWithin(img.naturalWidth, img.naturalHeight, width, height);
  canvas.width = target.width;
  canvas.height = target.height;
  const context = canvas.getContext("2d");
  if (background) {
    context.fillStyle = background;
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  context.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas;
}

// Minimal ICO container with a PNG payload. Modern browsers and Windows
// accept PNG-compressed icons for sizes up to 256px.
function pngToIco(pngBytes, size) {
  const header = new Uint8Array(6);
  const headerView = new DataView(header.buffer);
  headerView.setUint16(0, 0, true); // reserved
  headerView.setUint16(2, 1, true); // type: icon
  headerView.setUint16(4, 1, true); // image count

  const entry = new Uint8Array(16);
  const entryView = new DataView(entry.buffer);
  entryView.setUint8(0, size >= 256 ? 0 : size);
  entryView.setUint8(1, size >= 256 ? 0 : size);
  entryView.setUint8(2, 0); // palette count
  entryView.setUint8(3, 0); // reserved
  entryView.setUint16(4, 1, true); // colour planes
  entryView.setUint16(6, 32, true); // bits per pixel
  entryView.setUint32(8, pngBytes.length, true);
  entryView.setUint32(12, 22, true); // payload offset

  const output = new Uint8Array(22 + pngBytes.length);
  output.set(header, 0);
  output.set(entry, 6);
  output.set(pngBytes, 22);
  return output;
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

async function buildSvg(img, { width, height }) {
  const target = fitWithin(img.naturalWidth, img.naturalHeight, width, height);
  const canvas = drawImageToCanvas(img, { width: target.width, height: target.height });
  const pngBlob = await canvasToBlob(canvas, "image/png");
  const base64 = arrayBufferToBase64(await pngBlob.arrayBuffer());
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${target.width}" height="${target.height}" viewBox="0 0 ${target.width} ${target.height}">
  <title>CodeFlow image</title>
  <image width="${target.width}" height="${target.height}" href="data:image/png;base64,${base64}" xlink:href="data:image/png;base64,${base64}"/>
</svg>`;
  return new Blob([svg], { type: "image/svg+xml" });
}

/**
 * Convert an image URL to a Blob.
 *
 * @param {string} url
 * @param {string} format png | jpeg | webp | ico32 | ico64 | svg
 * @param {{ filename?: string, quality?: number, width?: number, height?: number, background?: string }} options
 * @returns {Promise<{ blob: Blob, filename: string, mime: string }>}
 */
export async function convertImage(url, format, options = {}) {
  if (!url) throw new Error("No image URL was provided.");
  const normalized = String(format || "png").toLowerCase();
  const mime = FORMAT_MIME[normalized];
  if (!mime) throw new Error(`Unsupported image format: ${format}`);

  const { source } = await resolveSource(url);
  const { img, cleanup } = await loadImageElement(source);

  try {
    const quality = options.quality ?? 0.92;
    const base = slugify(options.filename || "codeflow-image");

    if (normalized === "svg") {
      const blob = await buildSvg(img, {
        width: options.width,
        height: options.height,
      });
      return { blob, filename: `${base}.svg`, mime };
    }

    if (normalized === "ico" || normalized === "ico32" || normalized === "ico64") {
      const size = normalized === "ico32" ? 32 : 64;
      const canvas = drawImageToCanvas(img, { square: size });
      const pngBlob = await canvasToBlob(canvas, "image/png");
      const icoBytes = pngToIco(new Uint8Array(await pngBlob.arrayBuffer()), size);
      const blob = new Blob([icoBytes], { type: "image/x-icon" });
      return { blob, filename: `${base}-${size}.ico`, mime };
    }

    const canvas = drawImageToCanvas(img, {
      width: options.width,
      height: options.height,
      background: normalized === "jpeg" ? options.background || "#ffffff" : undefined,
    });
    const blob = await canvasToBlob(canvas, mime, normalized === "png" ? undefined : quality);
    return { blob, filename: `${base}.${extensionFor(normalized)}`, mime };
  } finally {
    cleanup();
  }
}

function triggerDownload(blob, filename) {
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = filename;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
}

/**
 * Convert and immediately download an image. Purely client-side, so it costs
 * zero credits.
 */
export async function downloadConvertedImage(url, format, options = {}) {
  try {
    const { blob, filename, mime } = await convertImage(url, format, options);
    triggerDownload(blob, filename);
    return { success: true, filename, mime, size: blob.size };
  } catch (error) {
    const message =
      error?.name === "SecurityError"
        ? "This image host blocks cross-origin canvas access. Try downloading the original first."
        : error?.message || "Image conversion failed.";
    return { success: false, error: message };
  }
}
