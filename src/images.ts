import { LIMITS, SUPPORTED_IMAGE_TYPES } from "./constants.js";
import { RequestValidationError } from "./errors.js";
import type { ImageInput, ImageMediaType } from "./types.js";

const DATA_URL_RE = /^data:([^;,]+)?(?:;[^,]*)?;base64,/i;

/** Detect PNG, JPEG or WebP from the first bytes of a file. Returns `undefined` otherwise. */
export function detectImageType(bytes: Uint8Array): ImageMediaType | undefined {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return "image/png";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && // RIFF
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50 // WEBP
  ) {
    return "image/webp";
  }
  return undefined;
}

/** Number of bytes a base64 string decodes to. */
export function decodedBase64Size(base64: string): number {
  const clean = base64.replace(/\s/g, "");
  if (clean.length === 0) return 0;
  const padding = clean.endsWith("==") ? 2 : clean.endsWith("=") ? 1 : 0;
  return Math.floor((clean.length * 3) / 4) - padding;
}

export function isSupportedImageType(type: string): type is ImageMediaType {
  return (SUPPORTED_IMAGE_TYPES as readonly string[]).includes(type.toLowerCase());
}

function normaliseMediaType(type: string): ImageMediaType {
  const lower = type.toLowerCase() === "image/jpg" ? "image/jpeg" : type.toLowerCase();
  if (!isSupportedImageType(lower)) {
    throw new RequestValidationError([
      `image: unsupported media type "${type}" (use ${SUPPORTED_IMAGE_TYPES.join(", ")})`,
    ]);
  }
  return lower;
}

function bytesToBase64(bytes: Uint8Array): string {
  const B = (globalThis as { Buffer?: { from(b: Uint8Array): { toString(enc: string): string } } }).Buffer;
  if (B) return B.from(bytes).toString("base64");
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64Head(base64: string, n = 16): Uint8Array {
  // Decode just enough characters to sniff the file signature.
  const slice = base64.replace(/\s/g, "").slice(0, Math.ceil(n / 3) * 4);
  const binary = atob(slice);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

function checkSize(image: ImageInput): ImageInput {
  const size = decodedBase64Size(image.base64);
  if (size > LIMITS.MAX_IMAGE_BYTES) {
    throw new RequestValidationError([
      `image: ${(size / 1024 / 1024).toFixed(2)} MiB is over the 4 MiB per-image limit`,
    ]);
  }
  return image;
}

/**
 * Helpers that turn common image sources into the `{ mediaType, base64 }` objects
 * the API expects. All of them work in Node, Deno, Bun, edge runtimes and browsers.
 * For files on disk, use `imageFromFile` from `subq-snap/node`.
 */
export const image = {
  /**
   * From a base64 string or a `data:` URL. The media type is read from the data URL,
   * then from `mediaType`, then sniffed from the bytes.
   */
  fromBase64(base64OrDataUrl: string, mediaType?: string): ImageInput {
    let base64 = base64OrDataUrl.trim();
    let type = mediaType;
    const match = DATA_URL_RE.exec(base64);
    if (match) {
      type ??= match[1];
      base64 = base64.slice(match[0].length);
    }
    base64 = base64.replace(/\s/g, "");
    if (!type) {
      type = detectImageType(base64Head(base64));
      if (!type) {
        throw new RequestValidationError(["image: could not detect media type; pass it explicitly"]);
      }
    }
    return checkSize({ mediaType: normaliseMediaType(type), base64 });
  },

  /** Alias of `fromBase64` for `data:` URLs. */
  fromDataURL(dataUrl: string): ImageInput {
    return image.fromBase64(dataUrl);
  },

  /** From raw bytes (`Uint8Array`, Node `Buffer`, or `ArrayBuffer`). */
  fromBytes(data: Uint8Array | ArrayBuffer, mediaType?: string): ImageInput {
    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    const type = mediaType ?? detectImageType(bytes);
    if (!type) {
      throw new RequestValidationError(["image: could not detect media type; pass it explicitly"]);
    }
    if (bytes.byteLength > LIMITS.MAX_IMAGE_BYTES) {
      throw new RequestValidationError([
        `image: ${(bytes.byteLength / 1024 / 1024).toFixed(2)} MiB is over the 4 MiB per-image limit`,
      ]);
    }
    return { mediaType: normaliseMediaType(type), base64: bytesToBase64(bytes) };
  },

  /** From a `Blob` or `File` (browser file inputs, `fetch().blob()`, ...). */
  async fromBlob(blob: Blob): Promise<ImageInput> {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return image.fromBytes(bytes, blob.type || undefined);
  },

  /**
   * Download an image and encode it. The API does not accept image URLs,
   * so this fetches the bytes on your side.
   */
  async fromURL(url: string | URL, init?: RequestInit & { fetch?: typeof fetch }): Promise<ImageInput> {
    const f = init?.fetch ?? globalThis.fetch;
    const res = await f(url, init);
    if (!res.ok) {
      throw new RequestValidationError([`image: failed to download ${String(url)} (${res.status})`]);
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    const header = res.headers.get("content-type")?.split(";")[0]?.trim();
    const type = detectImageType(bytes) ?? header;
    return image.fromBytes(bytes, type);
  },
} as const;
