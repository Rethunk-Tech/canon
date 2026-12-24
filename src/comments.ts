/** Comment finder for the checks that must not mistake a string or regex literal for a comment. */

export type Lang = 'js' | 'go' | 'py'
export type Comment = { start: number; text: string }
type Source = { src: string; lang: Lang; out: Comment[] }

/** Characters after which a `/` opens a regex literal rather than dividing. */
const BEFORE_REGEX = /(?:^|[(,=:[!&|?{;+\-*%~^]|=>|\b(?:return|typeof|case|yield|await))\s*$/u
const LOOKBACK = 12

/** Index past the closing `quote`, or `from + 1` when the line ends first (an apostrophe in JSX text). */
function endOfQuoted(src: string, from: number): number {
  const quote = src.charAt(from)
  for (let j = from + 1; j < src.length && src.charAt(j) !== '\n'; j++) {
    if (src.charAt(j) === '\\') {
      j += 1
    } else if (src.charAt(j) === quote) {
      return j + 1
    }
  }
  return from + 1
}

function endOfRegex(src: string, from: number): number {
  let inClass = false
  for (let j = from + 1; j < src.length && src.charAt(j) !== '\n'; j++) {
    const c = src.charAt(j)
    if (c === '\\') {
      j += 1
    } else if (c === '[') {
      inClass = true
    } else if (c === ']') {
      inClass = false
    } else if (c === '/' && !inClass) {
      return j + 1
    }
  }
  return from + 1
}

function past(src: string, mark: string, from: number): number {
  const at = src.indexOf(mark, from)
  return at < 0 ? src.length : at + mark.length
}

/** Index past a string opening at `i`, or -1 when none does. */
function endOfLiteral(at: Source, i: number): number {
  const { src, lang } = at
  const c = src.charAt(i)
  if (lang === 'py') {
    const triple = src.slice(i, i + 3)
    if (triple === '"""' || triple === "'''") {
      return past(src, triple, i + 3)
    }
  }
  if (c === '"' || c === "'") {
    return endOfQuoted(src, i)
  }
  if (c !== '`' || lang === 'py') {
    return -1
  }
  if (lang === 'go') {
    return past(src, '`', i + 1)
  }
  let j = i + 1
  while (j < src.length && src.charAt(j) !== '`') {
    if (src.charAt(j) === '\\') {
      j += 2
    } else if (src.startsWith('${', j)) {
      j = scan(at, j + 2, true)
    } else {
      j += 1
    }
  }
  return j + 1
}

/** Collects comments from `from`; with `interpolation`, returns past the brace closing it. */
function scan(at: Source, from: number, interpolation: boolean): number {
  const { src, lang, out } = at
  let depth = 0
  let i = from
  while (i < src.length) {
    const two = src.slice(i, i + 2)
    const c = src.charAt(i)
    if (lang === 'py' ? c === '#' : two === '//') {
      const eol = src.indexOf('\n', i)
      const end = eol < 0 ? src.length : eol
      out.push({ start: i, text: src.slice(i, end) })
      i = end
      continue
    }
    if (lang !== 'py' && two === '/*') {
      const end = past(src, '*/', i + 2)
      out.push({ start: i, text: src.slice(i, end) })
      i = end
      continue
    }
    const literal = endOfLiteral(at, i)
    if (literal >= 0) {
      i = literal
      continue
    }
    if (lang === 'js' && c === '/' && BEFORE_REGEX.test(src.slice(Math.max(0, i - LOOKBACK), i))) {
      i = endOfRegex(src, i)
      continue
    }
    if (c === '{') {
      depth += 1
    } else if (c === '}') {
      if (interpolation && depth === 0) {
        return i + 1
      }
      depth -= 1
    }
    i += 1
  }
  return i
}

export function commentsOf(src: string, lang: Lang): Comment[] {
  const out: Comment[] = []
  scan({ src, lang, out }, 0, false)
  return out
}

/** `src` with every comment blanked, line numbers kept. */
export function withoutComments(src: string, lang: Lang): string {
  let out = ''
  let at = 0
  for (const { start, text } of commentsOf(src, lang).sort((a, b) => a.start - b.start)) {
    out += src.slice(at, start) + text.replace(/[^\n]/gu, ' ')
    at = start + text.length
  }
  return out + src.slice(at)
}
