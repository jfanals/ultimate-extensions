/** @jsxImportSource @solidjs/web */
import { ChevronRight, Folder, Layers, LoaderCircle, Plus, X } from '@lucide/solid'
import { createEffect, createMemo, createSignal, For, Match, onSettled, Show, Switch } from 'solid-js'
import { Button } from '@/components/ui/button.solid.tsx'
import { Form } from '@/components/ui/form.solid.tsx'
import { Input } from '@/components/ui/input.solid.tsx'
import {
  ROOT,
  actionRef,
  api,
  cn,
  defineWebExtension,
  errorMessage,
  formatAgo,
  Header,
  keepLast,
  shortenPath,
  showSurface,
  StatusLine,
  useAction,
  useNow,
  useSystem,
} from '@/sdk/solid'
import { target } from '@/../../extensions/projects/links.web.ts'
import { ListAction } from '@/../../extensions/projects/refs.ts'
import { ProjectSwatch } from '@/../../extensions/sidebar/ui.solid.tsx'
import { ARRIVAL, validName } from './model.ts'
import type { Folders, Row } from './model.ts'

/** No arguments → every project on this machine, running or not (server.ts). */
const RowsAction = actionRef<null, Row[]>('fleet', 'rows')
/** `{ root }` of a stopped project → `{ started }`. */
const StartAction = actionRef<{ root: string }, { started: string }>('fleet', 'start')
/** `{ root }` of a running project other than this one → `{ stopping }`. */
const StopAction = actionRef<{ root: string }, { stopping: string }>('fleet', 'stop')
/** No arguments → the roots and the folders in them that are not projects yet. */
const FoldersAction = actionRef<null, Folders>('fleet', 'folders')
/** `{ path }` of a folder that is not a project yet → `{ started }`. */
const OpenAction = actionRef<{ path: string }, { started: string }>('fleet', 'open')
/** `{ name, root }` → a new folder with git, started: `{ started, root }`. */
const CreateAction = actionRef<{ name: string; root: string }, { started: string; root: string }>(
  'fleet',
  'create',
)

const button =
  'h-7 rounded-md px-2.5 text-[length:inherit] font-normal whitespace-nowrap text-foreground hover:bg-accent disabled:opacity-40'
const quiet = cn(button, 'text-muted-foreground hover:text-foreground')

/** How often the list asks again; faster while a project starts or stops. */
const POLL_MS = 30_000
const CHANGING_POLL_MS = 3000

/** Where a running project opens from this page (upstream's rail link), arriving at its conversation. */
const link = (row: Row) => {
  const url = row.url ? target({ ...row, url: row.url }, location) : undefined
  return url && url + ARRIVAL
}

/**
 * Arriving from another project's Fleet: show the conversation, not Fleet, where the user last left this project to
 * go there.
 */
function Arrival() {
  onSettled(() => {
    if (location.hash !== ARRIVAL) return
    showSurface('agent')
    history.replaceState(history.state, '', location.pathname + location.search)
  })
  return null
}

function stateText(row: Row) {
  if (row.current) return 'this window'
  switch (row.state) {
    case 'running':
      return 'running'
    case 'stopped':
      return 'stopped'
    case 'starting':
      return 'starting…'
    case 'stopping':
      return 'stopping…'
  }
}

/** Row commands, run by the surface: each reports its failure in the list's error line. */
type Commands = {
  start: (row: Row) => void
  stop: (row: Row) => void
  /** Conversations running a turn in the row's instance, from upstream's projects list. */
  busy: (row: Row) => Promise<number | undefined>
  /** Open the row once its instance answers: its new @ultimate, where a new project's setup waits. */
  openWhenReady: (row: Row) => void
}

