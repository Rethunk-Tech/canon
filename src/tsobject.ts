/**
 * A static reader for the object a JavaScript or TypeScript config exports. A config is a
 * program that imports plugins and reads the environment, so it is never executed: the
 * default export is located in the source and its object literal is read as data.
 *
 * Readable shapes: `export default {...}`, an identifier bound by a top-level `const`, a
 * wrapper call whose first argument is one of these (`withX(config)`), and a function or
 * arrow that returns one. A property whose value is not a literal (a call, a
 * conditional, a function, an unresolved import) is left out, so it reads as unset. Any
 * other export shape throws `UnreadableConfig` rather than reading as empty.
 *
 * An import of the repository's own code (a relative path or a workspace package) is
 * followed so a spread or call of an imported factory contributes its returned literal,
 * with the call's arguments bound to the factory's parameters. Reading never executes
 * anything, stops at `MAX_DEPTH` files and gives up on a cycle.
 */

import { readSource, resolveModule } from './tsmodules.ts'
import { Scanner } from './tsscan.ts'
import { OPENERS, STATEMENT_START, type Token, tokenize, UnreadableConfig } from './tstokens.ts'

const MAX_DEPTH = 4
const UNREADABLE_DEFAULT =
  'the default export is not an object literal, a const holding one, a wrapper call around one, or a function returning one'

const DYNAMIC = Symbol('dynamic')
type Value = unknown

/** Where a config file sits and how far its imports have been followed. */
type Origin = {
  file: string | undefined
  depth: number
  /** `file#index` of every declaration being evaluated, to stop a cycle. */
  active: Set<string>
}

