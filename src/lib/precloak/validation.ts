import { z } from 'zod';
import type { DetectionCategory } from './types.ts';

export const DETECTION_CATEGORY_VALUES = [
  'api_key',
  'github_token',
  'aws_access_key',
  'stripe_key',
  'slack_token',
  'private_key',
  'password',
  'bearer_token',
  'payment_card',
  'email',
  'phone',
  'person_name',
  'personal_id',
  'custom',
] as const satisfies readonly DetectionCategory[];

export const detectionCategorySchema = z.enum(DETECTION_CATEGORY_VALUES);

export const phoneRegionSchema = z.enum(['ALL', 'US', 'UK', 'INTL']);

export const scanRequestSchema = z.object({
  text: z.string().max(100_000, 'Text exceeds maximum allowed length of 100,000 characters.'),
});

const toolCallSchema = z.object({
  id: z.string().min(1).max(128),
  type: z.literal('function'),
  function: z.object({
    name: z.string().min(1).max(128),
    arguments: z.string().max(50_000),
  }),
});

const contentPartSchema = z.union([
  z.object({
    type: z.literal('text'),
    text: z.string().max(100_000),
  }),
  z.record(z.string(), z.unknown()),
]);

const chatMessageSchema = z.object({
  role: z.enum(['system', 'user', 'assistant', 'tool']),
  content: z.union([z.string().max(100_000), z.array(contentPartSchema).max(50), z.null()]).optional(),
  name: z.string().max(128).optional(),
  tool_call_id: z.string().max(128).optional(),
  tool_calls: z.array(toolCallSchema).max(20).optional(),
});

export const chatCompletionRequestSchema = z.object({
  model: z.string().min(1, 'Model is required.').max(128),
  messages: z.array(chatMessageSchema).min(1, 'At least one message is required.').max(100),
  temperature: z.number().min(0).max(2).optional(),
  max_tokens: z.number().int().min(1).max(32_768).optional(),
  stream: z.boolean().optional(),
  tools: z.array(z.record(z.string(), z.unknown())).max(32).optional(),
  tool_choice: z.unknown().optional(),
  precloak: z
    .object({
      restore_categories: z.array(detectionCategorySchema).max(20).optional(),
      echo_sanitized: z.boolean().optional(),
    })
    .optional(),
});

export const customRuleInputSchema = z.object({
  name: z.string().trim().min(1, 'Rule name is required.').max(80),
  category: detectionCategorySchema.default('custom'),
  pattern: z.string().min(1, 'Regex pattern is required.').max(250),
  flags: z.string().max(5).optional(),
  description: z.string().max(240).optional(),
  enabled: z.boolean().optional().default(true),
});

export const updatePolicySchema = z.object({
  enabledCategories: z.record(z.string(), z.boolean()).optional(),
  phoneRegion: phoneRegionSchema.optional(),
  configuredNames: z.array(z.string().trim().min(2).max(80)).max(200).optional(),
  configuredIdentifiers: z.array(z.string().trim().min(3).max(80)).max(200).optional(),
});

export const testRuleSchema = z.object({
  pattern: z.string().min(1).max(250),
  flags: z.string().max(5).optional(),
  category: detectionCategorySchema.default('custom'),
  sampleText: z.string().max(20_000),
});

export const alertSeveritySchema = z.enum(['critical', 'high']);

export const webhookCreateSchema = z.object({
  name: z.string().trim().min(1, 'Webhook name is required.').max(80),
  url: z.string().trim().min(1, 'Webhook URL is required.').max(500),
  signingSecret: z.string().max(256).optional(),
  enabled: z.boolean().optional().default(true),
  minSeverity: alertSeveritySchema.optional().default('high'),
  categories: z.array(detectionCategorySchema).max(20).optional().default([]),
  triggerOnScan: z.boolean().optional().default(false),
});

export const webhookUpdateSchema = webhookCreateSchema.partial();


export const keyEnvironmentSchema = z.enum(['test', 'live']);

export const keyPolicySchema = z.object({
  enabledCategories: z.partialRecord(detectionCategorySchema, z.boolean()).optional(),
  restoreCategories: z.array(detectionCategorySchema).max(20).optional(),
});

export const apiKeyCreateSchema = z.object({
  name: z.string().trim().min(1, 'Key name is required.').max(80),
  scopes: z.array(z.enum(['scan', 'chat'])).max(2).optional(),
  environment: keyEnvironmentSchema.optional(),
  policy: keyPolicySchema.optional(),
});

export const apiKeyPolicySchema = z.object({
  policy: keyPolicySchema,
});
