---
artifact: bunfig.toml
used-by: Rethunk-Tech/canon
---

# bun, under expo

### canon ts-expo-bun-00001

**Rule.** An Expo program in a Bun workspace installs with the hoisted linker:
`[install] linker = "hoisted"` in the root `bunfig.toml`.
**Why.** The isolated linker keys each store entry by its peer set, and expo has a peer
cycle with expo-constants and expo-file-system, so the install lands two identical copies
of each. expo-doctor reports them as duplicate native modules; with the hoisted linker it
passes.
**Instead of.** The isolated linker, whose duplicate copies are each a native module
autolinking sees twice.
key: bunfig.toml#install.linker
severity: required
