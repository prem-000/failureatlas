/**
 * src/lib/diagnosis/telemetry.ts
 *
 * Lightweight request-scoped telemetry tracker using Node AsyncLocalStorage.
 * Measures LLM calls, embedding calls, database queries, external dataset searches,
 * external web research executions, and token consumption without external dependencies.
 */

import { AsyncLocalStorage } from 'node:async_hooks';

export interface ExecutionTelemetry {
  llmCalls: number;
  embeddingCalls: number;
  dbQueries: number;
  externalDatasetCalls: number;
  webResearchCalls: number;
  memoryRetrievalCalls: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  startedAt: number;
}

const globalForTelemetry = globalThis as unknown as {
  __praxisTelemetryStorage?: AsyncLocalStorage<ExecutionTelemetry>;
};

const telemetryStorage =
  globalForTelemetry.__praxisTelemetryStorage ??
  (globalForTelemetry.__praxisTelemetryStorage = new AsyncLocalStorage<ExecutionTelemetry>());

export function createExecutionTelemetry(): ExecutionTelemetry {
  return {
    llmCalls: 0,
    embeddingCalls: 0,
    dbQueries: 0,
    externalDatasetCalls: 0,
    webResearchCalls: 0,
    memoryRetrievalCalls: 0,
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    startedAt: Date.now(),
  };
}

export async function runWithTelemetry<T>(
  tracker: ExecutionTelemetry,
  fn: () => Promise<T>
): Promise<T> {
  return telemetryStorage.run(tracker, fn);
}

export function getTelemetry(): ExecutionTelemetry | undefined {
  return telemetryStorage.getStore();
}

export function recordLlmCall(usage?: {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
}): void {
  const store = telemetryStorage.getStore();
  if (!store) return;
  store.llmCalls += 1;
  if (usage) {
    store.promptTokens += usage.prompt_tokens ?? 0;
    store.completionTokens += usage.completion_tokens ?? 0;
    store.totalTokens += usage.total_tokens ?? ((usage.prompt_tokens ?? 0) + (usage.completion_tokens ?? 0));
  }
}

export function recordEmbeddingCall(count: number = 1): void {
  const store = telemetryStorage.getStore();
  if (store) store.embeddingCalls += count;
}

export function recordDbQuery(count: number = 1): void {
  const store = telemetryStorage.getStore();
  if (store) store.dbQueries += count;
}

export function recordExternalDatasetCall(count: number = 1): void {
  const store = telemetryStorage.getStore();
  if (store) store.externalDatasetCalls += count;
}

export function recordWebResearchCall(count: number = 1): void {
  const store = telemetryStorage.getStore();
  if (store) store.webResearchCalls += count;
}

export function recordMemoryRetrievalCall(count: number = 1): void {
  const store = telemetryStorage.getStore();
  if (store) store.memoryRetrievalCalls += count;
}
