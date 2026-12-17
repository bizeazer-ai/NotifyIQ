import React, { createContext, useContext, useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { apiClient } from '../lib/api/apiClient';
import { useAppSelector } from '../store/hooks';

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
  refreshBranding: (options?: { blocking?: boolean }) => Promise<void>;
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

function normalizeHex(hex: string, fallback: string): string {
  if (!hex || typeof hex !== 'string') return fallback;
  const trimmed = hex.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed;
  if (/^[0-9a-fA-F]{6}$/.test(trimmed)) return `#${trimmed}`;
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const [, r, g, b] = trimmed.split('');
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  return fallback;
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = normalizeHex(hex, '#2563EB').replace('#', '');
  const num = parseInt(clean, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

/**
 * Calculates a lighter or darker hex color for interactive hover/active states.
 */
function adjustHexBrightness(hex: string, percent: number): string {
  const [r0, g0, b0] = parseHexRgb(hex);
  const r = Math.min(255, Math.max(0, r0 + Math.round(255 * (percent / 100))));
  const g = Math.min(255, Math.max(0, g0 + Math.round(255 * (percent / 100))));
  const b = Math.min(255, Math.max(0, b0 + Math.round(255 * (percent / 100))));
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}

/**
 * Blends hexA (weightA in 0..1) into hexB.
 */
function mixHex(hexA: string, hexB: string, weightA: number): string {
  const [rA, gA, bA] = parseHexRgb(hexA);
  const [rB, gB, bB] = parseHexRgb(hexB);
  const w = Math.min(1, Math.max(0, weightA));
  const r = Math.round(rA * w + rB * (1 - w));
  const g = Math.round(gA * w + gB * (1 - w));
  const b = Math.round(bA * w + bB * (1 - w));
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}

/**
 * Converts hex to rgba string
 */
function hexToRgba(hex: string, alpha: number): string {
  const [r, g, b] = parseHexRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Chooses crisp foreground text (#FFFFFF or #0F172A) against a background hex.
 */
function getContrastOnColor(hex: string): string {
  const [r, g, b] = parseHexRgb(hex);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.65 ? '#0F172A' : '#FFFFFF';
}

function resolveThemeMode(mode?: 'light' | 'dark' | 'system'): 'light' | 'dark' {
  if (mode === 'dark') return 'dark';
  if (mode === 'system' && typeof window !== 'undefined' && window.matchMedia) {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

const BRAND_CACHE_PREFIX = 'notifyiq_wl_cache:';

function readCachedBranding(key: string): WhiteLabelBranding | null {
  try {
    const raw = sessionStorage.getItem(`${BRAND_CACHE_PREFIX}${key}`);
    if (!raw) return null;
    return JSON.parse(raw) as WhiteLabelBranding;
  } catch {
    return null;
  }
}

function writeCachedBranding(key: string, brand: WhiteLabelBranding) {
  try {
    sessionStorage.setItem(`${BRAND_CACHE_PREFIX}${key}`, JSON.stringify(brand));
  } catch {
    // Ignore storage quota errors
  }
}

export const WhiteLabelProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const authToken = useAppSelector((state) => state.auth.token);
  const isAuthenticated = useAppSelector((state) => state.auth.isAuthenticated);
  const currentWorkspace = useAppSelector((state) => state.workspace.currentWorkspace);
  const workspaceId = currentWorkspace?.id || currentWorkspace?._id || '';

  const activeHostname = useMemo(() => {
    if (typeof window === 'undefined') return '';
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

  const needsFetch = !isDefaultDomain || Boolean(authToken && isAuthenticated);
  const targetKey = `${activeHostname}|${authToken || ''}|${workspaceId}`;

  const [branding, setBranding] = useState<WhiteLabelBranding>(() => {
    if (typeof window !== 'undefined' && needsFetch) {
      const cached = readCachedBranding(targetKey);
      if (cached) return { ...DEFAULT_BRANDING, ...cached };
    }
    return DEFAULT_BRANDING;
  });

  // Track which auth+workspace+domain key has finished its pre-paint branding fetch.
  // Because this is compared synchronously during render, login/boot transitions block
  // route painting on the very first frame without any flash.
  const [resolvedKey, setResolvedKey] = useState<string | null>(() =>
    needsFetch ? null : targetKey,
  );
  const [manualLoading, setManualLoading] = useState<boolean>(false);
  const activeRequestIdRef = useRef<number>(0);

  const isBlockingLoad = needsFetch && resolvedKey !== targetKey;
  const loading = isBlockingLoad || manualLoading;

  const isWhiteLabeled = useMemo(() => {
    return (
      !isDefaultDomain ||
      Boolean(branding.customDomain) ||
      Boolean(branding.brandName && branding.brandName !== 'NotifyIQ') ||
      Boolean(branding.logoUrl)
    );
  }, [isDefaultDomain, branding]);

  /**
   * Dynamically applies theme colors, sidebar palette, light/dark mode, favicons, custom CSS, and document title
   */
  const applyThemeToDom = useCallback((brand: WhiteLabelBranding) => {
    if (typeof document === 'undefined') return;

    const root = document.documentElement;
    const primary = normalizeHex(brand.brandColor, '#2563EB');
    const accent = normalizeHex(brand.accentColor, '#EA580C');
    const effectiveMode = resolveThemeMode(brand.themeMode);

    root.setAttribute('data-theme', effectiveMode);
    root.style.colorScheme = effectiveMode;

    // Primary Palette Tokens
    root.style.setProperty('--color-primary', primary);
    root.style.setProperty('--color-primary-hover', adjustHexBrightness(primary, -12));
    root.style.setProperty('--color-primary-light', adjustHexBrightness(primary, 15));
    root.style.setProperty('--color-primary-muted', hexToRgba(primary, 0.14));
    root.style.setProperty('--color-on-primary', getContrastOnColor(primary));
    root.style.setProperty('--color-border-focus', primary);
    root.style.setProperty('--accent', primary);
    root.style.setProperty('--accent-light', adjustHexBrightness(primary, 15));

    // Accent Palette Tokens
    root.style.setProperty('--color-accent', accent);
    root.style.setProperty('--color-accent-hover', adjustHexBrightness(accent, -12));
    root.style.setProperty('--color-accent-light', adjustHexBrightness(accent, 15));
    root.style.setProperty('--color-accent-muted', hexToRgba(accent, 0.14));
    root.style.setProperty('--color-on-accent', getContrastOnColor(accent));

    // Dynamic Sidebar Palette (tints sidebar surface/cards/borders from brandColor + themeMode)
    if (effectiveMode === 'dark') {
      root.style.setProperty('--sidebar-bg', mixHex(primary, '#090D16', 0.14));
      root.style.setProperty('--sidebar-surface', mixHex(primary, '#111827', 0.18));
      root.style.setProperty('--sidebar-border', mixHex(primary, '#1F2937', 0.22));
      root.style.setProperty('--sidebar-card-border', mixHex(primary, '#334155', 0.24));
    } else {
      root.style.setProperty('--sidebar-bg', mixHex(primary, '#0F172A', 0.14));
      root.style.setProperty('--sidebar-surface', mixHex(primary, '#1E293B', 0.18));
      root.style.setProperty('--sidebar-border', mixHex(primary, '#1E293B', 0.22));
      root.style.setProperty('--sidebar-card-border', mixHex(primary, '#334155', 0.24));
    }
    root.style.setProperty('--sidebar-text', '#F8FAFC');
    root.style.setProperty('--sidebar-text-muted', '#94A3B8');
    root.style.setProperty('--sidebar-hover-bg', 'rgba(255, 255, 255, 0.08)');

    // Document Title
    const title = brand.brandName ? `${brand.brandName} Console` : 'NotifyIQ Console';
    document.title = title;

    // Dynamic Favicon
    const faviconUrl = brand.faviconUrl || brand.logoUrl;
    let link: HTMLLinkElement | null = document.querySelector("link[rel*='icon']");
    if (faviconUrl) {
      if (!link) {
        link = document.createElement('link');
        link.type = 'image/x-icon';
        link.rel = 'shortcut icon';
        document.getElementsByTagName('head')[0].appendChild(link);
      }
      link.href = faviconUrl;
    } else if (link) {
      link.href = '/favicon.svg';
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
        if (needsFetch) {
          writeCachedBranding(targetKey, next);
        }
        return next;
      });
    },
    [applyThemeToDom, needsFetch, targetKey],
  );

  const loadBrandingForTarget = useCallback(
    async (keyToResolve: string, options?: { blocking?: boolean }) => {
      const requestId = ++activeRequestIdRef.current;
      const shouldManualLoad = options?.blocking === true;
      if (shouldManualLoad) {
        setManualLoading(true);
      }

      try {
        let resolved: WhiteLabelBranding | null = null;

        // 1. If authenticated, prioritize tenant workspace white-label settings
        const hasToken =
          typeof window !== 'undefined' && Boolean(localStorage.getItem('notifyiq_token'));
        if (hasToken) {
          const settingsRes = await apiClient
            .get<{ data: WhiteLabelBranding }>('/api/workspaces/whitelabel/settings')
            .catch(() => null);
          if (settingsRes?.data) {
            resolved = {
              ...DEFAULT_BRANDING,
              ...settingsRes.data,
            };
          }
        }

        // 2. If accessing via custom domain and not yet resolved (e.g. login page or fallback)
        if (!resolved && !isDefaultDomain) {
          const domainRes = await apiClient
            .get<{ data: { branding: WhiteLabelBranding; workspaceId: string; workspaceName: string } }>(
              `/api/workspaces/resolve-domain/${activeHostname}`,
            )
            .catch(() => null);

          if (domainRes?.data?.branding) {
            resolved = {
              ...DEFAULT_BRANDING,
              ...domainRes.data.branding,
              workspaceId: domainRes.data.workspaceId,
              workspaceName: domainRes.data.workspaceName,
              customDomain: activeHostname,
            };
          }
        }

        if (activeRequestIdRef.current !== requestId) return;

        const finalBranding = resolved || DEFAULT_BRANDING;
        setBranding(finalBranding);
        applyThemeToDom(finalBranding);
        if (resolved) {
          writeCachedBranding(keyToResolve, finalBranding);
        }
      } catch (err) {
        if (activeRequestIdRef.current !== requestId) return;
        console.warn('[WhiteLabelProvider] Branding resolution fallback to default:', err);
        setBranding(DEFAULT_BRANDING);
        applyThemeToDom(DEFAULT_BRANDING);
      } finally {
        if (activeRequestIdRef.current === requestId) {
          setResolvedKey(keyToResolve);
          if (shouldManualLoad) {
            setManualLoading(false);
          }
        }
      }
    },
    [activeHostname, isDefaultDomain, applyThemeToDom],
  );

  const refreshBranding = useCallback(
    async (options?: { blocking?: boolean }) => {
      if (!needsFetch) {
        setBranding(DEFAULT_BRANDING);
        applyThemeToDom(DEFAULT_BRANDING);
        setResolvedKey(targetKey);
        return;
      }
      await loadBrandingForTarget(targetKey, options);
    },
    [needsFetch, targetKey, loadBrandingForTarget, applyThemeToDom],
  );

  // Automatically fetch/apply branding on initial boot, post-login, workspace switch, or logout
  useEffect(() => {
    if (!needsFetch) {
      setBranding(DEFAULT_BRANDING);
      applyThemeToDom(DEFAULT_BRANDING);
      setResolvedKey(targetKey);
      return;
    }

    const cached = readCachedBranding(targetKey);
    if (cached) {
      const merged = { ...DEFAULT_BRANDING, ...cached };
      setBranding(merged);
      applyThemeToDom(merged);
    }

    void loadBrandingForTarget(targetKey);
  }, [needsFetch, targetKey, loadBrandingForTarget, applyThemeToDom]);

  // Keep OS system dark/light preference synced when themeMode === 'system'
  useEffect(() => {
    if (branding.themeMode !== 'system' || typeof window === 'undefined' || !window.matchMedia) {
      return;
    }
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => applyThemeToDom(branding);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [branding, applyThemeToDom]);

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

  if (loading) {
    const cachedKnownBrand =
      branding.logoUrl || (branding.brandName && branding.brandName !== 'NotifyIQ') || !isDefaultDomain;
    return (
      <WhiteLabelContext.Provider value={value}>
        <div
          data-testid="whitelabel-loading-screen"
          style={{
            position: 'fixed',
            inset: 0,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '16px',
            backgroundColor: 'var(--color-background, #F8FAFC)',
            color: 'var(--color-foreground, #1E293B)',
            zIndex: 9999,
            padding: '24px',
          }}
        >
          {cachedKnownBrand && branding.logoUrl ? (
            <img
              src={branding.logoUrl}
              alt={branding.brandName || 'Workspace'}
              style={{ height: '48px', maxWidth: '220px', objectFit: 'contain' }}
            />
          ) : null}
          <div
            style={{
              width: '36px',
              height: '36px',
              borderRadius: '50%',
              border: '3px solid var(--color-border, #E2E8F0)',
              borderTopColor: 'var(--color-primary, #2563EB)',
              animation: 'spin 0.8s linear infinite',
            }}
          />
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: '15px', fontWeight: 700 }}>
              {cachedKnownBrand && branding.brandName ? branding.brandName : 'Loading Workspace'}
            </div>
            <div style={{ fontSize: '12px', color: 'var(--color-foreground-muted, #94A3B8)', marginTop: '4px' }}>
              Applying theme and portal configuration...
            </div>
          </div>
        </div>
      </WhiteLabelContext.Provider>
    );
  }

  return <WhiteLabelContext.Provider value={value}>{children}</WhiteLabelContext.Provider>;
};

export const useWhiteLabel = () => useContext(WhiteLabelContext);
