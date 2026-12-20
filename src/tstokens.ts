/** Lexer for the static config reader; `tsobject.ts` reads the tokens. */

export class UnreadableConfig extends Error {}

export type Kind = 'str' | 'num' | 'id' | 'punct' | 'dyn'
export type Token = {
  kind: Kind
  text: string
}

export const OPENERS: Record<string, string> = { '(': ')', '[': ']', '{': '}' }
export const CLOSERS = new Set([')', ']', '}'])
export const TERMINATORS = new Set([',', ';', ')', ']', '}'])
export const STATEMENT_START = new Set([
  'const',
  'let',
  'var',
  'export',
  'function',
  'import',
  'class',
  'type',
  'interface',
])
const REGEX_AFTER_WORD = new Set(['return', 'typeof', 'case', 'in', 'of', 'void', 'delete'])
const OPERATORS = ['...', '===', '!==', '=>', '==', '!=', '<=', '>=', '&&', '||', '??', '?.']
const ESCAPES: Record<string, string> = { n: '\n', t: '\t', r: '\r', '0': '\0' }
const WHITESPACE = /\s/u
const DIGIT = /\d/u
const IDENT = /[\p{ID_Continue}$]/u
const NUMBER_TAIL = /[0-9a-zA-Z_.]/u
const HEX_RADIX = 16

function endOfString(src: string, from: number): number {
  const quote = src.charAt(from)
  let j = from + 1
  while (j < src.length && src.charAt(j) !== quote) {
    j += src.charAt(j) === '\\' ? 2 : 1
  }
  return j + 1
}

function cook(raw: string): string {
  return raw.replace(
    /\\(?:u\{([\da-fA-F]+)\}|u([\da-fA-F]{4})|x([\da-fA-F]{2})|([\s\S]))/gu,
    (_m: string, ...groups: (string | undefined)[]) => {
      const [braced, u4, x2, other = ''] = groups
      const hex = braced ?? u4 ?? x2
      return hex === undefined
        ? (ESCAPES[other] ?? other)
        : String.fromCodePoint(Number.parseInt(hex, HEX_RADIX))
    },
  )
}

/** Index just past the `${ ... }` interpolation whose body starts at `from`. */
function endOfInterpolation(src: string, from: number): number {
  let j = from
  for (let depth = 1; depth > 0 && j < src.length; ) {
    const c = src.charAt(j)
    if (c === '`') {
      j = endOfTemplate(src, j)[0]
    } else if (c === '"' || c === "'") {
      j = endOfString(src, j)
    } else {
      if (c === '{') {
        depth += 1
      } else if (c === '}') {
        depth -= 1
      }
      j += 1
    }
  }
  return j
}

/** End of the template literal opening at `from`, and whether it interpolates. */
function endOfTemplate(src: string, from: number): [number, boolean] {
  let j = from + 1
  let interpolates = false
  while (j < src.length && src.charAt(j) !== '`') {
    if (src.charAt(j) === '\\') {
      j += 2
    } else if (src.startsWith('${', j)) {
      interpolates = true
      j = endOfInterpolation(src, j + 2)
    } else {
      j += 1
    }
  }
  return [j + 1, interpolates]
}

function endOfRegex(src: string, from: number): number {
  let j = from + 1
  let inClass = false
  while (j < src.length && (inClass || src.charAt(j) !== '/')) {
    const c = src.charAt(j)
    if (c === '\\') {
      j += 1
    } else if (c === '[') {
      inClass = true
    } else if (c === ']') {
      inClass = false
    }
    j += 1
  }
  j += 1
  while (IDENT.test(src.charAt(j))) {
    j += 1
  }
  return j
}

function regexAllowed(prev: Token | undefined): boolean {
  if (prev === undefined) {
    return true
  }
  if (prev.kind === 'id') {
    return REGEX_AFTER_WORD.has(prev.text)
  }
  return prev.kind === 'punct' && !CLOSERS.has(prev.text)
}

/** Index of the next token's first character, past whitespace and comments. */
function skipTrivia(src: string, from: number): number {
  let i = from
  while (i < src.length) {
    const two = src.slice(i, i + 2)
    if (WHITESPACE.test(src.charAt(i))) {
      i += 1
    } else if (two === '//') {
      const eol = src.indexOf('\n', i)
      i = eol < 0 ? src.length : eol
    } else if (two === '/*') {
      const end = src.indexOf('*/', i + 2)
      i = end < 0 ? src.length : end + 2
    } else {
      break
    }
  }
  return i
}

/** The token starting at `i` and the index just past it. */
function lexAt(src: string, i: number, prev: Token | undefined): [Token, number] {
  const c = src.charAt(i)
  if (c === '"' || c === "'") {
    const end = endOfString(src, i)
    return [{ kind: 'str', text: cook(src.slice(i + 1, end - 1)) }, end]
  }
  if (c === '`') {
    const [end, interpolates] = endOfTemplate(src, i)
    const token: Token = interpolates
      ? { kind: 'dyn', text: '`' }
      : { kind: 'str', text: cook(src.slice(i + 1, end - 1)) }
    return [token, end]
  }
  if (c === '/' && regexAllowed(prev)) {
    const end = endOfRegex(src, i)
    return [{ kind: 'dyn', text: src.slice(i, end) }, end]
  }
  if (DIGIT.test(c)) {
    let end = i + 1
    while (NUMBER_TAIL.test(src.charAt(end))) {
      end += 1
    }
    return [{ kind: 'num', text: src.slice(i, end).replaceAll('_', '') }, end]
  }
  if (IDENT.test(c)) {
    let end = i + 1
    while (IDENT.test(src.charAt(end))) {
      end += 1
    }
    return [{ kind: 'id', text: src.slice(i, end) }, end]
  }
  const op = OPERATORS.find((o) => src.startsWith(o, i)) ?? c
  return [{ kind: 'punct', text: op }, i + op.length]
}

export function tokenize(src: string): Token[] {
  const out: Token[] = []
  for (let i = skipTrivia(src, 0); i < src.length; i = skipTrivia(src, i)) {
    const [token, end] = lexAt(src, i, out.at(-1))
    out.push(token)
    i = end
  }
  return out
}
