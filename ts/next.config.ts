import type { NextConfig } from 'next'

// Next 16.4 or later. `webpack` and `--webpack` are absent on purpose: ts-next-00002.
const config: NextConfig = {
  // ts-next-00001: the tool default, stated so verify can compare it.
  cacheComponents: false,
  // ts-next-00004
  agentRules: false,
  // ts-next-00005
  poweredByHeader: false,
  // ts-next-00006
  reactCompiler: true,
  // ts-next-00008
  typedRoutes: true,
  // ts-next-00003: the directory holding the lockfile; an app in a workspace names the workspace root.
  turbopack: { root: import.meta.dirname },
  experimental: {
    // ts-next-00007
    turbopackRustReactCompiler: true,
    // ts-next-00009
    useTypeScriptCli: true,
    // ts-next-00010
    turbopackFileSystemCacheForBuild: true,
    // ts-next-00011
    turbopackFileSystemCacheForDev: true,
    // ts-next-00012
    typedEnv: true,
    // ts-next-00024
    agentUpgrade: false,
  },
}

export default config
