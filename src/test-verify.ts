import { cmdVerify } from './cli.ts'

/** Runs `canon verify` in this process with stdout captured and XDG_CONFIG_HOME pinned for the call. */
export function verifyInProcess(args: string[], xdgConfigHome: string): string {
  const lines: string[] = []
  // biome-ignore lint/suspicious/noConsole: cmdVerify prints through console.log; this is the capture.
  const log = console.log
  const xdg = Bun.env.XDG_CONFIG_HOME
  console.log = (...parts: unknown[]) => {
    lines.push(parts.join(' '))
  }
  Bun.env.XDG_CONFIG_HOME = xdgConfigHome
  try {
    cmdVerify(args)
  } finally {
    console.log = log
    if (xdg === undefined) {
      Reflect.deleteProperty(Bun.env, 'XDG_CONFIG_HOME')
    } else {
      Bun.env.XDG_CONFIG_HOME = xdg
    }
  }
  return `${lines.join('\n')}\n`
}
