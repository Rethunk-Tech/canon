/** A well-formedness error in an XML config, with the line it was found on. */
export class XmlError extends Error {
  constructor(message: string, src: string, at: number) {
    super(`${message} (line ${src.slice(0, at).split('\n').length})`)
  }
}

const NAME = '[A-Za-z_:][\\w.:-]*'
const OPEN_TAG = new RegExp(
  `^<(${NAME})((?:\\s+${NAME}\\s*=\\s*(?:"[^"<]*"|'[^'<]*'))*)\\s*(/?)>`,
  'u',
)
const ATTRIBUTE = new RegExp(`(${NAME})\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'gu')
const CLOSE_TAG = new RegExp(`^</(${NAME})\\s*>`, 'u')
const BARE_AMPERSAND = /&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[\da-fA-F]+);)/u

type Node = { name: string; attrs: Record<string, string>; kids: Node[]; text: string }

/** Where the comment, processing instruction or CDATA section starting at `at` ends; null when none starts there. */
function skipMarkup(src: string, at: number): number | null {
  if (src.startsWith('<!--', at)) {
    const end = src.indexOf('-->', at + 4)
    if (end === -1) {
      throw new XmlError('comment is not closed', src, at)
    }
    // XML forbids a double hyphen inside a comment: MSBuild refuses the file (MSB4024).
    if (src.slice(at + 4, end).includes('--') || src[end - 1] === '-') {
      throw new XmlError('comment contains "--"', src, at)
    }
    return end + 3
  }
  if (src.startsWith('<?', at)) {
    const end = src.indexOf('?>', at)
    if (end === -1) {
      throw new XmlError('processing instruction is not closed', src, at)
    }
    return end + 2
  }
  if (src.startsWith('<![CDATA[', at)) {
    const end = src.indexOf(']]>', at)
    if (end === -1) {
      throw new XmlError('CDATA section is not closed', src, at)
    }
    return end + 3
  }
  return null
}

/** Applies the tag at `at` to the open-element stack, and returns where it ends. */
function applyTag(src: string, at: number, stack: Node[]): number {
  const top = stack.at(-1) as Node
  const rest = src.slice(at)
  const close = CLOSE_TAG.exec(rest)
  if (close !== null) {
    if (top.name !== close[1]) {
      throw new XmlError(`</${close[1]}> closes <${top.name || 'nothing'}>`, src, at)
    }
    stack.pop()
    return at + close[0].length
  }
  const open = OPEN_TAG.exec(rest)
  if (open === null) {
    throw new XmlError('malformed tag', src, at)
  }
  const attrs: Record<string, string> = {}
  for (const m of (open[2] ?? '').matchAll(ATTRIBUTE)) {
    attrs[`@${m[1]}`] = m[2] ?? m[3] ?? ''
  }
  const node: Node = { name: open[1] as string, attrs, kids: [], text: '' }
  top.kids.push(node)
  if (open[3] !== '/') {
    stack.push(node)
  }
  return at + open[0].length
}

function tree(src: string): Node {
  const root: Node = { name: '', attrs: {}, kids: [], text: '' }
  const stack: Node[] = [root]
  let at = src.charCodeAt(0) === 0xfe_ff ? 1 : 0
  while (at < src.length) {
    if (src[at] === '<') {
      at = skipMarkup(src, at) ?? applyTag(src, at, stack)
    } else {
      const next = src.indexOf('<', at)
      const end = next === -1 ? src.length : next
      const text = src.slice(at, end)
      if (BARE_AMPERSAND.test(text)) {
        throw new XmlError('"&" is not part of an entity', src, at)
      }
      ;(stack.at(-1) as Node).text += text
      at = end
    }
  }
  const unclosed = stack.at(-1) as Node
  if (unclosed !== root) {
    throw new XmlError(`<${unclosed.name}> is not closed`, src, src.length)
  }
  if (root.kids.length !== 1) {
    throw new XmlError('a document has exactly one root element', src, src.length)
  }
  return root
}

function valueFrom(node: Node): unknown {
  if (node.kids.length === 0 && Object.keys(node.attrs).length === 0) {
    return node.text.trim()
  }
  const out: Record<string, unknown> = { ...node.attrs }
  for (const kid of node.kids) {
    const value = valueFrom(kid)
    const prev = out[kid.name]
    if (prev === undefined) {
      out[kid.name] = value
    } else {
      out[kid.name] = Array.isArray(prev) ? [...prev, value] : [prev, value]
    }
  }
  return out
}

/**
 * Parse an MSBuild-style XML file, strictly: a file MSBuild or any XML reader would refuse
 * throws `XmlError`. An element with only text is its trimmed text; one with attributes
 * (`@name`) or child elements is an object, repeats becoming a list.
 */
export function parseXml(src: string): unknown {
  const [root] = tree(src).kids as [Node]
  return { [root.name]: valueFrom(root) }
}
