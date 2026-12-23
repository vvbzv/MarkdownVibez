/** Parse an `![[target|size]]` or `![[target]]` body into its parts. */
export function parseEmbedBody(body: string): { target: string; size: string | null } {
  const pipe = body.indexOf('|');
  const rawTarget = pipe < 0 ? body : body.slice(0, pipe);
  const rawSize = pipe < 0 ? null : body.slice(pipe + 1).trim();
  return { target: rawTarget.trim(), size: rawSize && rawSize.length > 0 ? rawSize : null };
}

const IMAGE_EXT_RE = /\.(?:png|jpe?g|gif|webp|svg|avif|bmp|ico)$/i;

/** Whether an embed target names an image attachment. */
export function isImageTarget(target: string): boolean {
  return IMAGE_EXT_RE.test(target);
}

/** Parse `300` or `300x200` into pixel dimensions (undefined when absent). */
export function parseEmbedSize(size: string | null): { width?: number; height?: number } {
  if (!size) return {};
  const match = /^(\d+)(?:x(\d+))?$/i.exec(size.trim());
  if (!match) return {};
  return {
    width: Number(match[1]),
    height: match[2] ? Number(match[2]) : undefined,
  };
}
