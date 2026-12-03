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
} from '../database/schemas/whatsapp-flow.schema.js';
import {
  WhatsappFlowDispatch,
  WhatsappFlowDispatchDocument,
  WhatsappFlowSubmission,
  WhatsappFlowSubmissionDocument,
} from '../database/schemas/whatsapp-flow-submission.schema.js';
import { Workspace, WorkspaceDocument } from '../database/schemas/workspace.schema.js';
import { Contact, ContactDocument } from '../database/schemas/contact.schema.js';
import { ExtractedLead, ExtractedLeadDocument } from '../database/schemas/extracted-lead.schema.js';
import { AuditLog, AuditLogDocument } from '../database/schemas/audit-log.schema.js';
import { MetaApiLog, MetaApiLogDocument } from '../database/schemas/meta-api-log.schema.js';
import { MessagesService } from '../messages/messages.service.js';
import { SocketGateway } from '../socket/socket.gateway.js';
import { OutboundWebhookDispatcher } from '../outbound-webhooks/outbound-webhook.dispatcher.js';
import { decrypt, encrypt } from '../lib/utils/encryption.js';
import { env } from '@notifyiq/config';
import {
  CreateWhatsappFlowDto,
  UpdateFlowAssetsDto,
  SendWhatsappFlowDto,
  DynamicDataExchangeDto,
} from './dto/index.js';
import {
  generateRsaKeyPairPem,
  decryptFlowDataExchangeRequest,
  encryptFlowDataExchangeResponse,
  FlowDecryptionException,
} from './flow-crypto.js';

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
  triggerAutomationFlowId?: string | null;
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
    if (isDynamic && endpointUri) {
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
      },
      followUpConfig: dto.followUpConfig || {
        confirmationMessage: null,
        leadStatusOnSubmit: 'qualified',
        leadCategory: null,
        tagsToAdd: [],
        triggerAutomationFlowId: null,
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

    let validationErrors: any[] = [];

    if (!isMock && token && !flowDoc.metaFlowId.startsWith('mock_')) {
      // Update endpoint_uri on Flow metadata if dynamic
      if (isDynamic && endpointUri && endpointUri !== flowDoc.endpointUri) {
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
      validationErrors = Array.isArray(data?.validation_errors) ? data.validation_errors : [];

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
        errorMessage: !res.ok || data?.error ? data?.error?.message || 'Failed uploading FLOW_JSON' : undefined,
      });

      if (!res.ok || data?.error) {
        throw new BadRequestException(
          data?.error?.error_user_msg ||
            data?.error?.message ||
            `Meta rejected Flow JSON asset (${res.status})`,
        );
      }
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
        await this.flowModel.findOneAndUpdate(
          { workspaceId, metaFlowId: rf.id },
          {
            $set: {
              name: rf.name,
              categories: rf.categories || ['OTHER'],
              status: (rf.status as WhatsappFlowStatus) || 'DRAFT',
              validationErrors: rf.validation_errors || [],
              endpointUri: rf.endpoint_uri || null,
              isDynamic: Boolean(rf.endpoint_uri),
              previewUrl: rf.preview?.preview_url || null,
              previewExpiresAt: rf.preview?.expires_at ? new Date(rf.preview.expires_at) : null,
            },
            $setOnInsert: {
              workspaceId,
              metaFlowId: rf.id,
              flowJson: {},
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
    if (!workspace.waba) {
      workspace.waba = {};
    }
    workspace.waba.flowPublicKey = publicKey;
    workspace.waba.flowPrivateKey = encrypt(privateKey);
    workspace.waba.flowPublicKeyUploadedAt = uploadedAt;
    workspace.markModified('waba');
    await workspace.save();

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
   * Handles encrypted Meta Dynamic Flows Data Exchange HTTP requests:
   * - Decrypts AES key + AES-GCM payload using workspace RSA private key
   * - Handles `ping`, `INIT`, `data_exchange`, and `BACK` actions
   * - Forwards to custom externalDataUrl if configured, or resolves configured screenData/nextScreenMap
   * - Encrypts JSON response with flipped IV and returns base64 ciphertext
   */
  async handleDynamicDataExchange(
    workspaceId: string,
    dto: DynamicDataExchangeDto,
  ): Promise<string> {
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
    let responsePayload: Record<string, any> = {};

    if (action === 'ping') {
      responsePayload = {
        version: version || '3.0',
        data: { status: 'active' },
      };
    } else {
      // Locate associated Flow using flow_token if available
      let flowDoc: WhatsappFlowDocument | null = null;
      if (flow_token) {
        const dispatch = await this.dispatchModel.findOne({ workspaceId, flowToken: flow_token }).lean();
        if (dispatch?.whatsappFlowId) {
          flowDoc = await this.flowModel.findOne({ _id: dispatch.whatsappFlowId.toString(), workspaceId });
        }
      }
      if (!flowDoc) {
        flowDoc = await this.flowModel.findOne({ workspaceId, isDynamic: true }).sort({ updatedAt: -1 });
      }

      // 1. External Webhook Bridge (e.g. client's live ERP/Calendar slots endpoint)
      const externalDataUrl = flowDoc?.dynamicConfig?.externalDataUrl;
      if (externalDataUrl) {
        try {
          const bridgeRes = await fetch(externalDataUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              workspaceId,
              whatsappFlowId: flowDoc?._id.toString() || null,
              metaFlowId: flowDoc?.metaFlowId || null,
              flow_token,
              action,
              screen,
              data: data || {},
            }),
            signal: AbortSignal.timeout(8000),
          });
          if (bridgeRes.ok) {
            const bridgeJson = (await bridgeRes.json()) as Record<string, any>;
            if (bridgeJson && bridgeJson.screen) {
              responsePayload = bridgeJson;
            }
          }
        } catch (err: any) {
          this.logger.warn(
            `[WhatsappFlows] External dynamic bridge error (${externalDataUrl}): ${err.message}`,
          );
        }
      }

      // 2. Built-in configured screenData & nextScreenMap resolution fallback
      if (!responsePayload.screen) {
        const screenDataMap = flowDoc?.dynamicConfig?.screenData || {};
        const nextScreenMap = flowDoc?.dynamicConfig?.nextScreenMap || {};
        const firstScreenId =
          flowDoc?.flowJson?.screens?.[0]?.id || 'WELCOME_SCREEN';

        if (action === 'INIT') {
          const initData = screenDataMap[firstScreenId] || {};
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

    return encryptFlowDataExchangeResponse(responsePayload, aesKeyBuffer, initialVectorBuffer);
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
      status: 'sent',
    });
  }

  /**
   * Step 2 (Dispatch): Sends a Flow inside 24h Window (interactive) OR outside 24h Window (FLOW template)
   */
  async dispatchFlow(
    workspaceId: string,
    id: string,
    dto: SendWhatsappFlowDto,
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
    await dispatch.save();

    return { dispatch, message: messageRecord };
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
        triggerAutomationFlowId: flowDoc?.followUpConfig?.triggerAutomationFlowId || null,
        suppressAiAutoReply: true,
      };
    }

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
      responses,
      submittedAt: submission.submittedAt,
    });

    // Dispatch Outbound Webhook event to tenant's external endpoint
    if (this.dispatcher) {
      this.dispatcher
        .dispatchEvent(ctx.workspaceId, 'whatsapp_flow.submitted', {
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
          responses,
          submittedAt: submission.submittedAt,
        })
        .catch((err) =>
          this.logger.error(`[WhatsappFlowsService] Outbound webhook error: ${err.message}`),
        );
    }

    // Send configured follow-up confirmation message if present
    if (flowDoc?.followUpConfig?.confirmationMessage?.trim()) {
      const renderedConfirm = flowDoc.followUpConfig.confirmationMessage.replace(
        /\{\{([a-zA-Z0-9_]+)\}\}/g,
        (_: string, key: string) =>
          responses[key] !== undefined ? String(responses[key]) : ctx.contact.name || '',
      );
      await this.messagesService
        .sendTextMessage(ctx.workspaceId, {
          to: ctx.contact.phone,
          body: renderedConfirm,
        })
        .catch((err) =>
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
      triggerAutomationFlowId: flowDoc?.followUpConfig?.triggerAutomationFlowId || null,
      suppressAiAutoReply: true,
    };
  }
}
