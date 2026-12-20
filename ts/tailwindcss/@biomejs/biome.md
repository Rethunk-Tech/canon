---
package: "tailwindcss"
artifact: biome.jsonc
floor: "2.6.11"
used-by: Rethunk-Tech/canon
---

# tailwindcss

### canon ts-tailwindcss-biomejs-biome-00001

**Rule.** The CSS parser accepts Tailwind's at-rules.
**Why.** Without it Biome does not merely warn, it fails to parse: `@tailwind` and
`@apply` are not standard CSS, so every stylesheet using them reports a syntax error and
the gate goes red.
**Instead of.** Excluding stylesheets from the linter, which gives up checking the CSS
that is actually hand-written.
key: biome.jsonc#css.parser.tailwindDirectives
severity: required

### canon ts-tailwindcss-biomejs-biome-00002

**Rule.** A stylesheet's own rules sit in a cascade layer, and only the overrides that
must beat everything, such as print and reduced motion, stay unlayered.
**Why.** Tailwind v4 puts all of its output in cascade layers, and CSS outside any layer
beats every layered rule regardless of specificity. With the file's own rules layered,
the overrides win without `!important`, so `noImportantStyles` stays on and has nothing
to report.
**Instead of.** `!important` on each override, which the linter flags forever, or turning
the rule off, which also stops it catching the `!important` that papers over a
specificity fight.
severity: recommended
