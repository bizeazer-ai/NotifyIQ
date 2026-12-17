import { useEffect, useRef, useState } from 'react';
import { Outlet, Link, useNavigate, useLocation } from 'react-router-dom';
import { useAppDispatch, useAppSelector } from '../../store/hooks';
import { logout } from '../../store/slices/authSlice';
import { clearWorkspaceState } from '../../store/slices/workspaceSlice';
import { useSocket } from '../../app/SocketProvider';
import { useTranslation, type LanguageCode } from '../../i18n';
import { Icon, type IconProps } from '../ui/Icon';
import GlobalSearchDialog from '../common/GlobalSearchDialog';
import { useWhiteLabel } from '../../app/WhiteLabelProvider';

interface NavSubItem {
  to: string;
  label: string;
  icon: IconProps['name'];
  matchPaths?: string[];
  badgeText?: string;
  badgeVariant?: 'live' | 'ai' | 'forms' | 'new';
}

interface NavGroupConfig {
  key: 'campaigns' | 'automations' | 'settings';
  groupLabel: string;
  title: string;
  icon: IconProps['name'];
  badgeClass: string;
  items: NavSubItem[];
}

const NAV_GROUPS: NavGroupConfig[] = [
  {
    key: 'campaigns',
    groupLabel: 'Campaigns & Engagement',
    title: 'Campaigns',
    icon: 'plane',
    badgeClass: 'icon-badge-violet',
    items: [
      { to: '/campaigns', label: 'All Campaigns', icon: 'plane' },
      { to: '/campaigns/create', label: 'Create Campaign', icon: 'plus' },
      { to: '/campaigns/templates', label: 'Message Templates', icon: 'document' },
    ],
  },
  {
    key: 'automations',
    groupLabel: 'Automations & Intelligence',
    title: 'Automations',
    icon: 'zap',
    badgeClass: 'icon-badge-teal',
    items: [
      { to: '/flows', label: 'Visual Flow Builder', icon: 'fork' },
      { to: '/flows/whatsapp', label: 'WhatsApp Flows', icon: 'zap', badgeText: 'FORMS', badgeVariant: 'forms' },
      { to: '/knowledge-base', label: 'Knowledge RAG', icon: 'brain', badgeText: 'AI', badgeVariant: 'ai' },
    ],
  },
  {
    key: 'settings',
    groupLabel: 'Workspace Management',
    title: 'Settings & Staff',
    icon: 'gear',
    badgeClass: 'icon-badge-slate',
    items: [
      { to: '/settings', label: 'AI Bot Settings', icon: 'gear' },
      { to: '/settings/staff', matchPaths: ['/settings/staff', '/staff'], label: 'Staff & RBAC', icon: 'users', badgeText: 'NEW', badgeVariant: 'new' },
      { to: '/settings/waba', label: 'Meta WABA API', icon: 'phone' },
      { to: '/settings/webhooks', matchPaths: ['/settings/webhooks', '/webhooks'], label: 'Webhooks', icon: 'webhook', badgeText: 'LIVE', badgeVariant: 'live' },
    ],
  },
];

