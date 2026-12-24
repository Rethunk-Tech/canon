import { commentsOf, type Lang } from './comments.ts'
import { ownFiles, read } from './tracked.ts'

const MENTION = /biome-ignore|nolint|noqa|type:\s*ignore/iu

const LANGS: [RegExp, Lang][] = [
  [/\.(?:[cm]?[jt]sx?|jsonc?|css)$/u, 'js'],
  [/\.go$/u, 'go'],
  [/\.pyi?$/u, 'py'],
]

const GENERATED = /@generated|\bDO NOT EDIT\b/u
const HEADER = 600

/** Each directive's opening in a comment, and the form that names its rule and gives a reason. */
const DIRECTIVES: Record<Lang, [open: RegExp, reasoned: RegExp][]> = {
  js: [
    [
      /^\/[/*]+[\s*]*biome-ignore(?=-(?:all|start|end)\b|[\s:]|$)/u,
      /biome-ignore(?:-(?:all|start|end))?\s+(?:format|[\w-]+(?:\/[\w-]+)+)(?:\([^)]*\))?:\s*(?!\*\/)\S/u,
    ],
  ],
  go: [[/^\/\/\s*nolint(?=[:\s]|$)/u, /nolint:\s*[\w,-]+\s*\/\/\s*\S/u]],
  py: [
    [/(?:^|\s)#\s*noqa\b/iu, /noqa:\s*[A-Z]+\d+(?:[,\s]+[A-Z]+\d+)*\W+[A-Za-z]*[a-z]/u],
    [/(?:^|\s)#\s*type:\s*ignore\b/u, /type:\s*ignore\[[\w,\s-]+\]\s*#\s*\S/u],
  ],
}

function bareIn(dir: string, file: string): string[] {
  const lang = LANGS.find(([ext]) => ext.test(file))?.[1]
  if (lang === undefined) {
    return []
  }
  const src = read(dir, file)
  if (!MENTION.test(src) || GENERATED.test(src.slice(0, HEADER))) {
    return []
  }
  return commentsOf(src, lang)
    .filter(({ text }) =>
      DIRECTIVES[lang].some(([open, reasoned]) => open.test(text) && !reasoned.test(text)),
    )
    .map(({ start }) => `${file}:${src.slice(0, start).split('\n').length}`)
}

/** Fails for each inline suppression that names no rule or gives no reason on its line. */
function suppressionReasoned(dir: string): string | null {
  const bare = ownFiles(dir).flatMap((file) => bareIn(dir, file))
  return bare.length === 0
    ? null
    : `${bare.join(', ')}: name the rule and give the reason on the same line (\`biome-ignore lint/group/rule: reason\`, \`# noqa: E501 reason\`, \`# type: ignore[code]  # reason\`, \`//nolint:linter // reason\`)`
}

export const SUPPRESSION_CHECKS: Record<string, (dir: string) => string | null> = {
  'suppression-reasoned': suppressionReasoned,
}
