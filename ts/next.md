---
package: next
artifact: next.config.ts
floor: "16.4.0"
used-by: Rethunk-Tech/canon
---

# next

### canon ts-next-00001

**Rule.** `cacheComponents` is never enabled, and Partial Prerendering is not adopted,
including when a project asks for it by name. `revalidateTag` and `revalidatePath` work
without it.
**Why.** The caching model needs a deliberate per-route design pass, and an app whose data
is per-request dynamic gains nothing from it while paying for the constraints it puts on
every route.
**Instead of.** Enabling `cacheComponents` as a drive-by modernisation, or recording it as
a future optimisation.
key: next.config.ts#cacheComponents
severity: required

### canon ts-next-00002

**Rule.** Next dev and build run on Turbopack alone: the config carries no `webpack` hook,
scripts carry no `--webpack`, and no script passes `--turbopack`, which is the default. An
opt-out is allowed only with a current, reproduced Turbopack bug cited beside it.
**Why.** A webpack hook forks the build into two bundlers, so a dev-only or build-only
failure has two places to hide; Turbopack's memory eviction is already on by default and
is not something to configure away.
**Instead of.** Keeping a webpack hook "just in case", or a redundant `--turbopack` flag
that implies the default is in question.
check: next-turbopack-only
severity: required

### canon ts-next-00003

**Rule.** `turbopack.root` is pinned to the directory the app is built from: the
repository root for a single package, the workspace root for an app inside a workspace.
**Why.** Turbopack infers its root from the nearest lockfile, so a stray lockfile in a
parent directory moves the root outside the checkout and changes what it watches and
bundles. Pinning makes the build independent of what sits above the repository.
**Instead of.** Relying on the inferred root.
check: next-turbopack-root
severity: recommended

### canon ts-next-00004

**Rule.** `agentRules` is `false`.
**Why.** `next dev` appends its own agent-rules block to `AGENTS.md` on every
start and re-adds it when removed, so a hand-written `AGENTS.md` grows a section nobody
wrote and the tree is dirty after any dev run. Set it when the app is scaffolded, before
the first `next dev`.
**Instead of.** Deleting the generated block after each dev run.
key: next.config.ts#agentRules
severity: required

### canon ts-next-00005

**Rule.** `poweredByHeader` is `false`.
**Why.** The `X-Powered-By: Next.js` header tells every client which framework serves the
site and adds nothing the application uses.
**Instead of.** Leaving the framework default, which advertises the stack.
key: next.config.ts#poweredByHeader
severity: recommended

### canon ts-next-00006

**Rule.** `reactCompiler` is `true`, with the native compiler enabled beside it
(ts-next-00007); `babel-plugin-react-compiler` is not installed.
**Why.** The compiler memoizes automatically, so hand-written `useMemo`, `useCallback` and
`memo` are not needed. It is stable but off by default, so it must be opted into.
**Instead of.** Hand memoization, or the Babel plugin, which belongs to the older
webpack path and adds a dependency Turbopack does not use.
key: next.config.ts#reactCompiler
severity: required

### canon ts-next-00007

**Rule.** `experimental.turbopackRustReactCompiler` is `true`.
**Why.** It runs the compiler natively inside Turbopack instead of through a Babel
transform, which is the compile-time cost of enabling the compiler at all. It does
nothing unless `reactCompiler` is `true` (ts-next-00006).
**Instead of.** Enabling `reactCompiler` alone, which routes through Babel.
key: next.config.ts#experimental.turbopackRustReactCompiler
severity: required

### canon ts-next-00008

**Rule.** `typedRoutes` is `true`. An `href` built from a computed string is cast to
`Route` once, where the helper that builds it constructs it.
**Why.** `Link` and `redirect` hrefs are checked against the real route tree, so a renamed
route fails the typecheck instead of 404ing. Next's branded `Route` type rejects a plain
`string`, so a computed href (a nav-items helper, a search-result entry) fails on first
application; one cast at the construction point fixes every call site.
**Instead of.** Leaving `typedRoutes` off, or casting at each JSX call site.
key: next.config.ts#typedRoutes
severity: required

