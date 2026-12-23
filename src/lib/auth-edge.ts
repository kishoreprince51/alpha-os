/**
 * EDGE-RUNTIME session verification (src/proxy.ts).
 *
 * Uses WebCrypto only — no node:crypto, no Buffer — because Next.js runs the
 * proxy in an isolated edge-like runtime. Verification is stateless: signature
 * + expiry. Revocation is enforced server-side by ownerGuard()/authenticateToken()
 * (DB lookup) for every protected API route.
 */
import { parseSessionValue, SESSION_ABSOLUTE_MS } from "./auth-config";

function base64UrlToBytes(s: string): Uint8Array<ArrayBuffer> {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/");
  const pad = b64.length % 4 === 0 ? "" : "=".repeat(4 - (b64.length % 4));
  const bin = atob(b64 + pad);
  const buf = new ArrayBuffer(bin.length);
  const out = new Uint8Array(buf);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * Verify a session cookie value with the configured secret.
 * Returns false for unsigned cookies, expired values, values with an expiry
 * beyond the absolute session cap, or a bad signature.
 */
export async function verifySessionCookieEdge(raw: string, secret: string, nowMs = Date.now()): Promise<boolean> {
  try {
    const parsed = parseSessionValue(raw);
    if (!parsed.expSeconds) return false;
    const expMs = parsed.expSeconds * 1000;
    if (expMs <= nowMs) return false;
    if (expMs > nowMs + SESSION_ABSOLUTE_MS + 60_000) return false;

    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"],
    );
    const sig = base64UrlToBytes(raw.slice(raw.lastIndexOf(".") + 1));
    const data = new TextEncoder().encode(`${parsed.token}.${parsed.expSeconds}`);
    return await crypto.subtle.verify("HMAC", key, sig, data);
  } catch {
    return false;
  }
}
