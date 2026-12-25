/**
 * Edge middleware — owner authentication gate + request hygiene.
 *
 * AUTHENTICATION (restored): every page and every /api route requires a valid
 * signed session cookie, except an explicit public allowlist (login, setup,
 * auth endpoints, health, Next assets). Verification is stateless here — HMAC
 * signature + expiry over `<token>.<exp>` with AUTH_SESSION_SECRET — because
 * the edge runtime cannot reach Prisma. Protected server pages and route
 * handlers also re-check the database session for revocation and expiry.
 *
 * This gate never depends on frontend route protection: hitting /api/risk/kill
 * without a session is a 401 from the edge, and hitting / redirects to /login.
 *
 * Public paths:
 *   /login, /setup, /api/auth/*, /api/health, /_next/*, static files with extensions.
 *
 * Fail-safe behaviour when AUTH_SESSION_SECRET is missing: the gate stands down
 * (otherwise an upgrade would lock the owner out) and /api/health reports the
 * degradation. Protected APIs still enforce database sessions via ownerGuard().
 * setup.ps1 / start.ps1 / instrumentation generate the key.
 *
 * CSRF defence in depth (kept): mutating requests with an Origin header must be
 * same-origin. Together with SameSite=Lax cookies this blocks cross-site form
 * posts; the login endpoints additionally rate-limit.
 *
 * Local-dev bypass: AUTH_DEV_BYPASS=1, non-production only, loopback only (Host
 * AND forwarding headers). The bypass marker header is stripped from incoming
 * requests and set here only after those checks, so it cannot be spoofed.
 */
import { NextRequest, NextResponse } from "next/server";
import {
  SESSION_COOKIE,
  authConfigured,
  devBypassEnabled,
  isLoopbackIp,
} from "@/lib/auth-config";
import { verifySessionCookieEdge } from "@/lib/auth-edge";

type Bucket = { tokens: number; last: number };
const buckets = new Map<string, Bucket>();

function allow(key: string, capacity: number, refillPerSec: number): boolean {
  const now = Date.now();
  const b = buckets.get(key) ?? { tokens: capacity, last: now };
  const elapsed = (now - b.last) / 1000;
  b.tokens = Math.min(capacity, b.tokens + elapsed * refillPerSec);
  b.last = now;
  if (b.tokens < 1) { buckets.set(key, b); return false; }
  b.tokens -= 1;
  buckets.set(key, b);
  return true;
}

function bucketKey(req: NextRequest, cls: string): string {
  // AOS-05: never trust a client-supplied X-Forwarded-For. Forwarding headers
  // are only honoured when the operator declares a trusted reverse proxy
  // (RATE_LIMIT_TRUST_PROXY=1); otherwise every client shares one bucket per
  // class, which is stricter but cannot be bypassed by spoofing a header.
  const trustProxy = process.env.RATE_LIMIT_TRUST_PROXY === "1";
  if (trustProxy) {
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
      ?? req.headers.get("x-real-ip")?.trim();
    if (ip) return `${cls}:${ip}`;
  }
  return `${cls}:direct`;
}

function rateClass(pathname: string): { cls: string; cap: number; refill: number } {
  if (pathname.startsWith("/api/auth/recovery/telegram/webhook")) {
    return { cls: "recovery-webhook", cap: 30, refill: 0.5 };
  }
  if (pathname.startsWith("/api/auth/recovery/")) {
    return { cls: "auth-recovery", cap: 10, refill: 10 / 300 };
  }
  if (pathname.startsWith("/api/committee/run") || pathname.startsWith("/api/scan")) {
    return { cls: "heavy", cap: 10, refill: 10 / 300 }; // 10 per 5 min
  }
  if (pathname.startsWith("/api/ceo/chat")) {
    return { cls: "ceo", cap: 15, refill: 15 / 300 };
  }
  // Credential endpoints: tight bucket in front of the per-account limiter that
  // the route handlers already enforce against the database.
  if (pathname.startsWith("/api/auth/") && (pathname.endsWith("/login") || pathname.endsWith("/setup") || pathname.endsWith("/password"))) {
    return { cls: "auth", cap: 10, refill: 10 / 300 }; // 10 per 5 min
  }
  // Order mutation and risk-decision endpoints (paper only; live stays off).
  if (/^\/api\/(orders|paper|execution|risk|positions|portfolio-trade)/.test(pathname)) {
    return { cls: "order", cap: 60, refill: 60 / 60 };
  }
  return { cls: "api", cap: 300, refill: 5 }; // 300 burst, 5/s sustained
}

function json(status: number, code: string, detail = ""): NextResponse {
  return NextResponse.json({ ok: false, error: code, detail }, { status });
}

/* ── public surface (everything else needs a session) ─────────────────────── */
// /api/mcp/* performs its own authorization (Bearer MCP_API_TOKEN, owner
// session, or loopback-only in development) so external MCP clients without a
// browser cookie can still use the read-only market-data tools.
const PUBLIC_PREFIXES = ["/login", "/setup", "/api/auth/", "/api/health", "/api/mcp/"];
const PUBLIC_EXACT = new Set(["/favicon.ico", "/robots.txt"]);