function ProjectRow(props: {
  row: Row
  family: string[]
  commands: Commands
  pending: boolean
  awaited: boolean
}) {
  const system = useSystem()
  const path = () => shortenPath(props.row.root, { home: system()?.machine.home })
  const [busy, setBusy] = createSignal(0)
  const canStop = () => props.row.state === 'running' && !props.row.current
  const stopped = () => props.row.state === 'stopped'
  const stop = () =>
    props.commands.busy(props.row).then((count) => {
      if (count) setBusy(count)
      else props.commands.stop(props.row)
    })
  /** What a tap on the row does: open it, or start it and open it once it answers. */
  const tap = () => {
    switch (props.row.state) {
      case 'running':
        return link(props.row) ? 'open' : undefined
      case 'stopped':
        return 'start'
      case 'starting':
        return 'await'
      case 'stopping':
        return undefined
    }
  }
  const primary = () => {
    const action = tap()
    if (action === 'open') location.href = link(props.row)!
    if (action === 'start') props.commands.start(props.row)
    if (action === 'start' || action === 'await') props.commands.openWhenReady(props.row)
  }
  const label = () => {
    const name = props.row.name
    if (props.row.current) return `${name}, this window`
    if (tap() === 'open') return `Open ${name}`
    return stopped() ? `Start and open ${name}` : `Open ${name} when ready`
  }
  const status = () => (
    <span class="inline-flex items-center gap-1.5 font-mono text-[11.5px] whitespace-nowrap text-muted-foreground">
      <Show when={props.row.state === 'starting' || props.row.state === 'stopping'}>
        <LoaderCircle class="size-2.5 animate-spin" />
      </Show>
      {stateText(props.row)}
      {props.awaited && ' · opens when ready'}
    </span>
  )
  return (
    <li data-project={props.row.name} data-state={props.row.state}>
      <div class="flex items-stretch">
        <Button
          aria-label={label()}
          class={cn(
            'grid h-auto min-h-12 min-w-0 flex-1 grid-cols-[auto_1fr_auto] items-center justify-normal gap-x-3 gap-y-0 rounded-none px-3 py-2 text-left text-[length:inherit] font-normal whitespace-normal outline-none hover:bg-accent/50 focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset disabled:opacity-100! disabled:hover:bg-transparent md:min-h-11 md:grid-cols-[auto_13rem_1fr_9rem_auto]',
            props.row.current && 'bg-accent/40',
          )}
          data-project-open
          disabled={!tap() || (stopped() && props.pending)}
          onClick={primary}
          size={null}
          variant={null}
        >
          <ProjectSwatch
            class={cn('h-4 w-1.5 rounded-full', stopped() && 'opacity-40')}
            family={props.family}
            folder={props.row.name}
          />
          <span class="min-w-0">
            <span class="block truncate text-[13px] font-medium text-foreground">
              {props.row.name}
            </span>
            <span class="mt-0.5 flex min-w-0 gap-1.5 md:hidden">
              {status()}
              <span class="min-w-0 truncate font-mono text-[11px] leading-[17px] text-muted-foreground/70">
                · {path()}
              </span>
            </span>
          </span>
          <span class="min-w-0 truncate font-mono text-[11px] text-muted-foreground/70 max-md:hidden">
            {path()}
          </span>
          <span class="max-md:hidden">{status()}</span>
          <ChevronRight class={cn('size-3.5 text-muted-foreground/60', !tap() && 'invisible')} />
        </Button>
        <span class="flex w-20 shrink-0 items-center justify-end border-l border-border/50 px-2 font-mono text-[12px]">
          <Show when={canStop()}>
            <Button
              aria-label={`Stop ${props.row.name}`}
              class={quiet}
              disabled={props.pending}
              onClick={stop}
              size={null}
              variant={null}
            >
              Stop
            </Button>
          </Show>
          <Show when={stopped()}>
            <Button
              aria-label={`Start ${props.row.name}`}
              class={cn(button, 'border border-border/70')}
              disabled={props.pending}
              onClick={() => props.commands.start(props.row)}
              size={null}
              title="Start it and stay here"
              variant={null}
            >
              Start
            </Button>
          </Show>
        </span>
      </div>
      <Show when={busy() > 0}>
        <div class="mx-3 mb-2 flex flex-wrap items-center gap-2 rounded-md border border-amber-500/25 bg-amber-500/10 px-2.5 py-1.5 font-mono text-[11.5px] text-amber-700 md:ml-8 dark:text-amber-300">
          <span>{busy()} busy · their runs stop now and resume on the next Start</span>
          <span class="ml-auto flex gap-1">
            <Button
              aria-label={`Cancel stopping ${props.row.name}`}
              class={quiet}
              onClick={() => setBusy(0)}
              size={null}
              variant={null}
            >
              Cancel
            </Button>
            <Button
              aria-label={`Stop ${props.row.name} and its busy runs`}
              class={cn(button, 'border border-border/70 text-red-600 dark:text-red-400')}
              onClick={() => {
                setBusy(0)
                props.commands.stop(props.row)
              }}
              size={null}
              variant={null}
            >
              Stop {props.row.name}
            </Button>
          </span>
        </div>
      </Show>
    </li>
  )
}

