# Fleet

Start, stop or add an Ultimate project on this machine, from any of them. Ultimate's built-in **projects** rail (the
swatches at the window's left edge) and ⌘K **Go to project…** switch between the running projects and show what
waits on you; they list only running ones. Fleet is the launcher beside them: every project, stopped ones included.

## Requirements

Ultimate's built-in **projects** extension: Fleet links rows the way its rail does (`links.web.ts`), asks its `list`
how busy a project is before Stop, and colours rows with the sidebar's `ProjectSwatch`. Optional: Ultimate's built-in
tailscale extension, for links that open over the tailnet.

## Using it

- **Fleet** (a surface, `mod+1…9` or ⌘K **Open Fleet**) lists every project on this machine with its swatch, folder
  and state: `running`, `stopped`, `starting…` after Start, `stopping…` after Stop. The project this window shows
  comes first, marked **this window**.
- **A click on a row** opens a running project in this window, at its conversation; on a stopped one it starts the
  project and opens it once it answers (the state adds `opens when ready`). Over the tailnet (HTTPS) links use each
  project's tailnet port, else its loopback port.
- **Start** (on a stopped row) starts it and stays here. It runs the current Ultimate clone's
  `bin/ultimate.ts <root> --no-open` on the same Node, detached, without this instance's `ULTIMATE_*` variables,
  logging to `~/.ultimate/logs/<name>.log`.
- **Stop** (on another running project) shuts it down cleanly: its supervisor gets SIGTERM, releases its core and lock,
  and runs it interrupts resume on its next Start. A project with busy conversations asks first, with the count. The
  project this window is on has no Stop: stop it from another project's tab.
- **Add project** opens a panel with two tabs:
  - **Open folder** lists the folders in the fleet roots that are not projects yet, most recent first (git
    activity, else the folder's own), with a filter; **Start** starts Ultimate there.
  - **New project** takes a name and one of the roots, creates the folder, runs `git init` with an empty first commit
    (skipped without a git identity; Ultimate's setup offers it then), and starts Ultimate there.

  Either way the new row shows `starting…` and the page opens the project once it answers, at its @ultimate with
  Ultimate's setup card.

## Settings

`fleet.roots` in `~/.ultimate/settings.json`: the folders Add project lists and creates in, `~/` for the home.

```json
{ "fleet": { "roots": ["~/code", "~/work"] } }
```

Without it, the roots are the folders that hold the projects already on the machine.

## Safety

Start, Stop, Open and New project are user-only actions: agents cannot call them. Open accepts only an existing folder
that, after resolving symlinks and `..`, lies inside a root; New project only a plain name (letters, digits, `.`, `_`,
`-`, not starting with `.` or `-`) in one of the roots, and fails when the folder exists. Stop signals only a pid whose
command is `bin/ultimate.ts` for that project's root (or runs in it, under `pnpm start`), so a pid reused after a crash
is left alone. Stop and the folder listing use `ps` and `lsof` (macOS and Linux).

## Install, update, uninstall

```sh
git clone https://github.com/jfanals/ultimate-extensions ~/ultimate-extensions   # once
ln -s ~/ultimate-extensions/fleet ~/.ultimate/extensions/fleet                    # install
git -C ~/ultimate-extensions pull                                                 # update
rm ~/.ultimate/extensions/fleet                                                   # uninstall
```

Ultimate picks up each change live; no restart.

## How it works

`rows` reads the projects registry (`host.projects()`): a project runs while its supervisor lock is held. Start and
Stop mark a row `starting` or `stopping` in this process until the lock changes hands, for at most 2 minutes and 30 s.
The page reads `rows` while Fleet is shown, every 30 s, every 3 s while a project starts or stops; nothing asks the
other instances. `folders` lists the roots on demand when Add project opens.

A row opens its project with `#fleet-open`, so the target shows its conversation even when it was last left on
Fleet, which it usually was: that is how you got here.

The page is Solid (`web.solid.tsx`). It imports packages, `@/sdk/solid`, the UI kit, the projects extension's
`links.web.ts` and `refs.ts`, and the sidebar's `ProjectSwatch` from the clone; `scripts/check-extension.ts` in the
clone type-checks them against each update.

## Tests

```sh
cd ~/ultimate-extensions && node --test fleet/fleet.test.ts
```
