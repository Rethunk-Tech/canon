---
package: "@biomejs/biome"
artifact: biome.jsonc
floor: "2.6.12"
used-by: Rethunk-Tech/canon
---

# @biomejs/biome, under Next.js

### canon ts-next-biomejs-biome-00001

**Rule.** Files whose export shape the App Router dictates may use a default export, may give an element a literal `id`, and
may export Next's own names beside their component (`metadata`, `generateMetadata`,
`generateStaticParams`, the route segment config, the image-metadata fields): route segments, route handlers, the metadata
and image conventions, `instrumentation.ts`, and anything under `pages/`.
**Why.** Next.js resolves each of these by its default export, and the set is the framework's (`sitemap.ts`, `robots.ts`, `manifest.ts`, `opengraph-image.tsx` and `icon.tsx` are as dictated as `page.tsx`). They also export `metadata` or `generateStaticParams` beside the component, which `useComponentExportOnlyModules` objects to; `allowExportNames` names exactly Next's exports, so a stray exported helper is still reported. Each of these files renders once per document, so a literal `id` is allowed as in ts-biomejs-biome-00056.
**Instead of.** Relaxing `noDefaultExport` repository-wide, which loses the rule in the
ordinary modules where an accidental default export makes an import name meaningless; or
listing only the common conventions, which leaves every repository to discover the rest
one failing build at a time.
key: biome.jsonc#overrides.0
severity: required

### canon ts-next-biomejs-biome-00002

**Rule.** `noImgElement` is on in a Next.js program, except in `og-image*.tsx` and under `emails/`.
**Why.** `next/image` sizes, lazy-loads and serves modern formats for every image, and a
raw `<img>` silently opts out of all three. This is the program the rule was written for.
An Open Graph image is rendered by `ImageResponse` and an email by a mail client, and
neither runs `next/image`: there a raw `<img>` is the only element that works.
**Instead of.** Inheriting the base's `off`, which exists only because other frameworks
have no `next/image` to reach for.
key: biome.jsonc#linter.rules.performance.noImgElement
key: biome.jsonc#overrides.1
severity: required
supersedes-in-context: ts-biomejs-biome-00029

### canon ts-next-biomejs-biome-00003

**Rule.** A Next.js program may read the global `process`.
**Why.** Next inlines `NEXT_PUBLIC_*` values into client code only where the source reads
`process.env.NAME` literally: a client component
that imports `process` from `node:process`, as the rule asks, ships the runtime lookup
`process.env.NEXT_PUBLIC_…` un-inlined, which is undefined in the browser.
**Instead of.** A per-repository list of every file that reads the environment.
key: biome.jsonc#linter.rules.correctness.noProcessGlobal
severity: required

### canon ts-next-biomejs-biome-00004

**Rule.** Inline script text, JSON-LD included, is a JSX child of `<script>`, rendered by one
component, never `dangerouslySetInnerHTML`.
**Why.** React 19 emits a `<script>`'s text child verbatim and rewrites `</script` inside it,
so the JSON parses back unchanged and cannot close the tag early.
With the child form there is nothing for `noDangerouslySetInnerHtml` to relax, and one
component means one place that decides what goes into a script.
**Instead of.** `dangerouslySetInnerHTML={{ __html: JSON.stringify(data) }}` in each page,
which needs a declared exception per file for both that rule and the `__html` name.
severity: recommended
