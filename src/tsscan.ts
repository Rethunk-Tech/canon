/** Token-level structure of one source file: brackets, top-level declarations, imports, exports. */

import { CLOSERS, OPENERS, STATEMENT_START, TERMINATORS, type Token } from './tstokens.ts'

export class Scanner {
  protected readonly close = new Map<number, number>()
  protected readonly imports = new Map<string, { spec: string; name: string }>()
  protected readonly top: Map<string, number>
  protected readonly t: Token[]

  constructor(tokens: Token[]) {
    this.t = tokens
    const stack: number[] = []
    tokens.forEach((tok, i) => {
      if (tok.kind !== 'punct') {
        return
      }
      if (OPENERS[tok.text] !== undefined) {
        stack.push(i)
      } else if (CLOSERS.has(tok.text)) {
        const open = stack.pop()
        if (open !== undefined) {
          this.close.set(open, i)
        }
      }
    })
    this.top = this.declarations(0, tokens.length)
    this.readImports()
  }

  /** `import a, { b as c } from 'x'` bindings; a type-only or namespace import binds nothing. */
  protected readImports(): void {
    for (let i = 0; i < this.t.length; ) {
      if (!(this.is(i, 'import') && this.t[i + 1]?.kind !== 'str' && !this.is(i + 1, 'type'))) {
        i = this.t[i]?.kind === 'punct' && OPENERS[this.t[i]?.text ?? ''] ? this.after(i) : i + 1
        continue
      }
      let from = i + 1
      while (from < this.t.length && !this.is(from, 'from')) {
        from = this.is(from, '{') ? this.after(from) : from + 1
      }
      const spec = this.t[from + 1]
      if (spec?.kind === 'str') {
        this.bindImports(i + 1, from, spec.text)
      }
      i = from + 2
    }
  }

  /** The comma-separated items inside the braces at `open`, each as its token texts. */
  protected namedElements(open: number): string[][] {
    const out: string[][] = []
    let element: string[] = []
    const stop = this.close.get(open) ?? open
    for (let m = open + 1; m <= stop; m += 1) {
      if (m < stop && !this.is(m, ',')) {
        element.push(this.t[m]?.text ?? '')
      } else {
        out.push(element)
        element = []
      }
    }
    return out.filter((e) => e.length > 0)
  }

  protected bindImports(start: number, end: number, spec: string): void {
    for (let k = start; k < end; k += 1) {
      const tok = this.t[k]
      if (this.is(k, '{')) {
        for (const [first, second, third] of this.namedElements(k)) {
          const typeOnly = first === 'type' && second !== undefined && second !== 'as'
          if (first !== undefined && !typeOnly) {
            this.imports.set(second === 'as' ? (third ?? first) : first, { spec, name: first })
          }
        }
        k = this.close.get(k) ?? end
      } else if (k === start && tok?.kind === 'id') {
        this.imports.set(tok.text, { spec, name: 'default' })
      }
    }
  }

  protected is(i: number, text: string): boolean {
    const tok = this.t[i]
    return tok !== undefined && tok.kind !== 'str' && tok.text === text
  }

  protected after(i: number): number {
    return (this.close.get(i) ?? i) + 1
  }

  /** The `const NAME = init` and `function NAME` declarations sitting directly in `[from, to)`. */
  protected declarations(from: number, to: number): Map<string, number> {
    const decls = new Map<string, number>()
    for (let i = from; i < to; ) {
      const tok = this.t[i]
      const name = this.t[i + 1]
      if (tok?.kind === 'id' && ['const', 'let', 'var'].includes(tok.text) && name?.kind === 'id') {
        let j = i + 2
        while (j < to && !this.is(j, '=') && !this.is(j, ';')) {
          j = this.after(j)
        }
        if (this.is(j, '=')) {
          decls.set(name.text, j + 1)
        }
        i = j + 1
      } else if (tok?.kind === 'id' && tok.text === 'function' && name?.kind === 'id') {
        decls.set(name.text, i)
        i += 2
      } else {
        i = tok?.kind === 'punct' && OPENERS[tok.text] !== undefined ? this.after(i) : i + 1
      }
    }
    return decls
  }

