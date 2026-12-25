---
used-by: Rethunk-Tech/canon
---

# dependencies

### canon ts-patterns-dependencies-00001

**Rule.** No manifest depends on `ts-node`; scripts run TypeScript with `tsx`. A framework CLI that loads `ts-node` itself is a declared deviation.
**Why.** `tsx` never touches the compiler API, so a TypeScript major does not break it.
**Instead of.** `ts-node` as a project-level runner.
check: no-ts-node
severity: required

### canon ts-patterns-dependencies-00002

**Rule.** No manifest depends on `jest`, `ts-jest`, `babel-jest`, `@jest/globals`, `@types/jest` or `jest-environment-jsdom`; tests run on Vitest or `bun test`.
**Why.** `ts-jest` needs the compiler API, and the Jest stack is a second transform pipeline beside the one the build uses.
**Instead of.** Jest, or `ts-jest` pinned to an old TypeScript.
check: no-jest
severity: required

### canon ts-patterns-dependencies-00003

**Rule.** No manifest depends on `framer-motion`; depend on `motion` and import from `motion/react`.
**Why.** The project was renamed, and the old name is only a compatibility shim.
**Instead of.** Staying on the old name.
check: no-framer-motion
severity: required

### canon ts-patterns-dependencies-00004

**Rule.** No manifest depends on `moment`, `request`, `node-sass`, `colors`, `event-stream` or `left-pad`. Use Temporal or `date-fns`, `fetch`, `sass`, `picocolors`, streams and `padStart`.
**Why.** Each is deprecated, unmaintained or has shipped a compromised release.
**Instead of.** Keeping one because it still installs.
check: no-abandoned-packages
severity: required

### canon ts-patterns-dependencies-00005

**Rule.** A repository that only generates v4 UUIDs calls `crypto.randomUUID()` and does not depend on `uuid`. Another version, such as v7, keeps the package.
**Why.** The platform generates v4 itself.
**Instead of.** A dependency for one built-in call.
check: uuid-v4-only
severity: required

### canon ts-patterns-dependencies-00006

**Rule.** No manifest depends on `minio`, or on any package whose open-source edition was withdrawn.
**Why.** A withdrawn edition stops receiving fixes, and what remains is sold under other terms.
**Instead of.** Pinning the last open release.
check: no-withdrawn-oss
severity: required

### canon ts-patterns-dependencies-00007

**Rule.** A package that is not a published library does not depend on `@testing-library/react`.
**Why.** App tests run through Vitest or `bun test` against the real tree; Testing Library
belongs in a library that publishes components others render.
**Instead of.** Adding it to an application so a page can be rendered in jsdom.
check: no-testing-library-react
severity: required
