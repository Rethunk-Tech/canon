---
package: "@biomejs/biome"
artifact: biome.jsonc
floor: "2.6.11"
used-by: Rethunk-Tech/canon
---

# @biomejs/biome, in an i18n program

### canon ts-context-i18n-biomejs-biome-00001

**Rule.** A program that depends on `@lingui/*` or `i18next` routes every user-facing
string through the library (a Lingui `<Trans>` child becomes a `t` expression), and
`noJsxLiterals` is an error.
**Why.** A literal in JSX is text no translation catalogue can reach, and a program that
already has a catalogue should have one place its strings live.
**Instead of.** Leaving the rule off in a program that ships translations.
key: biome.jsonc#linter.rules.style.noJsxLiterals
severity: recommended
