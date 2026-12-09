# Classify on OpenRouter

Ultimate's classification through your OpenRouter key, instead of the built-in `classify` extension and its TypeSafe
key. It asks a decision model on OpenRouter and provides everything `classify` does, so Ultimate's consumers work
unchanged:

- the `classify` service (`ClassifyApi`): `ask({ state, questions }, signal)` with `choice`, `noul` and `score`
  questions, answering `{ model, answers, usage: { inputTokens } }` with the same answer shapes (a `score` keeps its
  `probabilities` and `legend`, a `noul` its probability), and `paused(signal)`, always `false`: an OpenRouter 401
  fails `ask` instead;
- the codemode prompt section, telling agents to call `models.classify` on OpenRouter with the `classify` model for
  many small judgments.

With it, Ultimate's `recall` (bringing back a project memory deep in @ultimate's context, and the `memory` tool's
`query`) starts working too, since it uses the `classify` service.

## Requirements

- Ultimate with the `classify` service contract (`extensions/classify/api.ts`).
- An OpenRouter key in Pi (`~/.pi/agent/auth.json`, `models.json` or `OPENROUTER_API_KEY`), and a decision model Pi's
  catalogue lists as an OpenRouter classifier (the default is). Without a key every call fails, and the prompt section
  tells agents classification isn't set up.
- Leave Ultimate's built-in `classify` off (it is off by default): it would provide the same services.

## Model

`classifyOpenRouter` in `~/.ultimate/settings.json` picks the OpenRouter model id; leave it out for the default:

```json
"classifyOpenRouter": { "model": "typesafe/jev-1.14" }
```

- `model` answers the `classify` service, recall and the prompt section's script calls. Default: TypeSafe's Jev,
  `typesafe/jev-1.14`.
- A leftover `judge` key, from when the extension also fed Ultimate's branch report judge (removed upstream), is
  ignored.

A changed setting applies live. Errors throw with Pi's short cause and are never retried here beyond Pi's own
retries; there is no pause on a rejected key.

## Privacy

What these calls judge leaves the machine, to OpenRouter and from there to the model's provider (TypeSafe with the
default):

- recall: @ultimate's incoming messages and every memory's one-line summary;
- scripts: whatever state a script passes to `models.classify`.

Every call this extension makes (the `classify` service and recall) asks OpenRouter for zero data retention
(`provider: { zdr: true }`): only an endpoint that retains nothing may serve it, and without one the call fails. Scripts calling `models.classify` go to Pi directly, not through this
extension, so for those only your account setting applies: turn on no logging or zero data retention in your
OpenRouter account, under Settings → Privacy.

## Install, update, uninstall

```sh
git clone https://github.com/jfanals/ultimate-extensions ~/ultimate-extensions             # once
ln -s ~/ultimate-extensions/classify-openrouter ~/.ultimate/extensions/classify-openrouter  # install
git -C ~/ultimate-extensions pull                                                           # update
rm ~/.ultimate/extensions/classify-openrouter                                               # uninstall
```

Ultimate picks up each change live; no restart. Uninstalled, recall stops, until another provider (such as `classify` with a TypeSafe key) is enabled.

## How it works

`adapter.ts` asks Pi's model runtime (`host.modelRuntime.classify`), which resolves the OpenRouter key and posts the
System One request to OpenRouter. Pi turns `noul` answers into `bool` and drops a score's probabilities and legend, so
the adapter keeps the wire answers from the response Pi has already checked. `server.ts` reads the setting and
registers the service on `model` and the prompt section.

## Tests

```sh
cd ~/ultimate-extensions && node --test classify-openrouter/*.test.ts
```
