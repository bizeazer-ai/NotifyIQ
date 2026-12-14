import React, { createContext, useContext, useEffect, useState, useCallback, useMemo } from 'react';
import { apiClient } from '../lib/api/apiClient';

export interface WhiteLabelBranding {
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
  domainVerifiedAt: string | null;
  supportUrl: string | null;
  copyrightText: string | null;
  isSubAccountFallback?: boolean;
  workspaceId?: string;
  workspaceName?: string;
}

export const DEFAULT_BRANDING: WhiteLabelBranding = {
  brandName: 'NotifyIQ',
  logoUrl: null,
  faviconUrl: null,
  brandColor: '#2563EB',
  accentColor: '#EA580C',
  themeMode: 'light',
  customCss: null,
  customDomain: null,
  cnameTarget: 'console.notifyiq.app',
  domainStatus: 'unconfigured',
  domainVerifiedAt: null,
  supportUrl: null,
  copyrightText: null,
  isSubAccountFallback: false,
};

interface WhiteLabelContextValue {
  branding: WhiteLabelBranding;
  isWhiteLabeled: boolean;
  isCustomDomain: boolean;
  activeHostname: string;
  loading: boolean;
  applyTheme: (partial: Partial<WhiteLabelBranding>) => void;
  refreshBranding: () => Promise<void>;
}

const WhiteLabelContext = createContext<WhiteLabelContextValue>({
  branding: DEFAULT_BRANDING,
  isWhiteLabeled: false,
  isCustomDomain: false,
  activeHostname: '',
  loading: false,
  applyTheme: () => {},
  refreshBranding: async () => {},
});

/**
 * Calculates a lighter or darker hex color for interactive hover/active states.
 */
function adjustHexBrightness(hex: string, percent: number): string {
  const cleanHex = hex.replace('#', '');
  if (cleanHex.length !== 6) return hex;

  const num = parseInt(cleanHex, 16);
  let r = (num >> 16) + Math.round(255 * (percent / 100));
  let g = ((num >> 8) & 0x00ff) + Math.round(255 * (percent / 100));
  let b = (num & 0x0000ff) + Math.round(255 * (percent / 100));

  r = Math.min(255, Math.max(0, r));
  g = Math.min(255, Math.max(0, g));
  b = Math.min(255, Math.max(0, b));

  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}

/**
 * Converts hex to rgba string
 */