export default function DashboardLayout() {
  const navigate = useNavigate();
  const location = useLocation();
  const dispatch = useAppDispatch();
  const { isConnected } = useSocket();
  const { t, lang, changeLanguage } = useTranslation();
  const { branding, isWhiteLabeled } = useWhiteLabel();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return localStorage.getItem('notifyiq_sidebar_collapsed') === 'true';
  });
  const [openFlyout, setOpenFlyout] = useState<{ key: string; top: number; pinned?: boolean } | null>(null);
  const [railTooltip, setRailTooltip] = useState<{ label: string; top: number } | null>(null);
  const flyoutCloseTimerRef = useRef<number | null>(null);
  const sidebarRef = useRef<HTMLElement | null>(null);

  const clearFlyoutTimer = () => {
    if (flyoutCloseTimerRef.current !== null) {
      window.clearTimeout(flyoutCloseTimerRef.current);
      flyoutCloseTimerRef.current = null;
    }
  };

  useEffect(() => {
    setOpenFlyout(null);
    setRailTooltip(null);
  }, [location.pathname, sidebarCollapsed]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenFlyout(null);
        setRailTooltip(null);
      }
    };
    const handleOutsideClick = (e: MouseEvent) => {
      if (sidebarRef.current && !sidebarRef.current.contains(e.target as Node)) {
        setOpenFlyout(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleOutsideClick);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleOutsideClick);
      clearFlyoutTimer();
    };
  }, []);

  const toggleSidebarCollapsed = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('notifyiq_sidebar_collapsed', String(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  // Submenu expansion states (used in expanded sidebar; collapsed uses floating flyouts without un-collapsing)
  const [expandedMenus, setExpandedMenus] = useState<Record<string, boolean>>({
    campaigns: true,
    automations: true,
    settings: true,
  });

  const openGroupFlyout = (menuKey: string, el: HTMLElement | null, pinned = false) => {
    clearFlyoutTimer();
    const rect = el?.getBoundingClientRect();
    const top = rect ? Math.min(Math.max(12, rect.top), Math.max(12, window.innerHeight - 240)) : 140;
    setRailTooltip(null);
    setOpenFlyout((prev) => (pinned && prev?.key === menuKey && prev.pinned ? null : { key: menuKey, top, pinned }));
  };

  const scheduleFlyoutClose = () => {
    clearFlyoutTimer();
    flyoutCloseTimerRef.current = window.setTimeout(() => {
      setOpenFlyout((prev) => (prev?.pinned ? prev : null));
    }, 140);
  };

  const showCollapsedTooltip = (label: string, el: HTMLElement | null) => {
    if (!sidebarCollapsed || !el) return;
    const rect = el.getBoundingClientRect();
    setRailTooltip({ label, top: rect.top + rect.height / 2 });
  };

  const hideCollapsedTooltip = () => setRailTooltip(null);

  const toggleSubmenu = (menuKey: string, e?: React.MouseEvent<HTMLElement>) => {
    if (sidebarCollapsed) {
      openGroupFlyout(menuKey, e?.currentTarget || null, true);
      return;
    }
    setExpandedMenus((prev) => ({ ...prev, [menuKey]: !prev[menuKey] }));
  };

  const user = useAppSelector((state) => state.auth.user);
  const currentWorkspace = useAppSelector((state) => state.workspace.currentWorkspace);

  const handleLogout = () => {
    dispatch(logout());
    dispatch(clearWorkspaceState());
    navigate('/login');
  };

  const getInitials = (emailStr?: string) => {
    if (!emailStr) return 'AD';
    return emailStr.substring(0, 2).toUpperCase();
  };

  const isActive = (path: string) => location.pathname === path;
  const isActiveAny = (...paths: string[]) => paths.some((p) => location.pathname === p);

  // Dynamic breadcrumb mapping
  const getBreadcrumbTitle = () => {
    const p = location.pathname;
    if (p === '/' || p === '/dashboard') return 'Executive Dashboard';
    if (p === '/inbox') return 'Live Workspace Inbox';
    if (p === '/contacts') return 'Contacts Directory';
    if (p === '/campaigns') return 'Broadcast Campaigns';
    if (p === '/campaigns/create') return 'Create Broadcast Campaign';
    if (p === '/campaigns/templates') return 'WhatsApp Message Templates';
    if (p === '/flows') return 'Visual Automation Flows';
    if (p === '/flows/whatsapp') return 'WhatsApp Flows Studio';
    if (p === '/knowledge-base') return 'RAG Grounded Knowledge Base';
    if (p === '/profile') return 'User Profile & Account Security';
    if (p === '/billing') return 'Billing & Usage Analytics';
    if (p === '/settings') return 'AI Agent & System Settings';
    if (p === '/settings/staff' || p === '/staff') return 'Staff & RBAC Permissions';
    if (p === '/settings/waba') return 'Meta WABA API Profile';
    if (p === '/settings/webhooks' || p === '/webhooks') return 'Outbound Webhooks & Events';
    return 'Console';
  };

  const activeFlyoutGroup = openFlyout ? NAV_GROUPS.find((g) => g.key === openFlyout.key) || null : null;

  return (
    <div className="inbox-container">
      {/* Mobile Menu Backdrop */}
      {mobileMenuOpen && (
        <div
          className="modal-overlay mobile-drawer-backdrop"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Sidebar Navigation */}
      <aside
        ref={sidebarRef}
        className={`sidebar ${sidebarCollapsed ? 'collapsed' : ''} ${mobileMenuOpen ? 'mobile-open' : ''}`}
      >
        <div className="brand-section">
          <div className="brand-logo-wrap">
            {branding.logoUrl ? (
              <>
                <img
                  src={branding.logoUrl}
                  alt={branding.brandName || 'Portal Logo'}
                  style={{ height: '34px', maxWidth: sidebarCollapsed ? '38px' : '150px', objectFit: 'contain' }}
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).style.display = 'none';
                  }}
                />
                {isWhiteLabeled && branding.brandName && branding.brandName !== 'NotifyIQ' && (
                  <span
                    className="brand-name-text"
                    style={{ fontSize: '14px', fontWeight: 700, color: 'var(--sidebar-text, #fff)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
                  >
                    {branding.brandName}
                  </span>
                )}
              </>
            ) : isWhiteLabeled ? (
              <>
                <div className="brand-logo" title={branding.brandName || 'Workspace'}>
                  {(branding.brandName || 'WP').substring(0, 2).toUpperCase()}
                </div>
                <span className="brand-name brand-name-text" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {branding.brandName || 'Workspace'}
                </span>
              </>
            ) : sidebarCollapsed ? (
              <div className="brand-logo" title="NotifyIQ">
                N
              </div>
            ) : (
              <img
                src="/logos/NotifyIQ-white.svg"
                alt="NotifyIQ"
                style={{ height: '36px', maxWidth: '160px', objectFit: 'contain' }}
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).src = '/logos/NotifyIQ-white.png';
                }}
              />
            )}
          </div>

          {/* Collapse / Expand Button Inside Sidebar Header */}
          <button
            type="button"
            className="sidebar-collapse-btn desktop-sidebar-toggle"
            onClick={toggleSidebarCollapsed}
            aria-label={sidebarCollapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
            title={sidebarCollapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
            onMouseEnter={(e) => showCollapsedTooltip('Expand Sidebar', e.currentTarget)}
            onMouseLeave={hideCollapsedTooltip}
          >
            <Icon name={sidebarCollapsed ? 'panel-left-open' : 'panel-left-close'} size={16} />
          </button>
        </div>

        {sidebarCollapsed ? (
          <div
            className="workspace-collapsed-pill"
            onMouseEnter={(e) =>
              showCollapsedTooltip(
                `${currentWorkspace?.name || 'Workspace'} • ${isConnected ? 'META API ONLINE' : t('mockActive')}`,
                e.currentTarget
              )
            }
            onMouseLeave={hideCollapsedTooltip}
            title={`${currentWorkspace?.name || 'Workspace'} (${isConnected ? 'Online' : 'Offline'})`}
          >
            <span className="ws-collapsed-monogram">
              {(currentWorkspace?.name || 'WS').substring(0, 2).toUpperCase()}
            </span>
            <span className={`ws-collapsed-dot ${isConnected ? 'online' : 'offline'}`} />
          </div>
        ) : (
          <div className="workspace-badge">
            <div className="ws-label">{t('workspace')}</div>
            <div className="ws-name">
              {currentWorkspace?.name || 'Workspace Portal'}
            </div>
            <div className={`status ${isConnected ? 'connected' : 'disconnected'}`}>
              <span className={`dot ${isConnected ? 'dot-connected' : 'dot-disconnected'}`} />
              {isConnected ? 'META API ONLINE' : t('mockActive')}
            </div>

            {/* Language Switcher */}
            <div className="ws-lang-select">
              <Icon name="globe" size={14} style={{ color: '#94A3B8' }} />
              <select
                value={lang}
                onChange={(e) => changeLanguage(e.target.value as LanguageCode)}
              >
                <option value="en">English</option>
              </select>
            </div>
          </div>
        )}

        <div className="sidebar-menu">
          {/* Group 1: Core Console */}
          <div className="sidebar-nav-group">
            <div className="menu-group-label">Core Console</div>
            <Link
              to="/dashboard"
              onClick={() => setMobileMenuOpen(false)}
              style={{ textDecoration: 'none' }}
              title="Overview"
              onMouseEnter={(e) => showCollapsedTooltip('Overview', e.currentTarget)}
              onMouseLeave={hideCollapsedTooltip}
            >
              <div className={`menu-item ${isActiveAny('/', '/dashboard') ? 'active' : ''}`}>
                <div className="icon-badge icon-badge-blue">
                  <Icon name="globe" size={16} />
                </div>
                <span className="menu-title">Overview</span>
              </div>
            </Link>
            <Link
              to="/inbox"
              onClick={() => setMobileMenuOpen(false)}
              style={{ textDecoration: 'none' }}
              title={t('inbox')}
              onMouseEnter={(e) => showCollapsedTooltip(`${t('inbox')} (LIVE)`, e.currentTarget)}
              onMouseLeave={hideCollapsedTooltip}
            >
              <div className={`menu-item ${isActive('/inbox') ? 'active' : ''}`}>
                <div className="icon-badge icon-badge-emerald">
                  <Icon name="chats" size={16} />
                </div>
                <span className="menu-title">{t('inbox')}</span>
                <span className="nav-badge nav-badge-live">LIVE</span>
              </div>
            </Link>
            <Link
              to="/contacts"
              onClick={() => setMobileMenuOpen(false)}
              style={{ textDecoration: 'none' }}
              title="Contacts Directory"
              onMouseEnter={(e) => showCollapsedTooltip('Contacts Directory', e.currentTarget)}
              onMouseLeave={hideCollapsedTooltip}
            >
              <div className={`menu-item ${isActive('/contacts') ? 'active' : ''}`}>
                <div className="icon-badge icon-badge-indigo">
                  <Icon name="users" size={16} />
                </div>
                <span className="menu-title">Contacts Directory</span>
              </div>
            </Link>
          </div>

          {/* Groups 2-4: Collapsible Grouped Submenus (icons preserve exact grouped position when collapsed) */}
          {NAV_GROUPS.map((group) => {
            const allPaths = group.items.flatMap((it) => it.matchPaths || [it.to]);
            const parentActive = isActiveAny(...allPaths);
            const isExpanded = expandedMenus[group.key];
            const isFlyoutOpen = sidebarCollapsed && openFlyout?.key === group.key;

            return (
              <div
                key={group.key}
                className="sidebar-nav-group"
                onMouseEnter={(e) => {
                  if (sidebarCollapsed && !isExpanded) openGroupFlyout(group.key, e.currentTarget, false);
                }}
                onMouseLeave={() => {
                  if (sidebarCollapsed && !isExpanded) scheduleFlyoutClose();
                }}
              >
                <div className="menu-group-label">{group.groupLabel}</div>
                <div
                  className={`menu-item ${parentActive || isFlyoutOpen ? 'active-parent' : ''}`}
                  onClick={() => setExpandedMenus((prev) => ({ ...prev, [group.key]: !prev[group.key] }))}
                  title={group.title}
                  role="button"
                  tabIndex={0}
                  onMouseEnter={(e) => showCollapsedTooltip(group.title, e.currentTarget)}
                  onMouseLeave={hideCollapsedTooltip}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      toggleSubmenu(group.key);
                    }
                  }}
                  style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                    <div className={`icon-badge ${group.badgeClass}`}>
                      <Icon name={group.icon} size={16} />
                    </div>
                    <span className="menu-title">{group.title}</span>
                  </div>
                  <span
                    className="submenu-chevron"
                    style={{
                      transform: isExpanded ? 'rotate(90deg)' : 'rotate(0deg)',
                      transition: 'transform 0.2s ease',
                      display: 'flex',
                      alignItems: 'center',
                      color: 'var(--color-foreground-muted)',
                    }}
                  >
                    <Icon name="chevron-right" size={14} />
                  </span>
                </div>

                {isExpanded && (
                  <div className="sidebar-submenu">
                    {group.items.map((item) => {
                      const activeItem = isActiveAny(...(item.matchPaths || [item.to]));
                      return (
                        <Link
                          key={item.to}
                          to={item.to}
                          onClick={() => setMobileMenuOpen(false)}
                          style={{ textDecoration: 'none' }}
                          title={item.label}
                          onMouseEnter={(e) => showCollapsedTooltip(item.label, e.currentTarget)}
                          onMouseLeave={hideCollapsedTooltip}
                        >
                          <div className={`menu-item submenu-item ${activeItem ? 'active' : ''}`}>
                            <Icon name={item.icon} size={15} style={{ opacity: activeItem ? 1 : 0.85, flexShrink: 0 }} />
                            <span className="menu-title">{item.label}</span>
                            {item.badgeText && (
                              <span
                                className={`nav-badge ${
                                  item.badgeVariant === 'live'
                                    ? 'nav-badge-live'
                                    : item.badgeVariant === 'ai'
                                    ? 'nav-badge-ai'
                                    : ''
                                }`}
                                style={{
                                  marginLeft: 'auto',
                                  ...(item.badgeVariant === 'forms'
                                    ? { fontSize: '10px', padding: '1px 6px', background: 'rgba(16,185,129,0.15)', color: '#10b981' }
                                    : item.badgeVariant === 'new'
                                    ? { fontSize: '10px', padding: '1px 5px', backgroundColor: 'rgba(99,102,241,0.15)', color: '#818CF8' }
                                    : {}),
                                }}
                              >
                                {item.badgeText}
                              </span>
                            )}
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}

          {/* Group 5: Account & Subscriptions */}
          <div className="sidebar-nav-group">
            <div className="menu-group-label">Account & Subscriptions</div>
            <Link
              to="/profile"
              onClick={() => setMobileMenuOpen(false)}
              style={{ textDecoration: 'none' }}
              title="Profile & Security"
              onMouseEnter={(e) => showCollapsedTooltip('Profile & Security', e.currentTarget)}
              onMouseLeave={hideCollapsedTooltip}
            >
              <div className={`menu-item ${isActive('/profile') && !location.search ? 'active' : ''}`}>
                <div className="icon-badge icon-badge-blue">
                  <Icon name="user" size={16} />
                </div>
                <span className="menu-title">Profile & Security</span>
              </div>
            </Link>
            <Link
              to="/billing"
              onClick={() => setMobileMenuOpen(false)}
              style={{ textDecoration: 'none' }}
              title="Billing & Subscriptions"
              onMouseEnter={(e) => showCollapsedTooltip('Billing & Subscriptions', e.currentTarget)}
              onMouseLeave={hideCollapsedTooltip}
            >
              <div className={`menu-item ${isActive('/billing') ? 'active' : ''}`}>
                <div className="icon-badge icon-badge-sky">
                  <Icon name="coins" size={16} />
                </div>
                <span className="menu-title">Billing & Subscriptions</span>
              </div>
            </Link>
          </div>
        </div>

        {/* Floating Flyout Submenu when Collapsed */}
        {sidebarCollapsed && activeFlyoutGroup && openFlyout && (
          <div
            className="sidebar-flyout"
            style={{ top: `${openFlyout.top}px` }}
            onMouseEnter={clearFlyoutTimer}
            onMouseLeave={scheduleFlyoutClose}
          >
            <div className="sidebar-flyout-header">
              <span>{activeFlyoutGroup.title}</span>
              <span className="sidebar-flyout-sub">{activeFlyoutGroup.groupLabel}</span>
            </div>
            <div className="sidebar-flyout-items">
              {activeFlyoutGroup.items.map((item) => {
                const activeItem = isActiveAny(...(item.matchPaths || [item.to]));
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    onClick={() => {
                      setOpenFlyout(null);
                      setMobileMenuOpen(false);
                    }}
                    className={`sidebar-flyout-item ${activeItem ? 'active' : ''}`}
                  >
                    <Icon name={item.icon} size={15} />
                    <span style={{ flex: 1 }}>{item.label}</span>
                    {item.badgeText && (
                      <span
                        className={`nav-badge ${
                          item.badgeVariant === 'live'
                            ? 'nav-badge-live'
                            : item.badgeVariant === 'ai'
                            ? 'nav-badge-ai'
                            : ''
                        }`}
                        style={{
                          ...(item.badgeVariant === 'forms'
                            ? { fontSize: '9px', padding: '1px 6px', background: 'rgba(16,185,129,0.15)', color: '#10b981' }
                            : item.badgeVariant === 'new'
                            ? { fontSize: '9px', padding: '1px 5px', backgroundColor: 'rgba(99,102,241,0.15)', color: '#818CF8' }
                            : {}),
                        }}
                      >
                        {item.badgeText}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          </div>
        )}

        {/* Instant Hover Tooltip Pill for Collapsed Single Items */}
        {sidebarCollapsed && railTooltip && !openFlyout && (
          <div className="sidebar-rail-tooltip" style={{ top: `${railTooltip.top}px` }}>
            {railTooltip.label}
          </div>
        )}

        {/* User profile & Logout */}
        <div className="user-profile">
          <Link
            to="/profile"
            onClick={() => setMobileMenuOpen(false)}
            style={{ textDecoration: 'none', color: 'inherit', display: 'block' }}
            title="Manage Profile, Password & Settings"
            onMouseEnter={(e) =>
              showCollapsedTooltip(`${user?.name || user?.email?.split('@')[0] || 'User'} (Profile)`, e.currentTarget)
            }
            onMouseLeave={hideCollapsedTooltip}
          >
            <div className="user-profile-row" style={{ cursor: 'pointer' }}>
              <div className="avatar">{getInitials(user?.email)}</div>
              <div className="user-info" style={{ flex: 1 }}>
                <div className="name">
                  {user?.name || (user?.email ? user.email.split('@')[0] : 'User')}
                </div>
                <div className="role">
                  {user?.role === 'admin' ? 'Workspace Admin' : 'Agent User'}
                </div>
              </div>
            </div>
          </Link>
          <button
            className="logout-btn"
            onClick={handleLogout}
            title="Sign Out"
            aria-label="Sign Out"
            onMouseEnter={(e) => showCollapsedTooltip('Sign Out', e.currentTarget)}
            onMouseLeave={hideCollapsedTooltip}
          >
            <Icon name="logout" size={15} />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content Container with Executive Top Header */}
      <main style={{ flex: 1, display: 'flex', flexDirection: 'column', height: '100vh', overflow: 'hidden', backgroundColor: 'var(--color-background)' }}>
        {/* Top Header Bar */}
        <header
          style={{
            height: '60px',
            backgroundColor: 'var(--color-surface)',
            borderBottom: '1px solid var(--color-border)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '0 var(--space-6)',
            flexShrink: 0,
            zIndex: 10,
          }}
        >
          {/* Left Title & Mobile Toggle */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
            <button
              type="button"
              className="btn btn-ghost btn-sm mobile-nav-toggle"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              style={{ padding: '6px' }}
              aria-label="Toggle Navigation"
            >
              <Icon name="menu" size={20} />
            </button>
            <div>
              <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                Console • {currentWorkspace?.name || 'Workspace'}
              </div>
              <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: 'var(--color-foreground)' }}>
                {getBreadcrumbTitle()}
              </h2>
            </div>
          </div>

          {/* Right Action Icons & User Badge */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-4)' }}>
            {/* Quick Environment Pill */}
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '4px 10px',
                borderRadius: 'var(--radius-full)',
                backgroundColor: isConnected ? 'var(--color-success-muted)' : 'var(--color-warning-muted)',
                color: isConnected ? 'var(--color-success)' : 'var(--color-warning)',
                fontSize: '11px',
                fontWeight: 700,
                border: `1px solid ${isConnected ? 'rgba(5, 150, 105, 0.2)' : 'rgba(217, 119, 6, 0.2)'}`,
              }}
            >
              <span
                style={{
                  width: '6px',
                  height: '6px',
                  borderRadius: '50%',
                  backgroundColor: isConnected ? 'var(--color-success)' : 'var(--color-warning)',
                  display: 'inline-block',
                }}
              />
              <span>{isConnected ? 'META API ONLINE' : 'DISCONNECTED'}</span>
            </div>

            {/* Quick Action Search Hint with Cmd+K / Ctrl+K Trigger */}
            <div
              onClick={() => window.dispatchEvent(new CustomEvent('open-global-search'))}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 12px',
                backgroundColor: 'var(--color-surface-secondary)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                fontSize: '12px',
                color: 'var(--color-foreground-secondary)',
                cursor: 'pointer',
                transition: 'border-color 0.15s ease',
              }}
              title="Global Quick Search (Cmd+K / Ctrl+K)"
            >
              <Icon name="search" size={14} style={{ color: 'var(--color-foreground-muted)' }} />
              <span>Search pages, commands...</span>
              <kbd
                style={{
                  fontSize: '10px',
                  backgroundColor: 'var(--color-surface)',
                  border: '1px solid var(--color-border)',
                  borderRadius: '4px',
                  padding: '1px 5px',
                  marginLeft: '8px',
                  color: 'var(--color-foreground-muted)',
                }}
              >
                Ctrl+K
              </kbd>
            </div>

            {/* User Quick Avatar Link to Profile */}
            <Link
              to="/profile"
              style={{ textDecoration: 'none' }}
              title="View Profile & Security"
            >
              <div
                style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: 'var(--radius-full)',
                  backgroundColor: 'var(--color-primary-muted)',
                  color: 'var(--color-primary)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontWeight: 700,
                  fontSize: '12px',
                  border: '1px solid var(--color-border)',
                  cursor: 'pointer',
                  transition: 'transform 0.2s ease',
                }}
              >
                {getInitials(user?.email)}
              </div>
            </Link>
          </div>
        </header>

        {/* Dynamic Nested Page Content */}
        <div style={{ flex: 1, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
          <Outlet />
        </div>
      </main>

      {/* Global Quick Search Palette Modal */}
      <GlobalSearchDialog />
    </div>
  );
}
