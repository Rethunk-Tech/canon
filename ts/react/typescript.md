---
used-by: Rethunk-Tech/mortar
---

# typescript, with react

### canon ts-react-typescript-00001

**Rule.** JSX compiles through the automatic runtime.
**Why.** The classic transform emits `React.createElement`, so every file holding JSX
needs `React` in scope whether or not it uses the name — and the rule that catches the
unused import and the rule that requires it are then in direct conflict. The automatic
runtime imports what it needs itself.
**Instead of.** `preserve`, which is right only when a later tool does the transform; here
nothing downstream of `tsc` is doing it.
key: tsconfig.json#compilerOptions.jsx
severity: required
