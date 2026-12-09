import { execFile, spawn } from 'node:child_process'
import { mkdir, open, readdir, readFile, realpath, stat } from 'node:fs/promises'
import { join, sep } from 'node:path'
import { promisify } from 'node:util'
import { defineExtension } from '@earendil-works/pi-durable'
// Ultimate's own modules, from the clone (`@` is its web/src).
import type { ExtensionHost } from '@/../../server/extensions.ts'
import { defaultRoots, ordered, rowState, STARTING_MS, startEnv, validName } from './model.ts'
import type { Folder, Folders, Row } from './model.ts'

const run = promisify(execFile)

type Ctx = { host: ExtensionHost }

/** When Start ran, by root: a row shows starting until its instance holds its lock (this process only). */
const started = new Map<string, number>()
/** When Stop ran, by root: a row shows stopping until its instance lets go of its lock (this process only). */
const stopping = new Map<string, number>()

/** Tailnet HTTPS ports by project root, from the tailscale extension's registry; none without it. */
async function tailnetPorts(host: ExtensionHost): Promise<Record<string, number>> {
  // No registry (tailscale off) or an unreadable one: links then use loopback ports only.
  const registry = (await readFile(join(host.userHome, '.ultimate/tailscale.json'), 'utf8')
    .then(JSON.parse)
    .catch(() => ({}))) as { ports?: Record<string, { port?: number }> }
  return Object.fromEntries(
    Object.entries(registry.ports ?? {}).flatMap(([root, entry]) =>
      typeof entry?.port === 'number' ? [[root, entry.port]] : [],
    ),
  )
}

export default defineExtension({ name: 'fleet' })

