---
used-by: Rethunk-Tech/canon
---

# ui

### canon ts-patterns-ui-00001

**Rule.** Spacing defaults to zero. A `gap`, padding or margin is added on an explicit
request, or after content is shown to collide without it (a screenshot or a measured box).
**Why.** Spacing added for breathing room compounds through nested components and is
never removed, because nobody can say what depends on it.
**Instead of.** Adding spacing on an assumption, or shrinking a gap that was never asked
for instead of removing it.
severity: recommended

### canon ts-patterns-ui-00002

**Rule.** No coloured gradients in a UI, an email or placeholder art: solid colours, solid
translucent panels and real images. A fade to transparent (`mask-image:
linear-gradient(to bottom, #000, transparent)`) is allowed.
**Why.** A colour gradient is the stock decoration of generated interfaces and dates a
design; a solid surface keeps contrast predictable.
**Instead of.** A `bg-gradient-*` or `linear-gradient()` between two colours as a
background, border or accent.
severity: recommended

### canon ts-patterns-ui-00003

**Rule.** A layout that differs by viewport renders every variant and lets a CSS
breakpoint choose. A `matchMedia` hook is used only when behaviour, not appearance,
differs.
**Why.** A hook has to guess the viewport during server rendering and correct it after
hydration, which ships as a flash of the wrong layout.
**Instead of.** Measuring the viewport in JavaScript to pick a layout.
severity: recommended

### canon ts-patterns-ui-00004

**Rule.** Text size follows the user's own settings (browser font size and zoom): no fixed
size or minimum is forced. Text keeps high contrast, and the layout reflows under zoom and
larger font settings instead of clipping.
**Why.** Readers with low vision set the size they need; a forced size overrides that
choice, while clipping or low contrast defeats it.
**Instead of.** Pinned px sizes that ignore the user's settings, fixed-width containers that
clip at 200% zoom, or low-contrast grey text.
severity: recommended

### canon ts-patterns-ui-00005

**Rule.** A pane's summaries, filters and actions sit at its bottom, as in a terminal.
Columns and groups still top-align (`align-items: start`). A legend's meaning goes in its icon's tooltip.
**Why.** The reader's eye starts where a terminal's output ends. Bottom-aligned columns of
uneven length read as a staircase, so only the controls move.
**Instead of.** Toolbars and summary rows at the top of a pane, or bottom-aligning content
columns.
severity: recommended

### canon ts-patterns-ui-00006

**Rule.** Logos, wordmarks, pages and UI text use Atkinson Hyperlegible Next unless a
brand names another typeface; never Inter.
**Why.** Atkinson Hyperlegible is drawn to keep similar letterforms distinct for low-vision
readers. Inter is the default of generated interfaces and reads as one.
**Instead of.** Inter or the framework's default sans-serif.
severity: recommended

### canon ts-patterns-ui-00007

**Rule.** A vendor or tool label carries that vendor's mark from Simple Icons, inlined as
SVG. A generic icon is used only where no vendor exists.
**Why.** A vendor's own mark is recognised faster than its name, and Simple Icons is CC0,
so the marks need no attribution or licence review.
**Instead of.** A generic icon or a text-only label for a named vendor.
severity: recommended
