import { z } from 'zod';

export const FlowNodeConfigSchema = z
  .object({
    label: z.string(),
    // Trigger configuration
    triggerType: z.enum(['any_message', 'keyword', 'whatsapp_flow_submitted','api_trigger', 'webhook']).optional(),
    keywords: z.array(z.string()).optional(),
    whatsappFlowId: z.string().optional(),

    // Condition configuration
    conditionType: z.enum(['sentiment', 'keyword_match', 'variable', 'api_status']).optional(),
    variablePath: z.string().optional(),
    operator: z.enum(['equals', 'not_equals', 'contains', 'in', 'gt', 'lt', 'exists']).optional(),
    value: z.string().optional(),

    // Send Message configuration
    messageText: z.string().optional(),
    templateId: z.string().optional(),

    // Send WhatsApp Flow configuration
    flowBodyText: z.string().optional(),
    flowCtaText: z.string().optional(),
    draftMode: z.boolean().optional(),

    // AI Respond configuration
    systemPrompt: z.string().optional(),
    useKnowledgeBase: z.boolean().optional(),

    // Action configuration
    actionType: z
      .enum(['add_tag', 'remove_tag', 'update_lead_status', 'lead_status', 'set_variable', 'dispatch_webhook'])
      .optional(),
    tagName: z.string().optional(),
    leadStatus: z.string().optional(),
    variableName: z.string().optional(),
    variableValue: z.string().optional(),

    // Human Handoff configuration
    reason: z.string().optional(),

    // API Call / HTTP Request configuration
    method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']).optional(),
    url: z.string().optional(),
    authType: z.enum(['none', 'bearer', 'api_key', 'basic', 'custom']).optional(),
    authToken: z.string().optional(),
    apiKeyHeader: z.string().optional(),
    apiKeyValue: z.string().optional(),
    basicUsername: z.string().optional(),
    basicPassword: z.string().optional(),
    headers: z.record(z.string(), z.string()).optional(),
    queryParams: z.record(z.string(), z.string()).optional(),
    body: z.union([z.string(), z.record(z.string(), z.any())]).optional(),
    timeoutMs: z.number().int().min(500).max(30000).optional(),
    responseMapping: z.record(z.string(), z.string()).optional(),
    saveResponseAs: z.string().optional(),
    continueOnError: z.boolean().optional(),

    // Outbound Webhook Dispatch configuration
    webhookEvent: z.string().optional(),
    targetWebhookIds: z.array(z.string()).optional(),
    externalWebhookUrls: z.array(z.string()).optional(),
    webhookPayload: z.union([z.string(), z.record(z.string(), z.any())]).optional(),
  })
  .passthrough();

export type FlowNodeConfigContract = z.infer<typeof FlowNodeConfigSchema>;

export const FlowNodeSchema = z.object({
  id: z.string(),
  type: z.enum([
    'trigger',
    'condition',
    'send_message',
    'send_whatsapp_flow',
    'ai_respond',
    'action',
    'human_handoff',
    'api_call',
    'http_request',
    'webhook_dispatch',
  ]),
  data: FlowNodeConfigSchema,
  position: z.object({
    x: z.number(),
    y: z.number(),
  }),
});

export type FlowNodeContract = z.infer<typeof FlowNodeSchema>;

export const FlowEdgeSchema = z
  .object({
    id: z.string(),
    source: z.string(),
    target: z.string(),
    sourceHandle: z.string().optional(),
    targetHandle: z.string().optional(),
    label: z.string().optional(),
    type: z.string().optional(),
    data: z.record(z.string(), z.any()).optional(),
  })
  .passthrough();

export type FlowEdgeContract = z.infer<typeof FlowEdgeSchema>;

export const FlowLayoutSchema = z.object({
  _id: z.string().optional(),
  workspaceId: z.string().optional(),
  name: z.string(),
  description: z.string().optional(),
  nodes: z.array(FlowNodeSchema),
  edges: z.array(FlowEdgeSchema),
  active: z.boolean().default(false),
  priority: z.number().optional(),
  targetWebhookIds: z.array(z.string()).optional(),
  externalWebhookUrls: z.array(z.string()).optional(),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
});

export type FlowLayoutPayload = z.infer<typeof FlowLayoutSchema>;

