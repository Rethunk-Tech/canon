---
used-by: Rethunk-AI/toml-patch
---

# vite

### canon ts-vite-00001

**Rule.** The React plugin is `@vitejs/plugin-react`, not `@vitejs/plugin-react-swc`.
**Why.** Vite's bundler already transforms with Oxc, so the plugin adds Fast Refresh
without a second compiler; the SWC variant earns its place only for an SWC-specific
plugin.
**Instead of.** The SWC plugin as a default for speed, which duplicates a transform the
bundler does.
severity: recommended

### canon ts-vite-00002

**Rule.** A variable carries the `VITE_` prefix only when the browser needs it, and never
holds a secret.
**Why.** Vite exposes every `VITE_`-prefixed variable to client code through
`import.meta.env`, so the prefix publishes the value in the bundle.
**Instead of.** Using `VITE_` as a namespace for the app's own configuration.
severity: recommended
