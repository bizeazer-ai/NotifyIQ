import { useState } from 'react';
import { Outlet, Link, useNavigate, useLocation } from 'react-router-dom';
import { useAppDispatch, useAppSelector } from '../../store/hooks';
import { logout } from '../../store/slices/authSlice';
import { clearWorkspaceState } from '../../store/slices/workspaceSlice';
import { useSocket } from '../../app/SocketProvider';
import { useTranslation, type LanguageCode } from '../../i18n';
import { Icon } from '../ui/Icon';
import GlobalSearchDialog from '../common/GlobalSearchDialog';
import { useWhiteLabel } from '../../app/WhiteLabelProvider';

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

  // Submenu expansion states
  const [expandedMenus, setExpandedMenus] = useState<Record<string, boolean>>({
    campaigns: true,
    automations: true,
    settings: true,
  });

  const toggleSubmenu = (menuKey: string) => {
    if (sidebarCollapsed) {
      setSidebarCollapsed(false);
      try {
        localStorage.setItem('notifyiq_sidebar_collapsed', 'false');
      } catch {
        // Ignore storage errors
      }
      setExpandedMenus((prev) => ({ ...prev, [menuKey]: true }));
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
      <aside className={`sidebar ${sidebarCollapsed ? 'collapsed' : ''} ${mobileMenuOpen ? 'mobile-open' : ''}`}>
        <div className="brand-section">
          {branding.logoUrl ? (
            <>
              <img
                src={branding.logoUrl}
                alt={branding.brandName || 'Portal Logo'}
                style={{ height: '36px', maxWidth: sidebarCollapsed ? '40px' : '160px', objectFit: 'contain' }}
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
              <div className="brand-logo">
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
              style={{ height: '38px', maxWidth: '170px', objectFit: 'contain' }}
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).src = '/logos/NotifyIQ-white.png';
              }}
            />
          )}
        </div>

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
              {/* <option value="hi">हिन्दी (Hindi)</option>
              <option value="es">Español (Spanish)</option>
              <option value="fr">Français (French)</option>
              <option value="ar">العربية (Arabic)</option> */}
            </select>
          </div>
        </div>

        <div className="sidebar-menu">
          <div className="menu-group-label">Core Console</div>
          <Link to="/dashboard" onClick={() => setMobileMenuOpen(false)} style={{ textDecoration: 'none' }} title="Overview">
            <div className={`menu-item ${isActiveAny('/', '/dashboard') ? 'active' : ''}`}>
              <div className="icon-badge icon-badge-blue">
                <Icon name="globe" size={16} />
              </div>
              <span className="menu-title">Overview</span>
            </div>
          </Link>
          <Link to="/inbox" onClick={() => setMobileMenuOpen(false)} style={{ textDecoration: 'none' }} title={t('inbox')}>
            <div className={`menu-item ${isActive('/inbox') ? 'active' : ''}`}>
              <div className="icon-badge icon-badge-emerald">
                <Icon name="chats" size={16} />
              </div>
              <span className="menu-title">{t('inbox')}</span>
              <span className="nav-badge nav-badge-live">LIVE</span>
            </div>
          </Link>
          <Link to="/contacts" onClick={() => setMobileMenuOpen(false)} style={{ textDecoration: 'none' }} title="Contacts Directory">
            <div className={`menu-item ${isActive('/contacts') ? 'active' : ''}`}>
              <div className="icon-badge icon-badge-indigo">
                <Icon name="users" size={16} />
              </div>
              <span className="menu-title">Contacts Directory</span>
            </div>
          </Link>

          {/* Campaigns Collapsible Dropdown Submenu */}
          <div className="menu-group-label" style={{ marginTop: '12px' }}>Campaigns & Engagement</div>
          <div
            className={`menu-item ${isActiveAny('/campaigns', '/campaigns/create', '/campaigns/templates') ? 'active-parent' : ''}`}
            onClick={() => toggleSubmenu('campaigns')}
            title="Campaigns"
            style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <div className="icon-badge icon-badge-violet">
                <Icon name="plane" size={16} />
              </div>
              <span className="menu-title">Campaigns</span>
            </div>
            <span
              className="submenu-chevron"
              style={{
                transform: expandedMenus.campaigns ? 'rotate(90deg)' : 'rotate(0deg)',
                transition: 'transform 0.2s ease',
                display: 'flex',
                alignItems: 'center',
                color: 'var(--color-foreground-muted)',
              }}
            >
              <Icon name="chevron-right" size={14} />
            </span>
          </div>

          {expandedMenus.campaigns && (
            <div className="sidebar-submenu" style={{ paddingLeft: '24px', display: 'flex', flexDirection: 'column', gap: '2px', marginTop: '2px' }}>
              <Link to="/campaigns" onClick={() => setMobileMenuOpen(false)} style={{ textDecoration: 'none' }}>
                <div className={`menu-item ${isActive('/campaigns') ? 'active' : ''}`} style={{ height: '36px', fontSize: '13px' }}>
                  <span className="menu-title">• All Campaigns</span>
                </div>
              </Link>
              <Link to="/campaigns/create" onClick={() => setMobileMenuOpen(false)} style={{ textDecoration: 'none' }}>
                <div className={`menu-item ${isActive('/campaigns/create') ? 'active' : ''}`} style={{ height: '36px', fontSize: '13px' }}>
                  <span className="menu-title">• Create Campaign</span>
                </div>
              </Link>
              <Link to="/campaigns/templates" onClick={() => setMobileMenuOpen(false)} style={{ textDecoration: 'none' }}>
                <div className={`menu-item ${isActive('/campaigns/templates') ? 'active' : ''}`} style={{ height: '36px', fontSize: '13px' }}>
                  <span className="menu-title">• Message Templates</span>
                </div>
              </Link>
            </div>
          )}

          {/* Automations Collapsible Dropdown Submenu */}
          <div className="menu-group-label" style={{ marginTop: '12px' }}>Automations & Intelligence</div>
          <div
            className={`menu-item ${isActiveAny('/flows', '/flows/whatsapp', '/knowledge-base') ? 'active-parent' : ''}`}
            onClick={() => toggleSubmenu('automations')}
            title="Automations"
            style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <div className="icon-badge icon-badge-teal">
                <Icon name="zap" size={16} />
              </div>
              <span className="menu-title">Automations</span>
            </div>
            <span
              className="submenu-chevron"
              style={{
                transform: expandedMenus.automations ? 'rotate(90deg)' : 'rotate(0deg)',
                transition: 'transform 0.2s ease',
                display: 'flex',
                alignItems: 'center',
                color: 'var(--color-foreground-muted)',
              }}
            >
              <Icon name="chevron-right" size={14} />
            </span>
          </div>

          {expandedMenus.automations && (
            <div className="sidebar-submenu" style={{ paddingLeft: '24px', display: 'flex', flexDirection: 'column', gap: '2px', marginTop: '2px' }}>
              <Link to="/flows" onClick={() => setMobileMenuOpen(false)} style={{ textDecoration: 'none' }}>
                <div className={`menu-item ${isActive('/flows') ? 'active' : ''}`} style={{ height: '36px', fontSize: '13px' }}>
                  <span className="menu-title">• Visual Flow Builder</span>
                </div>
              </Link>
              <Link to="/flows/whatsapp" onClick={() => setMobileMenuOpen(false)} style={{ textDecoration: 'none' }}>
                <div className={`menu-item ${isActive('/flows/whatsapp') ? 'active' : ''}`} style={{ height: '36px', fontSize: '13px' }}>
                  <span className="menu-title">• WhatsApp Flows</span>
                  <span className="nav-badge" style={{ marginLeft: 'auto', fontSize: '10px', padding: '1px 6px', background: 'rgba(16,185,129,0.15)', color: '#10b981' }}>FORMS</span>
                </div>
              </Link>
              <Link to="/knowledge-base" onClick={() => setMobileMenuOpen(false)} style={{ textDecoration: 'none' }}>
                <div className={`menu-item ${isActive('/knowledge-base') ? 'active' : ''}`} style={{ height: '36px', fontSize: '13px' }}>
                  <span className="menu-title">• Knowledge RAG</span>
                  <span className="nav-badge nav-badge-ai" style={{ marginLeft: 'auto' }}>AI</span>
                </div>
              </Link>
            </div>
          )}

          {/* Settings & Team Collapsible Dropdown Submenu */}
          <div className="menu-group-label" style={{ marginTop: '12px' }}>Workspace Management</div>
          <div
            className={`menu-item ${isActiveAny('/settings', '/settings/staff', '/staff', '/settings/waba', '/settings/webhooks', '/webhooks') ? 'active-parent' : ''}`}
            onClick={() => toggleSubmenu('settings')}
            title="Settings & Staff"
            style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <div className="icon-badge icon-badge-slate">
                <Icon name="gear" size={16} />
              </div>
              <span className="menu-title">Settings & Staff</span>
            </div>
            <span
              className="submenu-chevron"
              style={{
                transform: expandedMenus.settings ? 'rotate(90deg)' : 'rotate(0deg)',
                transition: 'transform 0.2s ease',
                display: 'flex',
                alignItems: 'center',
                color: 'var(--color-foreground-muted)',
              }}
            >
              <Icon name="chevron-right" size={14} />
            </span>
          </div>

          {expandedMenus.settings && (
            <div className="sidebar-submenu" style={{ paddingLeft: '24px', display: 'flex', flexDirection: 'column', gap: '2px', marginTop: '2px' }}>
              <Link to="/settings" onClick={() => setMobileMenuOpen(false)} style={{ textDecoration: 'none' }}>
                <div className={`menu-item ${isActive('/settings') ? 'active' : ''}`} style={{ height: '36px', fontSize: '13px' }}>
                  <span className="menu-title">• AI Bot Settings</span>
                </div>
              </Link>
              <Link to="/settings/staff" onClick={() => setMobileMenuOpen(false)} style={{ textDecoration: 'none' }}>
                <div className={`menu-item ${isActiveAny('/settings/staff', '/staff') ? 'active' : ''}`} style={{ height: '36px', fontSize: '13px' }}>
                  <span className="menu-title">• Staff & RBAC</span>
                  <span className="nav-badge" style={{ marginLeft: 'auto', backgroundColor: 'rgba(99,102,241,0.1)', color: '#6366F1', fontSize: '10px', padding: '1px 5px' }}>NEW</span>
                </div>
              </Link>
              <Link to="/settings/waba" onClick={() => setMobileMenuOpen(false)} style={{ textDecoration: 'none' }}>
                <div className={`menu-item ${isActive('/settings/waba') ? 'active' : ''}`} style={{ height: '36px', fontSize: '13px' }}>
                  <span className="menu-title">• Meta WABA API</span>
                </div>
              </Link>
              <Link to="/settings/webhooks" onClick={() => setMobileMenuOpen(false)} style={{ textDecoration: 'none' }}>
                <div className={`menu-item ${isActiveAny('/settings/webhooks', '/webhooks') ? 'active' : ''}`} style={{ height: '36px', fontSize: '13px' }}>
                  <span className="menu-title">• Webhooks</span>
                  <span className="nav-badge nav-badge-live" style={{ marginLeft: 'auto' }}>LIVE</span>
                </div>
              </Link>
            </div>
          )}

          <div className="menu-group-label" style={{ marginTop: '12px' }}>Account & Subscriptions</div>
          <Link to="/profile" onClick={() => setMobileMenuOpen(false)} style={{ textDecoration: 'none' }} title="Profile & Security">
            <div className={`menu-item ${isActive('/profile') && !location.search ? 'active' : ''}`}>
              <div className="icon-badge icon-badge-blue">
                <Icon name="user" size={16} />
              </div>
              <span className="menu-title">Profile & Security</span>
            </div>
          </Link>
          <Link to="/billing" onClick={() => setMobileMenuOpen(false)} style={{ textDecoration: 'none' }} title="Billing & Subscriptions">
            <div className={`menu-item ${isActive('/billing') ? 'active' : ''}`}>
              <div className="icon-badge icon-badge-sky">
                <Icon name="coins" size={16} />
              </div>
              <span className="menu-title">Billing & Subscriptions</span>
            </div>
          </Link>
        </div>

        {/* User profile & Logout */}
        <div className="user-profile">
          <Link
            to="/profile"
            onClick={() => setMobileMenuOpen(false)}
            style={{ textDecoration: 'none', color: 'inherit', display: 'block' }}
            title="Manage Profile, Password & Settings"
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
          <button className="logout-btn" onClick={handleLogout}>
            <Icon name="logout" size={14} />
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
          {/* Left Title & Sidebar/Mobile Toggle */}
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
            <button
              type="button"
              className="btn btn-ghost btn-sm desktop-sidebar-toggle"
              onClick={toggleSidebarCollapsed}
              style={{ padding: '6px' }}
              aria-label={sidebarCollapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
              title={sidebarCollapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
            >
              <Icon name={sidebarCollapsed ? 'chevron-right' : 'chevron-left'} size={18} />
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
