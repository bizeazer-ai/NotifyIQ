import type { Model } from 'mongoose';
import type { WorkspaceDocument } from '../database/schemas/workspace.schema.js';

export interface ResolvedWorkspaceBranding {
  brandName: string;
  logoUrl: string | null;
  faviconUrl: string | null;
  brandColor: string;
  accentColor: string;
  themeMode: 'light' | 'dark' | 'system';
  customCss: string | null;
  customDomain: string | null;
  cnameTarget: string;
  domainStatus: 'unconfigured' | 'pending' | 'verified' | 'failed';
  domainVerifiedAt: Date | null;
  supportUrl: string | null;
  copyrightText: string | null;
  isSubAccountFallback: boolean;
  parentAgencyName?: string;
}

export function hasCustomWhitelabelConfig(whitelabel: any): boolean {
  if (!whitelabel) return false;
  return Boolean(
    whitelabel.logoUrl ||
      whitelabel.faviconUrl ||
      whitelabel.brandColor ||
      whitelabel.accentColor ||
      whitelabel.themeMode ||
      whitelabel.brandName ||
      whitelabel.customDomain ||
      whitelabel.customCss ||
      whitelabel.supportUrl ||
      whitelabel.copyrightText,
  );
}

function mapWhitelabelFields(
  sourceWorkspace: WorkspaceDocument,
  isSubAccountFallback: boolean,
  parentAgencyName?: string,
): ResolvedWorkspaceBranding {
  const wl = sourceWorkspace.whitelabel || ({} as any);
  const result: ResolvedWorkspaceBranding = {
    brandName: wl.brandName || sourceWorkspace.name,
    logoUrl: wl.logoUrl || null,
    faviconUrl: wl.faviconUrl || null,
    brandColor: wl.brandColor || '#2563EB',
    accentColor: wl.accentColor || '#EA580C',
    themeMode: wl.themeMode || 'light',
    customCss: wl.customCss || null,
    customDomain: wl.customDomain || null,
    cnameTarget: wl.cnameTarget || 'console.notifyiq.app',
    domainStatus: wl.domainStatus || (wl.customDomain ? 'verified' : 'unconfigured'),
    domainVerifiedAt: wl.domainVerifiedAt || null,
    supportUrl: wl.supportUrl || null,
    copyrightText: wl.copyrightText || null,
    isSubAccountFallback,
  };
  if (parentAgencyName) {
    result.parentAgencyName = parentAgencyName;
  }
  return result;
}

export async function resolveWorkspaceBrandingDoc(
  workspace: WorkspaceDocument,
  workspaceModel?: Model<WorkspaceDocument>,
): Promise<ResolvedWorkspaceBranding> {
  if (hasCustomWhitelabelConfig(workspace.whitelabel)) {
    return mapWhitelabelFields(workspace, false);
  }

  const parentAgencyId = workspace.whitelabel?.parentAgencyId;
  if (parentAgencyId && workspaceModel) {
    const parent = await workspaceModel.findById(parentAgencyId);
    if (parent && parent.whitelabel) {
      return mapWhitelabelFields(parent, true, parent.name);
    }
  }

  return mapWhitelabelFields(workspace, false);
}