/** Every Ultimate project on this machine, to start, stop or add one; the projects rail and ⌘K switch between them. */
function Fleet() {
  const rows = useAction(RowsAction, null, {
    conversation: ROOT,
    onError: keepLast,
    every: (data) =>
      data?.some((row) => row.state === 'starting' || row.state === 'stopping')
        ? CHANGING_POLL_MS
        : POLL_MS,
  })
  const [failure, setFailure] = createSignal<string>()
  const [pending, setPending] = createSignal<string>()
  const [adding, setAdding] = createSignal(false)
  /** The root to open as soon as its instance answers (Start and open, or after Add project). */
  const [awaited, setAwaited] = createSignal<string>()
  const fail = (row: Pick<Row, 'name'>, error: unknown) =>
    setFailure(`${row.name}: ${errorMessage(error)}`)
  const run = (row: Row, call: Promise<unknown>) => {
    setFailure(undefined)
    setPending(row.root)
    return call
      .then(() => rows.refetch())
      .catch((error: unknown) => fail(row, error))
      .finally(() => setPending(undefined))
  }
  const commands: Commands = {
    start: (row) => void run(row, api.action(StartAction, { root: row.root })),
    stop: (row) => void run(row, api.action(StopAction, { root: row.root })),
    busy: (row) =>
      api.action(ListAction, { local: true }).then(
        (projects) => projects.find((project) => project.url === row.url)?.busy ?? 0,
        (error: unknown) => {
          fail(row, error)
          return undefined
        },
      ),
    openWhenReady: (row) => setAwaited(row.root),
  }
  // Opens the awaited project once it runs, and on the tailnet once it has its tailnet port too.
  createEffect(
    () => {
      const root = awaited()
      return root === undefined ? undefined : rows.data()?.find((item) => item.root === root)
    },
    (row) => {
      const url = row?.state === 'running' ? link(row) : undefined
      if (!url) return
      setAwaited(undefined)
      location.href = url
    },
  )
  const family = createMemo(() => rows.data()?.map((row) => row.name) ?? [])
  const running = () => rows.data()?.filter((row) => row.state === 'running').length ?? 0
  return (
    <>
      <Header>
        <span class="flex items-center gap-2 text-[13px] font-medium">
          <Layers class="size-4 text-muted-foreground" />
          Fleet
        </span>
      </Header>
      <main class="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
        <Show when={adding()}>
          <section class="mx-auto max-w-4xl px-3 pt-3 md:px-5">
            <AddProject
              onClose={() => setAdding(false)}
              onStarted={(root) => {
                setAdding(false)
                setAwaited(root)
                void rows.refetch()
              }}
            />
          </section>
        </Show>
        <section class="mx-auto max-w-4xl px-3 py-3 md:px-5">
          <div class="rounded-lg border border-border/70 bg-card/40">
            <div class="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border/70 px-3 py-2 font-mono text-[11px] text-muted-foreground">
              <span class="section-label">Projects</span>
              <span class="ml-auto flex items-center gap-3">
                <Show when={rows.data()}>
                  <span>
                    {running()} of {rows.data()!.length} running
                  </span>
                </Show>
                <Show when={!adding()}>
                  <Button
                    class="flex h-6 items-center gap-1 rounded-md border border-border/70 px-2 text-[length:inherit] font-normal text-foreground hover:bg-accent"
                    data-fleet-add
                    onClick={() => setAdding(true)}
                    size={null}
                    variant={null}
                  >
                    <Plus class="size-3" />
                    Add project
                  </Button>
                </Show>
              </span>
            </div>
            <Show
              when={rows.data()}
              fallback={
                <p class="py-6 text-center font-mono text-[11.5px] text-muted-foreground/70">
                  {rows.error() ? `list failed: ${errorMessage(rows.error())}` : 'loading…'}
                </p>
              }
            >
              {(data) => (
                <ul class="divide-y divide-border/50">
                  <For each={data()} keyed={(row) => row.root}>
                    {(row) => (
                      <ProjectRow
                        awaited={awaited() === row().root}
                        commands={commands}
                        family={family()}
                        pending={pending() === row().root}
                        row={row()}
                      />
                    )}
                  </For>
                </ul>
              )}
            </Show>
            <Show when={failure()}>
              <p class="border-t border-border/70 px-3 py-2 font-mono text-[11.5px] text-red-600 dark:text-red-400">
                {failure()}
              </p>
            </Show>
          </div>
        </section>
      </main>
      <StatusLine />
    </>
  )
}

