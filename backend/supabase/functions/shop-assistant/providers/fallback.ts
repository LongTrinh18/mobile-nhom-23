/**
 * Try the same answer on several models: when one is overloaded (503), out of quota (429) or too slow,
 * the next model gets a fresh attempt. Each attempt starts from scratch (tool side effects are reset by the
 * caller through onAttempt), because thinking signatures belong to one model and cannot be mixed.
 */
import { ProviderError, type AssistantProvider, type RunInput, type RunResult } from './types.ts';

export type FallbackResult = RunResult & { model: string; attempts: string[] };

/** Overload / quota / timeout / network: worth trying another model. Bad request, auth, safety: not. */
export const isRetryable = (error: unknown) => error instanceof ProviderError && error.retryable;
export const isBusy = (error: unknown) => error instanceof ProviderError && (error.status === 429 || error.status === 503);

export async function runWithFallback(
  providers: AssistantProvider[],
  input: RunInput,
  onAttempt: (provider: AssistantProvider) => void = () => {},
  pauseMs = 800,
): Promise<FallbackResult> {
  const attempts: string[] = [];
  let lastError: unknown = new ProviderError('No model configured', 0, false);
  for (const [index, provider] of providers.entries()) {
    if (index > 0) await new Promise(resolve => setTimeout(resolve, pauseMs));
    onAttempt(provider);
    try {
      const result = await provider.run(input);
      attempts.push(provider.model + ': ok');
      return { ...result, model: provider.model, attempts };
    } catch (error) {
      attempts.push(provider.model + ': ' + (error instanceof Error ? error.message : String(error)).slice(0, 120));
      lastError = error;
      if (!isRetryable(error)) break;   // e.g. invalid key: another model will fail the same way
    }
  }
  if (lastError instanceof ProviderError && attempts.length) {
    throw new ProviderError(attempts.join(' | '), lastError.status, lastError.retryable);
  }
  throw lastError;
}
