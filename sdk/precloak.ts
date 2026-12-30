/**
 * Precloak TypeScript SDK (MVP)
 *
 * Lightweight, zero-dependency client for routing chat completion requests
 * and dry-run scans through a Precloak AI Data Privacy Gateway.
 *
 * Security note: Never pass upstream AI provider API keys (OpenAI, Anthropic,
 * Gemini, etc.) into browser code. Only configure Precloak's gateway URL and
 * (when used server-side) your PRECLOAK_API_KEY.
 */

export type PrecloakRole = 'system' | 'user' | 'assistant' | 'tool';

export type PrecloakCategory =
  | 'api_key'
  | 'github_token'
  | 'aws_access_key'
  | 'stripe_key'
  | 'slack_token'
  | 'private_key'
  | 'password'
  | 'bearer_token'
  | 'email'
  | 'phone'
  | 'person_name'
  | 'personal_id'
  | 'custom';

export interface PrecloakMessage {
  role: PrecloakRole;
  content: string | null | Array<{ type: 'text'; text: string } | Record<string, unknown>>;
  name?: string;
  tool_call_id?: string;
  tool_calls?: Array<{
    id: string;
    type: 'function';
    function: { name: string; arguments: string };
  }>;
}

export interface PrecloakClientOptions {
  /** Base URL of your running Precloak gateway, e.g. "http://localhost:3000" */
  baseURL: string;
  /** Optional Precloak API key (required when PRECLOAK_API_KEY is set on the server) */
  apiKey?: string;
  /** Request timeout in milliseconds (default: 15000) */
  timeoutMs?: number;
  /** Optional custom fetch implementation for testing or alternative runtimes */
  fetch?: typeof globalThis.fetch;
}

export interface ChatCompletionCreateParams {
  model: string;
  messages: PrecloakMessage[];
  temperature?: number;
  max_tokens?: number;
  /**
   * When true, use `chat.completions.stream()` — it returns an async iterator of
   * text deltas with placeholders already restored. Passing stream: true here
   * throws, because a single resolved object cannot represent a stream.
   */
  stream?: boolean;
  tools?: Array<Record<string, unknown>>;
  tool_choice?: unknown;
  precloak?: {
    restore_categories?: PrecloakCategory[];
    echo_sanitized?: boolean;
  };
}

export interface ChatCompletionStreamEvent {
  /** Text safe to append to the UI. Already restored where policy allows. */
  delta: string;
  /** Raw provider chunk, for clients that need the full envelope. */
  chunk: Record<string, unknown>;
}

export interface StreamOptions {
  /** Abort the stream from the caller side. */
  signal?: AbortSignal;
}

export interface PrecloakResponseHeaders {
  requestId: string | null;
  maskedCount: number;
  processingTime: string | null;
  mode: string | null;
}

export interface ChatCompletionResult {
  id: string;
  object: 'chat.completion';
  created: number;
  model: string;
  choices: Array<{
    index: number;
    message: PrecloakMessage;
    finish_reason: string;
  }>;
  usage: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
  precloak?: {
    request_id: string;
    mode: 'mock' | 'upstream';
    masked_count: number;
    restored_count: number;
    skipped_restoration_count: number;
    categories_detected: PrecloakCategory[];
    restored_categories: PrecloakCategory[];
    processing_time_ms: number;
    mock_provider_received?: string;
    mock_provider_response_raw?: string;
  };
  /** Parsed safe response headers returned by the Precloak gateway. */
  _headers?: PrecloakResponseHeaders;
}

export interface ScanResult {
  request_id: string;
  sanitized_text: string;
  masked_count: number;
  unique_count: number;
  categories: PrecloakCategory[];
  detections: Array<{
    category: PrecloakCategory;
    placeholder: string;
    rule_name?: string;
    occurrences?: number;
  }>;
  processing_time_ms: number;
}

export class PrecloakError extends Error {
  public readonly status?: number;
  public readonly code?: string;
  public readonly type?: string;

