/** The launcher's shapes and the pure rules behind it: row state, order, names, a started project's environment. */

/** A project's state on this machine: its supervisor holds its lock (running), or not, or Start or Stop just ran. */
export type RowState = 'running' | 'stopped' | 'starting' | 'stopping'

export type Row = {
  name: string
  root: string
  current: boolean
  state: RowState
  /** Loopback URL of a running instance, from its lock. */
  url?: string
  /** Its HTTPS port on the tailnet (`~/.ultimate/tailscale.json`), for a page loaded from the tailnet. */
  tailnetPort?: number
}

/** A folder under a root that is not a project yet; `at` is its latest activity (git, else the folder's own). */
export type Folder = {
  name: string
  path: string
  root: string
  at: number
  git: boolean
}

/** The roots new projects come from, and the folders in them that are not projects yet, most recent first. */
export type Folders = { roots: string[]; folders: Folder[] }

/** How long a started project shows as starting before it counts as stopped again; a stopped one as stopping. */
export const STARTING_MS = 2 * 60_000
export const STOPPING_MS = 30_000

/** A row's state from whether its lock is held, and when Start (`startedAt`) or Stop (`stoppingAt`) last ran. */
export function rowState(
  running: boolean,
  startedAt: number | undefined,
  now: number,
  stoppingAt?: number,
): RowState {
  if (running)
    return stoppingAt !== undefined && now - stoppingAt < STOPPING_MS ? 'stopping' : 'running'
  return startedAt !== undefined && now - startedAt < STARTING_MS ? 'starting' : 'stopped'
}

/** Rows in a steady order: the current project first, then by name. */
export const ordered = (rows: readonly Row[]) =>
  rows.toSorted((a, b) => Number(b.current) - Number(a.current) || a.name.localeCompare(b.name))

/** The hash a project opened from another project's Fleet arrives with: show the conversation, not Fleet. */
export const ARRIVAL = '#fleet-open'

/**
 * Whether `name` may be a new project's folder: one plain path segment of letters, digits, `.`, `_` and `-`, not
 * starting with a dot or dash, so it can never name a parent, a hidden folder or an option.
 */
export const validName = (name: string) => /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(name)

/** Without the `fleet.roots` setting: the folders that hold the projects already on this machine. */
export const defaultRoots = (projectRoots: readonly string[]) => [
  ...new Set(
    projectRoots
      .map((root) => root.replace(/\/+$/, '').replace(/\/[^/]+$/, ''))
      .filter((parent) => parent !== ''),
  ),
]

/** The environment a started project gets: this instance's ULTIMATE_* variables would make it share this home or port. */
export const startEnv = (env: Readonly<Record<string, string | undefined>>) =>
  Object.fromEntries(Object.entries(env).filter(([key]) => !key.startsWith('ULTIMATE_')))