### canon ts-next-00009

**Rule.** `experimental.useTypeScriptCli` is `true`.
**Why.** TypeScript 7 has no JavaScript API for `next build` to invoke the compiler
through, and Next's detection does not recognise its package layout, so the build fails
with an unrelated "install typescript" error. The flag makes Next run the project-local
`tsc` CLI, and `typedRoutes` (ts-next-00008) needs it.
**Instead of.** Pinning an older TypeScript to keep the JavaScript API.
key: next.config.ts#experimental.useTypeScriptCli
severity: required

### canon ts-next-00010

**Rule.** `experimental.turbopackFileSystemCacheForBuild` is `true`.
**Why.** A warm on-disk build cache cuts build time with no functional change.
**Instead of.** Leaving builds cold.
key: next.config.ts#experimental.turbopackFileSystemCacheForBuild
severity: required

### canon ts-next-00011

**Rule.** `experimental.turbopackFileSystemCacheForDev` is `true`.
**Why.** A persistent dev cache makes the second `next dev` start and its first compile of
each route fast; it affects nothing that ships.
**Instead of.** Recompiling every route from cold on each dev start.
key: next.config.ts#experimental.turbopackFileSystemCacheForDev
severity: recommended

### canon ts-next-00012

**Rule.** `experimental.typedEnv` is `true`.
**Why.** It generates declarations for the environment variables Next actually loads, so a
misspelt `process.env` name fails the typecheck. It is additive and TypeScript-only; it
leaves out `.env.production*` variables unless `next dev` runs with
`NODE_ENV=production`.
**Instead of.** Hand-written `ProcessEnv` augmentations that drift from the `.env` files.
key: next.config.ts#experimental.typedEnv
severity: required

### canon ts-next-00013

**Rule.** A redirect, rewrite or response header that does not depend on the request is
declared in `next.config.ts` (`redirects`, `rewrites`, `headers`); `proxy.ts` holds only
logic that reads the request.
**Why.** Config rules are matched by the router without running application code on each
request, while a proxy runs JavaScript on every matched request.
**Instead of.** Encoding a static path map or fixed header set as proxy code.
severity: recommended

### canon ts-next-00014

**Rule.** The config carries no `experimental.instrumentationHook` and no
`@next/bundle-analyzer` plugin; `instrumentation.ts` is picked up by convention and
`next experimental-analyze` inspects the Turbopack module graph.
**Why.** The hook flag does nothing, so keeping it implies a switch that does not exist; the plugin analyses a webpack build, and this config has none (ts-next-00002).
**Instead of.** Setting the flag or the plugin.
check: next-no-dead-config
severity: required

### canon ts-next-00015

**Rule.** `compilationMode` and `panicThreshold` stay at their defaults; a single component
that miscompiles opts out with a `'use no memo'` directive.
**Why.** The defaults compile every component and fail only on critical errors, so setting
either adds config surface for no gain. A directive scopes the exception to the one
component, where disabling the compiler (ts-next-00006) removes memoization everywhere.
**Instead of.** Setting `compilationMode: 'annotation'` or a lower `panicThreshold`, or
turning the compiler off because one component misbehaves.
severity: recommended

### canon ts-next-00016

**Rule.** CI persists `.next/cache` between runs.
**Why.** The on-disk build cache (ts-next-00010) lives in that directory, and a fresh
checkout with no cache-restore step gets nothing from the flag alone.
**Instead of.** Enabling the flag with no cache-restore step.
check: next-cache-persisted
severity: recommended

### canon ts-next-00017

