/**
 * Provider-neutral contract. index.ts and tools.ts never talk to a model API directly:
 * adding Claude later = one more file in providers/ implementing AssistantProvider.
 */

/** Tool parameters are plain JSON Schema (type: "object", properties, required, …). */
export type ToolSpec = { name: string; description: string; parameters: Record<string, unknown> };

/** One turn of the visible conversation (tool calls stay inside the provider). */
export type ChatTurn = { role: 'user' | 'assistant'; text: string };

export type ToolCall = { name: string; args: Record<string, unknown> };

export type RunInput = {
  system: string;
  turns: ChatTurn[];
  tools: ToolSpec[];
  /** Runs one tool; the returned value is sent back to the model as JSON. Never throws. */
  runTool: (call: ToolCall) => Promise<unknown>;
  /** Max model round-trips (each tool round counts one). */
  maxSteps: number;
};

export type RunResult = { text: string; inputTokens: number; outputTokens: number; toolCalls: number };

export class ProviderError extends Error {
  constructor(message: string, readonly status: number, readonly retryable: boolean) {
    super(message);
    this.name = 'ProviderError';
  }
}

export interface AssistantProvider {
  readonly name: string;   // 'gemini', 'claude', …
  readonly model: string;
  run(input: RunInput): Promise<RunResult>;
}
