import {
  Injectable,
  BadRequestException,
  NotFoundException,
  Logger,
  Optional,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import crypto from 'crypto';
import {
  WhatsappFlow,
  WhatsappFlowDocument,
  WhatsappFlowStatus,
  type ExternalFlowAuthConfig,
  type ExternalFlowOperationConfig,
  type WhatsappFlowWebhookTarget,
} from '../database/schemas/whatsapp-flow.schema.js';
import {
  WhatsappFlowDispatch,
  WhatsappFlowDispatchDocument,
  WhatsappFlowSubmission,
  WhatsappFlowSubmissionDocument,
  type WhatsappFlowWebhookDeliveryRecord,
} from '../database/schemas/whatsapp-flow-submission.schema.js';
import { Workspace, WorkspaceDocument } from '../database/schemas/workspace.schema.js';
import { Contact, ContactDocument } from '../database/schemas/contact.schema.js';
import { ExtractedLead, ExtractedLeadDocument } from '../database/schemas/extracted-lead.schema.js';
import { AuditLog, AuditLogDocument } from '../database/schemas/audit-log.schema.js';
import { MetaApiLog, MetaApiLogDocument } from '../database/schemas/meta-api-log.schema.js';
import { MessagesService } from '../messages/messages.service.js';
import { SocketGateway } from '../socket/socket.gateway.js';
import { OutboundWebhookDispatcher } from '../outbound-webhooks/outbound-webhook.dispatcher.js';
import { assertSafeExternalUrl } from '../outbound-webhooks/url-safety.js';
import { decrypt, encrypt } from '../lib/utils/encryption.js';
import { env } from '@notifyiq/config';
import { ExecutionTraceService } from '../execution-traces/execution-trace.service.js';
import {
  CreateWhatsappFlowDto,
  UpdateFlowAssetsDto,
  UpdateWhatsappFlowConfigDto,
  SendWhatsappFlowDto,
  SendBatchWhatsappFlowDto,
  TestFlowOperationDto,
  DynamicDataExchangeDto,
} from './dto/index.js';
import {
  generateRsaKeyPairPem,
  decryptFlowDataExchangeRequest,
  encryptFlowDataExchangeResponse,
  FlowDecryptionException,
} from './flow-crypto.js';

export interface ExtractedFlowJsonPath {
  path: string;
  suggestedKey: string;
  preview: string;
  type: 'string' | 'number' | 'boolean' | 'null' | 'array' | 'object';
}

export interface TestFlowOperationResult {
  ok: boolean;
  statusCode: number | null;
  latencyMs: number;
  method: string;
  url: string;
  rawResponse: any;
  rawBody: string;
  mappedScreenData: Record<string, any>;
  extractedPaths: ExtractedFlowJsonPath[];
  nextScreen?: string;
  authStep?: {
    ok: boolean;
    statusCode: number | null;
    url: string;
    tokenExtracted: boolean;
    error?: string;
  };
  error?: string;
}

export interface BatchDispatchItemResult {
  phone: string;
  ok: boolean;
  dispatchId?: string;
  flowToken?: string;
  waMessageId?: string | null;
  error?: string;
}

export interface BatchDispatchResult {
  batchId: string;
  whatsappFlowId: string;
  metaFlowId: string;
  total: number;
  sentCount: number;
  failedCount: number;
  results: BatchDispatchItemResult[];
}

export interface NfmReplyContext {
  workspaceId: string;
  contact: ContactDocument;
  conversationId: string;
  waMessageId: string;
  rawResponseJson: string;
}

export interface NfmReplyResult {
  handled: boolean;
  submissionId?: string;
  flowToken?: string;
  parsedResponses: Record<string, any>;
  whatsappFlowId?: string | null;
  metaFlowId?: string | null;
  campaignId?: string | null;
  triggerAutomationFlowId?: string | null;
  webhookDeliveries?: WhatsappFlowWebhookDeliveryRecord[];
  suppressAiAutoReply: boolean;
}

@Injectable()
export class WhatsappFlowsService {
  private readonly logger = new Logger(WhatsappFlowsService.name);

  constructor(
    @InjectModel(WhatsappFlow.name) private readonly flowModel: Model<WhatsappFlowDocument>,
    @InjectModel(WhatsappFlowDispatch.name)
    private readonly dispatchModel: Model<WhatsappFlowDispatchDocument>,
    @InjectModel(WhatsappFlowSubmission.name)
    private readonly submissionModel: Model<WhatsappFlowSubmissionDocument>,
    @InjectModel(Workspace.name) private readonly workspaceModel: Model<WorkspaceDocument>,
    @InjectModel(Contact.name) private readonly contactModel: Model<ContactDocument>,
    @InjectModel(ExtractedLead.name) private readonly leadModel: Model<ExtractedLeadDocument>,
    @InjectModel(AuditLog.name) private readonly auditLogModel: Model<AuditLogDocument>,
    @InjectModel(MetaApiLog.name) private readonly metaApiLogModel: Model<MetaApiLogDocument>,
    private readonly messagesService: MessagesService,
    private readonly socketGateway: SocketGateway,
    @Optional() private readonly dispatcher?: OutboundWebhookDispatcher,
    @Optional() private readonly traceService?: ExecutionTraceService,
  ) {}

  private getMetaApiVersion(): string {
    return process.env.META_API_VERSION || 'v20.0';
  }

  private async metaFetch(url: string | URL, init: RequestInit = {}): Promise<Response> {
    const signal = init.signal || AbortSignal.timeout(25000);
    return fetch(url, { ...init, signal });
  }

  private getDefaultEndpointUrl(workspaceId: string): string {
    const baseUrl = (process.env.API_PUBLIC_URL || env.CLIENT_URL || 'https://console.notifyiq.app')
      .replace(/\/+$/, '');
    return `${baseUrl}/api/whatsapp-flows/data-exchange/${workspaceId}`;
  }

  private resolveWorkspaceCredentials(workspace: WorkspaceDocument): {
    token: string;
    wabaId: string;
    phoneNumberId: string;
    isMock: boolean;
  } {
    const isMock = process.env.MOCK_SERVICES === 'true';
    const isDevToken = process.env.DEV_TOKEN === 'true';
    if (!workspace?.waba) {
      throw new BadRequestException('WABA is not connected to this workspace');
    }

    let token = '';
    if (!isDevToken && workspace.waba.accessToken) {
      try {
        token = decrypt(workspace.waba.accessToken);
      } catch (err: any) {
        this.logger.warn(`[WhatsappFlowsService] Token decryption fallback: ${err.message}`);
      }
    }
    if (!token) {
      token = env.META_ACCESS_TOKEN || '';
    }

    const wabaId = workspace.waba.businessAccountId || '';
    const phoneNumberId = workspace.waba.phoneNumberId || '';

    if (!isMock && !wabaId) {
      throw new BadRequestException('WABA Business Account ID is missing');
    }

    return { token, wabaId, phoneNumberId, isMock };
  }

  private async logMetaCall(params: {
    workspaceId: string;
    userId?: string;
    businessAccountId?: string;
    phoneNumberId?: string;
    endpointUrl: string;
    httpMethod: string;
    requestPayload?: any;
    responseStatus?: number;
    responseData?: any;
    errorMessage?: string;
  }) {
    try {
      await this.metaApiLogModel.create({
        workspaceId: params.workspaceId,
        userId: params.userId || null,
        businessAccountId: params.businessAccountId || null,
        phoneNumberId: params.phoneNumberId || null,
        endpointUrl: params.endpointUrl.replace(/access_token=[^&]+/g, 'access_token=REDACTED'),
        httpMethod: params.httpMethod.toUpperCase(),
        requestPayload: params.requestPayload || null,
        responseStatus: params.responseStatus || 200,
        responseData: params.responseData || null,
        errorMessage: params.errorMessage || null,
      });
    } catch (err: any) {
      this.logger.warn(`[WhatsappFlowsService] Failed logging Meta call: ${err.message}`);
    }
  }

  /**
   * Step 1: Create Flow container on Meta Graph API + optionally upload Flow JSON asset
   * POST https://graph.facebook.com/{version}/{WABA_ID}/flows
   */
  async createFlow(
    workspaceId: string,
    dto: CreateWhatsappFlowDto,
    userId?: string,
  ): Promise<WhatsappFlowDocument> {
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace) {
      throw new NotFoundException('Workspace not found');
    }

    const { token, wabaId, phoneNumberId, isMock } = this.resolveWorkspaceCredentials(workspace);
    const version = this.getMetaApiVersion();
    const isDynamic = Boolean(dto.isDynamic || dto.flowJson?.data_api_version);
    const endpointUri = isDynamic
      ? dto.endpointUri?.trim() || this.getDefaultEndpointUrl(workspaceId)
      : null;

    let metaFlowId = `mock_flow_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;

    const createPayload: Record<string, any> = {
      name: dto.name.trim(),
      categories: dto.categories?.length ? dto.categories : ['LEAD_GENERATION'],
    };
    const hasHttpsEndpoint = Boolean(endpointUri && endpointUri.startsWith('https://'));
    if (isDynamic && hasHttpsEndpoint) {
      createPayload.endpoint_uri = endpointUri;
    }

    if (!isMock && token && !wabaId.startsWith('mock_')) {
      const url = `https://graph.facebook.com/${version}/${wabaId}/flows`;
      const res = await this.metaFetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(createPayload),
      });
      const data = (await res.json()) as any;

      await this.logMetaCall({
        workspaceId,
        userId,
        businessAccountId: wabaId,
        phoneNumberId,
        endpointUrl: url,
        httpMethod: 'POST',
        requestPayload: createPayload,
        responseStatus: res.status,
        responseData: data,
        errorMessage: !res.ok || data?.error ? data?.error?.message || 'Failed creating Flow' : undefined,
      });

      if (!res.ok || !data?.id) {
        throw new BadRequestException(
          data?.error?.error_user_msg ||
            data?.error?.message ||
            `Failed to create WhatsApp Flow on Meta (${res.status})`,
        );
      }

      metaFlowId = data.id;
    }

    const flowDoc = await this.flowModel.create({
      workspaceId,
      metaFlowId,
      name: dto.name.trim(),
      categories: dto.categories?.length ? dto.categories : ['LEAD_GENERATION'],
      status: 'DRAFT',
      flowJson: dto.flowJson || {},
      jsonVersion: dto.flowJson?.version || '6.0',
      isDynamic,
      endpointUri,
      dynamicConfig: dto.dynamicConfig || {
        externalDataUrl: null,
        screenData: {},
        nextScreenMap: {},
        authConfig: {},
        operations: {},
      },
      followUpConfig: dto.followUpConfig || {
        confirmationMessage: null,
        leadStatusOnSubmit: 'qualified',
        leadCategory: null,
        tagsToAdd: [],
        triggerAutomationFlowId: null,
        targetWebhookIds: [],
        externalWebhookUrls: [],
        webhookTargets: [],
      },
    });

    // If Flow JSON was supplied on creation, immediately upload to /{FLOW_ID}/assets
    if (dto.flowJson && Object.keys(dto.flowJson).length > 0) {
      return this.uploadFlowAssets(
        workspaceId,
        flowDoc._id.toString(),
        {
          flowJson: dto.flowJson,
          isDynamic,
          endpointUri: endpointUri || undefined,
          dynamicConfig: dto.dynamicConfig,
          followUpConfig: dto.followUpConfig,
        },
        userId,
      );
    }

    await this.auditLogModel.create({
      workspaceId,
      userId: userId || null,
      action: 'whatsapp_flow.created',
      resource: 'WhatsappFlow',
      resourceId: flowDoc._id.toString(),
      details: { metaFlowId, name: dto.name, categories: dto.categories, isDynamic },
    });

    return flowDoc;
  }

  /**
   * Step 2: Upload Flow JSON Definition (Form Schema) to Meta Graph API
   * POST https://graph.facebook.com/{version}/{FLOW_ID}/assets
   * multipart/form-data: name="flow.json", asset_type="FLOW_JSON", file=<Blob>
   */
  async uploadFlowAssets(
    workspaceId: string,
    id: string,
    dto: UpdateFlowAssetsDto,
    userId?: string,
  ): Promise<WhatsappFlowDocument> {
    const flowDoc = await this.flowModel.findOne({ _id: id, workspaceId });
    if (!flowDoc) {
      throw new NotFoundException('WhatsApp Flow not found');
    }

    if (flowDoc.status === 'PUBLISHED') {
      throw new BadRequestException(
        'Published WhatsApp Flows are immutable on Meta. Clone this Flow to create an editable draft.',
      );
    }

    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace) {
      throw new NotFoundException('Workspace not found');
    }

    const { token, wabaId, phoneNumberId, isMock } = this.resolveWorkspaceCredentials(workspace);
    const version = this.getMetaApiVersion();
    const isDynamic = dto.isDynamic !== undefined ? dto.isDynamic : flowDoc.isDynamic;
    const endpointUri = isDynamic
      ? dto.endpointUri?.trim() || flowDoc.endpointUri || this.getDefaultEndpointUrl(workspaceId)
      : flowDoc.endpointUri;
    const hasHttpsEndpoint = env.NODE_ENV !== "production" || Boolean(endpointUri && endpointUri.startsWith('https://'));

    let validationErrors: any[] = [];
    let hardRejectionMessage: string | null = null;

    if (!isMock && token && !flowDoc.metaFlowId.startsWith('mock_')) {
      // Only push endpoint_uri to Meta when it is a public HTTPS URL
      if (isDynamic && hasHttpsEndpoint && endpointUri !== flowDoc.endpointUri) {
        const updateUrl = `https://graph.facebook.com/${version}/${flowDoc.metaFlowId}`;
        await this.metaFetch(updateUrl, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ endpoint_uri: endpointUri }),
        }).catch((e) => this.logger.warn(`[WhatsappFlows] Endpoint URI update warning: ${e.message}`));
      }

      const url = `https://graph.facebook.com/${version}/${flowDoc.metaFlowId}/assets`;
      const formData = new FormData();
      formData.append('name', 'flow.json');
      formData.append('asset_type', 'FLOW_JSON');
      formData.append(
        'file',
        new Blob([JSON.stringify(dto.flowJson, null, 2)], { type: 'application/json' }),
        'flow.json',
      );

      const res = await this.metaFetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
        },
        body: formData,
      });
      const data = (await res.json()) as any;
      validationErrors = Array.isArray(data?.validation_errors)
        ? data.validation_errors
        : Array.isArray(data?.error?.error_data?.validation_errors)
          ? data.error.error_data.validation_errors
          : [];

      const metaErrorMsg = data?.error?.error_user_msg || data?.error?.message || '';
      const savedWithProcessingWarning =
        metaErrorMsg.includes('Flow JSON has been saved') ||
        (Boolean(isDynamic) && !hasHttpsEndpoint);

      await this.logMetaCall({
        workspaceId,
        userId,
        businessAccountId: wabaId,
        phoneNumberId,
        endpointUrl: url,
        httpMethod: 'POST',
        requestPayload: { name: 'flow.json', asset_type: 'FLOW_JSON', screens: dto.flowJson?.screens?.length || 0 },
        responseStatus: res.status,
        responseData: data,
        errorMessage: !res.ok || data?.error ? metaErrorMsg || 'Failed uploading FLOW_JSON' : undefined,
      });

      if (!res.ok || data?.error) {
        if (savedWithProcessingWarning) {
          if (isDynamic && !hasHttpsEndpoint) {
            validationErrors.push({
              error: 'NON_HTTPS_ENDPOINT',
              message:
                'Dynamic Flows require a public HTTPS endpoint_uri for Meta live data_exchange. Draft saved locally; set an HTTPS endpoint URL (or API_PUBLIC_URL) before publishing.',
            });
          } else if (metaErrorMsg) {
            validationErrors.push({
              error: 'META_PROCESSING_WARNING',
              message: metaErrorMsg,
            });
          }
        } else {
          if (metaErrorMsg) {
            validationErrors = [
              { error: 'META_ASSET_REJECTED', message: metaErrorMsg },
              ...validationErrors,
            ];
          }
          hardRejectionMessage = metaErrorMsg || `Meta rejected Flow JSON asset (${res.status})`;
        }
      } else if (isDynamic && !hasHttpsEndpoint) {
        validationErrors.push({
          error: 'NON_HTTPS_ENDPOINT',
          message:
            'Dynamic Flows require a public HTTPS endpoint_uri before publishing to Meta Cloud API.',
        });
      }
    } else if (isDynamic && !hasHttpsEndpoint) {
      validationErrors.push({
        error: 'NON_HTTPS_ENDPOINT',
        message:
          'Dynamic Flows require a public HTTPS endpoint_uri for Meta live data_exchange (current endpoint is non-HTTPS).',
      });
    }

    flowDoc.flowJson = dto.flowJson;
    flowDoc.jsonVersion = dto.flowJson?.version || flowDoc.jsonVersion || '6.0';
    flowDoc.validationErrors = validationErrors;
    flowDoc.isDynamic = Boolean(isDynamic);
    flowDoc.endpointUri = endpointUri || null;
    if (dto.dynamicConfig) {
      flowDoc.dynamicConfig = dto.dynamicConfig;
    }
    if (dto.followUpConfig) {
      flowDoc.followUpConfig = dto.followUpConfig;
    }

    flowDoc.markModified('flowJson');
    flowDoc.markModified('validationErrors');
    flowDoc.markModified('dynamicConfig');
    flowDoc.markModified('followUpConfig');
    await flowDoc.save();

    if (hardRejectionMessage) {
      throw new BadRequestException(hardRejectionMessage);
    }

    return flowDoc;
  }

  /**
   * Updates Flow integration, dynamic operations/auth, and follow-up webhook routing config.
   * Allowed even on PUBLISHED Flows since CRM/API/webhook routing lives in NotifyIQ, not Meta's immutable Flow JSON.
   */
  async updateFlowConfig(
    workspaceId: string,
    id: string,
    dto: UpdateWhatsappFlowConfigDto,
    userId?: string,
  ): Promise<WhatsappFlowDocument> {
    const flowDoc = await this.flowModel.findOne({ _id: id, workspaceId });
    if (!flowDoc) {
      throw new NotFoundException('WhatsApp Flow not found');
    }

    if (dto.isDynamic !== undefined) {
      flowDoc.isDynamic = Boolean(dto.isDynamic);
    }
    if (dto.endpointUri !== undefined) {
      flowDoc.endpointUri = dto.endpointUri?.trim() || null;
    }

    if (dto.dynamicConfig) {
      const currentDyn = flowDoc.dynamicConfig || {};
      flowDoc.dynamicConfig = {
        ...currentDyn,
        ...dto.dynamicConfig,
        ...(dto.dynamicConfig.authConfig !== undefined
          ? { authConfig: { ...(currentDyn.authConfig || {}), ...dto.dynamicConfig.authConfig } }
          : {}),
      };
      flowDoc.markModified('dynamicConfig');
    }

    if (dto.followUpConfig) {
      const currentFollow = flowDoc.followUpConfig || {};
      flowDoc.followUpConfig = {
        ...currentFollow,
        ...dto.followUpConfig,
      };
      flowDoc.markModified('followUpConfig');
    }

    await flowDoc.save();

    await this.auditLogModel
      .create({
        workspaceId,
        userId: userId || null,
        action: 'whatsapp_flow.config_updated',
        resource: 'WhatsappFlow',
        resourceId: flowDoc._id.toString(),
        details: {
          isDynamic: flowDoc.isDynamic,
          hasOperations: Boolean(
            flowDoc.dynamicConfig?.operations &&
              Object.keys(flowDoc.dynamicConfig.operations).length > 0,
          ),
          targetWebhookCount:
            (flowDoc.followUpConfig?.targetWebhookIds?.length || 0) +
            (flowDoc.followUpConfig?.externalWebhookUrls?.length || 0) +
            (flowDoc.followUpConfig?.webhookTargets?.length || 0),
        },
      })
      .catch(() => {});

    return flowDoc;
  }

  /**
   * Step 3: Publish Flow on Meta Graph API
   * POST https://graph.facebook.com/{version}/{FLOW_ID}/publish
   */
  async publishFlow(
    workspaceId: string,
    id: string,
    userId?: string,
  ): Promise<WhatsappFlowDocument> {
    const flowDoc = await this.flowModel.findOne({ _id: id, workspaceId });
    if (!flowDoc) {
      throw new NotFoundException('WhatsApp Flow not found');
    }

    if (flowDoc.status === 'PUBLISHED') {
      return flowDoc;
    }

    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace) {
      throw new NotFoundException('Workspace not found');
    }

    const { token, wabaId, phoneNumberId, isMock } = this.resolveWorkspaceCredentials(workspace);
    const version = this.getMetaApiVersion();

    if (flowDoc.isDynamic && !isMock && !workspace.waba?.flowPublicKey) {
      throw new BadRequestException(
        'Dynamic Flows require uploading an RSA-2048 encryption key first. Click "Setup Dynamic Encryption Key" before publishing.',
      );
    }

    if (!isMock && token && !flowDoc.metaFlowId.startsWith('mock_')) {
      const url = `https://graph.facebook.com/${version}/${flowDoc.metaFlowId}/publish`;
      const res = await this.metaFetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      const data = (await res.json()) as any;

      await this.logMetaCall({
        workspaceId,
        userId,
        businessAccountId: wabaId,
        phoneNumberId,
        endpointUrl: url,
        httpMethod: 'POST',
        responseStatus: res.status,
        responseData: data,
        errorMessage: !res.ok || data?.error ? data?.error?.message || 'Failed publishing Flow' : undefined,
      });

      if (!res.ok || data?.error) {
        throw new BadRequestException(
          data?.error?.error_user_msg ||
            data?.error?.message ||
            `Failed to publish WhatsApp Flow (${res.status})`,
        );
      }
    }

    flowDoc.status = 'PUBLISHED';
    await flowDoc.save();

    await this.auditLogModel.create({
      workspaceId,
      userId: userId || null,
      action: 'whatsapp_flow.published',
      resource: 'WhatsappFlow',
      resourceId: flowDoc._id.toString(),
      details: { metaFlowId: flowDoc.metaFlowId, name: flowDoc.name },
    });

    return flowDoc;
  }

  /**
   * Clones an existing Flow into a new editable DRAFT Flow on Meta
   */
  async cloneFlow(
    workspaceId: string,
    id: string,
    newName?: string,
    userId?: string,
  ): Promise<WhatsappFlowDocument> {
    const sourceFlow = await this.flowModel.findOne({ _id: id, workspaceId });
    if (!sourceFlow) {
      throw new NotFoundException('Source WhatsApp Flow not found');
    }

    const clonedName = newName?.trim() || `${sourceFlow.name} v${Date.now().toString().slice(-4)}`;

    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace) {
      throw new NotFoundException('Workspace not found');
    }

    const { token, wabaId, phoneNumberId, isMock } = this.resolveWorkspaceCredentials(workspace);
    const version = this.getMetaApiVersion();
    let metaFlowId = `mock_flow_clone_${Date.now()}`;

    if (!isMock && token && !wabaId.startsWith('mock_') && !sourceFlow.metaFlowId.startsWith('mock_')) {
      const url = `https://graph.facebook.com/${version}/${wabaId}/flows`;
      const payload: Record<string, any> = {
        name: clonedName,
        categories: sourceFlow.categories,
        clone_flow_id: sourceFlow.metaFlowId,
      };
      if (sourceFlow.isDynamic && sourceFlow.endpointUri) {
        payload.endpoint_uri = sourceFlow.endpointUri;
      }

      const res = await this.metaFetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as any;

      await this.logMetaCall({
        workspaceId,
        userId,
        businessAccountId: wabaId,
        phoneNumberId,
        endpointUrl: url,
        httpMethod: 'POST',
        requestPayload: payload,
        responseStatus: res.status,
        responseData: data,
        errorMessage: !res.ok || data?.error ? data?.error?.message || 'Failed cloning Flow' : undefined,
      });

      if (!res.ok || !data?.id) {
        throw new BadRequestException(
          data?.error?.error_user_msg || data?.error?.message || 'Failed to clone WhatsApp Flow on Meta',
        );
      }
      metaFlowId = data.id;
    }

    return this.flowModel.create({
      workspaceId,
      metaFlowId,
      name: clonedName,
      categories: [...sourceFlow.categories],
      status: 'DRAFT',
      flowJson: JSON.parse(JSON.stringify(sourceFlow.flowJson || {})),
      jsonVersion: sourceFlow.jsonVersion,
      isDynamic: sourceFlow.isDynamic,
      endpointUri: sourceFlow.endpointUri,
      dynamicConfig: JSON.parse(JSON.stringify(sourceFlow.dynamicConfig || {})),
      followUpConfig: JSON.parse(JSON.stringify(sourceFlow.followUpConfig || {})),
      clonedFromMetaFlowId: sourceFlow.metaFlowId,
    });
  }

  /**
   * Lists workspace WhatsApp Flows with submission metrics
   */
  async listFlows(workspaceId: string): Promise<any[]> {
    const flows = await this.flowModel.find({ workspaceId }).sort({ createdAt: -1 }).lean();
    if (!flows.length) return [];

    const submissionCounts = await this.submissionModel.aggregate([
      { $match: { workspaceId } },
      { $group: { _id: '$whatsappFlowId', count: { $sum: 1 } } },
    ]);
    const countMap = new Map(
      submissionCounts.map((c) => [c._id?.toString(), c.count]),
    );

    return flows.map((f) => ({
      ...f,
      submissionCount: countMap.get(f._id.toString()) || 0,
    }));
  }

  async getFlowById(workspaceId: string, id: string): Promise<WhatsappFlowDocument> {
    const flowDoc = await this.flowModel.findOne({ _id: id, workspaceId });
    if (!flowDoc) {
      throw new NotFoundException('WhatsApp Flow not found');
    }
    return flowDoc;
  }

  /**
   * Syncs Flows & Meta status/preview URLs from GET /{WABA_ID}/flows
   */
  async syncFromMeta(workspaceId: string): Promise<any[]> {
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace) {
      throw new NotFoundException('Workspace not found');
    }

    const { token, wabaId, isMock } = this.resolveWorkspaceCredentials(workspace);
    const version = this.getMetaApiVersion();

    if (!isMock && token && !wabaId.startsWith('mock_')) {
      const url = `https://graph.facebook.com/${version}/${wabaId}/flows?fields=id,name,categories,status,validation_errors,endpoint_uri,preview.invalidate(false)`;
      const res = await this.metaFetch(url, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json()) as any;

      if (!res.ok) {
        throw new BadRequestException(data?.error?.message || 'Failed syncing Flows from Meta Graph API');
      }

      const remoteFlows = Array.isArray(data?.data) ? data.data : [];
      for (const rf of remoteFlows) {
        let fetchedFlowJson: Record<string, any> | null = null;
        try {
          const assetsUrl = `https://graph.facebook.com/${version}/${rf.id}/assets`;
          const assetsRes = await this.metaFetch(assetsUrl, {
            method: 'GET',
            headers: { Authorization: `Bearer ${token}` },
          });
          const assetsData: any = await assetsRes.json().catch(() => ({}));
          const flowJsonAsset = Array.isArray(assetsData?.data)
            ? assetsData.data.find((a: any) => a?.asset_type === 'FLOW_JSON' && a?.download_url)
            : null;
          if (flowJsonAsset?.download_url) {
            const downloadRes = await this.metaFetch(flowJsonAsset.download_url, { method: 'GET' });
            if (downloadRes.ok) {
              const parsed = await downloadRes.json().catch(() => null);
              if (parsed && typeof parsed === 'object') {
                fetchedFlowJson = parsed;
              }
            }
          }
        } catch (assetErr: any) {
          this.logger.warn(`Failed to download FLOW_JSON asset for ${rf.id}: ${assetErr?.message}`);
        }

        const setFields: Record<string, any> = {
          name: rf.name,
          categories: rf.categories || ['OTHER'],
          status: (rf.status as WhatsappFlowStatus) || 'DRAFT',
          validationErrors: rf.validation_errors || [],
          endpointUri: rf.endpoint_uri || null,
          isDynamic: Boolean(rf.endpoint_uri || fetchedFlowJson?.data_api_version),
          previewUrl: rf.preview?.preview_url || null,
          previewExpiresAt: rf.preview?.expires_at ? new Date(rf.preview.expires_at) : null,
        };
        if (fetchedFlowJson) {
          setFields.flowJson = fetchedFlowJson;
          if (fetchedFlowJson.version) {
            setFields.jsonVersion = fetchedFlowJson.version;
          }
        }

        await this.flowModel.findOneAndUpdate(
          { workspaceId, metaFlowId: rf.id },
          {
            $set: setFields,
            $setOnInsert: {
              workspaceId,
              metaFlowId: rf.id,
              ...(fetchedFlowJson ? {} : { flowJson: {} }),
            },
          },
          { upsert: true, new: true },
        );
      }
    }

    return this.listFlows(workspaceId);
  }

  async deleteOrDeprecateFlow(workspaceId: string, id: string): Promise<{ success: boolean; action: string }> {
    const flowDoc = await this.flowModel.findOne({ _id: id, workspaceId });
    if (!flowDoc) {
      throw new NotFoundException('WhatsApp Flow not found');
    }

    const workspace = await this.workspaceModel.findById(workspaceId);
    if (workspace) {
      const { token, isMock } = this.resolveWorkspaceCredentials(workspace);
      const version = this.getMetaApiVersion();

      if (!isMock && token && !flowDoc.metaFlowId.startsWith('mock_')) {
        if (flowDoc.status === 'PUBLISHED') {
          const deprecateUrl = `https://graph.facebook.com/${version}/${flowDoc.metaFlowId}/deprecate`;
          await this.metaFetch(deprecateUrl, {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}` },
          });
          flowDoc.status = 'DEPRECATED';
          await flowDoc.save();
          return { success: true, action: 'deprecated' };
        } else {
          const deleteUrl = `https://graph.facebook.com/${version}/${flowDoc.metaFlowId}`;
          await this.metaFetch(deleteUrl, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${token}` },
          });
        }
      }
    }

    await this.flowModel.deleteOne({ _id: id, workspaceId });
    return { success: true, action: 'deleted' };
  }

  /**
   * Dynamic Flows: Generate RSA-2048 key pair and upload Public Key to Meta:
   * POST https://graph.facebook.com/{version}/{PHONE_NUMBER_ID}/whatsapp_business_encryption
   */
  async setupDynamicEncryption(
    workspaceId: string,
    userId?: string,
  ): Promise<{ publicKey: string; uploadedAt: Date; endpointUrl: string }> {
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace) {
      throw new NotFoundException('Workspace not found');
    }

    const { token, wabaId, phoneNumberId, isMock } = this.resolveWorkspaceCredentials(workspace);
    if (!phoneNumberId && !isMock) {
      throw new BadRequestException('Active WhatsApp Phone Number ID is required to upload encryption key.');
    }

    const { publicKey, privateKey } = generateRsaKeyPairPem();
    const version = this.getMetaApiVersion();

    if (!isMock && token && phoneNumberId && !phoneNumberId.startsWith('mock_')) {
      const url = `https://graph.facebook.com/${version}/${phoneNumberId}/whatsapp_business_encryption`;
      const formBody = new URLSearchParams({
        business_public_key: publicKey,
      });
      const res = await this.metaFetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: formBody.toString(),
      });
      const data = (await res.json()) as any;

      await this.logMetaCall({
        workspaceId,
        userId,
        businessAccountId: wabaId,
        phoneNumberId,
        endpointUrl: url,
        httpMethod: 'POST',
        requestPayload: { business_public_key: 'RSA-2048 PUBLIC KEY' },
        responseStatus: res.status,
        responseData: data,
        errorMessage: !res.ok || data?.error ? data?.error?.message || 'Encryption upload failed' : undefined,
      });

      if (!res.ok || data?.error) {
        throw new BadRequestException(
          data?.error?.error_user_msg ||
            data?.error?.message ||
            'Failed uploading Dynamic Flow RSA public key to Meta',
        );
      }
    }

    const uploadedAt = new Date();
    const encryptedPrivateKey = encrypt(privateKey);
    if (!workspace.waba) {
      workspace.waba = {};
    }
    workspace.waba.flowPublicKey = publicKey;
    workspace.waba.flowPrivateKey = encryptedPrivateKey;
    workspace.waba.flowPublicKeyUploadedAt = uploadedAt;

    if (typeof this.workspaceModel.findByIdAndUpdate === 'function') {
      await this.workspaceModel.findByIdAndUpdate(workspaceId, {
        $set: {
          'waba.flowPublicKey': publicKey,
          'waba.flowPrivateKey': encryptedPrivateKey,
          'waba.flowPublicKeyUploadedAt': uploadedAt,
        },
      });
    } else {
      workspace.markModified('waba');
      await workspace.save();
    }

    await this.auditLogModel.create({
      workspaceId,
      userId: userId || null,
      action: 'whatsapp_flow.encryption_key_rotated',
      resource: 'Workspace',
      resourceId: workspaceId,
      details: { phoneNumberId, uploadedAt },
    });

    return {
      publicKey,
      uploadedAt,
      endpointUrl: this.getDefaultEndpointUrl(workspaceId),
    };
  }

  async getEncryptionStatus(workspaceId: string) {
    const workspace = await this.workspaceModel.findById(workspaceId).lean();
    if (!workspace) {
      throw new NotFoundException('Workspace not found');
    }

    return {
      configured: Boolean(workspace.waba?.flowPublicKey && workspace.waba?.flowPrivateKey),
      publicKey: workspace.waba?.flowPublicKey || null,
      uploadedAt: workspace.waba?.flowPublicKeyUploadedAt || null,
      endpointUrl: this.getDefaultEndpointUrl(workspaceId),
    };
  }

  /**
   * Live-tests an external operation (with optional 2-step login_token auth, SSRF protection,
   * interpolation, response mapping including Dropdown/Radio array projections, and extractedPaths)
   * without throwing 500 on 4xx/network failures.
   */
  async testOperation(
    workspaceId: string,
    dto: TestFlowOperationDto,
    flowId?: string,
  ): Promise<TestFlowOperationResult> {
    let flowDoc: WhatsappFlowDocument | null = null;
    if (flowId) {
      flowDoc = await this.getFlowById(workspaceId, flowId);
    }

    const screenKey = dto.screen?.trim() || (dto.action === 'INIT' ? 'INIT' : '');
    const savedOp =
      screenKey && flowDoc?.dynamicConfig?.operations
        ? flowDoc.dynamicConfig.operations[screenKey]
        : undefined;

    const inlineOp: Partial<ExternalFlowOperationConfig> = {
      ...(dto.method ? { method: dto.method.toUpperCase() as any } : {}),
      ...(dto.url ? { url: dto.url } : {}),
      ...(dto.authType ? { authType: dto.authType } : {}),
      ...(dto.authToken !== undefined ? { authToken: dto.authToken } : {}),
      ...(dto.apiKeyHeader !== undefined ? { apiKeyHeader: dto.apiKeyHeader } : {}),
      ...(dto.apiKeyValue !== undefined ? { apiKeyValue: dto.apiKeyValue } : {}),
      ...(dto.basicUsername !== undefined ? { basicUsername: dto.basicUsername } : {}),
      ...(dto.basicPassword !== undefined ? { basicPassword: dto.basicPassword } : {}),
      ...(dto.loginUrl !== undefined ? { loginUrl: dto.loginUrl } : {}),
      ...(dto.loginMethod ? { loginMethod: dto.loginMethod.toUpperCase() as any } : {}),
      ...(dto.loginHeaders !== undefined ? { loginHeaders: dto.loginHeaders } : {}),
      ...(dto.loginBody !== undefined ? { loginBody: dto.loginBody } : {}),
      ...(dto.loginTokenPath !== undefined ? { loginTokenPath: dto.loginTokenPath } : {}),
      ...(dto.loginHeaderName !== undefined ? { loginHeaderName: dto.loginHeaderName } : {}),
      ...(dto.loginTokenPrefix !== undefined ? { loginTokenPrefix: dto.loginTokenPrefix } : {}),
      ...(dto.headers !== undefined ? { headers: dto.headers } : {}),
      ...(dto.queryParams !== undefined ? { queryParams: dto.queryParams } : {}),
      ...(dto.body !== undefined ? { body: dto.body } : {}),
      ...(dto.timeoutMs !== undefined ? { timeoutMs: dto.timeoutMs } : {}),
      ...(dto.responseMapping !== undefined ? { responseMapping: dto.responseMapping } : {}),
      ...(dto.nextScreen !== undefined ? { nextScreen: dto.nextScreen } : {}),
    };

    const operation: ExternalFlowOperationConfig = {
      ...(savedOp || {}),
      ...(dto.operation || {}),
      ...inlineOp,
      url: String(inlineOp.url || dto.operation?.url || savedOp?.url || ''),
    };

    const authConfig: ExternalFlowAuthConfig = {
      ...(flowDoc?.dynamicConfig?.authConfig || {}),
      ...(dto.authConfig || {}),
    };

    const sampleData = {
      ...(dto.sampleVariables || {}),
      ...(dto.sampleData || {}),
    };
    const sampleContext = dto.sampleContext || {};
    const sampleContact = dto.sampleContact || {};

    return this.executeExternalOperation(operation, authConfig, {
      data: sampleData,
      context: sampleContext,
      contact: sampleContact,
      vars: { ...sampleContext, ...sampleData },
    });
  }

  /**
   * Executes an external HTTP operation for a Dynamic Flow screen (INIT or data_exchange),
   * supporting optional 2-step login->token authentication, SSRF validation, manual redirect handling,
   * {{data.*}}/{{context.*}}/{{contact.*}} interpolation, and array/scalar response mapping.
   */
  private async executeExternalOperation(
    operation: ExternalFlowOperationConfig,
    flowAuthConfig: ExternalFlowAuthConfig | undefined,
    opCtx: {
      data: Record<string, any>;
      context: Record<string, any>;
      contact: Record<string, any>;
      vars: Record<string, any>;
    },
  ): Promise<TestFlowOperationResult> {
    const startTime = Date.now();
    const method = String(operation?.method || 'GET').toUpperCase();
    const rawUrl = this.interpolateTemplateString(String(operation?.url || ''), opCtx).trim();

    if (!rawUrl) {
      return {
        ok: false,
        statusCode: null,
        latencyMs: Date.now() - startTime,
        method,
        url: '',
        rawResponse: null,
        rawBody: '',
        mappedScreenData: {},
        extractedPaths: [],
        nextScreen: operation?.nextScreen,
        error: 'Operation URL is required',
      };
    }

    let finalUrl = rawUrl;
    try {
      const parsed = new URL(rawUrl);
      if (operation.queryParams && typeof operation.queryParams === 'object') {
        for (const [k, v] of Object.entries(operation.queryParams)) {
          if (k) {
            parsed.searchParams.set(k, this.interpolateTemplateString(String(v ?? ''), opCtx));
          }
        }
      }
      finalUrl = parsed.toString();
      await assertSafeExternalUrl(finalUrl);
    } catch (err: any) {
      return {
        ok: false,
        statusCode: null,
        latencyMs: Date.now() - startTime,
        method,
        url: finalUrl,
        rawResponse: null,
        rawBody: '',
        mappedScreenData: {},
        extractedPaths: [],
        nextScreen: operation?.nextScreen,
        error: err?.message || 'Invalid or blocked external URL',
      };
    }

    const effectiveAuth: ExternalFlowAuthConfig = operation.authType
      ? { ...(flowAuthConfig || {}), ...operation }
      : { ...(flowAuthConfig || {}), ...operation, authType: flowAuthConfig?.authType || 'none' };

    const headers: Record<string, string> = {
      Accept: 'application/json',
    };
    if (flowAuthConfig?.headers && typeof flowAuthConfig.headers === 'object') {
      for (const [k, v] of Object.entries(flowAuthConfig.headers)) {
        if (k) headers[k] = this.interpolateTemplateString(String(v ?? ''), opCtx);
      }
    }
    if (operation.headers && typeof operation.headers === 'object') {
      for (const [k, v] of Object.entries(operation.headers)) {
        if (k) headers[k] = this.interpolateTemplateString(String(v ?? ''), opCtx);
      }
    }

    const timeoutMs = Math.min(Math.max(Number(operation.timeoutMs) || 10000, 500), 30000);
    let authStep: TestFlowOperationResult['authStep'];

    const authType = effectiveAuth.authType || 'none';
    if (authType === 'login_token') {
      const loginResult = await this.performLoginTokenAuth(effectiveAuth, opCtx, timeoutMs);
      authStep = loginResult.authStep;
      if (!loginResult.ok || !loginResult.token) {
        return {
          ok: false,
          statusCode: loginResult.authStep.statusCode,
          latencyMs: Date.now() - startTime,
          method,
          url: finalUrl,
          rawResponse: loginResult.rawResponse ?? null,
          rawBody: loginResult.rawBody ?? '',
          mappedScreenData: {},
          extractedPaths: [],
          nextScreen: operation?.nextScreen,
          authStep,
          error: loginResult.authStep.error || '2-step login token authentication failed',
        };
      }
      const headerName = (effectiveAuth.loginHeaderName || 'Authorization').trim();
      const rawPrefix =
        effectiveAuth.loginTokenPrefix !== undefined ? effectiveAuth.loginTokenPrefix : 'Bearer';
      const prefix = rawPrefix === 'none' ? '' : rawPrefix.trim();
      headers[headerName] = prefix ? `${prefix} ${loginResult.token}` : loginResult.token;
    } else if (authType === 'bearer' && effectiveAuth.authToken) {
      headers['Authorization'] = `Bearer ${this.interpolateTemplateString(String(effectiveAuth.authToken), opCtx)}`;
    } else if (authType === 'api_key') {
      const headerName = (effectiveAuth.apiKeyHeader || 'x-api-key').trim();
      const keyVal = this.interpolateTemplateString(
        String(effectiveAuth.apiKeyValue || effectiveAuth.authToken || ''),
        opCtx,
      );
      if (keyVal) {
        headers[headerName] = keyVal;
      }
    } else if (authType === 'basic') {
      const user = this.interpolateTemplateString(String(effectiveAuth.basicUsername || ''), opCtx);
      const pass = this.interpolateTemplateString(String(effectiveAuth.basicPassword || ''), opCtx);
      headers['Authorization'] = `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`;
    } else if (authType === 'custom' && effectiveAuth.apiKeyHeader) {
      const headerName = String(effectiveAuth.apiKeyHeader).trim();
      const keyVal = this.interpolateTemplateString(
        String(effectiveAuth.apiKeyValue || effectiveAuth.authToken || ''),
        opCtx,
      );
      if (headerName && keyVal && !headers[headerName]) {
        headers[headerName] = keyVal;
      }
    }

    let requestBody: string | undefined;
    if (
      !['GET', 'HEAD'].includes(method) &&
      operation.body !== undefined &&
      operation.body !== null &&
      operation.body !== ''
    ) {
      if (typeof operation.body === 'object') {
        requestBody = JSON.stringify(this.interpolateTemplateValue(operation.body, opCtx));
        if (!Object.keys(headers).some((k) => k.toLowerCase() === 'content-type')) {
          headers['Content-Type'] = 'application/json';
        }
      } else {
        requestBody = this.interpolateTemplateString(String(operation.body), opCtx);
        if (
          !Object.keys(headers).some((k) => k.toLowerCase() === 'content-type') &&
          (requestBody.trim().startsWith('{') || requestBody.trim().startsWith('['))
        ) {
          headers['Content-Type'] = 'application/json';
        }
      }
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    let statusCode: number | null = null;
    let ok = false;
    let rawBody = '';
    let parsedData: any = null;
    let error: string | undefined;

    try {
      const response = await fetch(finalUrl, {
        method,
        headers,
        body: requestBody,
        redirect: 'manual',
        signal: controller.signal,
      });

      statusCode = response.status;
      if (statusCode >= 300 && statusCode < 400) {
        ok = false;
        rawBody = typeof response.text === 'function' ? await response.text().catch(() => '') : '';
        parsedData = this.safeJsonParse(rawBody, rawBody);
        error = `Redirect (${statusCode}) blocked for security`;
      } else {
        ok = response.ok;
        if (typeof response.text === 'function') {
          rawBody = await response.text();
          parsedData = this.safeJsonParse(rawBody, rawBody);
        } else if (typeof response.json === 'function') {
          parsedData = await response.json();
          rawBody = JSON.stringify(parsedData);
        }
        if (!ok) {
          error = `HTTP ${statusCode}`;
        }
      }
    } catch (err: any) {
      error =
        err?.name === 'AbortError'
          ? `Timeout after ${timeoutMs}ms`
          : err?.message || 'External operation request failed';
    } finally {
      clearTimeout(timer);
    }

    const mappedScreenData = this.applyResponseMapping(parsedData, operation.responseMapping, {
      ok,
      statusCode,
      data: parsedData,
      rawBody,
    });
    const extractedPaths = this.extractJsonLeafPaths(parsedData, 40);

    return {
      ok,
      statusCode,
      latencyMs: Date.now() - startTime,
      method,
      url: finalUrl,
      rawResponse: parsedData,
      rawBody,
      mappedScreenData,
      extractedPaths,
      nextScreen: operation.nextScreen,
      ...(authStep ? { authStep } : {}),
      ...(error ? { error } : {}),
    };
  }

  private async performLoginTokenAuth(
    authConfig: ExternalFlowAuthConfig,
    opCtx: {
      data: Record<string, any>;
      context: Record<string, any>;
      contact: Record<string, any>;
      vars: Record<string, any>;
    },
    timeoutMs: number,
  ): Promise<{
    ok: boolean;
    token?: string;
    rawResponse?: any;
    rawBody?: string;
    authStep: NonNullable<TestFlowOperationResult['authStep']>;
  }> {
    const rawLoginUrl = this.interpolateTemplateString(String(authConfig.loginUrl || ''), opCtx).trim();
    if (!rawLoginUrl) {
      return {
        ok: false,
        authStep: {
          ok: false,
          statusCode: null,
          url: '',
          tokenExtracted: false,
          error: 'loginUrl is required for login_token authentication',
        },
      };
    }

    try {
      await assertSafeExternalUrl(rawLoginUrl);
    } catch (err: any) {
      return {
        ok: false,
        authStep: {
          ok: false,
          statusCode: null,
          url: rawLoginUrl,
          tokenExtracted: false,
          error: err?.message || 'Blocked loginUrl',
        },
      };
    }

    const loginMethod = String(authConfig.loginMethod || 'POST').toUpperCase();
    const loginHeaders: Record<string, string> = {
      Accept: 'application/json',
    };
    if (authConfig.loginHeaders && typeof authConfig.loginHeaders === 'object') {
      for (const [k, v] of Object.entries(authConfig.loginHeaders)) {
        if (k) loginHeaders[k] = this.interpolateTemplateString(String(v ?? ''), opCtx);
      }
    }

    let loginBodyStr: string | undefined;
    if (!['GET', 'HEAD'].includes(loginMethod) && authConfig.loginBody !== undefined && authConfig.loginBody !== '') {
      if (typeof authConfig.loginBody === 'object') {
        loginBodyStr = JSON.stringify(this.interpolateTemplateValue(authConfig.loginBody, opCtx));
        if (!Object.keys(loginHeaders).some((k) => k.toLowerCase() === 'content-type')) {
          loginHeaders['Content-Type'] = 'application/json';
        }
      } else {
        loginBodyStr = this.interpolateTemplateString(String(authConfig.loginBody), opCtx);
        if (
          !Object.keys(loginHeaders).some((k) => k.toLowerCase() === 'content-type') &&
          (loginBodyStr.trim().startsWith('{') || loginBodyStr.trim().startsWith('['))
        ) {
          loginHeaders['Content-Type'] = 'application/json';
        }
      }
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetch(rawLoginUrl, {
        method: loginMethod,
        headers: loginHeaders,
        body: loginBodyStr,
        redirect: 'manual',
        signal: controller.signal,
      });

      if (res.status >= 300 && res.status < 400) {
        return {
          ok: false,
          authStep: {
            ok: false,
            statusCode: res.status,
            url: rawLoginUrl,
            tokenExtracted: false,
            error: `Login URL returned redirect (${res.status}), blocked for security`,
          },
        };
      }

      let rawBody = '';
      let parsed: any = null;
      if (typeof res.text === 'function') {
        rawBody = await res.text();
        parsed = this.safeJsonParse(rawBody, rawBody);
      } else if (typeof res.json === 'function') {
        parsed = await res.json();
        rawBody = JSON.stringify(parsed);
      }

      if (!res.ok) {
        return {
          ok: false,
          rawResponse: parsed,
          rawBody,
          authStep: {
            ok: false,
            statusCode: res.status,
            url: rawLoginUrl,
            tokenExtracted: false,
            error: `Login endpoint returned HTTP ${res.status}`,
          },
        };
      }

      const candidatePaths = authConfig.loginTokenPath?.trim()
        ? [authConfig.loginTokenPath.trim()]
        : ['access_token', 'token', 'data.access_token', 'data.token', 'jwt'];

      let extractedToken: any;
      for (const pathExpr of candidatePaths) {
        extractedToken = this.resolveJsonPath(parsed, pathExpr);
        if (extractedToken !== undefined && extractedToken !== null && String(extractedToken).trim() !== '') {
          break;
        }
      }

      if (extractedToken === undefined || extractedToken === null || String(extractedToken).trim() === '') {
        return {
          ok: false,
          rawResponse: parsed,
          rawBody,
          authStep: {
            ok: false,
            statusCode: res.status,
            url: rawLoginUrl,
            tokenExtracted: false,
            error: `Token not found in login response at "${candidatePaths.join(', ')}"`,
          },
        };
      }

      return {
        ok: true,
        token: String(extractedToken).trim(),
        rawResponse: parsed,
        rawBody,
        authStep: {
          ok: true,
          statusCode: res.status,
          url: rawLoginUrl,
          tokenExtracted: true,
        },
      };
    } catch (err: any) {
      return {
        ok: false,
        authStep: {
          ok: false,
          statusCode: null,
          url: rawLoginUrl,
          tokenExtracted: false,
          error: err?.name === 'AbortError' ? `Login timeout after ${timeoutMs}ms` : err?.message || 'Login request failed',
        },
      };
    } finally {
      clearTimeout(timer);
    }
  }

  private safeJsonParse(raw: string, fallback: any): any {
    if (!raw || typeof raw !== 'string') return fallback;
    try {
      return JSON.parse(raw);
    } catch {
      return fallback;
    }
  }

  private resolveJsonPath(obj: any, pathExpr: string): any {
    if (obj === null || obj === undefined || !pathExpr) return undefined;
    const normalized = String(pathExpr).trim().replace(/^\$\.?/, '');
    if (!normalized) return obj;

    const tokens = normalized
      .replace(/\[(\d+)\]/g, '.$1')
      .split('.')
      .filter(Boolean);

    let curr = obj;
    for (const seg of tokens) {
      if (curr === null || curr === undefined) return undefined;
      curr = curr[seg];
    }
    return curr;
  }

  private applyResponseMapping(
    parsedData: any,
    responseMapping: Record<string, any> | undefined,
    snapshot: Record<string, any>,
  ): Record<string, any> {
    const mapped: Record<string, any> = {};
    if (!responseMapping || typeof responseMapping !== 'object') {
      return mapped;
    }

    for (const [targetKey, spec] of Object.entries(responseMapping)) {
      if (!targetKey || spec === undefined || spec === null || spec === '') continue;

      // Object-based array projection: { path: 'data.products', map: { id: 'sku', title: 'name' } }
      if (typeof spec === 'object' && !Array.isArray(spec)) {
        const arrPath = String(spec.path || spec._path || '').trim();
        const itemMap = spec.map || spec.itemMapping;
        if (arrPath) {
          const sourceList = this.resolveJsonPath(parsedData, arrPath);
          if (Array.isArray(sourceList)) {
            if (itemMap && typeof itemMap === 'object') {
              mapped[targetKey] = sourceList.map((item) => {
                const row: Record<string, any> = {};
                for (const [outField, itemPath] of Object.entries(itemMap)) {
                  const val = this.resolveJsonPath(item, String(itemPath));
                  if (val !== undefined) row[outField] = val;
                }
                return row;
              });
            } else {
              mapped[targetKey] = sourceList;
            }
          }
        }
        continue;
      }

      const expr = String(spec).trim();
      if (!expr) continue;

      // Array projection syntax: "products[].{id:sku,title:name,description:price}" or "items[]->{id:id,title:title}"
      const projMatch = expr.match(/^([^\[]*)\[\]\s*(?:->|\.)\s*\{([^}]+)\}$/);
      if (projMatch) {
        const arrPath = projMatch[1].replace(/\.$/, '').trim();
        const fieldsExpr = projMatch[2];
        const sourceList = arrPath ? this.resolveJsonPath(parsedData, arrPath) : parsedData;
        if (Array.isArray(sourceList)) {
          const pairs = fieldsExpr
            .split(',')
            .map((part) => part.trim())
            .filter(Boolean)
            .map((part) => {
              const colonIdx = part.indexOf(':');
              if (colonIdx === -1) return [part, part] as const;
              return [part.slice(0, colonIdx).trim(), part.slice(colonIdx + 1).trim()] as const;
            });

          mapped[targetKey] = sourceList.map((item) => {
            const row: Record<string, any> = {};
            for (const [outField, itemPath] of pairs) {
              const val = this.resolveJsonPath(item, itemPath);
              if (val !== undefined) {
                row[outField] = val;
              }
            }
            return row;
          });
        } else {
          mapped[targetKey] = [];
        }
        continue;
      }

      let extracted = this.resolveJsonPath(parsedData, expr);
      if (extracted === undefined) {
        extracted = this.resolveJsonPath(snapshot, expr);
      }
      if (extracted !== undefined) {
        mapped[targetKey] = extracted;
      }
    }

    return mapped;
  }

  private interpolateTemplateString(
    template: string,
    ctx: {
      data: Record<string, any>;
      context: Record<string, any>;
      contact: Record<string, any>;
      vars: Record<string, any>;
    },
  ): string {
    if (!template || typeof template !== 'string') return '';
    return template.replace(/\{\{([^}]+)\}\}/g, (_match, rawExpr: string) => {
      const expr = rawExpr.trim();
      if (!expr) return '';

      if (expr.startsWith('data.')) {
        const val = this.resolveJsonPath(ctx.data, expr.slice(5));
        return val !== undefined && val !== null ? String(val) : '';
      }
      if (expr.startsWith('context.')) {
        const val = this.resolveJsonPath(ctx.context, expr.slice(8));
        return val !== undefined && val !== null ? String(val) : '';
      }
      if (expr.startsWith('contact.')) {
        const val = this.resolveJsonPath(ctx.contact, expr.slice(8));
        return val !== undefined && val !== null ? String(val) : '';
      }
      if (expr.startsWith('vars.')) {
        const val = this.resolveJsonPath(ctx.vars, expr.slice(5));
        return val !== undefined && val !== null ? String(val) : '';
      }

      const fallback =
        this.resolveJsonPath(ctx.data, expr) ??
        this.resolveJsonPath(ctx.context, expr) ??
        this.resolveJsonPath(ctx.contact, expr) ??
        this.resolveJsonPath(ctx.vars, expr);
      return fallback !== undefined && fallback !== null ? String(fallback) : '';
    });
  }

  private interpolateTemplateValue(
    val: any,
    ctx: {
      data: Record<string, any>;
      context: Record<string, any>;
      contact: Record<string, any>;
      vars: Record<string, any>;
    },
  ): any {
    if (typeof val === 'string') return this.interpolateTemplateString(val, ctx);
    if (Array.isArray(val)) return val.map((item) => this.interpolateTemplateValue(item, ctx));
    if (val && typeof val === 'object') {
      const out: Record<string, any> = {};
      for (const [k, v] of Object.entries(val)) {
        out[k] = this.interpolateTemplateValue(v, ctx);
      }
      return out;
    }
    return val;
  }

  private extractJsonLeafPaths(data: any, maxPaths = 40): ExtractedFlowJsonPath[] {
    const results: ExtractedFlowJsonPath[] = [];
    const usedKeys = new Set<string>();
    if (data === undefined || data === null) return results;

    const toSuggestedKey = (path: string): string => {
      let key = path
        .replace(/\[\d+\]/g, '')
        .replace(/\.+/g, '_')
        .replace(/[^a-zA-Z0-9_]+/g, '_')
        .replace(/^_+|_+$/g, '');
      if (!key) key = 'value';
      if (/^\d/.test(key)) key = `item_${key}`;
      if (!usedKeys.has(key)) {
        usedKeys.add(key);
        return key;
      }
      let idx = 2;
      while (usedKeys.has(`${key}_${idx}`)) idx++;
      const unique = `${key}_${idx}`;
      usedKeys.add(unique);
      return unique;
    };

    const formatPreview = (val: any): string => {
      if (val === null) return 'null';
      if (typeof val === 'string') {
        const clipped = val.length > 77 ? `${val.slice(0, 77)}...` : val;
        return JSON.stringify(clipped);
      }
      if (typeof val === 'number' || typeof val === 'boolean') return String(val);
      if (Array.isArray(val)) return `[${val.length} items]`;
      return '{}';
    };

    const pushLeaf = (path: string, value: any, type: ExtractedFlowJsonPath['type']) => {
      if (results.length >= maxPaths || !path) return;
      results.push({
        path,
        suggestedKey: toSuggestedKey(path),
        preview: formatPreview(value),
        type,
      });
    };

    const visit = (node: any, prefix: string, depth: number) => {
      if (results.length >= maxPaths || depth > 8) return;
      if (node === null) {
        pushLeaf(prefix, null, 'null');
        return;
      }
      if (typeof node !== 'object') {
        const t = typeof node;
        if (t === 'string' || t === 'number' || t === 'boolean') {
          pushLeaf(prefix, node, t);
        }
        return;
      }
      if (Array.isArray(node)) {
        if (prefix) {
          pushLeaf(prefix, node, 'array');
        }
        const limit = Math.min(node.length, 3);
        for (let i = 0; i < limit && results.length < maxPaths; i++) {
          const itemPath = prefix ? `${prefix}[${i}]` : `[${i}]`;
          visit(node[i], itemPath, depth + 1);
        }
        return;
      }
      const entries = Object.entries(node);
      if (entries.length === 0) {
        pushLeaf(prefix, {}, 'object');
        return;
      }
      for (const [k, v] of entries) {
        if (results.length >= maxPaths) break;
        const nextPath = prefix ? `${prefix}.${k}` : k;
        visit(v, nextPath, depth + 1);
      }
    };

    visit(data, '', 0);
    return results;
  }

  private resolveMergedWebhookTargets(
    event: 'whatsapp_flow.submitted' | 'whatsapp_flow.dispatched',
    sources: Array<{
      targetWebhookIds?: string[];
      externalWebhookUrls?: string[];
      webhookTargets?: WhatsappFlowWebhookTarget[];
    } | null | undefined>,
  ): {
    targetWebhookIds: string[];
    externalWebhookUrls: string[];
    externalWebhookSecret?: string;
    nameById: Map<string, string>;
    nameByUrl: Map<string, string>;
  } {
    const idSet = new Set<string>();
    const urlSet = new Set<string>();
    const nameById = new Map<string, string>();
    const nameByUrl = new Map<string, string>();
    let externalWebhookSecret: string | undefined;

    for (const src of sources) {
      if (!src) continue;
      if (Array.isArray(src.targetWebhookIds)) {
        for (const id of src.targetWebhookIds) {
          const clean = String(id || '').trim();
          if (clean) idSet.add(clean);
        }
      }
      if (Array.isArray(src.externalWebhookUrls)) {
        for (const u of src.externalWebhookUrls) {
          const clean = String(u || '').trim();
          if (clean) urlSet.add(clean);
        }
      }
      if (Array.isArray(src.webhookTargets)) {
        for (const wt of src.webhookTargets) {
          if (!wt) continue;
          const allowed =
            !Array.isArray(wt.events) ||
            wt.events.length === 0 ||
            wt.events.includes('*') ||
            wt.events.includes(event);
          if (!allowed) continue;

          if (wt.id?.trim()) {
            const wid = wt.id.trim();
            idSet.add(wid);
            if (wt.name?.trim()) nameById.set(wid, wt.name.trim());
          }
          if (wt.url?.trim()) {
            const wurl = wt.url.trim();
            urlSet.add(wurl);
            if (wt.name?.trim()) nameByUrl.set(wurl, wt.name.trim());
          }
          if (wt.secret?.trim() && !externalWebhookSecret) {
            externalWebhookSecret = wt.secret.trim();
          }
        }
      }
    }

    return {
      targetWebhookIds: Array.from(idSet),
      externalWebhookUrls: Array.from(urlSet),
      externalWebhookSecret,
      nameById,
      nameByUrl,
    };
  }

  private async emitFlowWebhookEvent(
    workspaceId: string,
    event: 'whatsapp_flow.submitted' | 'whatsapp_flow.dispatched',
    payload: Record<string, any>,
    sources: Array<{
      targetWebhookIds?: string[];
      externalWebhookUrls?: string[];
      webhookTargets?: WhatsappFlowWebhookTarget[];
    } | null | undefined>,
  ): Promise<WhatsappFlowWebhookDeliveryRecord[]> {
    if (!this.dispatcher) return [];

    const { targetWebhookIds, externalWebhookUrls, externalWebhookSecret, nameById, nameByUrl } =
      this.resolveMergedWebhookTargets(event, sources);

    const hasExplicitTargets = targetWebhookIds.length > 0 || externalWebhookUrls.length > 0;

    try {
      const dispatchRes = hasExplicitTargets
        ? await this.dispatcher.dispatchEvent(workspaceId, event, payload, {
            ...(targetWebhookIds.length > 0 ? { targetWebhookIds } : {}),
            ...(externalWebhookUrls.length > 0 ? { externalWebhookUrls } : {}),
            ...(externalWebhookSecret ? { externalWebhookSecret } : {}),
            includeSubscribed: true,
          })
        : await this.dispatcher.dispatchEvent(workspaceId, event, payload);

      const rawDeliveries = Array.isArray(dispatchRes?.deliveries) ? dispatchRes.deliveries : [];
      return rawDeliveries.map((d) => ({
        event,
        webhookId: d.webhookId,
        name:
          (d.webhookId ? nameById.get(d.webhookId) : undefined) ||
          (d.url ? nameByUrl.get(d.url) : undefined),
        url: d.url,
        status: d.status,
        statusCode: d.statusCode ?? null,
        error: d.error ?? null,
        durationMs: d.durationMs,
        at: new Date(),
      }));
    } catch (err: any) {
      this.logger.error(`[WhatsappFlowsService] Outbound webhook (${event}) error: ${err.message}`);
      return [];
    }
  }

  /**
   * Handles encrypted Meta Dynamic Flows Data Exchange HTTP requests:
   * - Decrypts AES key + AES-GCM payload using workspace RSA private key
   * - Handles `ping`, `INIT`, `data_exchange`, and `BACK` actions
   * - Executes authenticated external operations (with optional 2-step login->token auth)
   * - Forwards to SSRF-checked externalDataUrl if configured, or resolves screenData/nextScreenMap
   * - Encrypts JSON response with flipped IV and returns base64 ciphertext
   */
  async handleDynamicDataExchange(
    workspaceId: string,
    dto: DynamicDataExchangeDto,
  ): Promise<string> {
    const runExchange = async (traceId?: string): Promise<string> => {
      const workspace = await this.workspaceModel.findById(workspaceId);
      if (!workspace || !workspace.waba?.flowPrivateKey) {
        throw new FlowDecryptionException(
          'Dynamic Flow encryption key pair is not configured for this workspace',
          421,
        );
      }

      const privateKeyPem = decrypt(workspace.waba.flowPrivateKey);
      const { decryptedBody, aesKeyBuffer, initialVectorBuffer } = decryptFlowDataExchangeRequest(
        dto,
        privateKeyPem,
      );

      const { action, screen, data, flow_token, version } = decryptedBody;
      await this.traceService?.updateTraceMeta(traceId, {
        workspaceName: (workspace as any).name || null,
        title: `WhatsApp Flow Data Exchange: ${action}${screen ? ` (${screen})` : ''}`,
        requestPayload: { action, screen, flow_token, version, data },
      });
      await this.traceService?.recordStep(
        {
          stage: 'whatsapp_flow_decrypt',
          name: `Decrypt Meta Flow Payload (${action})`,
          component: 'WhatsappFlowsService',
          status: 'success',
          summary: `action=${action}, screen=${screen || 'N/A'}, token=${flow_token || 'N/A'}`,
          input: { hasEncryptedPayload: Boolean(dto.encrypted_flow_data) },
          output: { action, screen, flow_token, version, data },
        },
        traceId,
      );

      let responsePayload: Record<string, any> = {};

      if (action === 'ping') {
        responsePayload = {
          version: version || '3.0',
          data: { status: 'active' },
        };
      } else {
        // Locate associated Dispatch + Flow using flow_token if available
        let dispatch: any = null;
        let flowDoc: WhatsappFlowDocument | null = null;
        if (flow_token) {
          const dispatchQuery = this.dispatchModel.findOne({ workspaceId, flowToken: flow_token });
          dispatch =
            typeof (dispatchQuery as any)?.lean === 'function'
              ? await (dispatchQuery as any).lean()
              : await dispatchQuery;
          if (dispatch?.whatsappFlowId) {
            flowDoc = await this.flowModel.findOne({
              _id: dispatch.whatsappFlowId.toString(),
              workspaceId,
            });
          }
        }
        if (!flowDoc) {
          flowDoc = await this.flowModel
            .findOne({ workspaceId, isDynamic: true })
            .sort({ updatedAt: -1 });
        }

        if (flowDoc) {
          await this.traceService?.updateTraceMeta(traceId, {
            flowId: flowDoc._id.toString(),
            actorPhone: dispatch?.contactPhone || null,
          });
        }

        const screenDataMap = flowDoc?.dynamicConfig?.screenData || {};
        const nextScreenMap = flowDoc?.dynamicConfig?.nextScreenMap || {};
        const firstScreenId = flowDoc?.flowJson?.screens?.[0]?.id || 'WELCOME_SCREEN';

        // 1. Structured Authenticated External Operations (INIT / screenId)
        const operations = flowDoc?.dynamicConfig?.operations || {};
        const opKey =
          action === 'INIT'
            ? operations['INIT']
              ? 'INIT'
              : operations[firstScreenId]
                ? firstScreenId
                : ''
            : action === 'data_exchange' && screen && operations[screen]
              ? screen
              : '';

        if (opKey && operations[opKey]?.url) {
          let contactInfo: Record<string, any> = {
            id: dispatch?.contactId?.toString() || '',
            phone: dispatch?.contactPhone || '',
            name: '',
            email: '',
          };
          if (dispatch?.contactPhone) {
            const contactQuery = this.contactModel.findOne({
              workspaceId,
              phone: dispatch.contactPhone,
            });
            const contactDoc =
              typeof (contactQuery as any)?.lean === 'function'
                ? await (contactQuery as any).lean().catch(() => null)
                : await Promise.resolve(contactQuery).catch(() => null);
            if (contactDoc) {
              contactInfo = {
                id: contactDoc._id?.toString() || contactInfo.id,
                phone: contactDoc.phone || contactInfo.phone,
                name: contactDoc.name || '',
                email: (contactDoc as any).email || '',
              };
            }
          }

          const mergedData = {
            ...(dispatch?.initialData || {}),
            ...(data || {}),
          };
          const opCtx = {
            data: mergedData,
            context: dispatch?.externalContext || {},
            contact: contactInfo,
            vars: {
              ...(dispatch?.externalContext || {}),
              ...mergedData,
            },
          };

          const opConfig = operations[opKey];
          const opStart = Date.now();
          const opResult = await this.executeExternalOperation(
            opConfig,
            flowDoc?.dynamicConfig?.authConfig,
            opCtx,
          );
          await this.traceService?.recordStep(
            {
              stage: 'whatsapp_flow_api',
              name: `External Flow Operation (${opKey}): ${opConfig.method || 'GET'} ${opConfig.url}`,
              component: 'WhatsappFlowsService',
              status: opResult.ok ? 'success' : 'failed',
              durationMs: opResult.latencyMs ?? Date.now() - opStart,
              summary: opResult.ok
                ? `HTTP ${opResult.statusCode} → mapped ${Object.keys(opResult.mappedScreenData || {}).length} field(s)`
                : opResult.error || `HTTP ${opResult.statusCode}`,
              input: { opKey, url: opConfig.url, method: opConfig.method, contextData: mergedData },
              output: opResult,
              error: opResult.ok ? null : opResult.error,
            },
            traceId,
          );

          if (opResult.ok) {
            const targetScreen =
              opConfig.nextScreen ||
              (screen ? nextScreenMap[screen] : undefined) ||
              (action === 'INIT' ? firstScreenId : 'SUCCESS');

            const mergedScreenData = {
              ...(screenDataMap[targetScreen] || {}),
              ...(opConfig.staticData || {}),
              ...(action === 'INIT' && dispatch?.initialData ? dispatch.initialData : {}),
              ...(opConfig.mergeInputData !== false ? data || {} : {}),
              ...opResult.mappedScreenData,
            };

            if (targetScreen === 'COMPLETE' || (action === 'data_exchange' && targetScreen === 'SUCCESS')) {
              responsePayload = {
                version: version || '3.0',
                screen: 'SUCCESS',
                data: {
                  extension_message_response: {
                    params: {
                      flow_token: flow_token || 'dynamic_flow',
                      ...mergedScreenData,
                    },
                  },
                },
              };
            } else {
              responsePayload = {
                version: version || '3.0',
                screen: targetScreen,
                data: mergedScreenData,
              };
            }
          } else {
            const errScreen = opConfig.errorScreen || screen || firstScreenId;
            responsePayload = {
              version: version || '3.0',
              screen: errScreen,
              data: {
                ...(screenDataMap[errScreen] || {}),
                ...(data || {}),
                api_error: true,
                error_message: opResult.error || 'External API lookup failed',
              },
            };
          }
        }

        // 2. Legacy External Webhook Bridge (SSRF-checked + manual redirect + timeout)
        const externalDataUrl = flowDoc?.dynamicConfig?.externalDataUrl;
        if (!responsePayload.screen && externalDataUrl) {
          try {
            await assertSafeExternalUrl(externalDataUrl);
            const bridgePayload = {
              workspaceId,
              whatsappFlowId: flowDoc?._id.toString() || null,
              metaFlowId: flowDoc?.metaFlowId || null,
              flow_token,
              action,
              screen,
              initialData: dispatch?.initialData || {},
              externalContext: dispatch?.externalContext || {},
              data: data || {},
            };
            const bridgeStart = Date.now();
            const bridgeRes = await fetch(externalDataUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(bridgePayload),
              redirect: 'manual',
              signal: AbortSignal.timeout(8000),
            });
            const bridgeJson = bridgeRes.ok ? ((await bridgeRes.json()) as Record<string, any>) : null;
            await this.traceService?.recordStep(
              {
                stage: 'whatsapp_flow_bridge',
                name: `POST External Dynamic Bridge → ${externalDataUrl}`,
                component: 'WhatsappFlowsService',
                status: bridgeRes.ok ? 'success' : 'failed',
                durationMs: Date.now() - bridgeStart,
                summary: `HTTP ${bridgeRes.status}`,
                input: bridgePayload,
                output: { statusCode: bridgeRes.status, body: bridgeJson },
              },
              traceId,
            );
            if (bridgeJson && bridgeJson.screen) {
              responsePayload = bridgeJson;
            }
          } catch (err: any) {
            this.logger.warn(
              `[WhatsappFlows] External dynamic bridge error (${externalDataUrl}): ${err.message}`,
            );
            await this.traceService?.recordStep(
              {
                stage: 'whatsapp_flow_bridge',
                name: `POST External Dynamic Bridge → ${externalDataUrl}`,
                component: 'WhatsappFlowsService',
                status: 'failed',
                summary: err.message,
                input: { url: externalDataUrl, action, screen },
                error: err,
              },
              traceId,
            );
          }
        }

        // 3. Built-in configured screenData & nextScreenMap resolution fallback
        if (!responsePayload.screen) {
          if (action === 'INIT') {
            const initData = {
              ...(dispatch?.initialData || {}),
              ...(screenDataMap[firstScreenId] || {}),
            };
            responsePayload = {
              version: version || '3.0',
              screen: firstScreenId,
              data: initData,
            };
          } else if (action === 'BACK') {
            responsePayload = {
              version: version || '3.0',
              screen: screen || firstScreenId,
              data: {
                ...(screenDataMap[screen || firstScreenId] || {}),
                ...(data || {}),
              },
            };
          } else {
            // action === 'data_exchange'
            const mappedNext = screen ? nextScreenMap[screen] : null;
            if (mappedNext && mappedNext !== 'COMPLETE') {
              responsePayload = {
                version: version || '3.0',
                screen: mappedNext,
                data: {
                  ...(screenDataMap[mappedNext] || {}),
                  ...(data || {}),
                },
              };
            } else {
              // Terminal completion closes the Dynamic Flow and dispatches nfm_reply with response_json
              responsePayload = {
                version: version || '3.0',
                screen: 'SUCCESS',
                data: {
                  extension_message_response: {
                    params: {
                      flow_token: flow_token || 'dynamic_flow',
                      ...(data || {}),
                    },
                  },
                },
              };
            }
          }
        }
      }

      await this.traceService?.recordStep(
        {
          stage: 'whatsapp_flow_response',
          name: `Encrypt Flow Screen Response (${responsePayload.screen || 'ping'})`,
          component: 'WhatsappFlowsService',
          status: 'success',
          summary: `Returning screen=${responsePayload.screen || 'ping'}`,
          input: { action, screen },
          output: responsePayload,
        },
        traceId,
      );
      await this.traceService?.updateTraceMeta(traceId, { responsePayload });

      return encryptFlowDataExchangeResponse(responsePayload, aesKeyBuffer, initialVectorBuffer);
    };

    if (!this.traceService) {
      return runExchange();
    }

    return this.traceService.withTrace(
      {
        category: 'whatsapp_flow',
        operation: 'whatsapp_flow.data_exchange',
        title: 'WhatsApp Flow Dynamic Data Exchange',
        workspaceId,
        source: 'whatsapp_flows_controller',
        httpMethod: 'POST',
        endpoint: `/api/whatsapp-flows/data-exchange/${workspaceId}`,
        tags: ['whatsapp_flow', 'data_exchange'],
      },
      async (traceId) => runExchange(traceId),
    );
  }

  /**
   * Generates & stores an opaque multi-tenant flow_token for correlating nfm_reply submissions
   */
  async createDispatchToken(params: {
    workspaceId: string;
    whatsappFlowId?: string | null;
    metaFlowId: string;
    contactId?: string | null;
    contactPhone: string;
    conversationId?: string | null;
    campaignId?: string | null;
    automationFlowId?: string | null;
    dispatchType: 'interactive' | 'template';
    batchId?: string | null;
    initialData?: Record<string, any>;
    externalContext?: Record<string, any>;
    targetWebhookIds?: string[];
    externalWebhookUrls?: string[];
    webhookTargets?: WhatsappFlowWebhookTarget[];
  }): Promise<WhatsappFlowDispatchDocument> {
    const flowToken = `niq_${crypto.randomBytes(12).toString('hex')}`;
    return this.dispatchModel.create({
      workspaceId: params.workspaceId,
      flowToken,
      whatsappFlowId: params.whatsappFlowId || null,
      metaFlowId: params.metaFlowId,
      contactId: params.contactId || null,
      contactPhone: params.contactPhone,
      conversationId: params.conversationId || null,
      campaignId: params.campaignId || null,
      automationFlowId: params.automationFlowId || null,
      dispatchType: params.dispatchType,
      batchId: params.batchId || null,
      initialData: params.initialData || {},
      externalContext: params.externalContext || {},
      targetWebhookIds: params.targetWebhookIds || [],
      externalWebhookUrls: params.externalWebhookUrls || [],
      webhookTargets: params.webhookTargets || [],
      status: 'sent',
    });
  }

  /**
   * Step 2 (Dispatch): Sends a Flow inside 24h Window (interactive) OR outside 24h Window (FLOW template)
   */
  async dispatchFlow(
    workspaceId: string,
    id: string,
    dto: SendWhatsappFlowDto & { batchId?: string | null },
  ): Promise<{ dispatch: WhatsappFlowDispatchDocument; message: any }> {
    const flowDoc = await this.getFlowById(workspaceId, id);
    const dispatchType = dto.dispatchType || 'interactive';

    if (dispatchType === 'template' && !dto.templateName?.trim()) {
      throw new BadRequestException(
        'An approved Meta templateName with a FLOW button is required for outside-24h template dispatch.',
      );
    }

    const phone = dto.to.startsWith('+') ? dto.to : `+${dto.to}`;
    const contact = await this.contactModel.findOne({ workspaceId, phone });

    const dispatch = await this.createDispatchToken({
      workspaceId,
      whatsappFlowId: flowDoc._id.toString(),
      metaFlowId: flowDoc.metaFlowId,
      contactId: contact?._id.toString() || null,
      contactPhone: phone,
      campaignId: dto.campaignId || null,
      automationFlowId: dto.automationFlowId || null,
      dispatchType,
      batchId: dto.batchId || null,
      initialData: dto.initialData || {},
      externalContext: dto.externalContext || {},
      targetWebhookIds: dto.targetWebhookIds || [],
      externalWebhookUrls: dto.externalWebhookUrls || [],
      webhookTargets: dto.webhookTargets || [],
    });

    const firstScreen =
      dto.initialScreen || flowDoc.flowJson?.screens?.[0]?.id || 'WELCOME_SCREEN';

    let messageRecord: any;

    if (dispatchType === 'template') {
      const components = [
        {
          type: 'button',
          sub_type: 'flow',
          index: '0',
          parameters: [
            {
              type: 'action',
              action: {
                flow_token: dispatch.flowToken,
                ...(dto.initialData && Object.keys(dto.initialData).length > 0
                  ? { flow_action_data: dto.initialData }
                  : {}),
              },
            },
          ],
        },
      ];

      messageRecord = await this.messagesService.sendTemplateMessage(workspaceId, {
        to: phone,
        templateName: dto.templateName!.trim(),
        languageCode: dto.languageCode || 'en_US',
        components,
        renderedBody: dto.bodyText || `[WhatsApp Flow Template: ${flowDoc.name}]`,
      });
    } else {
      messageRecord = await this.messagesService.sendInteractiveFlowMessage(workspaceId, {
        to: phone,
        flowId: flowDoc.metaFlowId,
        flowToken: dispatch.flowToken,
        ctaText: dto.ctaText || 'Open Form',
        headerText: dto.headerText,
        bodyText: dto.bodyText || `Please complete "${flowDoc.name}" using the form below.`,
        footerText: dto.footerText,
        flowAction: flowDoc.isDynamic ? 'data_exchange' : 'navigate',
        initialScreen: firstScreen,
        initialData: dto.initialData,
        draftMode: dto.draftMode ?? flowDoc.status === 'DRAFT',
      });
    }

    dispatch.waMessageId = messageRecord?.waMessageId || null;

    if (this.dispatcher) {
      const deliveries = await this.emitFlowWebhookEvent(
        workspaceId,
        'whatsapp_flow.dispatched',
        {
          dispatchId: dispatch._id?.toString(),
          whatsappFlowId: flowDoc._id.toString(),
          flowName: flowDoc.name,
          metaFlowId: flowDoc.metaFlowId,
          flowToken: dispatch.flowToken,
          dispatchType,
          campaignId: dto.campaignId || null,
          automationFlowId: dto.automationFlowId || null,
          batchId: dto.batchId || null,
          contact: {
            id: contact?._id?.toString() || null,
            phone,
            name: (contact as any)?.name || null,
          },
          initialData: dto.initialData || {},
          externalContext: dto.externalContext || {},
          waMessageId: dispatch.waMessageId,
          dispatchedAt: new Date().toISOString(),
        },
        [flowDoc?.followUpConfig, dispatch],
      );
      if (deliveries.length > 0) {
        dispatch.webhookDeliveries = deliveries;
      }
    }

    await dispatch.save();

    return { dispatch, message: messageRecord };
  }

  /**
   * Dispatches a WhatsApp Flow Form to multiple recipients in a single API/batch call.
   */
  async dispatchFlowBatch(
    workspaceId: string,
    id: string,
    dto: SendBatchWhatsappFlowDto,
  ): Promise<BatchDispatchResult> {
    const flowDoc = await this.getFlowById(workspaceId, id);
    const batchId = `batch_${crypto.randomBytes(8).toString('hex')}`;
    const results: BatchDispatchItemResult[] = [];
    let sentCount = 0;
    let failedCount = 0;

    for (const recipient of dto.recipients || []) {
      const rawPhone = (recipient?.phone || recipient?.to || '').trim();
      if (!rawPhone) {
        failedCount++;
        results.push({
          phone: '',
          ok: false,
          error: 'Recipient phone is required',
        });
        continue;
      }

      const mergedInitialData = {
        ...(dto.initialData || {}),
        ...(recipient.initialData || {}),
      };
      const mergedExternalContext = {
        ...(dto.externalContext || {}),
        ...(recipient.externalContext || {}),
        ...(recipient.name ? { recipientName: recipient.name } : {}),
      };

      try {
        const { dispatch, message } = await this.dispatchFlow(workspaceId, id, {
          to: rawPhone,
          dispatchType: dto.dispatchType,
          headerText: dto.headerText,
          bodyText: dto.bodyText,
          footerText: dto.footerText,
          ctaText: dto.ctaText,
          initialScreen: dto.initialScreen,
          initialData: mergedInitialData,
          externalContext: mergedExternalContext,
          draftMode: dto.draftMode,
          templateName: dto.templateName,
          languageCode: dto.languageCode,
          campaignId: dto.campaignId,
          automationFlowId: dto.automationFlowId,
          targetWebhookIds: dto.targetWebhookIds,
          externalWebhookUrls: dto.externalWebhookUrls,
          webhookTargets: dto.webhookTargets,
          batchId,
        });
        sentCount++;
        results.push({
          phone: dispatch.contactPhone,
          ok: true,
          dispatchId: dispatch._id?.toString(),
          flowToken: dispatch.flowToken,
          waMessageId: message?.waMessageId || dispatch.waMessageId || null,
        });
      } catch (err: any) {
        failedCount++;
        results.push({
          phone: rawPhone,
          ok: false,
          error: err?.message || 'Dispatch failed',
        });
      }
    }

    return {
      batchId,
      whatsappFlowId: flowDoc._id.toString(),
      metaFlowId: flowDoc.metaFlowId,
      total: (dto.recipients || []).length,
      sentCount,
      failedCount,
      results,
    };
  }

  /**
   * Lists outbound WhatsApp Flow dispatches for a workspace (optionally filtered by flowId or campaignId)
   */
  async listDispatches(workspaceId: string, flowId?: string, campaignId?: string): Promise<any[]> {
    const query: Record<string, any> = { workspaceId };
    if (flowId) {
      query.whatsappFlowId = flowId;
    }
    if (campaignId) {
      query.campaignId = campaignId;
    }

    const q = this.dispatchModel.find(query).sort({ createdAt: -1 }).limit(200);
    return typeof (q as any)?.lean === 'function' ? await (q as any).lean() : await q;
  }

  /**
   * Lists recorded nfm_reply submissions for a Flow (or entire workspace)
   */
  async listSubmissions(workspaceId: string, id?: string): Promise<any[]> {
    const query: Record<string, any> = { workspaceId };
    if (id) {
      query.whatsappFlowId = id;
    }

    const submissions = await this.submissionModel
      .find(query)
      .sort({ submittedAt: -1 })
      .limit(200)
      .lean();

    return submissions;
  }

  /**
   * Step 4: Parse and Record Inbound `nfm_reply` Webhook Submissions
   */
  async handleNfmReplySubmission(ctx: NfmReplyContext): Promise<NfmReplyResult> {
    let parsed: Record<string, any> = {};
    try {
      parsed = ctx.rawResponseJson ? JSON.parse(ctx.rawResponseJson) : {};
    } catch (err: any) {
      this.logger.warn(
        `[WhatsappFlowsService] Malformed nfm_reply response_json for message ${ctx.waMessageId}: ${err.message}`,
      );
      parsed = { raw: ctx.rawResponseJson };
    }

    const flowToken =
      typeof parsed.flow_token === 'string' && parsed.flow_token.trim()
        ? parsed.flow_token.trim()
        : `untracked_${ctx.waMessageId}`;

    const { flow_token: _ignoredToken, ...responses } = parsed;

    // Look up dispatch token strictly scoped by workspaceId (tenant isolation)
    const dispatch = await this.dispatchModel.findOne({
      workspaceId: ctx.workspaceId,
      flowToken,
    });

    let flowDoc: WhatsappFlowDocument | null = null;
    if (dispatch?.whatsappFlowId) {
      flowDoc = await this.flowModel.findOne({
        _id: dispatch.whatsappFlowId.toString(),
        workspaceId: ctx.workspaceId,
      });
    }

    // Deduplicate on waMessageId + workspaceId
    const existing = await this.submissionModel.findOne({
      workspaceId: ctx.workspaceId,
      waMessageId: ctx.waMessageId,
    });
    if (existing) {
      return {
        handled: true,
        submissionId: existing._id.toString(),
        flowToken,
        parsedResponses: existing.responses || responses,
        whatsappFlowId: existing.whatsappFlowId?.toString() || null,
        metaFlowId: existing.metaFlowId || null,
        campaignId: existing.campaignId || dispatch?.campaignId || null,
        triggerAutomationFlowId: flowDoc?.followUpConfig?.triggerAutomationFlowId || null,
        webhookDeliveries: existing.webhookDeliveries || [],
        suppressAiAutoReply: true,
      };
    }

    const initialData = dispatch?.initialData || {};
    const externalContext = dispatch?.externalContext || {};

    const submission = await this.submissionModel.create({
      workspaceId: ctx.workspaceId,
      whatsappFlowId: flowDoc?._id.toString() || dispatch?.whatsappFlowId || null,
      metaFlowId: flowDoc?.metaFlowId || dispatch?.metaFlowId || null,
      flowToken,
      contactId: ctx.contact._id.toString(),
      contactPhone: ctx.contact.phone,
      conversationId: ctx.conversationId,
      campaignId: dispatch?.campaignId || null,
      automationFlowId: dispatch?.automationFlowId || null,
      waMessageId: ctx.waMessageId,
      responses,
      rawResponseJson: ctx.rawResponseJson || '{}',
      initialData,
      externalContext,
      webhookDeliveries: [],
      submittedAt: new Date(),
    });

    if (dispatch) {
      dispatch.status = 'submitted';
      dispatch.submittedAt = new Date();
      await dispatch.save();
    }

    // Extract common CRM lead fields dynamically from form submission
    const submittedName =
      responses.full_name || responses.name || responses.customer_name || null;
    const submittedEmail = responses.email || responses.work_email || null;
    const submittedBudget = responses.budget || responses.estimated_budget || null;
    const submittedInterest =
      responses.service || responses.product_interest || responses.topic || responses.category || null;

    // Update Contact record with enriched details & tags
    let contactChanged = false;
    if (submittedName && (!ctx.contact.name || ctx.contact.name === 'WhatsApp User')) {
      ctx.contact.name = String(submittedName).trim();
      contactChanged = true;
    }
    if (submittedEmail && !(ctx.contact as any).email) {
      (ctx.contact as any).email = String(submittedEmail).trim();
      contactChanged = true;
    }
    const tagsToAdd = flowDoc?.followUpConfig?.tagsToAdd || [];
    if (tagsToAdd.length > 0) {
      const currentTags: string[] = (ctx.contact as any).tags || [];
      for (const tag of tagsToAdd) {
        if (tag && !currentTags.includes(tag)) {
          currentTags.push(tag);
          contactChanged = true;
        }
      }
      (ctx.contact as any).tags = currentTags;
    }
    if (contactChanged) {
      await ctx.contact.save();
    }

    // Upsert ExtractedLead CRM record with structured form answers
    const summaryText = Object.entries(responses)
      .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`)
      .join(' | ');

    try {
      await this.leadModel.findOneAndUpdate(
        { workspaceId: ctx.workspaceId, contactPhone: ctx.contact.phone },
        {
          $set: {
            contactId: ctx.contact._id.toString(),
            ...(submittedName ? { name: String(submittedName).trim() } : {}),
            ...(submittedEmail ? { email: String(submittedEmail).trim() } : {}),
            ...(submittedBudget ? { budget: String(submittedBudget).trim() } : {}),
            ...(submittedInterest ? { productInterest: String(submittedInterest).trim() } : {}),
            ...(flowDoc?.followUpConfig?.leadCategory
              ? { category: flowDoc.followUpConfig.leadCategory }
              : {}),
            status: (flowDoc?.followUpConfig?.leadStatusOnSubmit as any) || 'qualified',
            rawNotes: `WhatsApp Flow (${flowDoc?.name || flowToken}): ${summaryText}`.slice(0, 1500),
            extractedAt: new Date(),
          },
          $push: {
            questionResponses: {
              campaignId: dispatch?.campaignId || flowDoc?._id.toString() || 'whatsapp_flow',
              campaignName: flowDoc?.name || 'WhatsApp Flow',
              question: `Flow Submission (${flowDoc?.name || flowToken})`,
              response: summaryText || '{}',
              respondedAt: new Date(),
            },
          },
        },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      );
    } catch (err: any) {
      this.logger.warn(`[WhatsappFlowsService] CRM ExtractedLead upsert warning: ${err.message}`);
    }

    // Fan out multi-app Outbound Webhook event combining flow-level & dispatch-level targets
    let webhookDeliveries: WhatsappFlowWebhookDeliveryRecord[] = [];
    if (this.dispatcher) {
      webhookDeliveries = await this.emitFlowWebhookEvent(
        ctx.workspaceId,
        'whatsapp_flow.submitted',
        {
          submissionId: submission._id.toString(),
          whatsappFlowId: flowDoc?._id.toString() || null,
          flowName: flowDoc?.name || null,
          metaFlowId: flowDoc?.metaFlowId || dispatch?.metaFlowId || null,
          flowToken,
          campaignId: dispatch?.campaignId || null,
          automationFlowId: dispatch?.automationFlowId || null,
          contact: {
            id: ctx.contact._id.toString(),
            phone: ctx.contact.phone,
            name: ctx.contact.name,
          },
          initialData,
          externalContext,
          responses,
          submittedAt: submission.submittedAt,
        },
        [flowDoc?.followUpConfig, dispatch],
      );

      if (webhookDeliveries.length > 0) {
        submission.webhookDeliveries = webhookDeliveries;
        if (typeof (submission as any).save === 'function') {
          await (submission as any).save().catch(() => {});
        }
      }
    }

    // Real-time Socket.IO notification to frontend dashboard
    this.socketGateway.emitToWorkspace(ctx.workspaceId, 'whatsapp_flow.submitted', {
      submissionId: submission._id.toString(),
      whatsappFlowId: flowDoc?._id.toString() || null,
      flowName: flowDoc?.name || null,
      metaFlowId: flowDoc?.metaFlowId || dispatch?.metaFlowId || null,
      flowToken,
      contactId: ctx.contact._id.toString(),
      contactPhone: ctx.contact.phone,
      contactName: ctx.contact.name,
      campaignId: dispatch?.campaignId || null,
      initialData,
      externalContext,
      responses,
      webhookDeliveries,
      submittedAt: submission.submittedAt,
    });

    // Send configured follow-up confirmation message if present
    if (flowDoc?.followUpConfig?.confirmationMessage?.trim()) {
      const renderedConfirm = flowDoc.followUpConfig.confirmationMessage.replace(
        /\{\{([a-zA-Z0-9_]+)\}\}/g,
        (_: string, key: string) =>
          responses[key] !== undefined ? String(responses[key]) : ctx.contact.name || '',
      );
      await MessagesService.runAsAutomation(() =>
        this.messagesService.sendTextMessage(ctx.workspaceId, {
          to: ctx.contact.phone,
          body: renderedConfirm,
        }),
      ).catch((err) =>
        this.logger.warn(`[WhatsappFlowsService] Follow-up reply failed: ${err.message}`),
      );
    }

    return {
      handled: true,
      submissionId: submission._id.toString(),
      flowToken,
      parsedResponses: responses,
      whatsappFlowId: flowDoc?._id.toString() || null,
      metaFlowId: flowDoc?.metaFlowId || dispatch?.metaFlowId || null,
      campaignId: dispatch?.campaignId || null,
      triggerAutomationFlowId: flowDoc?.followUpConfig?.triggerAutomationFlowId || null,
      webhookDeliveries,
      suppressAiAutoReply: true,
    };
  }
}