/**
 * Add project: open a folder under the roots that is not a project yet (most recent first, filtered as you type), or
 * create a new one there; either starts Ultimate in it and opens it once it answers.
 */
function AddProject(props: { onClose: () => void; onStarted: (root: string) => void }) {
  const system = useSystem()
  const now = useNow(60_000)
  const [mode, setMode] = createSignal<'open' | 'new'>('open')
  const [folders, setFolders] = createSignal<Folders>()
  const [filter, setFilter] = createSignal('')
  const [name, setName] = createSignal('')
  const [root, setRoot] = createSignal<string>()
  const [busy, setBusy] = createSignal<string>()
  const [failure, setFailure] = createSignal<string>()
  let input: HTMLInputElement | undefined
  onSettled(() => {
    api.action(FoldersAction, null).then(
      (value) => {
        setFolders(value)
        setRoot((current) => current ?? value.roots[0])
      },
      (error: unknown) => setFailure(errorMessage(error)),
    )
  })
  createEffect(mode, () => input?.focus())
  const short = (path: string) => shortenPath(path, { home: system()?.machine.home })
  const call = (key: string, action: Promise<{ started: string; root?: string }>, path: string) => {
    setBusy(key)
    setFailure(undefined)
    action.then(
      (result) => props.onStarted(result.root ?? path),
      (error: unknown) => {
        setFailure(errorMessage(error))
        setBusy(undefined)
      },
    )
  }
  const open = (path: string) => call(path, api.action(OpenAction, { path }), path)
  const matches = createMemo(() => {
    const query = filter().trim().toLowerCase()
    return (folders()?.folders ?? []).filter((item) => item.name.toLowerCase().includes(query))
  })
  const shown = createMemo(() => matches().slice(0, 8))
  const target = () => {
    const parent = root()
    return parent && name() ? `${parent}/${name()}` : undefined
  }
  const nameError = () => {
    if (name() && !validName(name()))
      return 'letters, digits, . _ and -, starting with a letter or digit'
    const path = target()
    if (path && folders()?.folders.some((item) => item.path === path))
      return `${short(path)} already exists: open it instead`
    return undefined
  }
  const tab = (value: 'open' | 'new', label: string) => (
    <Button
      class={cn(
        'h-auto rounded-none px-2.5 py-1 text-[length:inherit] font-normal',
        mode() === value ? 'bg-accent text-foreground' : 'hover:text-foreground',
      )}
      onClick={() => setMode(value)}
      size={null}
      variant={null}
    >
      {label}
    </Button>
  )
  const field =
    'h-8 border-border/70 bg-background/50 px-2.5 text-foreground placeholder:text-muted-foreground/70 focus-visible:border-violet-400/60 focus-visible:ring-0'
  return (
    <div class="rounded-lg border border-border/70 bg-card/40" data-fleet-add-panel>
      <div class="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border/70 px-3 py-2 font-mono text-[11px] text-muted-foreground">
        <span class="section-label">Add project</span>
        <span class="ml-auto flex items-center gap-2">
          <span class="inline-flex overflow-hidden rounded-md border border-border/70 text-[11.5px]">
            {tab('open', 'Open folder')}
            {tab('new', 'New project')}
          </span>
          <Button
            aria-label="Close Add project"
            class="h-auto rounded-md p-1 font-normal hover:bg-accent hover:text-foreground"
            onClick={() => props.onClose()}
            size={null}
            variant={null}
          >
            <X class="size-3.5" />
          </Button>
        </span>
      </div>
      <Show
        when={folders()}
        fallback={
          <p class="py-4 text-center font-mono text-[11.5px] text-muted-foreground/70">
            {failure() ?? 'loading…'}
          </p>
        }
      >
        {(list) => (
          <Switch>
            <Match when={list().roots.length === 0}>
              <p class="px-3 py-3 font-mono text-[11.5px] text-muted-foreground">
                No fleet root: add <code>"fleet": {'{ "roots": ["~/code"] }'}</code> to
                ~/.ultimate/settings.json.
              </p>
            </Match>
            <Match when={mode() === 'open'}>
              <div class="px-3 pt-2.5 pb-1.5">
                <Input
                  aria-label="Filter folders"
                  class={field}
                  onKeyDown={(event: KeyboardEvent) => {
                    const first = shown()[0]
                    if (event.key === 'Enter' && first && !busy()) open(first.path)
                  }}
                  onValueChange={setFilter}
                  placeholder={`Filter folders in ${list().roots.map(short).join(', ')}…`}
                  ref={(element: HTMLInputElement) => {
                    input = element
                  }}
                  value={filter()}
                />
              </div>
              <div class="px-3 pb-1 font-mono text-[11px] text-muted-foreground">
                Not a project yet · most recent first
              </div>
              <ul class="divide-y divide-border/50 border-t border-border/50">
                <For each={shown()} keyed={(item) => item.path}>
                  {(item) => (
                    <li class="grid grid-cols-[auto_1fr_auto] items-center gap-x-3 px-3 py-1.5 md:grid-cols-[auto_1fr_auto_auto]">
                      <Folder class="size-3.5 text-muted-foreground/70" />
                      <span class="flex min-w-0 items-baseline gap-2">
                        <span class="truncate text-[13px]">{item().name}</span>
                        <span class="truncate font-mono text-[11px] text-muted-foreground/70 max-md:hidden">
                          {short(item().path)}
                        </span>
                        <Show when={!item().git}>
                          <span class="shrink-0 font-mono text-[11px] text-muted-foreground/70">
                            no git
                          </span>
                        </Show>
                      </span>
                      <span class="font-mono text-[11px] text-muted-foreground/70 max-md:hidden">
                        {formatAgo(item().at, now(), { ago: true })}
                      </span>
                      <Button
                        aria-label={`Start Ultimate in ${item().name}`}
                        class={cn(button, 'font-mono text-[12px]')}
                        disabled={busy() !== undefined}
                        onClick={() => open(item().path)}
                        size={null}
                        variant={null}
                      >
                        {busy() === item().path ? 'starting…' : 'Start'}
                      </Button>
                    </li>
                  )}
                </For>
              </ul>
              <div class="border-t border-border/50 px-3 py-1.5 font-mono text-[11px] text-muted-foreground">
                {matches().length > shown().length
                  ? `${matches().length - shown().length} more · type to filter`
                  : matches().length === 0
                    ? 'no folder matches'
                    : `${matches().length} shown`}
                {' · roots: '}
                {list().roots.map(short).join(', ')}
              </div>
            </Match>
            <Match when={mode() === 'new'}>
              <Form class="grid gap-2 px-3 py-2.5">
                <label class="flex items-center gap-2">
                  <span class="w-12 shrink-0 font-mono text-[11px] text-muted-foreground">
                    Name
                  </span>
                  <Input
                    autocapitalize="off"
                    autocorrect="off"
                    class={field}
                    onValueChange={(value: string) => setName(value.trim())}
                    placeholder="my-app"
                    ref={(element: HTMLInputElement) => {
                      input = element
                    }}
                    value={name()}
                  />
                </label>
                <div class="flex flex-wrap items-center gap-2">
                  <span class="w-12 shrink-0 font-mono text-[11px] text-muted-foreground">In</span>
                  <For each={list().roots}>
                    {(item) => (
                      <Button
                        aria-label={`Create in ${short(item)}`}
                        class={cn(
                          'h-auto rounded-full border px-2 py-0.5 font-mono text-[11px] font-normal',
                          item === root()
                            ? 'border-violet-400/70 text-foreground'
                            : 'border-border/70 text-muted-foreground hover:text-foreground',
                        )}
                        onClick={() => setRoot(item)}
                        size={null}
                        variant={null}
                      >
                        {short(item)}
                      </Button>
                    )}
                  </For>
                </div>
                <p
                  class={cn(
                    'min-h-4 pl-14 font-mono text-[11px]',
                    nameError() ? 'text-red-600 dark:text-red-400' : 'text-muted-foreground',
                  )}
                >
                  {nameError() ??
                    (target()
                      ? `creates ${short(target()!)} with git, then Ultimate's setup starts there`
                      : '')}
                </p>
                <div class="flex justify-end gap-1 font-mono text-[12px]">
                  <Button
                    aria-label="Cancel Add project"
                    class={quiet}
                    onClick={() => props.onClose()}
                    size={null}
                    variant={null}
                  >
                    Cancel
                  </Button>
                  <Button
                    class={cn(button, 'bg-violet-500/25 hover:bg-violet-500/35')}
                    disabled={!name() || !!nameError() || busy() !== undefined}
                    onClick={() => {
                      const parent = root()
                      if (!parent || !name() || nameError() || busy()) return
                      call(
                        'new',
                        api.action(CreateAction, { name: name(), root: parent }),
                        `${parent}/${name()}`,
                      )
                    }}
                    size={null}
                    type="submit"
                    variant={null}
                  >
                    {busy() === 'new' ? 'starting…' : 'Create and start'}
                  </Button>
                </div>
              </Form>
            </Match>
          </Switch>
        )}
      </Show>
      <Show when={failure() && folders()}>
        <p class="border-t border-border/70 px-3 py-2 font-mono text-[11.5px] text-red-600 dark:text-red-400">
          {failure()}
        </p>
      </Show>
    </div>
  )
}

export default defineWebExtension({
  slots: { overlay: [Arrival] },
  surfaces: [
    {
      id: 'fleet',
      title: 'Fleet',
      icon: Layers,
      description: 'Start, stop or add an Ultimate project on this machine',
      order: 40,
      component: Fleet,
    },
  ],
  commands: [
    {
      id: 'fleet.open',
      title: 'Open Fleet',
      run: (context) => context.showSurface('fleet'),
    },
  ],
})
