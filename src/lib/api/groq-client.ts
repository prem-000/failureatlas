/**
 * src/lib/api/groq-client.ts
 * Centralized Groq API client with support for multi-key chaining,
 * rate limit handling, fast model-not-found failover, least-used selection,
 * exponential backoff, and request-scoped telemetry tracking.
 */

import { fetch } from 'next/dist/compiled/@edge-runtime/primitives';
import { recordLlmCall } from '@/lib/diagnosis/telemetry';

interface KeyConfig {
  key: string;
  name: string;
  usageCount: number;
  isHealthy: boolean;
  cooldownUntil: number;
}

const FALLBACK_MODELS = [
  'qwen/qwen3.8-27b',
  'openai/gpt-oss-20b',
  'llama-3.3-70b-versatile',
  'llama-3.1-8b-instant',
];

export type MockGroqHandler = (payload: {
  messages: Array<{ role: string; content: string }>;
  temperature?: number;
  response_format?: { type: 'json_object' };
  model?: string;
}) => Promise<{ content: string; keyUsed: string }>;

class MultiKeyGroqClient {
  private keys: KeyConfig[] = [];
  private currentKeyIndex = 0;
  private maxRetries = 3;
  private timeoutMs = 30000;
  private strategy: 'round-robin' | 'failover' | 'least-used' = 'round-robin';
  private defaultModel = process.env.GROQ_MODEL || 'qwen/qwen3.8-27b';
  private unsupportedModels = new Set<string>();
  private mockHandler: MockGroqHandler | null = null;

  constructor() {
    this.initKeys();
    this.loadConfig();
  }

  /**
   * Optional test hook for deterministic regression testing without external calls.
   */
  public setMockHandler(handler: MockGroqHandler | null) {
    this.mockHandler = handler;
  }

  private initKeys() {
    this.keys = [];
    let index = 1;
    while (true) {
      const keyVal = process.env[`GROQ_API_KEY_${index}`];
      if (!keyVal) break;
      this.keys.push({
        key: keyVal,
        name: `GROQ_API_KEY_${index}`,
        usageCount: 0,
        isHealthy: true,
        cooldownUntil: 0,
      });
      index++;
    }

    const fallbackKey = process.env.GROQ_API_KEY;
    if (this.keys.length === 0 && fallbackKey && fallbackKey !== 'your_groq_key_here') {
      this.keys.push({
        key: fallbackKey,
        name: 'GROQ_API_KEY',
        usageCount: 0,
        isHealthy: true,
        cooldownUntil: 0,
      });
    }
  }

  private loadConfig() {
    const strategyEnv = process.env.GROQ_KEY_STRATEGY;
    if (strategyEnv === 'round-robin' || strategyEnv === 'failover' || strategyEnv === 'least-used') {
      this.strategy = strategyEnv;
    }

    const retriesEnv = process.env.GROQ_MAX_RETRIES;
    if (retriesEnv) {
      const val = parseInt(retriesEnv, 10);
      if (!isNaN(val)) this.maxRetries = val;
    }

    const timeoutEnv = process.env.GROQ_TIMEOUT;
    if (timeoutEnv) {
      const val = parseInt(timeoutEnv, 10);
      if (!isNaN(val)) this.timeoutMs = val;
    }

    const modelEnv = process.env.GROQ_MODEL;
    if (modelEnv) {
      this.defaultModel = modelEnv;
    }
  }

  private checkCooldowns() {
    const now = Date.now();
    for (const key of this.keys) {
      if (!key.isHealthy && key.cooldownUntil <= now) {
        key.isHealthy = true;
        key.cooldownUntil = 0;
      }
    }
  }

  private getNextHealthyKey(): KeyConfig | null {
    if (this.keys.length === 0) {
      this.initKeys();
    }
    this.checkCooldowns();
    const healthyKeys = this.keys.filter(k => k.isHealthy);

    if (healthyKeys.length === 0) {
      if (this.keys.length === 0) {
        this.initKeys();
      }
      const recheck = this.keys.filter(k => k.isHealthy);
      if (recheck.length > 0) return recheck[0];

      console.warn('[GroqClient] No healthy keys available! Attempting to use oldest cooldown key.');
      const sortedByCooldown = [...this.keys].sort((a, b) => a.cooldownUntil - b.cooldownUntil);
      return sortedByCooldown[0] || null;
    }

    if (this.strategy === 'failover') {
      return healthyKeys[0];
    } else if (this.strategy === 'least-used') {
      const sortedByUsage = [...healthyKeys].sort((a, b) => a.usageCount - b.usageCount);
      return sortedByUsage[0];
    } else {
      let checkedCount = 0;
      while (checkedCount < this.keys.length) {
        const key = this.keys[this.currentKeyIndex];
        this.currentKeyIndex = (this.currentKeyIndex + 1) % this.keys.length;
        if (key.isHealthy) {
          return key;
        }
        checkedCount++;
      }
      return healthyKeys[0];
    }
  }

