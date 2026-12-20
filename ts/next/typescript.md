---
used-by: Rethunk-Tech/canon
---

# typescript, with next

### canon ts-next-typescript-00001

**Rule.** The Next language-service plugin is registered.
**Why.** Next's own constraints are not expressible in the type system: which exports a
route file may have, which values a server component may pass a client one, which hooks
are legal in which context. The plugin reports them in the editor, where they are cheap to
fix; without it the first report is the build.
**Instead of.** Relying on `next build` to catch them, which moves the feedback from the
keystroke to CI.
key: tsconfig.json#compilerOptions.plugins
severity: recommended
