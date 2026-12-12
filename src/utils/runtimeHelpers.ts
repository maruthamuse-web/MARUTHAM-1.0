export function safeRandomId(prefix?: string): string {
  let uuid = "";
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    uuid = crypto.randomUUID();
  } else if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    uuid = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  } else {
    uuid = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  }
  return prefix ? `${prefix}-${uuid}` : uuid;
}

export function assetUrl(relativeOrRootPath: string): string {
  if (!relativeOrRootPath) return "";
  if (/^(https?:|data:|blob:)/i.test(relativeOrRootPath)) {
    return relativeOrRootPath;
  }
  const base = (import.meta.env.BASE_URL || "/").replace(/\/+$/, "");
  let clean = relativeOrRootPath.replace(/^\/+/, "");
  if (clean.startsWith("src/assets/")) {
    clean = clean.slice("src/".length);
  } else if (clean.startsWith("src/")) {
    clean = clean.slice("src/".length);
  }
  return base ? `${base}/${clean}` : `/${clean}`;
}