  private pickSupportedModel(requested?: string): string {
    if (requested && !this.unsupportedModels.has(requested)) {
      return requested;
    }
    if (!this.unsupportedModels.has(this.defaultModel)) {
      return this.defaultModel;
    }
    const candidate = FALLBACK_MODELS.find((m) => !this.unsupportedModels.has(m));
    return candidate || this.defaultModel;
  }

  private markKeyUnhealthy(keyConfig: KeyConfig, durationMs: number = 60000) {
    keyConfig.isHealthy = false;
    keyConfig.cooldownUntil = Date.now() + durationMs;
    console.warn(`[GroqClient] Key marked unhealthy: ${keyConfig.name} until ${new Date(keyConfig.cooldownUntil).toLocaleTimeString()}`);
  }

  /**
   * Executes a Chat Completion request to Groq API.
   */
  public async getChatCompletion(payload: {
    messages: Array<{ role: string; content: string }>;
    temperature?: number;
    response_format?: { type: 'json_object' };
    model?: string;
  }): Promise<{ content: string; keyUsed: string }> {
    if (this.mockHandler) {
      recordLlmCall({ prompt_tokens: 120, completion_tokens: 80, total_tokens: 200 });
      return this.mockHandler(payload);
    }

    let attempt = 0;
    let delayMs = 1000;
    let activeModel = this.pickSupportedModel(payload.model);

    while (attempt <= this.maxRetries) {
      const activeKey = this.getNextHealthyKey();
      if (!activeKey) {
        throw new Error('[GroqClient] No API keys configured or available.');
      }

      const controller = new AbortController();
      const id = setTimeout(() => controller.abort(), this.timeoutMs);

      try {
        activeKey.usageCount++;
        const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${activeKey.key}`,
          },
          body: JSON.stringify({
            model: activeModel,
            messages: payload.messages,
            temperature: payload.temperature !== undefined ? payload.temperature : 0.2,
            response_format: payload.response_format,
          }),
          signal: controller.signal,
        });

        clearTimeout(id);

        if (res.status === 429) {
          console.warn(`[GroqClient] HTTP 429 received on ${activeKey.name}. Mark unhealthy & retry.`);
          this.markKeyUnhealthy(activeKey, 60000);
          attempt++;
          await new Promise(resolve => setTimeout(resolve, delayMs));
          delayMs *= 2;
          continue;
        }

        if (!res.ok) {
          const errText = await res.text().catch(() => '');
          console.warn(`[GroqClient] HTTP ${res.status} error from ${activeKey.name}: ${errText}`);
          if (res.status === 401 || errText.includes('invalid_api_key')) {
            this.markKeyUnhealthy(activeKey, 86400000);
            throw new Error(`[GroqClient] Invalid API Key on ${activeKey.name}`);
          }
          if (res.status === 404 || errText.includes('model_not_found') || errText.includes('does not exist')) {
            // Immediately mark unavailable model and rotate without backoff sleep
            this.unsupportedModels.add(activeModel);
            const nextModel = FALLBACK_MODELS.find((m) => !this.unsupportedModels.has(m));
            if (nextModel) {
              activeModel = nextModel;
              if (this.unsupportedModels.has(this.defaultModel)) {
                this.defaultModel = nextModel;
              }
              attempt++;
              continue;
            }
            throw new Error(`[GroqClient] No supported Groq models available.`);
          }
          if (res.status >= 500) {
            this.markKeyUnhealthy(activeKey, 15000);
          }
          attempt++;
          await new Promise(resolve => setTimeout(resolve, delayMs));
          delayMs *= 2;
          continue;
        }

        const data = await res.json();
        const content = data?.choices?.[0]?.message?.content;
        if (!content) {
          throw new Error('Groq returned empty response');
        }

        recordLlmCall(data?.usage);
        return { content, keyUsed: activeKey.name };
      } catch (err: any) {
        clearTimeout(id);
        console.error(`[GroqClient] Exception on ${activeKey.name}:`, err.message || err);
        if (err.name === 'AbortError') {
          console.warn(`[GroqClient] Request timed out for key ${activeKey.name}`);
          this.markKeyUnhealthy(activeKey, 30000);
        }
        attempt++;
        if (attempt > this.maxRetries) break;
        await new Promise(resolve => setTimeout(resolve, delayMs));
        delayMs *= 2;
      }
    }

    throw new Error(`[GroqClient] Failed to complete request after ${this.maxRetries} retries.`);
  }
}

export const groqClient = new MultiKeyGroqClient();
