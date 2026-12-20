---
package: turbo
artifact: turbo.json
floor: "2.0.0"
used-by: Rethunk-Tech/engined
---

# turbo, with next

### canon ts-next-turbo-00001

**Rule.** The Next `build` task's `outputs` are `.next/**` with `.next/cache/**` and
`.next/dev/**` excluded. The `.next` root is never excluded.
**Why.** Next writes the dev server's Turbopack cache to `.next/dev/cache/turbopack/`, which `.next/**` captures and `!.next/cache/**` misses, so every build after a dev session archives it into `.turbo/cache`. `next start` needs `.next/server`, `.next/static` and the manifests, so excluding the root makes a cache hit restore nothing while reporting cached.
**Instead of.** Excluding `.next` wholesale, or only `.next/cache/**`.
key: turbo.json#tasks.build.outputs
forbids: turbo.json#tasks.build.outputs !.next
forbids: turbo.json#tasks.build.outputs !.next/**
severity: required
