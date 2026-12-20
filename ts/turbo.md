---
package: turbo
artifact: turbo.json
floor: "2.0.0"
used-by: Rethunk-Tech/engined
---

# turbo

### canon ts-turbo-00001

**Rule.** `.turbo` is gitignored.
**Why.** Turbo leaves a file hash out of a task's inputs when the file is gitignored, so a
tracked `.turbo/` changes the inputs on every run and the cache never hits, which shows as
zero cached tasks on two identical back-to-back runs.
**Instead of.** Committing `.turbo/`, or excluding it from tasks one by one with `inputs`
globs.
check: turbo-cache-ignored
severity: required

### canon ts-turbo-00002

**Rule.** The `typecheck` task declares `*.tsbuildinfo` in its `outputs`.
**Why.** An incremental typecheck writes its state to a `.tsbuildinfo` file. Left out of
`outputs`, a cache hit restores nothing and the next uncached run starts from scratch; the
file is gitignored, so listing it in `outputs` is the only way the cache carries it.
**Instead of.** Leaving `outputs` empty because the task "produces nothing", which is true
of source and false of build state.
key: turbo.json#tasks.typecheck.outputs
severity: recommended