export const pollActions = ['rows']
export const userActions = ['start', 'stop', 'open', 'create']
export const actions = {
  /** No arguments → `Row[]`: every project on this machine, running or not, and folders just started. */
  rows: async (_args: unknown, { host }: Ctx): Promise<Row[]> => {
    const [projects, tailnet] = await Promise.all([host.projects(), tailnetPorts(host)])
    const now = Date.now()
    const rows = projects.flatMap((project): Row[] => {
      const root = project.root
      if (!root) return []
      if (project.running) started.delete(root)
      else stopping.delete(root)
      const url = project.current ? host.system().process.url : project.running?.url
      return [
        {
          name: project.name,
          root,
          current: project.current,
          state: rowState(!!url, started.get(root), now, stopping.get(root)),
          ...(url ? { url } : {}),
          ...(tailnet[root] === undefined ? {} : { tailnetPort: tailnet[root] }),
        },
      ]
    })
    // A folder just opened or created is no project until its Ultimate registers it: it shows as starting till then.
    const fresh = [...started].flatMap(([root, at]): Row[] =>
      projects.some((project) => project.root === root) || now - at >= STARTING_MS
        ? []
        : [{ name: root.split(sep).at(-1)!, root, current: false, state: 'starting' }],
    )
    return ordered([...rows, ...fresh])
  },
  /** No arguments → `Folders`: the roots, and the folders in them that are not projects yet, most recent first. */
  folders: async (_args: unknown, { host }: Ctx): Promise<Folders> => {
    const projects = await host.projects()
    const known = new Set(projects.flatMap((project) => (project.root ? [project.root] : [])))
    const roots = await rootsOf(host, [...known])
    const folders = (
      await Promise.all(
        roots.map(async (root) => {
          // A root that cannot be read lists no folders; the others still do.
          const entries = await readdir(root, { withFileTypes: true }).catch(() => [])
          return Promise.all(
            entries
              .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
              .map((entry) => join(root, entry.name))
              .filter((path) => !known.has(path))
              .map((path) => folder(root, path)),
          )
        }),
      )
    ).flat()
    return { roots, folders: folders.toSorted((a, b) => b.at - a.at) }
  },
  /**
   * `{ root }` of a running project other than this one → `{ stopping }`: SIGTERM to its supervisor, which releases its
   * core and lock (`bin/ultimate.ts` `shutdown()`); runs it interrupts resume on its next start. User-only.
   */
  stop: async (args: unknown, { host }: Ctx) => {
    const root = (args as { root?: unknown } | null)?.root
    const project = (await host.projects()).find((item) => item.root === root)
    if (!project) throw new Error('Expected { root } of a project on this machine')
    if (project.current) throw new Error('Stop this project from another project')
    if (!project.running) throw new Error(`${project.name} is not running`)
    const { pid } = project.running
    // The lock names a live pid; it must still be this project's supervisor, not a process that reused the pid.
    // Started from the tab it names its root; under `pnpm start` it runs in the root instead.
    const { stdout } = await run('ps', ['-o', 'command=', '-p', String(pid)])
    const ours =
      stdout.includes('ultimate.ts') &&
      (stdout.includes(project.root!) || (await cwdOf(pid)) === project.root)
    if (!ours) throw new Error(`pid ${pid} is not ${project.name}'s Ultimate; not stopping it`)
    process.kill(pid, 'SIGTERM')
    stopping.set(project.root!, Date.now())
    started.delete(project.root!)
    return { stopping: project.name }
  },
  /** `{ path }` of a folder under a root that is not a project yet → `{ started }`: starts Ultimate there. User-only. */
  open: async (args: unknown, { host }: Ctx) => {
    const path = (args as { path?: unknown } | null)?.path
    if (typeof path !== 'string') throw new Error('Expected { path }')
    const projects = await host.projects()
    const roots = await rootsOf(
      host,
      projects.flatMap((project) => project.root ?? []),
    )
    // Resolved first, so `..` and symlinks that lead out of every root are refused.
    const real = await realpath(path).catch(() => {
      throw new Error(`${path} does not exist`)
    })
    if (!(await stat(real)).isDirectory()) throw new Error(`${path} is not a folder`)
    if (!roots.some((root) => real.startsWith(root + sep)))
      throw new Error(`${path} is not inside a fleet root`)
    const project = projects.find((item) => item.root === real)
    if (project) throw new Error(`${project.name} is already a project; Start it from its row`)
    return { started: await startRoot(host, real) }
  },
  /**
   * `{ name, root }` → `{ started, root }`: creates the folder `name` in `root` (one of the roots), runs `git init`
   * with an empty first commit there, and starts Ultimate in it. User-only.
   */
  create: async (args: unknown, { host }: Ctx) => {
    const { name, root } = (args ?? {}) as { name?: unknown; root?: unknown }
    if (typeof name !== 'string' || !validName(name))
      throw new Error('A name is letters, digits, . _ and -, starting with a letter or digit')
    const projects = await host.projects()
    const roots = await rootsOf(
      host,
      projects.flatMap((project) => project.root ?? []),
    )
    if (typeof root !== 'string' || !roots.includes(root))
      throw new Error('Expected { root } of a fleet root')
    const path = join(root, name)
    // Not recursive: it fails when the folder exists, so nothing of an existing folder is touched.
    await mkdir(path).catch((error: NodeJS.ErrnoException) => {
      throw new Error(error.code === 'EEXIST' ? `${path} already exists` : error.message)
    })
    await run('git', ['init', '--quiet'], { cwd: path })
    // Without a git identity the commit fails; Ultimate's setup then offers the first commit itself.
    await run('git', ['commit', '--quiet', '--allow-empty', '--message', 'Initial commit'], {
      cwd: path,
    }).catch(() => undefined)
    return { started: await startRoot(host, path), root: path }
  },
  /**
   * `{ root }` of a stopped project → `{ started }`: runs this clone's `bin/ultimate.ts <root> --no-open` on this
   * process's Node, detached, without this instance's ULTIMATE_* variables, logging to `~/.ultimate/logs/<name>.log`.
   * User-only.
   */
  start: async (args: unknown, { host }: Ctx) => {
    const root = (args as { root?: unknown } | null)?.root
    const project = (await host.projects()).find((item) => item.root === root)
    if (!project) throw new Error('Expected { root } of a project on this machine')
    if (project.running) throw new Error(`${project.name} is already running`)
    const at = started.get(project.root!)
    if (at !== undefined && Date.now() - at < STARTING_MS)
      throw new Error(`${project.name} is already starting`)
    // Reserved before any await, so a second click cannot launch it again; released if the launch fails.
    started.set(project.root!, Date.now())
    try {
      await launch(host, project as { name: string; root: string })
    } catch (error) {
      started.delete(project.root!)
      throw error
    }
    return { started: project.name }
  },
}

