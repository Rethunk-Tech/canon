---
package: "@mui/material"
used-by: Rethunk-Tech/mortar
---

# @mui/material

### canon ts-mui-material-00001

**Rule.** The theme honours `prefers-reduced-motion: reduce` in two places: its
`transitions` (`create` returns `'none'` and every duration is 0) and a `MuiCssBaseline`
rule that cuts CSS animation and transition durations to near zero, with ripples off.
**Why.** MUI times Collapse, Fade, Grow and the ripple in JavaScript from the theme's
durations, so a CSS media query alone leaves them moving; vestibular disorders make that
motion a harm, not a style (WCAG 2.3.3).
**Instead of.** A stylesheet-only `@media (prefers-reduced-motion)` rule, which stops CSS
transitions and misses every MUI transition component.
severity: recommended

### canon ts-mui-material-00002

**Rule.** Under `(pointer: coarse)` every `MuiButtonBase` (Switch's inner base excepted) and
every `MuiInputBase` is at least 44×44 CSS px; with a fine pointer, at least 24×24.
**Why.** WCAG 2.5.5 asks 44 px of any pointer (AAA) and 2.5.8 asks 24 px (AA); the theme holds AAA where a finger is the pointer and AA where a mouse is. MUI's IconButton (40 px, 28 small) and small Chip (24 px) fall under the touch size, so the floor goes in the theme once.
**Instead of.** `size="medium"` per call site, which the next component added forgets.
severity: recommended
