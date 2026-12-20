---
used-by: Rethunk-Tech/canon
---

# typescript, under expo

### canon ts-expo-typescript-00001

**Rule.** An Expo program sets `types` to `["react"]` and never lists `bun`.
**Why.** Expo runs on Hermes through Metro, so Bun's ambient declarations type `Bun` and `Bun.file` as available in an app that would crash on the first call. The mistake is easy where an Expo app sits beside a Bun server, which is right to have them.
**Instead of.** Declaring the deviation in each repository that ships an Expo application,
which records the same fact once per consumer and leaves the next one to rediscover it.
supersedes-in-context: ts-types-bun-typescript-00001
key: tsconfig.json#compilerOptions.types
forbids: tsconfig.json#compilerOptions.types bun
severity: required
