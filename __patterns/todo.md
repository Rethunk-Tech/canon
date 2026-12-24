---
used-by: Rethunk-Tech/canon
---

# TODO.md

A repository's root `TODO.md` holds work that is decided but not built,
and under `## Later` the ideas not decided yet. `AGENTS.md` and
`docs/` describe what exists; this file is the only place that describes what does not.

### canon patterns-todo-00001

**Rule.** A repository holds a root `TODO.md` only while it has an open entry or a Later
item. The commit that removes the last one deletes the file, and the commit that adds the
first creates it, with no other content than the title, the one-paragraph preamble and that
entry or item.
**Why.** An empty file, a "nothing is outstanding" line or a template kept in a comment as
a mould reads as open work to every scan for it, and each kept copy of the template drifts
from the others. The template lives once, in patterns-todo-00002.
**Instead of.** Keeping the file with a commented-out template so patterns-todo-00002 has a
shape to copy.
check: todo-has-work
severity: required

### canon patterns-todo-00002

**Rule.** Every `##` section is an entry, written to be picked up cold, in the shape below,
with its `### Read`, `### Traps` and `### Acceptance` sections. The one exception is a single
`## Later` section, placed last, of ideas that are not decided yet: one `- ` bullet each, with
no heading or sub-list of its own.

````markdown
## A sentence naming the problem, not the solution

What is wrong today, and what it costs, measured where a measurement exists,
because a number is what tells the reader whether to care. Say what is already
true before saying what should change.

Then the decided shape: what will be built, which library or mechanism, and
what was rejected. A section that leaves the design open gets re-litigated
when it is picked up, which is most of the cost of picking it up.

If the change reverses a stated design, say so here and name the file that
states it: a reversal arriving quietly is worse than the reversal.

```
An example of the thing, if it has a syntax or an output worth showing.
```

### Read

Where to start, in the order a reader should open things, with `file:line`
anchors for every function the change touches and one clause on why each
matters. This is what lets the work be picked up cold: without anchors the
first hour is spent rediscovering the problem.

Name the files that record a decision the change invalidates: a comment
claiming something that stops being true is a defect the moment it lands.

### Traps

- **The thing that breaks silently.** Why it breaks, and what it looks like
  when it does. Prefer traps that have actually bitten: the ones written from
  experience are the ones that fire.
- **The invariant that must survive.** Not "be careful", but the specific
  property, and what would quietly violate it.
- **The measurement that constrains the design.** A number that rules an
  approach out is worth more than a preference that argues against it.

### Acceptance

- One line per observable behaviour, written so it can be checked rather than
  believed: a command and its outcome, not "works correctly".
- Include the negative cases: what must NOT happen, what must stay unchanged,
  and what must still be refused.
- Finish with the gates: the repository's gate stays clean, and any claim this
  change makes false is corrected in the same commit.
````

**Why.** An entry is picked up cold, often by someone not in the conversation that decided
it; without checkable acceptance lines "done" is a judgement.
**Instead of.** A one-line bullet that names the work and leaves the design, the anchors
and the finish line to whoever picks it up.
check: todo-entry-shape
severity: required
