/**
 * Minimal, spec-correct Model Context Protocol server core (JSON-RPC 2.0 over
 * Streamable HTTP).
 *
 * Deliberately dependency-free: MCP is a small protocol, and a connector that
 * holds your data should be short enough to read end to end.
 *
 * Spec references: 2025-06-18 revision — initialize, tools/list, tools/call,
 * notifications, and the JSON (non-streaming) response mode of Streamable HTTP.
 */

export const PROTOCOL_VERSION = '2025-06-18';
export const SERVER_NAME = 'precloak';
export const SERVER_VERSION = '1.0.0';

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: unknown;
}

export interface JsonRpcSuccess {
  jsonrpc: '2.0';
  id: string | number | null;
  result: unknown;
}

export interface JsonRpcFailure {
  jsonrpc: '2.0';
  id: string | number | null;
  error: { code: number; message: string; data?: unknown };
}

export type JsonRpcResponse = JsonRpcSuccess | JsonRpcFailure;

export const RPC_ERRORS = {
  parseError: -32700,
  invalidRequest: -32600,
  methodNotFound: -32601,
  invalidParams: -32602,
  internal: -32603,
} as const;

export interface McpTool {
  name: string;
  title: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
    additionalProperties?: boolean;
  };
  annotations: {
    /** Read-only tools are never gated behind a confirmation prompt. */
    readOnlyHint: boolean;
    destructiveHint: boolean;
    idempotentHint: boolean;
    openWorldHint: boolean;
  };
}

export interface McpTextContent {
  type: 'text';
  text: string;
}

export interface McpToolResult {
  content: McpTextContent[];
  isError?: boolean;
  structuredContent?: Record<string, unknown>;
}

export function success(id: JsonRpcRequest['id'], result: unknown): JsonRpcSuccess {
  return { jsonrpc: '2.0', id: id ?? null, result };
}

export function failure(
  id: JsonRpcRequest['id'],
  code: number,
  message: string,
  data?: unknown
): JsonRpcFailure {
  return { jsonrpc: '2.0', id: id ?? null, error: { code, message, ...(data ? { data } : {}) } };
}

export function initializeResult(): unknown {
  return {
    protocolVersion: PROTOCOL_VERSION,
    capabilities: {
      tools: { listChanged: false },
    },
    serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
    instructions:
      'Precloak is a deterministic privacy filter. Use precloak_scan_text or precloak_safe_to_send ' +
      'before repeating, quoting, or acting on user-supplied text, and precloak_redact_text when you ' +
      'need to work with a version that has secrets and personal data replaced by placeholders. ' +
      'Precloak never returns the original sensitive values, and it never restores them.',
  };
}