**Rule.** `next-env.d.ts` is untracked and listed in `.gitignore`, and a typecheck script that runs `tsc` runs `next typegen` first (patterns-ci-gate-00003): `"typecheck": "next typegen && tsc -b --noEmit --pretty false"`.
**Why.** The file is generated, and `next dev` and `next build` write different route-type paths into it, so a tracked copy flips. A clean checkout has none, so without `next typegen` the typecheck lacks Next's ambient and route types: a static image import fails TS2307 in CI while a local run passes on a leftover file.
**Instead of.** Committing `next-env.d.ts`, or running `next build` just to produce it
before typechecking.
check: next-typegen
severity: required

### canon ts-next-00018

**Rule.** The request hook is `proxy.ts`, exporting a function named `proxy`.
**Why.** It runs on the Node.js runtime.
**Instead of.** Keeping `middleware.ts` or a `middleware` export, which survive only as a
deprecated path for the Edge runtime.
check: next-proxy
severity: required

### canon ts-next-00019

**Rule.** A `layout.tsx`, a `page.tsx` and any frame every layout renders stay Server
Components. `'use client'` goes only on the leaf that needs the browser (`usePathname`,
`useState`, a media query), extracted from the frame.
**Why.** `'use client'` makes a module and everything it imports part of the client
bundle, so on a shared frame it ships the whole tree beneath it to the browser, and it
tends to arrive one hook at a time from unrelated fixes.
**Instead of.** Marking the frame a client component because one element inside it reads
browser state.
severity: recommended

### canon ts-next-00020

**Rule.** A client component imports only types from a module that touches server-only
APIs (`next/headers`, a database query). A value the browser needs lives in a
browser-safe module of its own.
**Why.** Importing a value pulls the whole module into the client bundle, server
imports included. Typecheck passes; only `next build` fails, naming the server API.
**Instead of.** Keeping a constant beside the query that reads it and importing it from
both sides.
severity: recommended

### canon ts-next-00021

**Rule.** Props passed from a Server Component to a Client Component are plain data. A
class instance, such as a zod schema, is rebuilt on the client side.
**Why.** React serializes only plain objects and a few built-ins across the boundary; a
class instance throws at render time, after typecheck and lint have passed, and only the
browser console names it.
**Instead of.** Passing a schema or other class instance as a prop.
severity: recommended

### canon ts-next-00022

**Rule.** A layout that reads `cookies()`, `headers()` or uncached data wraps that access
in its own `<Suspense>` boundary, or the fetch moves into `page.tsx`.
**Why.** Without Cache Components (ts-next-00001), navigation blocks until the layout
finishes rendering and `loading.tsx` is never shown for it.
**Instead of.** Awaiting request data at the top of a layout and relying on `loading.tsx`.
severity: recommended

### canon ts-next-00023

**Rule.** A `NEXT_PUBLIC_` variable holds only a public value known when the app is built.
A value that differs per deployment, or a secret, stays server-side.
**Why.** `next build` inlines every `NEXT_PUBLIC_` reference into the client bundle, so
the value is public and frozen at build time; a value set only at deploy never reaches the
browser.
**Instead of.** Treating `NEXT_PUBLIC_` as a runtime environment variable, or promoting one
build across environments that need different values.
severity: recommended

### canon ts-next-00024

**Rule.** `experimental.agentUpgrade` is `false`.
**Why.** `next dev` writes a managed upgrade-reminder block into `AGENTS.md`, and
when a coding agent runs `next dev` or `next build` the first eligible reminder stops the
command, which breaks gates. Dependency upgrades are scheduled work, not an agent's
mid-task detour. Set it before the first `next dev`.
**Instead of.** Deleting the generated block after each dev run, or letting an agent-run
build stop on a reminder.
key: next.config.ts#experimental.agentUpgrade
severity: required

### canon ts-next-00025

**Rule.** Fonts are loaded with `next/font/local`. An import of `next/font/google` fails.
**Why.** Fleet fonts are self-hosted files; the Google loader fetches at build time and
ties the app to a third-party origin.
**Instead of.** `next/font/google` for a hosted family.
check: next-font-local
severity: required