function hexToRgba(hex: string, alpha: number): string {
  const cleanHex = hex.replace('#', '');
  if (cleanHex.length !== 6) return `rgba(37, 99, 235, ${alpha})`;
  const num = parseInt(cleanHex, 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export const WhiteLabelProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [branding, setBranding] = useState<WhiteLabelBranding>(DEFAULT_BRANDING);
  const [loading, setLoading] = useState<boolean>(true);

  const activeHostname = useMemo(() => {
    if (typeof window === 'undefined') return '';
    // Check if query parameter specifies custom domain for testing (e.g. ?whitelabel_domain=mydomain.console.app)
    const urlParams = new URLSearchParams(window.location.search);
    const override = urlParams.get('whitelabel_domain') || localStorage.getItem('whitelabel_test_domain');
    if (override) return override.toLowerCase().trim();
    return window.location.hostname.toLowerCase();
  }, []);

  const isDefaultDomain = useMemo(() => {
    return (
      activeHostname === 'localhost' ||
      activeHostname === '127.0.0.1' ||
      activeHostname === 'console.notifyiq.app' ||
      activeHostname === 'notifyiq.app' ||
      activeHostname === ''
    );
  }, [activeHostname]);

  const isWhiteLabeled = useMemo(() => {
    return (
      !isDefaultDomain ||
      Boolean(branding.customDomain) ||
      Boolean(branding.brandName && branding.brandName !== 'NotifyIQ') ||
      Boolean(branding.logoUrl)
    );
  }, [isDefaultDomain, branding]);

  /**
   * Dynamically applies theme colors, favicons, custom CSS, and document titles
   */
  const applyThemeToDom = useCallback((brand: WhiteLabelBranding) => {
    if (typeof document === 'undefined') return;

    const root = document.documentElement;
    const primary = brand.brandColor || '#2563EB';
    const accent = brand.accentColor || '#EA580C';

    // Primary Palette Tokens
    root.style.setProperty('--color-primary', primary);
    root.style.setProperty('--color-primary-hover', adjustHexBrightness(primary, -12));
    root.style.setProperty('--color-primary-light', adjustHexBrightness(primary, 15));
    root.style.setProperty('--color-primary-muted', hexToRgba(primary, 0.12));
    root.style.setProperty('--color-border-focus', primary);
    root.style.setProperty('--accent', primary);
    root.style.setProperty('--accent-light', adjustHexBrightness(primary, 15));

    // Accent Palette Tokens
    root.style.setProperty('--color-accent', accent);
    root.style.setProperty('--color-accent-hover', adjustHexBrightness(accent, -12));
    root.style.setProperty('--color-accent-light', adjustHexBrightness(accent, 15));
    root.style.setProperty('--color-accent-muted', hexToRgba(accent, 0.12));

    // Document Title
    const title = brand.brandName ? `${brand.brandName} Console` : 'NotifyIQ Console';
    if (!document.title.includes(title)) {
      document.title = title;
    }

    // Dynamic Favicon
    const faviconUrl = brand.faviconUrl || brand.logoUrl;
    if (faviconUrl) {
      let link: HTMLLinkElement | null = document.querySelector("link[rel*='icon']");
      if (!link) {
        link = document.createElement('link');
        link.type = 'image/x-icon';
        link.rel = 'shortcut icon';
        document.getElementsByTagName('head')[0].appendChild(link);
      }
      link.href = faviconUrl;
    }

    // Dynamic Custom CSS Tag
    const customCssId = 'whitelabel-custom-styles';
    let styleTag = document.getElementById(customCssId) as HTMLStyleElement | null;
    if (brand.customCss && brand.customCss.trim()) {
      if (!styleTag) {
        styleTag = document.createElement('style');
        styleTag.id = customCssId;
        document.head.appendChild(styleTag);
      }
      styleTag.textContent = brand.customCss;
    } else if (styleTag) {
      styleTag.remove();
    }
  }, []);

  const applyTheme = useCallback(
    (partial: Partial<WhiteLabelBranding>) => {
      setBranding((prev) => {
        const next = { ...prev, ...partial };
        applyThemeToDom(next);
        return next;
      });
    },
    [applyThemeToDom],
  );

  const refreshBranding = useCallback(async () => {
    try {
      setLoading(true);

      // If accessing via custom domain, resolve by domain
      if (!isDefaultDomain) {
        const res = await apiClient
          .get<{ data: { branding: WhiteLabelBranding; workspaceId: string; workspaceName: string } }>(
            `/api/workspaces/resolve-domain/${activeHostname}`,
          )
          .catch(() => null);

        if (res?.data?.branding) {
          const resolved: WhiteLabelBranding = {
            ...DEFAULT_BRANDING,
            ...res.data.branding,
            workspaceId: res.data.workspaceId,
            workspaceName: res.data.workspaceName,
            customDomain: activeHostname,
          };
          setBranding(resolved);
          applyThemeToDom(resolved);
          return;
        }
      }

      // Fallback: Only query workspace branding if a session token exists
      const hasToken =
        typeof window !== 'undefined' && Boolean(localStorage.getItem('notifyiq_token'));
      if (!hasToken) {
        applyThemeToDom(DEFAULT_BRANDING);
        setBranding(DEFAULT_BRANDING);
        return;
      }

      const res = await apiClient
        .get<{ data: WhiteLabelBranding }>('/api/workspaces/whitelabel/settings')
        .catch(() => null);

      if (res?.data) {
        const resolved: WhiteLabelBranding = {
          ...DEFAULT_BRANDING,
          ...res.data,
        };
        setBranding(resolved);
        applyThemeToDom(resolved);
      } else {
        applyThemeToDom(DEFAULT_BRANDING);
      }
    } catch (err) {
      console.warn('[WhiteLabelProvider] Branding resolution fallback to default:', err);
      applyThemeToDom(DEFAULT_BRANDING);
    } finally {
      setLoading(false);
    }
  }, [activeHostname, isDefaultDomain, applyThemeToDom]);

  useEffect(() => {
    refreshBranding();
  }, [refreshBranding]);

  const value = useMemo(
    () => ({
      branding,
      isWhiteLabeled,
      isCustomDomain: !isDefaultDomain,
      activeHostname,
      loading,
      applyTheme,
      refreshBranding,
    }),
    [branding, isWhiteLabeled, isDefaultDomain, activeHostname, loading, applyTheme, refreshBranding],
  );

  return <WhiteLabelContext.Provider value={value}>{children}</WhiteLabelContext.Provider>;
};

export const useWhiteLabel = () => useContext(WhiteLabelContext);
