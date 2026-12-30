import { createMaskContext, finalizeMaskContext, maskTextWithContext } from './masker.ts';
import { restorePlaceholders } from './restorer.ts';
import type {
  ChatCompletionRequest,
  ChatCompletionResponse,
  ChatMessage,
  DetectionPolicyConfig,
  MaskResult,
  RestorationPolicy,
  RestorationResult,
} from './types.ts';

/**
 * Sanitizes an entire OpenAI-compatible chat completion request using a
 * single request-scoped MaskContext so repeated sensitive values receive the
 * same placeholder across messages and tool call arguments.
 */
export function sanitizeChatRequest(
  request: ChatCompletionRequest,
  config: DetectionPolicyConfig
): { sanitizedRequest: ChatCompletionRequest; maskResult: MaskResult } {
  const context = createMaskContext();

  const sanitizedMessages: ChatMessage[] = request.messages.map((msg) => {
    const next: ChatMessage = { ...msg };

    if (typeof msg.content === 'string') {
      next.content = maskTextWithContext(msg.content, config, context);
    } else if (Array.isArray(msg.content)) {
      next.content = msg.content.map((part) => {
        if (
          part &&
          typeof part === 'object' &&
          'type' in part &&
          part.type === 'text' &&
          'text' in part &&
          typeof part.text === 'string'
        ) {
          return {
            ...part,
            text: maskTextWithContext(part.text, config, context),
          };
        }
        return part;
      });
    }

    if (Array.isArray(msg.tool_calls)) {
      next.tool_calls = msg.tool_calls.map((tc) => ({
        ...tc,
        function: {
          ...tc.function,
          arguments: maskTextWithContext(tc.function.arguments, config, context),
        },
      }));
    }

    return next;
  });

  // Never forward internal Precloak control metadata to an external upstream provider
  const sanitizedRequest: ChatCompletionRequest = {
    model: request.model,
    messages: sanitizedMessages,
    ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
    ...(request.max_tokens !== undefined ? { max_tokens: request.max_tokens } : {}),
    ...(request.tools !== undefined ? { tools: request.tools } : {}),
    ...(request.tool_choice !== undefined ? { tool_choice: request.tool_choice } : {}),
  };

  const joined = sanitizedMessages
    .map((m) => (typeof m.content === 'string' ? m.content : ''))
    .filter(Boolean)
    .join('\n');

  return {
    sanitizedRequest,
    maskResult: finalizeMaskContext(joined, context),
  };
}

/**
 * Applies the strict restoration policy to every assistant choice message and
 * tool call arguments in an OpenAI-compatible response.
 */
export function restoreChatResponse(
  response: ChatCompletionResponse,
  maskResult: MaskResult,
  policy: RestorationPolicy
): { response: ChatCompletionResponse; stats: RestorationResult } {
  let totalRestored = 0;
  let totalSkipped = 0;
  const restoredCategories = new Set<string>();

  const nextChoices = response.choices.map((choice) => {
    const message: ChatMessage = { ...choice.message };

    if (typeof message.content === 'string') {
      const res = restorePlaceholders(message.content, maskResult.mapping, policy);
      message.content = res.restoredText;
      totalRestored += res.restoredCount;
      totalSkipped += res.skippedCount;
      res.restoredCategories.forEach((c) => restoredCategories.add(c));
    }

    if (Array.isArray(message.tool_calls)) {
      message.tool_calls = message.tool_calls.map((tc) => {
        const res = restorePlaceholders(tc.function.arguments, maskResult.mapping, policy);
        totalRestored += res.restoredCount;
        totalSkipped += res.skippedCount;
        res.restoredCategories.forEach((c) => restoredCategories.add(c));
        return {
          ...tc,
          function: {
            ...tc.function,
            arguments: res.restoredText,
          },
        };
      });
    }

    return {
      ...choice,
      message,
    };
  });

  return {
    response: {
      ...response,
      choices: nextChoices,
    },
    stats: {
      restoredText: '',
      restoredCount: totalRestored,
      skippedCount: totalSkipped,
      restoredCategories: Array.from(restoredCategories) as RestorationResult['restoredCategories'],
    },
  };
}