function isPublicPath(pathname: string): boolean {
  if (PUBLIC_EXACT.has(pathname)) return true;
  if (PUBLIC_PREFIXES.some((p) => pathname === p || pathname.startsWith(p))) return true;
  if (pathname.startsWith("/_next/")) return true;
  // static assets (logo.svg, manifest, images) — but never /api/* paths
  if (!pathname.startsWith("/api/") && /\.[A-Za-z0-9]{1,8}$/.test(pathname)) return true;
  return false;
}

/** A request is local only when the Host is loopback AND any forwarding header
 *  names a loopback address. Direct LAN clients fail both checks. */
function isLoopbackRequest(req: NextRequest): boolean {
  const host = req.headers.get("host")?.split(":")[0]?.trim().toLowerCase().replace(/^\[|\]$/g, "");
  const hostLocal = host === "localhost" || host === "127.0.0.1" || host === "::1";
  const xff = req.headers.get("x-forwarded-for");
  const real = req.headers.get("x-real-ip");
  let ipLocal = true;
  if (xff) ipLocal = isLoopbackIp(xff.split(",")[0]);
  else if (real) ipLocal = isLoopbackIp(real);
  return hostLocal && ipLocal;
}

export default async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // ── CSRF defense in depth: same-origin mutations only ──
  // Compare Host:port, not `nextUrl.origin` — Next's dev server does not always
  // normalise the request origin to the Host header, which made legitimate
  // browser form posts fail with 403 (found by the headless UI test).
  if (["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) {
    const reqOrigin = req.headers.get("origin");
    if (reqOrigin) {
      const expectedHost = (req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "")
        .split(",")[0]!.trim().toLowerCase();
      let originHost = "";
      try {
        originHost = new URL(reqOrigin).host.toLowerCase();
      } catch {
        return json(403, "ORIGIN_REJECTED", "Malformed Origin header");
      }
      if (!expectedHost || originHost !== expectedHost) {
        return json(403, "ORIGIN_REJECTED", "Cross-origin mutations are not allowed");
      }
    }
  }

  // ── rate limiting (all API routes) ──
  const rc = rateClass(pathname);
  if (!allow(bucketKey(req, rc.cls), rc.cap, rc.refill)) {
    return json(429, "RATE_LIMITED", "Too many requests — slow down");
  }

  // ── authentication gate ──
  // The bypass marker is ALWAYS stripped first; it is re-added below only for
  // verified local development requests.
  const requestHeaders = new Headers(req.headers);
  requestHeaders.delete("x-alpha-dev-bypass");

  const secretConfigured = authConfigured();
  const bypass = devBypassEnabled() && isLoopbackRequest(req);
  if (bypass) requestHeaders.set("x-alpha-dev-bypass", "1");

  // AOS-06: production must never run with authentication silently disabled.
  // Missing or weak AUTH_SESSION_SECRET is a hard configuration error there;
  // local development keeps the documented stand-down behaviour.
  if (!secretConfigured && process.env.NODE_ENV === "production") {
    if (pathname === "/api" || pathname.startsWith("/api/")) {
      return json(503, "AUTH_NOT_CONFIGURED",
        "AUTH_SESSION_SECRET is missing or weaker than 32 characters — refusing to serve in production");
    }
    return new NextResponse(
      "Alpha OS: AUTH_SESSION_SECRET is missing or too weak. Set a random secret of at least 32 characters, then restart.",
      { status: 503, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } },
    );
  }

  if (!secretConfigured || bypass) {
    const res = NextResponse.next({ request: { headers: requestHeaders } });
    res.headers.set("x-alpha-auth", bypass ? "dev-bypass" : "unconfigured");
    return res;
  }

  const raw = req.cookies.get(SESSION_COOKIE)?.value;
  const authenticated = raw ? await verifySessionCookieEdge(raw, process.env.AUTH_SESSION_SECRET as string) : false;

  if (authenticated) {
    if (pathname === "/login") {
      return NextResponse.next({ request: { headers: requestHeaders } });
    }
    if (pathname === "/setup") return NextResponse.redirect(new URL("/", req.url));
    const res = NextResponse.next({ request: { headers: requestHeaders } });
    res.headers.set("x-alpha-auth", "session");
    return res;
  }

  if (isPublicPath(pathname)) {
    const res = NextResponse.next({ request: { headers: requestHeaders } });
    res.headers.set("x-alpha-auth", "anonymous");
    return res;
  }

  if (pathname === "/api" || pathname.startsWith("/api/")) {
    return json(401, "UNAUTHENTICATED", "Sign in to continue");
  }

  const loginUrl = new URL("/login", req.url);
  loginUrl.searchParams.set("next", pathname);
  return NextResponse.redirect(loginUrl);
}

export const config = {
  // Every route except Next's own static/image assets and files with an
  // extension (favicon, logo, images). /login is matched but allowed above.
  // Exclude all Next internals (including /_next/hmr WebSocket upgrades) so
  // the dev server's HMR channel is not intercepted and redirected to /login.
  matcher: ["/((?!_next/|favicon\\.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|txt|xml|map)$).*)"],
};
