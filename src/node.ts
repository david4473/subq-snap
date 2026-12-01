import { readFile } from "node:fs/promises";
import { extname } from "node:path";
import { image } from "./images.js";
import type { ImageInput } from "./types.js";

const EXT_TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

/**
 * Read an image from disk and encode it for the Decisions API (Node, Bun, Deno).
 * The media type is detected from the file contents, falling back to the extension.
 *
 * @example
 * import { imageFromFile } from "subq-snap/node";
 * const img = await imageFromFile("./receipt.jpg");
 */
export async function imageFromFile(path: string, mediaType?: string): Promise<ImageInput> {
  const bytes = new Uint8Array(await readFile(path));
  try {
    return image.fromBytes(bytes, mediaType);
  } catch (err) {
    const fallback = EXT_TYPES[extname(path).toLowerCase()];
    if (!mediaType && fallback) return image.fromBytes(bytes, fallback);
    throw err;
  }
}

/** Read a text document from disk to use as `state`. */
export function readTextState(path: string): Promise<string> {
  return readFile(path, "utf8");
}