  constructor(message: string, details?: { status?: number; code?: string; type?: string }) {
    super(message);
    this.name = 'PrecloakError';
    this.status = details?.status;
    this.code = details?.code;
    this.type = details?.type;
  }
}

export class Precloak {
  private readonly baseURL: string;
  private readonly apiKey?: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof globalThis.fetch;

  public readonly chat: {
    completions: {
      create: (params: ChatCompletionCreateParams) => Promise<ChatCompletionResult>;
      stream: (
        params: Omit<ChatCompletionCreateParams, 'stream'>,
        options?: StreamOptions
      ) => AsyncGenerator<ChatCompletionStreamEvent, void, unknown>;
    };
  };

  constructor(options: PrecloakClientOptions) {
    if (!options?.baseURL || typeof options.baseURL !== 'string') {
      throw new PrecloakError('Precloak requires a valid baseURL option.', {
        code: 'invalid_configuration',
      });
    }

    this.baseURL = options.baseURL.replace(/\/+$/, '');
    this.apiKey = options.apiKey;
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.fetchImpl = options.fetch ?? globalThis.fetch;

    this.chat = {
      completions: {
        create: (params) => this.createChatCompletion(params),
        stream: (params, options) => this.streamChatCompletion(params, options),
      },
    };
  }

  private buildHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (this.apiKey) {
      headers.Authorization = `Bearer ${this.apiKey}`;
    }
    return headers;
  }

  private parseGatewayHeaders(headers: Headers): PrecloakResponseHeaders {
    const countRaw = headers.get('x-precloak-masked-count');
    return {
      requestId: headers.get('x-precloak-request-id'),
      maskedCount: countRaw ? Number(countRaw) || 0 : 0,
      processingTime: headers.get('x-precloak-processing-time'),
      mode: headers.get('x-precloak-mode'),
    };
  }

  private async postJson<T>(path: string, body: unknown): Promise<{ data: T; headers: Headers }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await this.fetchImpl(`${this.baseURL}${path}`, {
        method: 'POST',
        headers: this.buildHeaders(),
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      const contentType = response.headers.get('content-type') ?? '';
      const isJson = contentType.includes('application/json');
      const payload = isJson ? await response.json() : await response.text();

      if (!response.ok) {
        const errorObj =
          typeof payload === 'object' && payload !== null && 'error' in payload
            ? (payload as { error?: { message?: string; code?: string; type?: string } }).error
            : undefined;
        throw new PrecloakError(
          errorObj?.message || `Precloak request failed with HTTP ${response.status}.`,
          {
            status: response.status,
            code: errorObj?.code,
            type: errorObj?.type,
          }
        );
      }

      return { data: payload as T, headers: response.headers };
    } catch (err) {
      if (err instanceof PrecloakError) {
        throw err;
      }
      if (err instanceof Error && err.name === 'AbortError') {
        throw new PrecloakError(`Precloak request timed out after ${this.timeoutMs}ms.`, {
          code: 'timeout',
          type: 'network_error',
        });
      }
      throw new PrecloakError(
        err instanceof Error ? `Network error contacting Precloak: ${err.message}` : 'Network error contacting Precloak.',
        { code: 'network_error', type: 'network_error' }
      );
    } finally {
      clearTimeout(timer);
    }
  }

  private async createChatCompletion(
    params: ChatCompletionCreateParams
  ): Promise<ChatCompletionResult> {
    if (params.stream === true) {
      throw new PrecloakError(
        'Use chat.completions.stream() for streamed responses — create() resolves a single completion.',
        { code: 'use_stream_method', type: 'invalid_request' }
      );
    }

    const { data, headers } = await this.postJson<ChatCompletionResult>(
      '/api/v1/chat/completions',
      params
    );

    return {
      ...data,
      _headers: this.parseGatewayHeaders(headers),
    };
  }

  /**
   * Streams a completion as server-sent events.
   *
   * Each yielded `delta` is already restored under the gateway's policy, and no
   * placeholder is ever cut in half — the gateway holds back a small tail until
   * a token is complete. Secrets stay masked.
   */
  private async *streamChatCompletion(
    params: Omit<ChatCompletionCreateParams, 'stream'>,
    options?: StreamOptions
  ): AsyncGenerator<ChatCompletionStreamEvent, void, unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const onAbort = () => controller.abort();
    options?.signal?.addEventListener('abort', onAbort);

    try {
      const response = await this.fetchImpl(`${this.baseURL}/api/v1/chat/completions`, {
        method: 'POST',
        headers: { ...this.buildHeaders(), Accept: 'text/event-stream' },
        body: JSON.stringify({ ...params, stream: true }),
        signal: controller.signal,
      });

      if (!response.ok || !response.body) {
        // Error responses are JSON, not a stream.
        let message = `Precloak stream failed with HTTP ${response.status}.`;
        let code: string | undefined;
        try {
          const payload = (await response.json()) as { error?: { message?: string; code?: string } };
          if (payload?.error?.message) message = payload.error.message;
          code = payload?.error?.code;
        } catch {
          /* keep the status message */
        }
        throw new PrecloakError(message, { status: response.status, code, type: 'stream_error' });
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let newline = buffer.indexOf('\n');
        while (newline !== -1) {
          const line = buffer.slice(0, newline).replace(/\r$/, '');
          buffer = buffer.slice(newline + 1);
          newline = buffer.indexOf('\n');

          if (!line.startsWith('data: ')) continue;
          const data = line.slice(6);
          if (data === '[DONE]') return;

          let chunk: Record<string, unknown>;
          try {
            chunk = JSON.parse(data) as Record<string, unknown>;
          } catch {
            continue;
          }

          if ('error' in chunk) {
            const error = chunk.error as { message?: string; code?: string } | undefined;
            throw new PrecloakError(error?.message ?? 'Upstream provider stream failed.', {
              code: error?.code,
              type: 'stream_error',
            });
          }

          const choices = chunk.choices as
            | Array<{ delta?: { content?: string }; finish_reason?: string | null }>
            | undefined;
          const delta = choices?.[0]?.delta?.content ?? '';
          if (delta.length > 0) {
            yield { delta, chunk };
          } else if (choices?.[0]?.finish_reason) {
            yield { delta: '', chunk };
          }
        }
      }
    } catch (err) {
      if (err instanceof PrecloakError) throw err;
      if (err instanceof Error && err.name === 'AbortError') {
        throw new PrecloakError('Precloak stream was aborted.', { code: 'aborted', type: 'network_error' });
      }
      throw new PrecloakError(
        err instanceof Error ? `Network error streaming from Precloak: ${err.message}` : 'Network error streaming from Precloak.',
        { code: 'network_error', type: 'network_error' }
      );
    } finally {
      clearTimeout(timer);
      options?.signal?.removeEventListener('abort', onAbort);
    }
  }

  /**
   * Performs a dry-run sensitive data scan without contacting any AI provider.
   */
  public async scan(text: string): Promise<ScanResult> {
    const { data } = await this.postJson<ScanResult>('/api/v1/scan', { text });
    return data;
  }

  /**
   * Checks gateway health and mode (mock vs upstream).
   */
  public async health(): Promise<{
    status: string;
    mode: 'mock' | 'upstream';
    auth_required: boolean;
    streaming_supported: boolean;
  }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await this.fetchImpl(`${this.baseURL}/api/health`, {
        method: 'GET',
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new PrecloakError(`Health check failed with HTTP ${res.status}.`, {
          status: res.status,
        });
      }
      return (await res.json()) as {
        status: string;
        mode: 'mock' | 'upstream';
        auth_required: boolean;
        streaming_supported: boolean;
      };
    } finally {
      clearTimeout(timer);
    }
  }
}
