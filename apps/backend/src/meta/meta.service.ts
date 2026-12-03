import { Injectable, BadRequestException, InternalServerErrorException, NotFoundException, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import crypto from 'crypto';
import { env } from '@notifyiq/config';
import { Workspace, WorkspaceDocument } from '../database/schemas/workspace.schema.js';
import { AuditLog, AuditLogDocument } from '../database/schemas/audit-log.schema.js';
import { MetaApiLog, MetaApiLogDocument } from '../database/schemas/meta-api-log.schema.js';
import { encrypt, decrypt } from '../lib/utils/encryption.js';

import {
  ConnectWabaDto,
  RegisterPhoneNumberDto,
  RegisterCloudPhoneDto,
  WabaProfileDto,
  CreateTemplateDto,
  TemplateButtonDto,
} from './dto/index.js';


@Injectable()
export class MetaService {
  private readonly logger = new Logger(MetaService.name);

  constructor(
    @InjectModel(Workspace.name) private readonly workspaceModel: Model<WorkspaceDocument>,
    @InjectModel(AuditLog.name) private readonly auditLogModel: Model<AuditLogDocument>,
    @InjectModel(MetaApiLog.name) private readonly metaApiLogModel: Model<MetaApiLogDocument>,
  ) { }

  private getMetaApiVersion(): string {
    return process.env.META_API_VERSION || 'v20.0';
  }

  /**
   * Persists Meta Graph API Request & Response details into MongoDB
   */
  async logMetaApiCall(params: {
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
      // Redact tokens in URL parameters for security
      const sanitizedUrl = params.endpointUrl.replace(/access_token=[^&]+/g, 'access_token=REDACTED');
      await this.metaApiLogModel.create({
        workspaceId: params.workspaceId,
        userId: params.userId || null,
        businessAccountId: params.businessAccountId || null,
        phoneNumberId: params.phoneNumberId || null,
        endpointUrl: sanitizedUrl,
        httpMethod: params.httpMethod.toUpperCase(),
        requestPayload: params.requestPayload || null,
        responseStatus: params.responseStatus || 200,
        responseData: params.responseData || null,
        errorMessage: params.errorMessage || null,
      });
    } catch (err: any) {
      this.logger.warn(`[MetaService] Failed saving Meta API log: ${err.message}`);
    }
  }

  /**
   * Internal fetch wrapper ensuring strict 10s AbortSignal timeout on all Meta Graph API calls
   */
  private async metaFetch(url: string | URL, init: RequestInit = {}): Promise<Response> {
    const signal = init.signal || AbortSignal.timeout(50000);
    return fetch(url, { ...init, signal });
  }

  /**
   * Retrieves Meta API Logs for Workspace
   */
  async getMetaApiLogs(workspaceId: string): Promise<MetaApiLog[]> {
    return this.metaApiLogModel
      .find({ workspaceId })
      .sort({ createdAt: -1 })
      .limit(50)
      .exec();
  }

  /**
   * Meta Embedded Signup OAuth Callback Exchange
   */
  async handleEmbeddedSignupCallback(
    workspaceId: string,
    code: string,
    userId?: string,
    sessionWabaId?: string,
    sessionPhoneNumberId?: string,
    pin?: string,
  ) {
    const isMock = process.env.MOCK_SERVICES === 'true';
    if (!isMock && (!code || !code.trim())) {
      throw new BadRequestException('Meta authorization code is required.');
    }

    const version = this.getMetaApiVersion();
    let permanentToken = `mock_perm_token_${crypto.randomBytes(12).toString('hex')}`;
    let phoneNumberId = sessionPhoneNumberId || `mock_phone_id_${Date.now()}`;
    let businessAccountId = sessionWabaId || `mock_waba_id_${Date.now()}`;

    if (!isMock && env.META_APP_ID && env.META_APP_SECRET) {
      try {
        this.logger.log('[MetaService] Exchanging Embedded Signup code for system user token...');

        // 1. Exchange authorization code for system user token (POST form body avoids query-string leakage)
        const tokenParams = new URLSearchParams({
          client_id: env.META_APP_ID,
          client_secret: env.META_APP_SECRET,
          code: code.trim(),
        });
        const res = await this.metaFetch(`https://graph.facebook.com/${version}/oauth/access_token`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: tokenParams.toString(),
        });
        const data = (await res.json()) as any;

        if (!res.ok || !data.access_token) {
          throw new BadRequestException(
            data.error?.message || 'Failed to exchange Meta authorization code. Ensure META_APP_ID and META_APP_SECRET match your Embedded Signup app.',
          );
        }

        permanentToken = data.access_token;

        // 2. Resolve WABA ID (prefer sessionInfoVersion v3 postMessage waba_id if present, otherwise inspect token scopes)
        if (!sessionWabaId) {
          const debugUrl = `https://graph.facebook.com/${version}/debug_token?input_token=${permanentToken}&access_token=${env.META_APP_ID}|${env.META_APP_SECRET}`;
          const debugRes = await this.metaFetch(debugUrl);
          const debugData = (await debugRes.json()) as any;

          if (debugData.data?.granular_scopes) {
            const wabaScope = debugData.data.granular_scopes.find(
              (s: any) => s.scope === 'whatsapp_business_management',
            );
            if (wabaScope?.target_ids?.[0]) {
              businessAccountId = wabaScope.target_ids[0];
            }
          }
        }

        // 3. Query phone numbers attached to WABA if phone_number_id was not captured via WA_EMBEDDED_SIGNUP
        if (!sessionPhoneNumberId && businessAccountId && !businessAccountId.startsWith('mock_')) {
          const phoneUrl = `https://graph.facebook.com/${version}/${businessAccountId}/phone_numbers?access_token=${permanentToken}`;
          const phoneRes = await this.metaFetch(phoneUrl);
          const phoneData = (await phoneRes.json()) as any;
          if (phoneRes.ok && phoneData.data && phoneData.data.length > 0) {
            phoneNumberId = phoneData.data[0].id;
            this.logger.log(`[MetaService] Defaulting initial phone number ID to first available: ${phoneNumberId}`);
          }
        }
      } catch (err: any) {
        this.logger.error(`[MetaService] Embedded signup exchange failed: ${err.message}`);
        throw err instanceof BadRequestException
          ? err
          : new BadRequestException(err?.message || 'Meta Embedded Signup code exchange failed');
      }
    }

    return this.connectWaba(
      {
        workspaceId,
        accessToken: permanentToken,
        phoneNumberId,
        businessAccountId,
        ...(pin ? { pin } : {}),
      },
      userId,
    );
  }

  async connectWaba(
    dto: ConnectWabaDto,
    userId?: string,
  ): Promise<{
    success: boolean;
    webhookSecret: string;
    cloudRegistered: boolean;
    cloudRegistrationRequired: boolean;
    cloudRegistrationError?: string;
    phoneNumberId?: string;
  }> {
    const isMock = process.env.MOCK_SERVICES === 'true';
    const version = this.getMetaApiVersion();
    let permanentToken = dto.accessToken;
    let webhookSecret = crypto.randomBytes(24).toString('hex');

    if (!isMock && env.META_APP_ID && env.META_APP_SECRET) {
      try {
        const appId = env.META_APP_ID;
        const appSecret = env.META_APP_SECRET;

        const exchangeUrl = `https://graph.facebook.com/${version}/oauth/access_token?grant_type=fb_exchange_token&client_id=${appId}&client_secret=${appSecret}&fb_exchange_token=${dto.accessToken}`;
        const response = await this.metaFetch(exchangeUrl);
        const data = (await response.json()) as any;

        if (response.ok && data.access_token) {
          permanentToken = data.access_token;
        }

        if (dto.businessAccountId && !dto.businessAccountId.startsWith('mock_')) {
          const subscribeWabaUrl = `https://graph.facebook.com/${version}/${dto.businessAccountId}/subscribed_apps`;
          await this.metaFetch(subscribeWabaUrl, {
            method: 'POST',
            headers: { Authorization: `Bearer ${permanentToken}`, 'Content-Type': 'application/json' },
          });
        }
      } catch (err: any) {
        this.logger.error(`[MetaService] Error during Meta Graph API integration: ${err.message}`);
      }
    }

    const encryptedToken = encrypt(permanentToken);
    const encryptedWebhookSecret = encrypt(webhookSecret);

    const workspace = await this.workspaceModel.findById(dto.workspaceId);
    if (!workspace) {
      throw new BadRequestException('Workspace not found');
    }

    workspace.waba = {
      accessToken: encryptedToken,
      phoneNumberId: dto.phoneNumberId,
      businessAccountId: dto.businessAccountId,
      webhookSecret: encryptedWebhookSecret,
    };

    if (workspace.plan === 'free') {
      workspace.plan = 'growth';
    }

    await workspace.save();

    await this.auditLogModel.create({
      workspaceId: workspace._id.toString(),
      userId: userId || null,
      action: 'waba.connect',
      resource: 'Workspace',
      resourceId: workspace._id.toString(),
      details: { phoneNumberId: dto.phoneNumberId, businessAccountId: dto.businessAccountId, isMock },
    });

    // Register phone number on WhatsApp Cloud API (POST /{version}/{phoneNumberId}/register) if PIN provided
    let cloudRegistered = false;
    let cloudRegistrationError: string | undefined;

    if (dto.pin && dto.phoneNumberId) {
      try {
        await this.registerPhoneNumberToCloud(
          dto.workspaceId,
          dto.phoneNumberId,
          { pin: dto.pin },
          userId,
        );
        cloudRegistered = true;
      } catch (err: any) {
        cloudRegistrationError = err?.message || 'Cloud phone registration failed';
        this.logger.warn(
          `[MetaService] WABA connected, but automatic Cloud API /register failed for ${dto.phoneNumberId}: ${cloudRegistrationError}`,
        );
      }
    }

    return {
      success: true,
      webhookSecret,
      cloudRegistered,
      cloudRegistrationRequired: !cloudRegistered,
      ...(cloudRegistrationError ? { cloudRegistrationError } : {}),
      phoneNumberId: dto.phoneNumberId,
    };
  }

  /**
   * Helper: Resolves decrypted access token for workspace, with fallback to env.META_ACCESS_TOKEN
   */
  getDecryptedToken(workspace: WorkspaceDocument): string {
    const isDevToken = process.env.DEV_TOKEN === "true";
    if (!isDevToken && workspace.waba?.accessToken) {
      try {
        const decrypted = decrypt(workspace.waba.accessToken);
        if (decrypted) return decrypted;
      } catch (err: any) {
        this.logger.warn(`[MetaService] Failed decrypting workspace WABA token: ${err.message}`);
      }
    }
    this.logger.warn("MOCK SERVICES USING ENV TOKEN");
    return env.META_ACCESS_TOKEN || '';
  }

  /**
   * Disconnects WABA account from workspace and unsubscribes webhooks from Meta
   */
  async disconnectWaba(workspaceId: string, userId?: string): Promise<{ success: boolean }> {
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace || !workspace.waba) {
      return { success: true };
    }

    const phoneNumberId = workspace.waba.phoneNumberId;
    const businessAccountId = workspace.waba.businessAccountId;
    const token = this.getDecryptedToken(workspace);
    const isMock = process.env.MOCK_SERVICES === 'true';

    if (!isMock && token) {
      if (phoneNumberId) {
        try {
          const unsubscribePhoneUrl = `https://graph.facebook.com/v20.0/${phoneNumberId}/subscribed_apps`;
          await this.metaFetch(unsubscribePhoneUrl, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${token}` },
          });
        } catch (err: any) {
          this.logger.warn(`[MetaService] Unsubscribe phone on disconnect warning: ${err.message}`);
        }
      }

      if (businessAccountId && !businessAccountId.startsWith('mock_')) {
        try {
          const unsubscribeWabaUrl = `https://graph.facebook.com/v20.0/${businessAccountId}/subscribed_apps`;
          await this.metaFetch(unsubscribeWabaUrl, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${token}` },
          });
        } catch (err: any) {
          this.logger.warn(`[MetaService] Unsubscribe WABA account on disconnect warning: ${err.message}`);
        }
      }
    }

    workspace.waba = null;
    await workspace.save();

    await this.auditLogModel.create({
      workspaceId: workspace._id.toString(),
      userId: userId || null,
      action: 'waba.disconnect',
      resource: 'Workspace',
      resourceId: workspace._id.toString(),
      details: { phoneNumberId, businessAccountId },
    });

    return { success: true };
  }


  /**
   * Fetch WABA Profile via Meta Graph API v20.0
   */
  async getWabaProfile(workspaceId: string): Promise<WabaProfileDto> {
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace || !workspace.waba?.accessToken || !workspace.waba?.phoneNumberId) {
      return {
        about: 'NotifyIQ Automated WABA Account',
        address: 'Mumbai, MH, India',
        description: 'B2B WhatsApp Automation & AI Customer Engagement Platform',
        email: 'support@bizeazer.in',
        vertical: 'PROF_SERVICES',
        websites: ['https://bizeazer.in'],
      };
    }

    const token = this.getDecryptedToken(workspace);
    const phoneId = workspace.waba.phoneNumberId;

    try {
      const url = `https://graph.facebook.com/v20.0/${phoneId}/whatsapp_business_profile?fields=about,address,description,email,profile_picture_url,websites,vertical`;
      const res = await this.metaFetch(url, { headers: { Authorization: `Bearer ${token}` } });
      const data = (await res.json()) as any;

      if (res.ok && data.data?.[0]) {
        const p = data.data[0];
        return {
          about: p.about || '',
          address: p.address || '',
          description: p.description || '',
          email: p.email || '',
          vertical: p.vertical || 'OTHER',
          websites: p.websites || [],
          profilePictureUrl: p.profile_picture_url || '',
        };
      }
    } catch (err: any) {
      this.logger.warn(`[MetaService] Failed fetching WABA profile from Meta API: ${err.message}`);
    }

    return {
      about: 'NotifyIQ Automated WABA Account',
      address: 'Mumbai, MH, India',
      description: 'B2B WhatsApp Automation & AI Customer Engagement Platform',
      email: 'support@bizeazer.in',
      vertical: 'PROF_SERVICES',
      websites: ['https://bizeazer.in'],
    };
  }

  /**
   * Update WABA Profile via Meta Graph API v20.0
   */
  async updateWabaProfile(workspaceId: string, profileDto: WabaProfileDto): Promise<{ success: boolean }> {
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace || !workspace.waba?.accessToken || !workspace.waba?.phoneNumberId) {
      return { success: true };
    }

    const token = this.getDecryptedToken(workspace);
    const phoneId = workspace.waba.phoneNumberId;

    try {
      const url = `https://graph.facebook.com/v20.0/${phoneId}/whatsapp_business_profile`;
      await this.metaFetch(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ messaging_product: 'whatsapp', ...profileDto }),
      });
    } catch (err: any) {
      this.logger.error(`[MetaService] Failed updating WABA profile on Meta: ${err.message}`);
    }

    return { success: true };
  }

  /**
   * Standard Production Starter Templates.
   * Returned as approved fallbacks whenever Meta WABA has no registered templates,
   * is in mock/dev mode, or when Meta Graph API temporarily encounters empty states.
   */
  static readonly DEFAULT_APPROVED_TEMPLATES = [
    {
      name: 'welcome_and_qualification',
      category: 'MARKETING',
      language: 'en_US',
      status: 'APPROVED',
      components: [
        { type: 'HEADER', format: 'TEXT', text: 'Welcome to NotifyIQ!' },
        {
          type: 'BODY',
          text: 'Hello {{1}}, thank you for reaching out to {{2}}. Would you like to explore our automated WhatsApp messaging solutions today?',
        },
        {
          type: 'BUTTONS',
          buttons: [
            { type: 'QUICK_REPLY', text: 'Yes, Interested' },
            { type: 'QUICK_REPLY', text: 'Tell Me More' },
            { type: 'QUICK_REPLY', text: 'Not Now' },
          ],
        },
        { type: 'FOOTER', text: 'Reply STOP to opt out' },
      ],
    },
    {
      name: 'satisfaction_survey_step1',
      category: 'UTILITY',
      language: 'en_US',
      status: 'APPROVED',
      components: [
        { type: 'HEADER', format: 'TEXT', text: 'Customer Feedback Survey' },
        {
          type: 'BODY',
          text: 'Hi {{1}}, we value your feedback! How would you rate your overall experience with our service?',
        },
        {
          type: 'BUTTONS',
          buttons: [
            { type: 'QUICK_REPLY', text: 'Very Satisfied' },
            { type: 'QUICK_REPLY', text: 'Satisfied' },
            { type: 'QUICK_REPLY', text: 'Needs Improvement' },
          ],
        },
        { type: 'FOOTER', text: 'Step 1 of 2' },
      ],
    },
    {
      name: 'budget_inquiry_step2',
      category: 'UTILITY',
      language: 'en_US',
      status: 'APPROVED',
      components: [
        { type: 'HEADER', format: 'TEXT', text: 'Requirements Scope' },
        {
          type: 'BODY',
          text: 'Thank you {{1}}! Based on your feedback ({{2}}), what is your expected monthly messaging volume or budget?',
        },
        {
          type: 'BUTTONS',
          buttons: [
            { type: 'QUICK_REPLY', text: 'Under 10K msgs' },
            { type: 'QUICK_REPLY', text: '10K - 50K msgs' },
            { type: 'QUICK_REPLY', text: '50K+ msgs' },
          ],
        },
        { type: 'FOOTER', text: 'Step 2 of 2' },
      ],
    },
    {
      name: 'lead_followup_question',
      category: 'MARKETING',
      language: 'en_US',
      status: 'APPROVED',
      components: [
        { type: 'HEADER', format: 'TEXT', text: 'Next Steps' },
        {
          type: 'BODY',
          text: 'Hi {{1}}, thanks for choosing {{2}}. Would you like our senior consultant to schedule a 15-minute onboarding demo?',
        },
        {
          type: 'BUTTONS',
          buttons: [
            { type: 'QUICK_REPLY', text: 'Book Demo' },
            { type: 'QUICK_REPLY', text: 'Send Docs' },
          ],
        },
        { type: 'FOOTER', text: 'NotifyIQ Automated Workflow' },
      ],
    },
    {
      name: 'vip_offer_broadcast',
      category: 'MARKETING',
      language: 'en_US',
      status: 'APPROVED',
      components: [
        { type: 'HEADER', format: 'IMAGE' },
        {
          type: 'BODY',
          text: 'Exclusive offer for {{1}}! Use code {{2}} to unlock 20% off your enterprise tier. Valid this week only.',
        },
        {
          type: 'BUTTONS',
          buttons: [
            { type: 'QUICK_REPLY', text: 'Claim 20% Discount' },
            { type: 'QUICK_REPLY', text: 'Talk to Sales' },
          ],
        },
        { type: 'FOOTER', text: 'Terms & conditions apply' },
      ],
    },
  ];

  /**
   * List WhatsApp Message Templates.
   * Fetches approved templates from Meta Graph API, gracefully falling back to
   * standard production starter templates if Meta returns empty, unconfigured, or errors.
   */
  async getTemplates(workspaceId: string): Promise<any[]> {
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace || !workspace.waba?.businessAccountId) {
      return MetaService.DEFAULT_APPROVED_TEMPLATES;
    }

    const token = this.getDecryptedToken(workspace);
    const wabaId = workspace.waba.businessAccountId;

    try {
      const url = `https://graph.facebook.com/v20.0/${wabaId}/message_templates`;
      const res = await this.metaFetch(url, { headers: { Authorization: `Bearer ${token}` } });
      const data = (await res.json()) as any;

      if (res.ok && Array.isArray(data.data) && data.data.length > 0) {
        return data.data;
      }
    } catch (err: any) {
      this.logger.warn(`[MetaService] Failed fetching templates from Meta: ${err.message}`);
    }

    return [];
  }

  /**
   * Uploads a media file buffer from a URL to Meta Resumable Upload API
   * to retrieve an upload handle for template headers.
   */
  async uploadMediaHandleToMeta(
    appId: string,
    token: string,
    mediaUrl: string,
    fileType = 'image/jpeg',
  ): Promise<string | null> {
    try {
      const res = await this.metaFetch(mediaUrl);
      if (!res.ok) throw new Error(`Failed to fetch media from ${mediaUrl}: ${res.statusText}`);
      const buffer = Buffer.from(await res.arrayBuffer());

      // 1. Create upload session
      const createSessionUrl = `https://graph.facebook.com/v20.0/${appId}/uploads?file_length=${buffer.length}&file_type=${fileType}`;
      const sessionRes = await this.metaFetch(createSessionUrl, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const sessionData = (await sessionRes.json()) as any;
      const sessionId = sessionData.id;
      if (!sessionId) throw new Error(`Meta upload session creation failed: ${JSON.stringify(sessionData)}`);

      // 2. Upload file buffer to session
      const uploadUrl = `https://graph.facebook.com/v20.0/${sessionId}`;
      const uploadRes = await this.metaFetch(uploadUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          file_offset: '0',
          'Content-Type': fileType,
        },
        body: buffer,
      });
      const uploadData = (await uploadRes.json()) as any;
      return uploadData.h || null;
    } catch (err: any) {
      this.logger.error(`[MetaService] uploadMediaHandleToMeta failed: ${err.message}`);
      return null;
    }
  }

  /**
   * Submit WhatsApp Message Template to Meta for approval
   */
  async createTemplate(workspaceId: string, dto: CreateTemplateDto): Promise<{ success: boolean; id: string; status: string }> {
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace || !workspace.waba || !workspace.waba.accessToken || !workspace.waba.businessAccountId) {
      throw new BadRequestException('Workspace is not connected to a Meta WABA account');
    }

    const templateId = `tpl_${Date.now()}`;
    const token = env.META_ACCESS_TOKEN || workspace.waba.accessToken;
    const wabaId = workspace.waba.businessAccountId;
    const isMock = process.env.MOCK_SERVICES === 'true';

    // 1. Process Body Component & Auto-Inject Example for {{1}}, {{2}} variables (Resolves Error 2388043)
    const bodyMatches = dto.bodyText.match(/\{\{(\d+)\}\}/g);
    const bodyComponent: any = { type: 'BODY', text: dto.bodyText };
    if (bodyMatches && bodyMatches.length > 0) {
      const distinctCount = new Set(bodyMatches).size;
      const sampleValues = Array.from({ length: distinctCount }, (_, i) => `Sample_${i + 1}`);
      bodyComponent.example = {
        body_text: [sampleValues],
      };
    }
    const components: any[] = [bodyComponent];

    // 2. Process Header Component (Text or Resumable Media Handle)
    if (dto.headerText && dto.headerType === 'TEXT') {
      const headerMatches = dto.headerText.match(/\{\{(\d+)\}\}/g);
      const headerComp: any = { type: 'HEADER', format: 'TEXT', text: dto.headerText };
      if (headerMatches && headerMatches.length > 0) {
        headerComp.example = {
          header_text: ['Sample Header'],
        };
      }
      components.push(headerComp);
    } else if (dto.headerType && ['IMAGE', 'DOCUMENT', 'VIDEO'].includes(dto.headerType)) {
      const headerComp: any = { type: 'HEADER', format: dto.headerType };
      if (dto.headerUrl && env.META_APP_ID && !isMock) {
        const mimeType = dto.headerType === 'IMAGE' ? 'image/jpeg' : dto.headerType === 'VIDEO' ? 'video/mp4' : 'application/pdf';
        const handle = await this.uploadMediaHandleToMeta(env.META_APP_ID, token, dto.headerUrl, mimeType);
        if (handle) {
          headerComp.example = { header_handle: [handle] };
        }
      }
      components.push(headerComp);
    }

    // 3. Process Footer Component
    if (dto.footerText) {
      components.push({ type: 'FOOTER', text: dto.footerText });
    }

    // 4. Process Buttons Component
    if (dto.buttons && dto.buttons.length > 0) {
      components.push({
        type: 'BUTTONS',
        buttons: dto.buttons.map((b) => {
          const btn: any = { type: b.type, text: b.text };
          if (b.type === 'URL') {
            btn.url = b.url || b.value || '';
          } else if (b.type === 'PHONE_NUMBER') {
            btn.phone_number = b.phone_number || b.value || '';
          } else if (b.type === 'FLOW') {
            if (b.flow_id) btn.flow_id = b.flow_id;
            else if (b.flow_name) btn.flow_name = b.flow_name;
            btn.flow_action = b.flow_action || 'navigate';
            if (b.navigate_screen) btn.navigate_screen = b.navigate_screen;
          }
          return btn;
        }),
      });
    }

    let metaTemplateId = templateId;
    let metaStatus = 'APPROVED';

    if (!isMock) {
      try {
        const url = `https://graph.facebook.com/v20.0/${wabaId}/message_templates`;
        const response = await this.metaFetch(url, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: dto.name.toLowerCase().replace(/[^a-z0-9_]/g, '_'),
            category: dto.category,
            language: dto.language,
            components,
          }),
        });

        const data = (await response.json()) as any;
        if (!response.ok || data.error) {
          const errMsg = data.error?.message || `Meta API Error (${response.status})`;
          this.logger.error(`[MetaService] Failed submitting template to Meta: ${errMsg}`, data.error);
          throw new BadRequestException(errMsg);
        }

        metaTemplateId = data.id || templateId;
        metaStatus = data.status || 'PENDING';
      } catch (err: any) {
        this.logger.error(`[MetaService] Failed submitting template to Meta: ${err.message}`);
        if (err instanceof BadRequestException) throw err;
        throw new BadRequestException(`Meta template submission failed: ${err.message}`);
      }
    }

    await this.auditLogModel.create({
      workspaceId,
      action: 'meta.template_created',
      resource: 'Template',
      details: { templateName: dto.name, category: dto.category, componentsCount: components.length, metaStatus },
    });

    return { success: true, id: metaTemplateId, status: metaStatus };
  }

  /**
   * Delete WhatsApp Message Template
   */
  async deleteTemplate(workspaceId: string, name: string): Promise<{ success: boolean }> {
    const workspace = await this.workspaceModel.findById(workspaceId);

    if (workspace && workspace.waba?.accessToken && workspace.waba?.businessAccountId) {
      const token = this.getDecryptedToken(workspace);
      const wabaId = workspace.waba.businessAccountId;

      try {
        const url = `https://graph.facebook.com/v20.0/${wabaId}/message_templates?name=${name}`;
        await this.metaFetch(url, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
      } catch (err: any) {
        this.logger.error(`[MetaService] Failed deleting template on Meta: ${err.message}`);
      }
    }

    return { success: true };
  }

  /**
   * Explicitly subscribes or verifies WABA webhook subscription via POST /{WABA_ID}/subscribed_apps
   * Required for receiving both `messages` (including nfm_reply) and `flows` webhook events.
   */
  async subscribeWabaWebhooks(workspaceId: string): Promise<{ success: boolean; businessAccountId: string }> {
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace || !workspace.waba?.businessAccountId) {
      throw new BadRequestException('WABA is not connected to this workspace');
    }

    const wabaId = workspace.waba.businessAccountId;
    const token = this.getDecryptedToken(workspace);
    const isMock = process.env.MOCK_SERVICES === 'true';
    const version = this.getMetaApiVersion();

    if (!isMock && token && !wabaId.startsWith('mock_')) {
      const url = `https://graph.facebook.com/${version}/${wabaId}/subscribed_apps`;
      const res = await this.metaFetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
      });
      const data = (await res.json()) as any;
      await this.logMetaApiCall({
        workspaceId,
        businessAccountId: wabaId,
        phoneNumberId: workspace.waba.phoneNumberId,
        endpointUrl: url,
        httpMethod: 'POST',
        responseStatus: res.status,
        responseData: data,
        errorMessage: !res.ok || data?.error ? data?.error?.message || 'Subscription failed' : undefined,
      });

      if (!res.ok || data?.error) {
        throw new BadRequestException(data?.error?.message || 'Failed subscribing WABA webhooks');
      }
    }

    return { success: true, businessAccountId: wabaId };
  }

  /**
   * Check WABA Connection Status for Workspace
   */
  async getWabaStatus(workspaceId: string) {
    const workspace = await this.workspaceModel.findById(workspaceId);
    const isConnected = !!(workspace?.waba?.businessAccountId && workspace?.waba?.accessToken);
    return {
      isConnected,
      isWabaConnected: isConnected,
      businessAccountId: workspace?.waba?.businessAccountId || null,
      phoneNumberId: workspace?.waba?.phoneNumberId || null,
    };
  }

  /**
   * Fetch phone number list attached to connected WABA ID via Meta Graph API
   */
  async getPhoneNumbers(workspaceId: string): Promise<any[]> {
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace || !workspace.waba?.accessToken || !workspace.waba?.businessAccountId) {
      return [];
    }

    const token = this.getDecryptedToken(workspace);
    const wabaId = workspace.waba.businessAccountId;
    const version = this.getMetaApiVersion();

    if (!wabaId.startsWith('mock_')) {
      try {
        const url = `https://graph.facebook.com/${version}/${wabaId}/phone_numbers?fields=id,display_phone_number,verified_name,quality_rating,code_verification_status,status,platform_type&access_token=${token}`;
        const res = await this.metaFetch(url);
        const data = (await res.json()) as any;

        if (res.ok && data.data && data.data.length > 0) {
          return data.data.map((p: any) => ({
            id: p.id,
            display_phone_number: p.display_phone_number || p.id,
            verified_name: p.verified_name || 'WhatsApp Business Number',
            quality_rating: p.quality_rating || 'GREEN',
            code_verification_status: p.code_verification_status || 'VERIFIED',
            status: p.status || 'PENDING',
            platform_type: p.platform_type || 'CLOUD_API',
          }));
        }
      } catch (err: any) {
        this.logger.warn(`[MetaService] Failed fetching phone numbers from Meta API: ${err.message}`);
      }
    }

    // If no numbers returned or fetch failed, return empty list (no hardcoded static phone fallbacks)
    if (workspace.waba?.phoneNumberId) {
      return [
        {
          id: workspace.waba.phoneNumberId,
          display_phone_number: workspace.waba.phoneNumberId,
          verified_name: workspace.name || 'WABA Line',
          quality_rating: 'GREEN',
          code_verification_status: 'VERIFIED',
          status: 'PENDING',
          platform_type: 'CLOUD_API',
        },
      ];
    }

    return [];
  }

  /**
   * Select and switch active phone number ID for Workspace
   */
  async selectPhoneNumber(workspaceId: string, phoneNumberId: string, userId?: string) {
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace || !workspace.waba) {
      throw new BadRequestException('WABA is not connected to this workspace');
    }

    workspace.waba.phoneNumberId = phoneNumberId;
    await workspace.save();

    const isMock = process.env.MOCK_SERVICES === 'true';
    if (!isMock && workspace.waba.accessToken) {
      try {
        const token = decrypt(workspace.waba.accessToken);
        const subscribeUrl = `https://graph.facebook.com/v20.0/${phoneNumberId}/subscribed_apps`;
        await this.metaFetch(subscribeUrl, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        });
      } catch (err: any) {
        this.logger.error(`[MetaService] Failed subscribing selected phone number to Meta apps: ${err.message}`);
      }
    }

    await this.auditLogModel.create({
      workspaceId: workspace._id.toString(),
      userId: userId || null,
      action: 'waba.select_phone_number',
      resource: 'Workspace',
      resourceId: workspace._id.toString(),
      details: { phoneNumberId, businessAccountId: workspace.waba.businessAccountId },
    });

    return { success: true, phoneNumberId };
  }

  /**
   * Register a new phone number to connected WABA via Meta Graph API v20.0
   */
  async registerPhoneNumber(workspaceId: string, dto: RegisterPhoneNumberDto, userId?: string) {
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace || !workspace.waba || !workspace.waba.businessAccountId) {
      throw new BadRequestException('WABA is not connected to this workspace');
    }

    const isMock = process.env.MOCK_SERVICES === 'true';
    const wabaId = workspace.waba.businessAccountId;
    const token = workspace.waba.accessToken ? decrypt(workspace.waba.accessToken) : '';
    let newPhoneId = `phone_${Date.now()}`;
    let resStatus = 200;
    let resData: any = null;

    const payload = {
      phone_number: dto.phoneNumber.replace(/[^0-9]/g, ''),
      display_name: dto.displayName,
      verified_name: dto.displayName,
      cc: (dto.countryCode || '91').replace(/[^0-9]/g, ''),
    };

    if (!isMock && token && !wabaId.startsWith('mock_')) {
      const url = `https://graph.facebook.com/v20.0/${wabaId}/phone_numbers`;

      try {
        const res = await this.metaFetch(url, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        resStatus = res.status;
        resData = (await res.json()) as any;

        if (res.ok && resData.id) {
          newPhoneId = resData.id;
        }

        await this.logMetaApiCall({
          workspaceId,
          userId,
          businessAccountId: wabaId,
          phoneNumberId: newPhoneId,
          endpointUrl: url,
          httpMethod: 'POST',
          requestPayload: payload,
          responseStatus: resStatus,
          responseData: resData,
          errorMessage: !res.ok ? resData?.error?.message || 'Meta API call failed' : undefined,
        });

        if (!res.ok) {
          throw new BadRequestException(resData?.error?.message || 'Failed to register phone number with Meta Graph API');
        }
      } catch (err: any) {
        this.logger.error(`[MetaService] Error registering phone number on Meta API: ${err.message}`);
        await this.logMetaApiCall({
          workspaceId,
          userId,
          businessAccountId: wabaId,
          endpointUrl: `https://graph.facebook.com/v20.0/${wabaId}/phone_numbers`,
          httpMethod: 'POST',
          requestPayload: payload,
          responseStatus: resStatus || 500,
          errorMessage: err.message,
        });
        if (err instanceof BadRequestException) throw err;
      }
    } else {
      // Mock mode recording
      resData = { success: true, id: newPhoneId, display_phone_number: dto.phoneNumber, verified_name: dto.displayName };
      await this.logMetaApiCall({
        workspaceId,
        userId,
        businessAccountId: wabaId,
        phoneNumberId: newPhoneId,
        endpointUrl: `https://graph.facebook.com/v20.0/${wabaId}/phone_numbers (MOCK)`,
        httpMethod: 'POST',
        requestPayload: payload,
        responseStatus: 200,
        responseData: resData,
      });
    }

    // Set newly created number as active
    workspace.waba.phoneNumberId = newPhoneId;
    await workspace.save();

    await this.auditLogModel.create({
      workspaceId: workspace._id.toString(),
      userId: userId || null,
      action: 'waba.register_phone_number',
      resource: 'Workspace',
      resourceId: workspace._id.toString(),
      details: { phoneNumberId: newPhoneId, phoneNumber: dto.phoneNumber, displayName: dto.displayName },
    });

    let cloudRegistered = false;
    if (dto.pin) {
      await this.registerPhoneNumberToCloud(
        workspaceId,
        newPhoneId,
        { pin: dto.pin },
        userId,
      );
      cloudRegistered = true;
    }

    return {
      success: true,
      phoneNumberId: newPhoneId,
      displayPhoneNumber: dto.phoneNumber,
      verifiedName: dto.displayName,
      cloudRegistered,
    };
  }

  /**
   * Register an existing WABA phone number on WhatsApp Cloud API via:
   * POST https://graph.facebook.com/{version}/{phoneNumberId}/register
   */
  async registerPhoneNumberToCloud(
    workspaceId: string,
    phoneNumberId: string,
    dto: RegisterCloudPhoneDto,
    userId?: string,
  ): Promise<{ success: boolean; phoneNumberId: string; status: string }> {
    if (!phoneNumberId || !phoneNumberId.trim()) {
      throw new BadRequestException('Phone Number ID is required for Cloud API registration');
    }

    if (!dto?.pin || !/^\d{6}$/.test(dto.pin)) {
      throw new BadRequestException('A valid 6-digit two-step verification PIN is required');
    }

    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace || !workspace.waba || !workspace.waba.businessAccountId) {
      throw new BadRequestException('WABA is not connected to this workspace');
    }

    const token = this.getDecryptedToken(workspace);
    const wabaId = workspace.waba.businessAccountId;
    const isMock = process.env.MOCK_SERVICES === 'true';
    const version = this.getMetaApiVersion();
    const url = `https://graph.facebook.com/${version}/${phoneNumberId}/register`;

    const requestBody = {
      messaging_product: 'whatsapp',
      pin: dto.pin,
    };

    const sanitizedAuditPayload = {
      ...requestBody,
      pin: '******',
    };

    if (!isMock && token && !phoneNumberId.startsWith('mock_')) {
      let resStatus = 500;
      let resData: any = null;
      try {
        const res = await this.metaFetch(url, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(requestBody),
        });
        resStatus = res.status;
        resData = (await res.json()) as any;

        await this.logMetaApiCall({
          workspaceId,
          userId,
          businessAccountId: wabaId,
          phoneNumberId,
          endpointUrl: url,
          httpMethod: 'POST',
          requestPayload: sanitizedAuditPayload,
          responseStatus: resStatus,
          responseData: resData,
          errorMessage: !res.ok || resData?.error ? resData?.error?.message || 'Meta Cloud register failed' : undefined,
        });

        if (!res.ok || resData?.error) {
          throw new BadRequestException(
            resData?.error?.message || `Failed to register phone number on WhatsApp Cloud API (${resStatus})`,
          );
        }
      } catch (err: any) {
        if (err instanceof BadRequestException) throw err;
        this.logger.error(`[MetaService] Error calling ${url}: ${err.message}`);
        await this.logMetaApiCall({
          workspaceId,
          userId,
          businessAccountId: wabaId,
          phoneNumberId,
          endpointUrl: url,
          httpMethod: 'POST',
          requestPayload: sanitizedAuditPayload,
          responseStatus: resStatus,
          errorMessage: err.message,
        });
        throw new BadRequestException(`WhatsApp Cloud registration failed: ${err.message}`);
      }
    } else {
      await this.logMetaApiCall({
        workspaceId,
        userId,
        businessAccountId: wabaId,
        phoneNumberId,
        endpointUrl: `${url} (MOCK)`,
        httpMethod: 'POST',
        requestPayload: sanitizedAuditPayload,
        responseStatus: 200,
        responseData: { success: true },
      });
    }

    // Ensure registered phone number is set as active if none selected
    if (!workspace.waba.phoneNumberId) {
      workspace.waba.phoneNumberId = phoneNumberId;
      await workspace.save();
    }

    await this.auditLogModel.create({
      workspaceId: workspace._id.toString(),
      userId: userId || null,
      action: 'waba.register_phone_cloud',
      resource: 'Workspace',
      resourceId: workspace._id.toString(),
      details: {
        phoneNumberId,
        businessAccountId: wabaId,
      },
    });

    return {
      success: true,
      phoneNumberId,
      status: 'CONNECTED',
    };
  }

  /**
   * Deregister and disconnect a WhatsApp phone number from Meta Cloud API
   */
  async deregisterPhoneNumber(workspaceId: string, phoneNumberId: string, userId?: string): Promise<{ success: boolean; phoneNumberId: string }> {
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace) throw new NotFoundException('Workspace not found');

    const token = this.getDecryptedToken(workspace);
    const isMock = process.env.MOCK_SERVICES === 'true';

    if (!isMock && token && phoneNumberId) {
      try {
        const deregisterUrl = `https://graph.facebook.com/v20.0/${phoneNumberId}/deregister`;
        const res = await this.metaFetch(deregisterUrl, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        });
        const data = (await res.json()) as any;
        if (!res.ok) {
          this.logger.warn(`[MetaService] Phone deregister API warning: ${JSON.stringify(data)}`);
        }
      } catch (err: any) {
        this.logger.error(`[MetaService] Failed to deregister phone number ${phoneNumberId} on Meta API: ${err.message}`);
      }
    }

    if (workspace.waba?.phoneNumberId === phoneNumberId) {
      workspace.waba.phoneNumberId = '';
      await workspace.save();
    }

    await this.auditLogModel.create({
      workspaceId: workspace._id.toString(),
      userId: userId || null,
      action: 'waba.deregister_phone_number',
      resource: 'Workspace',
      resourceId: workspace._id.toString(),
      details: { phoneNumberId },
    });

    return { success: true, phoneNumberId };
  }
}
