---
used-by: Rethunk-Tech/canon
---

# security headers

Any web UI, in any stack: a Next.js app (as `headers` in `next.config.ts`, ts-next-00013),
a Bun-served page or an embedded admin UI.

### canon patterns-security-headers-00001

**Rule.** Every response carries this baseline: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Cross-Origin-Opener-Policy: same-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`.

A route the app frames itself narrows `X-Frame-Options` to `SAMEORIGIN` for that path
alone. A page whose URL carries a bearer token sets `Referrer-Policy: no-referrer`.
**Why.** None needs a per-request value, so all are safe on a static, cached response. They stop MIME sniffing, clickjacking, URL leakage to other origins and `window.opener` access, and deny unused device APIs.
**Instead of.** The browser defaults, or relaxing framing app-wide for one embedded route.
severity: recommended

### canon patterns-security-headers-00002

**Rule.** A public production hostname may send `Strict-Transport-Security` over HTTPS only, from its TLS-terminating edge or the app behind it. `max-age` ramps 300 → 604800 → 2592000 → 31536000 seconds, each step after the previous value has elapsed with nothing broken. `includeSubDomains` is added only once every name under the host, internal and local ones included, serves valid HTTPS; `preload` only after its own decision. Never send HSTS from a local or internal hostname.
**Why.** HSTS is sticky: each response pushes the expiry `max-age` further out, a header that goes missing leaves the old policy in force, and only `max-age=0` over HTTPS undoes it; the ramp keeps a mistake short-lived. `preload` ships the host in browser builds and removal takes months.
**Instead of.** `max-age=63072000; includeSubDomains; preload` from day one, or HSTS gated on `NODE_ENV`, which `next start` on a local build still reports as production.
check: security-headers-hsts
severity: recommended

### canon patterns-security-headers-00003

**Rule.** A web UI sends `Content-Security-Policy` built on this base, and lists only the other origins it actually loads from, in production: `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`.

- `style-src` keeps `'unsafe-inline'` and never holds a nonce or hash: either makes the browser ignore `'unsafe-inline'`, and `style-src` also governs `style` attributes (Emotion/MUI, Radix poppers, React `style` props).
- `frame-ancestors` tracks `X-Frame-Options` (patterns-security-headers-00001): `'none'` with `DENY`, `'self'` on the one route narrowed to `SAMEORIGIN`.
- `upgrade-insecure-requests` stays out; a page loading no `http:` subresource has nothing to upgrade.

Next.js (App Router) where every page the proxy matches renders per request (`ƒ` in the build output): a per-request nonce from `proxy.ts`; Next reads it from the request's CSP header and puts it on its own scripts.

```ts
import { type NextRequest, NextResponse } from 'next/server'

const CSP_HEADER = 'Content-Security-Policy-Report-Only'

export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64')
  const dev = process.env.NODE_ENV === 'development'
  const csp = [
    ...base, // the Rule's directives other than script-src and connect-src
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    `connect-src 'self'${dev ? ' ws: wss:' : ''}`,
  ].join('; ')
  const requestHeaders = new Headers(request.headers)
  requestHeaders.set('x-nonce', nonce)
  requestHeaders.set(CSP_HEADER, csp)
  const response = NextResponse.next({ request: { headers: requestHeaders } })
  response.headers.set(CSP_HEADER, csp)
  return response
}

