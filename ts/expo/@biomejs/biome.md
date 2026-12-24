---
package: "@biomejs/biome"
artifact: biome.jsonc
floor: "2.6.12"
used-by: Rethunk-Tech/canon
---

# @biomejs/biome, under Expo

Binds any program whose manifests name `expo`.

### canon ts-expo-biomejs-biome-00001

**Rule.** `noReactNativeRawText` is an error.
**Why.** React Native throws at runtime on a string rendered outside `<Text>`, so every
finding is a crash on the screen that renders it.
**Instead of.** The base artifact's off, which is right only where JSX renders to the DOM.
key: biome.jsonc#linter.rules.correctness.noReactNativeRawText
severity: required

### canon ts-expo-biomejs-biome-00002

**Rule.** `noReactNativeLiteralColors` is an error.
**Why.** A literal colour in a React Native style bypasses the theme, so dark mode and contrast
settings never reach it.
**Instead of.** The base artifact's off, which is right only where styles are CSS.
key: biome.jsonc#linter.rules.style.noReactNativeLiteralColors
severity: recommended