/** A process's working directory, from `lsof`; undefined when it cannot be read. */
async function cwdOf(pid: number) {
  // No lsof or no access: the caller then refuses to signal the process.
  const { stdout } = await run('lsof', ['-a', '-p', String(pid), '-d', 'cwd', '-Fn']).catch(() => ({
    stdout: '',
  }))
  return stdout
    .split('\n')
    .find((line) => line.startsWith('n'))
    ?.slice(1)
}

/** Starts Ultimate on `root`, not a project yet, as Start does; its row shows starting once it registers. */
async function startRoot(host: ExtensionHost, root: string) {
  const name = root.split(sep).at(-1)!
  const at = started.get(root)
  if (at !== undefined && Date.now() - at < STARTING_MS)
    throw new Error(`${name} is already starting`)
  started.set(root, Date.now())
  try {
    await launch(host, { name, root })
  } catch (error) {
    started.delete(root)
    throw error
  }
  return name
}

/**
 * The roots new projects come from, resolved: `fleet.roots` in `~/.ultimate/settings.json` (`~/` for the home),
 * else the folders holding the projects already on this machine. Missing folders are dropped.
 */
async function rootsOf(host: ExtensionHost, projectRoots: string[]) {
  // A missing or invalid settings file (reported where settings load) counts as unset here.
  const settings = (await readFile(join(host.userHome, '.ultimate/settings.json'), 'utf8')
    .then(JSON.parse)
    .catch(() => ({}))) as { fleet?: { roots?: unknown } } | null
  const configured = settings?.fleet?.roots
  const roots = Array.isArray(configured)
    ? configured
        .filter((root): root is string => typeof root === 'string')
        .map((root) => (root.startsWith('~/') ? join(host.userHome, root.slice(2)) : root))
    : defaultRoots(projectRoots)
  const resolved = await Promise.all(
    // A root that does not exist (yet) offers nothing.
    roots.map((root) => realpath(root).catch(() => undefined)),
  )
  return [...new Set(resolved.filter((root): root is string => root !== undefined))]
}

/** A folder's latest activity: its git HEAD's reflog when it is a repository, else the folder's own change time. */
async function folder(root: string, path: string): Promise<Folder> {
  const name = path.split(sep).at(-1)!
  // Not a repository, or one without a reflog: the folder's own time stands in.
  const head = await stat(join(path, '.git/logs/HEAD')).catch(() => undefined)
  const git =
    head !== undefined || (await stat(join(path, '.git')).catch(() => undefined)) !== undefined
  // A folder that vanished since it was listed sorts last.
  const own = await stat(path).catch(() => undefined)
  return { name, path, root, git, at: (head ?? own)?.mtimeMs ?? 0 }
}

async function launch(host: ExtensionHost, project: { name: string; root: string }) {
  const logs = join(host.userHome, '.ultimate/logs')
  await mkdir(logs, { recursive: true })
  const log = await open(join(logs, `${project.name.toLowerCase()}.log`), 'a')
  try {
    const bin = join(host.ultimateRoot, 'bin/ultimate.ts')
    const child = spawn(process.execPath, [bin, project.root, '--no-open'], {
      cwd: project.root,
      detached: true,
      env: startEnv(process.env),
      stdio: ['ignore', log.fd, log.fd],
    })
    await new Promise<void>((resolve, reject) => {
      child.once('spawn', resolve)
      child.once('error', reject)
    })
    child.unref()
  } finally {
    await log.close()
  }
}