  /** Index of the first token after the expression starting at `i`. */
  protected skipExpr(i: number): number {
    let j = i
    while (j < this.t.length) {
      const tok = this.t[j]
      if (tok?.kind === 'punct' && TERMINATORS.has(tok.text)) {
        break
      }
      j = tok?.kind === 'punct' && OPENERS[tok.text] !== undefined ? this.after(j) : j + 1
    }
    return j
  }

  /** Past a trailing `as T` or `satisfies T`, which changes the type and not the value. */
  protected skipAssertion(i: number): number {
    if (!(this.is(i, 'as') || this.is(i, 'satisfies'))) {
      return i
    }
    let j = i + 1
    while (j < this.t.length) {
      const tok = this.t[j]
      if (
        (tok?.kind === 'punct' && TERMINATORS.has(tok.text)) ||
        (tok?.kind === 'id' && STATEMENT_START.has(tok.text))
      ) {
        break
      }
      j = tok?.kind === 'punct' && OPENERS[tok.text] !== undefined ? this.after(j) : j + 1
    }
    return j
  }

  protected ends(i: number): boolean {
    const tok = this.t[i]
    return tok === undefined || (tok.kind === 'punct' && TERMINATORS.has(tok.text))
  }

  protected isFunctionAt(i: number): boolean {
    return this.is(i, 'function') || this.arrowBody(i) !== null
  }

  /** Parameter names by position; a destructured parameter leaves an empty slot. */
  protected paramNames(fn: number): string[] {
    let open = fn
    while (open < this.t.length && !this.is(open, '(')) {
      if (this.arrowBody(fn) !== null && this.t[open]?.kind === 'id' && this.is(open + 1, '=>')) {
        return [this.t[open]?.text ?? '']
      }
      open += 1
    }
    return this.segments(open).map(([start]) => {
      const tok = this.t[start]
      return tok?.kind === 'id' ? tok.text : ''
    })
  }

  /** The `[start, end)` token ranges of the comma-separated items inside the bracket at `open`. */
  protected segments(open: number): [number, number][] {
    const out: [number, number][] = []
    const end = this.close.get(open) ?? open
    let start = open + 1
    for (let i = open + 1; i <= end; ) {
      if (i === end || this.is(i, ',')) {
        if (i > start) {
          out.push([start, i])
        }
        start = i + 1
        i += 1
      } else {
        i = this.t[i]?.kind === 'punct' && OPENERS[this.t[i]?.text ?? ''] ? this.after(i) : i + 1
      }
    }
    return out
  }

  /** The index after `=>` when an arrow function starts at `i`. */
  protected arrowBody(i: number): number | null {
    let j = i
    if (this.is(j, 'async')) {
      j += 1
    }
    if (this.t[j]?.kind === 'id') {
      j += 1
    } else if (this.is(j, '(')) {
      j = this.after(j)
    } else {
      return null
    }
    while (j < this.t.length && !this.is(j, '=>')) {
      if (this.is(j, ';') || this.is(j, '{') || this.is(j, '(')) {
        return null
      }
      j += 1
    }
    return this.is(j, '=>') ? j + 1 : null
  }

  protected bodyAfterParams(open: number): number {
    let j = this.after(open)
    while (j < this.t.length && !this.is(j, '{')) {
      j += 1
    }
    return j
  }

  /** The token index of the declaration the module exports as `name`. */
  protected exportedIndex(name: string): number | null {
    for (let i = 0; i < this.t.length; ) {
      if (this.is(i, 'export')) {
        const found = this.exportAt(i, name)
        if (found !== null) {
          return found
        }
      }
      i = this.t[i]?.kind === 'punct' && OPENERS[this.t[i]?.text ?? ''] ? this.after(i) : i + 1
    }
    return null
  }

  protected exportAt(at: number, name: string): number | null {
    let j = at + 1
    if (this.is(j, 'default')) {
      return name === 'default' ? j + 1 : null
    }
    if (this.is(j, 'async')) {
      j += 1
    }
    const declared = this.t[j + 1]
    if (['const', 'let', 'var', 'function'].includes(this.t[j]?.text ?? '')) {
      return declared?.text === name ? (this.top.get(name) ?? null) : null
    }
    if (!this.is(j, '{') || this.is(this.after(j), 'from')) {
      return null
    }
    for (const [local, as, exported] of this.namedElements(j)) {
      if ((as === 'as' ? exported : local) === name) {
        return this.top.get(local ?? '') ?? null
      }
    }
    return null
  }
}
