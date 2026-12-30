import crypto from 'node:crypto';
import type { ChatCompletionRequest, ChatCompletionResponse, ChatMessage } from './types.ts';

function extractTextFromMessage(message: ChatMessage): string {
  const parts: string[] = [];

  if (typeof message.content === 'string') {
    parts.push(message.content);
  } else if (Array.isArray(message.content)) {
    for (const part of message.content) {
      if (part && typeof part === 'object' && 'type' in part && part.type === 'text' && 'text' in part && typeof part.text === 'string') {
        parts.push(part.text);
      }
    }
  }

  if (Array.isArray(message.tool_calls)) {
    for (const tc of message.tool_calls) {
      parts.push(`[tool:${tc.function.name}] ${tc.function.arguments}`);
    }
  }

  return parts.join('\n');
}

function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.max(1, Math.ceil(text.length / 4));
}

/**
 * Local Mock AI Provider.
 *
 * Lets developers demonstrate and test the entire masking -> forwarding ->
 * restoration pipeline without spending any external AI credits or configuring
 * provider API keys.
 *
 * Receives ONLY the sanitized request produced by DataVeil.
 */
export function runMockProvider(sanitizedRequest: ChatCompletionRequest): {
  response: ChatCompletionResponse;
  receivedPreview: string;
} {
  const lastUserMessage = [...sanitizedRequest.messages]
    .reverse()
    .find((m) => m.role === 'user');

  const receivedPreview = lastUserMessage
    ? extractTextFromMessage(lastUserMessage)
    : sanitizedRequest.messages.map(extractTextFromMessage).filter(Boolean).join('\n');

  const placeholderMatches = receivedPreview.match(/\[DV_[A-Z_]+_\d+_[A-F0-9]{6}\]/g) ?? [];
  const uniquePlaceholders = Array.from(new Set(placeholderMatches));

  const echoSanitized = sanitizedRequest.dataveil?.echo_sanitized ?? true;

  let assistantReply: string;
  if (uniquePlaceholders.length > 0) {
    const summaryLine = `I received your sanitized message with ${uniquePlaceholders.length} protected placeholder${uniquePlaceholders.length === 1 ? '' : 's'} and zero raw sensitive values.`;
    const followUp = `Referenced items: ${uniquePlaceholders.join(', ')}.`;
    const echoBlock = echoSanitized ? `\n\nEchoed sanitized input:\n"${receivedPreview}"` : '';
    assistantReply = `${summaryLine}\n${followUp}${echoBlock}`;
  } else {
    assistantReply = `I received your message with no sensitive placeholders detected.${echoSanitized ? `\n\nEchoed input:\n"${receivedPreview}"` : ''}`;
  }

  const promptText = sanitizedRequest.messages.map(extractTextFromMessage).join('\n');
  const promptTokens = estimateTokens(promptText);
  const completionTokens = estimateTokens(assistantReply);

  const response: ChatCompletionResponse = {
    id: `chatcmpl-mock-${crypto.randomBytes(6).toString('hex')}`,
    object: 'chat.completion',
    created: Math.floor(Date.now() / 1000),
    model: sanitizedRequest.model || 'dataveil-mock-1',
    choices: [
      {
        index: 0,
        message: {
          role: 'assistant',
          content: assistantReply,
        },
        finish_reason: 'stop',
      },
    ],
    usage: {
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      total_tokens: promptTokens + completionTokens,
    },
  };

  return { response, receivedPreview };
}