export const config = {
  matcher: [
    {
      source: '/((?!api|_next/static|_next/image|favicon.ico).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
}
```

A prerendered page (`○`) carries no nonce, so `'strict-dynamic'` blocks its scripts in production (`next dev` works). Such an app forces dynamic rendering (`await connection()` in the root layout) or takes the static policy. A third-party `<Script>` reads `x-nonce` from `headers()` and passes it as `nonce`; host allowlists in `script-src` are ignored under `'strict-dynamic'`.

Next.js with prerendered pages: a static policy in `next.config.ts` `headers()`
(ts-next-00013). The RSC payload is streamed as inline scripts, so `script-src` takes
`'unsafe-inline'`:

```ts
const dev = process.env.NODE_ENV === 'development'
const csp = [
  ...base, // the Rule's directives other than script-src and connect-src
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ''}`,
  `connect-src 'self'${dev ? ' ws: wss:' : ''}`,
].join('; ')
// headers(): [{ source: '/:path*', headers: [{ key: 'Content-Security-Policy-Report-Only', value: csp }] }]
```

Vite: the built `index.html` holds no inline script, so production takes the base policy unchanged, sent by whatever serves `dist/`. The dev server sends its own; `vite preview` must be given the production one explicitly:

```ts
import { defineConfig } from 'vite'

const csp = (dev: boolean) =>
  [
    ...base, // the Rule's directives other than script-src and connect-src
    `script-src 'self'${dev ? " 'unsafe-inline'" : ''}`,
    `connect-src 'self'${dev ? ' ws: wss:' : ''}`,
  ].join('; ')

export default defineConfig({
  server: { headers: { 'Content-Security-Policy-Report-Only': csp(true) } },
  preview: { headers: { 'Content-Security-Policy-Report-Only': csp(false) } },
})
```

**Why.** Every value is one the framework's own output needs. A nonce needs per-request rendering, which prerendered pages never get. Vite inlines small assets as `data:` URLs, so `img-src` and `font-src` take `data:`; `script-src` never does. `preview.headers` falls back to `server.headers`, so without its own entry `vite preview` serves the dev policy.
**Instead of.** A nonce in `style-src`, which silently drops `'unsafe-inline'` and breaks every runtime style attribute, or a nonce policy over prerendered pages.
check: security-headers-csp
severity: recommended

### canon patterns-security-headers-00004

**Rule.** Send no pinning: no `Public-Key-Pins`, no `Expect-CT`, and no certificate, public-key or CA pinning in a client.
**Why.** Pinned keys, certificates and CAs are cached by clients and break at renewal or a CA change.
**Instead of.** Pinning a key, certificate or CA to harden TLS.
check: security-headers-pinning
severity: recommended

### canon patterns-security-headers-00005

**Rule.** Publish no CAA DNS record.
**Why.** CAA never reaches browsers (RFC 8659 §1) but restricts the CA, and managed edges change issuer (Cloudflare uses Let's Encrypt, Google Trust Services or SSL.com), so a CAA record missing the edge's current CA fails renewal and lets the certificate lapse.
**Instead of.** A CAA record naming one CA.
severity: recommended

### canon patterns-security-headers-00006

**Rule.** Development adds only what the dev server needs, gated on development mode: `ws: wss:` in `connect-src` for HMR, plus the framework's script relaxation (`'unsafe-eval'` for Next, `'unsafe-inline'` in `script-src` for Vite). Production never carries them; the snippets under patterns-security-headers-00003 show the gate.
**Why.** Next's dev tooling uses `eval` for server error stacks. `@vitejs/plugin-react` injects Fast Refresh as an inline module script in dev, and Vite injects CSS as `<style>`. `'self'` does not match `ws:` or `wss:` in every browser, so the HMR socket is named by scheme.
**Instead of.** `'unsafe-eval'` or `ws:` gated on anything wider than development, or a dev policy listing fixed `ws://localhost:PORT` origins, which breaks HMR on any other host.
check: security-headers-csp-dev
severity: recommended

### canon patterns-security-headers-00007

**Rule.** Ship a new policy as `Content-Security-Policy-Report-Only` first. Load every route in a production build (`next build && next start`, `vite preview`) with the console open; rename the header to `Content-Security-Policy` once nothing is reported.
**Why.** Report-only turns a missed origin into a console line; `X-Frame-Options` keeps enforcing framing meanwhile, since `frame-ancestors` only reports.
**Instead of.** Enforcing a new policy without a report-only pass, or `experimental.sri`.
severity: recommended