type Target = {
  reader: Reader
  index: number
  key: string
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

class Reader extends Scanner {
  private readonly resolving = new Set<number>()
  /** Parameters of the function being evaluated, bound to the call's argument values. */
  private readonly bindings = new Map<string, Value>()
  private readonly origin: Origin

  constructor(tokens: Token[], origin: Origin) {
    super(tokens)
    this.origin = origin
  }

  private value(i: number, scope: Map<string, number>): [Value, number] {
    const [v, next] = this.primary(i, scope)
    const end = this.skipAssertion(next)
    if (this.ends(end) || this.statementBoundary(end)) {
      return [v, end]
    }
    return [DYNAMIC, this.skipExpr(end)]
  }

  private statementBoundary(i: number): boolean {
    const tok = this.t[i]
    return tok?.kind === 'id' && STATEMENT_START.has(tok.text)
  }

  private primary(i: number, scope: Map<string, number>): [Value, number] {
    const tok = this.t[i]
    if (tok === undefined) {
      return [DYNAMIC, i]
    }
    if (tok.kind === 'str') {
      return [tok.text, i + 1]
    }
    if (tok.kind === 'num') {
      const n = Number(tok.text)
      return [Number.isNaN(n) ? DYNAMIC : n, i + 1]
    }
    if (tok.kind === 'punct' && tok.text === '-' && this.t[i + 1]?.kind === 'num') {
      const n = -Number(this.t[i + 1]?.text)
      return [Number.isNaN(n) ? DYNAMIC : n, i + 2]
    }
    if (tok.kind === 'punct' && tok.text === '{') {
      return [this.object(i, scope), this.after(i)]
    }
    if (tok.kind === 'punct' && tok.text === '[') {
      return [this.array(i, scope), this.after(i)]
    }
    if (tok.kind === 'id') {
      const literal: Record<string, Value> = { true: true, false: false, null: null }
      if (tok.text in literal) {
        return [literal[tok.text], i + 1]
      }
      if (tok.text === 'undefined') {
        return [undefined, i + 1]
      }
      return this.reference(tok.text, i, scope)
    }
    return [DYNAMIC, i]
  }

  /** An identifier, or a call of one, used as a value. */
  private reference(name: string, i: number, scope: Map<string, number>): [Value, number] {
    if (this.is(i + 1, '(')) {
      const target = this.callable(name, scope)
      if (target !== null) {
        try {
          return [this.callResult(target, i + 1, scope), this.after(i + 1)]
        } catch (error) {
          if (!(error instanceof UnreadableConfig)) {
            throw error
          }
        }
      }
      return [DYNAMIC, i]
    }
    if (!this.ends(i + 1)) {
      return [DYNAMIC, i]
    }
    if (this.bindings.has(name)) {
      return [this.bindings.get(name), i + 1]
    }
    const init = scope.get(name)
    if (init !== undefined && !this.resolving.has(init)) {
      this.resolving.add(init)
      const [v] = this.value(init, scope)
      this.resolving.delete(init)
      return [v, i + 1]
    }
    const target = init === undefined ? this.imported(name) : null
    if (target !== null && !this.origin.active.has(target.key)) {
      this.origin.active.add(target.key)
      try {
        return [target.reader.value(target.index, target.reader.top)[0], i + 1]
      } finally {
        this.origin.active.delete(target.key)
      }
    }
    return [DYNAMIC, i]
  }

  private child(tokens: Token[], file: string | undefined): Reader {
    return new Reader(tokens, { ...this.origin, file, depth: this.origin.depth + 1 })
  }

  /** The declaration an imported name refers to, read from the file it comes from. */
  private imported(name: string): Target | null {
    const imp = this.imports.get(name)
    const { file } = this.origin
    if (imp === undefined || file === undefined || this.origin.depth >= MAX_DEPTH) {
      return null
    }
    const path = resolveModule(imp.spec, file)
    const src = path === null ? null : readSource(path)
    if (path === null || src === null) {
      return null
    }
    const reader = this.child(tokenize(src), path)
    const index = reader.exportedIndex(imp.name)
    return index === null ? null : { reader, index, key: `${path}#${index}` }
  }

  /** What a call to `name` runs, when that is a function this file or an import declares. */
  private callable(name: string, scope: Map<string, number>): Target | null {
    if (this.origin.depth >= MAX_DEPTH) {
      return null
    }
    const local = scope.get(name)
    const target =
      local === undefined
        ? this.imported(name)
        : {
            reader: this.child(this.t, this.origin.file),
            index: local,
            key: `${this.origin.file}#${local}`,
          }
    return target?.reader.isFunctionAt(target.index) ? target : null
  }

  /** Run a function by reading its returned literal with the call's arguments bound. */
  private callResult(
    target: Target,
    open: number,
    scope: Map<string, number>,
  ): Record<string, unknown> {
    const args = this.segments(open).map(([start]) => this.value(start, scope)[0])
    const bindings = new Map<string, Value>()
    target.reader.paramNames(target.index).forEach((param, k) => {
      const arg = args[k]
      if (param !== '' && k < args.length && arg !== DYNAMIC) {
        bindings.set(param, arg)
      }
    })
    target.reader.bindings.clear()
    for (const [param, v] of bindings) {
      target.reader.bindings.set(param, v)
    }
    if (this.origin.active.has(target.key)) {
      throw new UnreadableConfig('a function that calls itself')
    }
    this.origin.active.add(target.key)
    try {
      return target.reader.config(target.index, target.reader.top, UNREADABLE_DEFAULT)
    } finally {
      this.origin.active.delete(target.key)
    }
  }

  private array(open: number, scope: Map<string, number>): Value {
    const out: Value[] = []
    const end = this.close.get(open) ?? open
    for (let i = open + 1; i < end; ) {
      if (this.is(i, ',')) {
        i += 1
        continue
      }
      const [v, next] = this.value(i, scope)
      out.push(v)
      i = Math.max(next, i + 1)
    }
    return out.includes(DYNAMIC) ? DYNAMIC : out
  }

  private object(open: number, scope: Map<string, number>): Record<string, unknown> {
    const out: Record<string, unknown> = {}
    const end = this.close.get(open) ?? open
    let i = open + 1
    while (i < end) {
      const tok = this.t[i]
      if (tok === undefined || this.is(i, ',')) {
        i += 1
      } else if (this.is(i, '...')) {
        const [spread, next] = this.value(i + 1, scope)
        if (isObject(spread)) {
          Object.assign(out, spread)
        }
        i = Math.max(next, i + 1)
      } else if (this.is(i, '[')) {
        i = this.skipExpr(this.after(i))
      } else if (this.t[i + 1] === undefined || this.is(i + 1, ',') || i + 1 === end) {
        const [v] = this.primary(i, scope)
        if (tok.kind === 'id') {
          this.assign(out, tok.text, v)
        }
        i += 1
      } else if (this.is(i + 1, ':')) {
        const [v, next] = this.value(i + 2, scope)
        this.assign(out, tok.text, v)
        i = Math.max(next, i + 2)
      } else {
        i = this.skipMethod(i)
      }
    }
    return out
  }

  /** A later key replaces an earlier one, so an unreadable value must not leave the old one standing. */
  private assign(out: Record<string, unknown>, key: string, v: Value): void {
    if (v === DYNAMIC) {
      delete out[key]
    } else {
      out[key] = v
    }
  }

  /** Past `async name(...) { ... }`, `get name() { ... }` and the like. */
  private skipMethod(from: number): number {
    let i = from
    while (i < this.t.length && !this.is(i, '(')) {
      i += 1
    }
    i = this.after(i)
    while (i < this.t.length && !this.is(i, '{')) {
      i += 1
    }
    return this.after(i)
  }

  /** The config object behind the expression starting at `i`. */
  private config(i: number, scope: Map<string, number>, why: string): Record<string, unknown> {
    const tok = this.t[i]
    if (tok === undefined) {
      throw new UnreadableConfig(why)
    }
    if (this.is(i, '{')) {
      return this.object(i, scope)
    }
    if (this.is(i, 'async')) {
      return this.config(i + 1, scope, why)
    }
    if (this.is(i, 'function')) {
      let j = i + 1
      while (j < this.t.length && !this.is(j, '{') && !this.is(j, '(')) {
        j += 1
      }
      return this.fromBody(this.bodyAfterParams(j), scope, why)
    }
    const arrow = this.arrowBody(i)
    if (arrow !== null) {
      return this.is(arrow, '{') ? this.fromBody(arrow, scope, why) : this.config(arrow, scope, why)
    }
    if (this.is(i, '(')) {
      return this.config(i + 1, scope, why)
    }
    if (tok.kind === 'id') {
      return this.identifierConfig(tok.text, i, scope, why)
    }
    throw new UnreadableConfig(why)
  }

  /** The config an identifier at `i` names: a wrapper or factory call, an import, or a const. */
  private identifierConfig(
    name: string,
    i: number,
    scope: Map<string, number>,
    why: string,
  ): Record<string, unknown> {
    let j = i + 1
    while (this.is(j, '.') && this.t[j + 1]?.kind === 'id') {
      j += 2
    }
    if (this.is(j, '(')) {
      const target = j === i + 1 ? this.callable(name, scope) : null
      return target === null ? this.config(j + 1, scope, why) : this.callResult(target, j, scope)
    }
    const init = scope.get(name)
    const imported = init === undefined ? this.imported(name) : null
    if (imported !== null && !this.origin.active.has(imported.key)) {
      this.origin.active.add(imported.key)
      try {
        return imported.reader.config(imported.index, imported.reader.top, why)
      } finally {
        this.origin.active.delete(imported.key)
      }
    }
    if (init === undefined || this.resolving.has(init)) {
      throw new UnreadableConfig(`${name} is not a const in this file (imported or built)`)
    }
    this.resolving.add(init)
    try {
      return this.config(init, scope, why)
    } finally {
      this.resolving.delete(init)
    }
  }

  private fromBody(open: number, scope: Map<string, number>, why: string): Record<string, unknown> {
    const end = this.close.get(open) ?? open
    const local = new Map([...scope, ...this.declarations(open + 1, end)])
    let ret = -1
    for (let i = open + 1; i < end; ) {
      if (this.is(i, 'return')) {
        ret = i + 1
      }
      i = this.t[i]?.kind === 'punct' && OPENERS[this.t[i]?.text ?? ''] ? this.after(i) : i + 1
    }
    if (ret < 0) {
      throw new UnreadableConfig(why)
    }
    return this.config(ret, local, why)
  }

  defaultExport(): Record<string, unknown> {
    const why = UNREADABLE_DEFAULT
    const scope = this.top
    for (let i = 0; i < this.t.length; ) {
      if (this.is(i, 'export') && this.is(i + 1, 'default')) {
        return this.config(i + 2, scope, why)
      }
      i = this.t[i]?.kind === 'punct' && OPENERS[this.t[i]?.text ?? ''] ? this.after(i) : i + 1
    }
    throw new UnreadableConfig('no `export default`')
  }
}

/** The static content of the object a config file exports by default. */
export function readExportedObject(src: string, file?: string): Record<string, unknown> {
  return new Reader(tokenize(src), { file, depth: 0, active: new Set() }).defaultExport()
}
