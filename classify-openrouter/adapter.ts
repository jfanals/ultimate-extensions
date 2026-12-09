/** Ultimate's classify service, answered by a decision model through Pi's runtime on OpenRouter, without a TypeSafe key. */
import type { ClassifierContext } from '@earendil-works/pi-ai'
import type { ClassifyAnswer, ClassifyService } from '@/../../extensions/classify/api.ts'
import type { ExtensionHost } from '@/../../server/extensions.ts'

export const provider = 'openrouter'
/** The decision model without a setting. */
export const defaults = { model: 'typesafe/jev-1.14' }

/** The model from the `classifyOpenRouter` setting, or the default when unset; other keys are ignored. */
export function modelsOf(setting: unknown): typeof defaults {
  if (setting === undefined) return defaults
  if (!setting || typeof setting !== 'object' || Array.isArray(setting))
    throw new Error('classifyOpenRouter must be an object')
  const { model = defaults.model } = setting as Record<string, unknown>
  if (typeof model !== 'string') throw new Error('classifyOpenRouter.model must be an OpenRouter model id')
  return { model }
}

/** Pi's model runtime, as Ultimate hands it to extensions. */
export type Runtime = ExtensionHost['modelRuntime']

export function openRouterClassify(
  runtime: Runtime,
  modelId: string,
  request = fetch,
): ClassifyService {
  return {
    async paused() {
      return false
    },
    async ask({ state, questions }, signal) {
      const model = runtime.getModelOfType('classifier', provider, modelId)
      if (!model) throw new Error(`${provider}/${modelId} is not in Pi's model catalogue`)
      // Pi turns `noul` answers into `bool` and drops a score's probabilities and legend; the wire answers are
      // classify's own contract, so keep those once Pi has checked them.
      let wire: Record<string, ClassifyAnswer> | undefined
      const result = await runtime.classify(model, { state, questions } as ClassifierContext, {
        signal,
        // Only providers that retain nothing may serve it; without one the call fails.
        onPayload: (payload) => ({ ...(payload as object), provider: { zdr: true } }),
        async fetch(input, init) {
          const response = await request(input, init)
          if (response.ok)
            wire = ((await response.clone().json()) as { answers?: typeof wire }).answers
          return response
        },
      })
      if (result.stopReason !== 'stop') throw new Error(result.errorMessage ?? result.stopReason)
      if (!wire) throw new Error('OpenRouter sent no answers')
      return {
        model: result.model,
        answers: wire,
        usage: { inputTokens: result.usage?.input ?? 0 },
      }
    },
  }
}
