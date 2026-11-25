import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon } from '../ui/Icon';

export interface SearchItem {
  id: string;
  title: string;
  subtitle: string;
  category: 'Navigation' | 'Actions' | 'Settings' | 'Campaigns' | 'Contacts';
  path: string;
  icon: any;
  keywords: string[];
}

const SEARCH_ITEMS: SearchItem[] = [
  {
    id: 'nav-dashboard',
    title: 'Overview Dashboard',
    subtitle: 'System metrics, active threads, and operational analytics',
    category: 'Navigation',
    path: '/dashboard',
    icon: 'globe',
    keywords: ['dashboard', 'home', 'overview', 'metrics', 'stats', 'analytics'],
  },
  {
    id: 'nav-inbox',
    title: 'Live Inbox',
    subtitle: 'Real-time multi-agent customer WhatsApp chats & AI suggestions',
    category: 'Navigation',
    path: '/inbox',
    icon: 'chats',
    keywords: ['inbox', 'chat', 'messages', 'whatsapp', 'live', 'support', 'customer'],
  },
  {
    id: 'nav-contacts',
    title: 'Contacts & Leads Directory',
    subtitle: 'Import CSV, segment leads, and view customer purchase history',
    category: 'Contacts',
    path: '/contacts',
    icon: 'users',
    keywords: ['contacts', 'leads', 'customers', 'crm', 'csv', 'import', 'phone', 'numbers'],
  },
  {
    id: 'nav-campaigns',
    title: 'Broadcast Campaigns',
    subtitle: 'Manage and observe high-volume marketing and flow campaigns',
    category: 'Campaigns',
    path: '/campaigns',
    icon: 'plane',
    keywords: ['campaigns', 'broadcast', 'marketing', 'send', 'bulk', 'flow', 'questionnaire'],
  },
  {
    id: 'nav-campaign-create',
    title: 'Create New Campaign',
    subtitle: 'Launch a targeted broadcast or multi-step questionnaire flow',
    category: 'Campaigns',
    path: '/campaigns/create',
    icon: 'plus',
    keywords: ['create campaign', 'new campaign', 'launch broadcast', 'new flow', 'survey', 'questionnaire'],
  },
  {
    id: 'nav-templates',
    title: 'WhatsApp Message Templates',
    subtitle: 'Design and sync Meta pre-approved HSM template messages',
    category: 'Campaigns',
    path: '/campaigns/templates',
    icon: 'document',
    keywords: ['templates', 'hsm', 'meta', 'messages', 'builder', 'approval'],
  },
  {
    id: 'nav-flows',
    title: 'Visual Automation Flows',
    subtitle: 'Drag-and-drop conversational branching and automated step actions',
    category: 'Navigation',
    path: '/flows',
    icon: 'fork',
    keywords: ['flows', 'automation', 'bot', 'workflow', 'visual', 'rules', 'engine'],
  },
  {
    id: 'nav-rag',
    title: 'Knowledge Base (RAG)',
    subtitle: 'Ingest company PDFs/docs and manage Gemini semantic grounding',
    category: 'Navigation',
    path: '/knowledge-base',
    icon: 'brain',
    keywords: ['knowledge', 'rag', 'gemini', 'ai', 'docs', 'pdf', 'vector', 'embeddings'],
  },
  {
    id: 'nav-staff',
    title: 'Staff Management & RBAC',
    subtitle: 'Invite team members, assign Owner/Admin/Agent roles, and manage invites',
    category: 'Settings',
    path: '/settings/staff',
    icon: 'users',
    keywords: ['staff', 'team', 'rbac', 'members', 'roles', 'invite', 'users', 'permissions', 'admin', 'agent'],
  },
  {
    id: 'nav-settings',
    title: 'AI & Bot Agent Settings',
    subtitle: 'Configure Gemini auto-reply prompts, operating hours, and API keys',
    category: 'Settings',
    path: '/settings',
    icon: 'gear',
    keywords: ['settings', 'ai', 'bot', 'prompt', 'operating', 'hours', 'apikeys', 'cname'],
  },
  {
    id: 'nav-waba',
    title: 'Meta WABA API Profile',
    subtitle: 'Manage WhatsApp Business Account credentials and webhook status',
    category: 'Settings',
    path: '/settings/waba',
    icon: 'shield',
    keywords: ['waba', 'meta', 'whatsapp', 'phone', 'credentials', 'token', 'profile'],
  },
  {
    id: 'nav-webhooks',
    title: 'Outbound Webhooks',
    subtitle: 'Stream real-time events to Zapier, CRM, or external APIs with HMAC',
    category: 'Settings',
    path: '/settings/webhooks',
    icon: 'webhook',
    keywords: ['webhooks', 'api', 'events', 'zapier', 'crm', 'hmac', 'stream'],
  },
  {
    id: 'nav-billing',
    title: 'Billing & Usage Analytics',
    subtitle: 'Subscription plan upgrade, invoices, GST, and AI token quota consumption',
    category: 'Settings',
    path: '/billing',
    icon: 'coins',
    keywords: ['billing', 'subscription', 'growth', 'enterprise', 'invoice', 'gst', 'upgrade', 'tokens', 'cost'],
  },
  {
    id: 'nav-profile',
    title: 'User Profile & Security',
    subtitle: 'Account details, password updates, and session management',
    category: 'Navigation',
    path: '/profile',
    icon: 'user',
    keywords: ['profile', 'account', 'password', 'security', 'session'],
  },
];

interface GlobalSearchDialogProps {
  isOpen?: boolean;
  onClose?: () => void;
}

export default function GlobalSearchDialog({ isOpen: controlledIsOpen, onClose }: GlobalSearchDialogProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);

  const isOpen = controlledIsOpen !== undefined ? controlledIsOpen : internalOpen;

  const handleClose = () => {
    if (onClose) {
      onClose();
    } else {
      setInternalOpen(false);
    }
    setQuery('');
    setSelectedIndex(0);
  };

  const handleOpen = () => {
    setInternalOpen(true);
    setQuery('');
    setSelectedIndex(0);
  };

  // Keyboard shortcut listener (Cmd+K / Ctrl+K and Escape)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (isOpen) {
          handleClose();
        } else {
          handleOpen();
        }
      } else if (e.key === 'Escape' && isOpen) {
        e.preventDefault();
        handleClose();
      }
    };

    const handleCustomOpen = () => handleOpen();

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('open-global-search', handleCustomOpen);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('open-global-search', handleCustomOpen);
    };
  }, [isOpen]);

  // Auto focus input when dialog opens
  useEffect(() => {
    if (isOpen) {
      setTimeout(() => {
        inputRef.current?.focus();
      }, 50);
    }
  }, [isOpen]);

  // Filter items
  const cleanQuery = query.toLowerCase().trim();
  const results = cleanQuery
    ? SEARCH_ITEMS.filter((item) => {
        const inTitle = item.title.toLowerCase().includes(cleanQuery);
        const inSubtitle = item.subtitle.toLowerCase().includes(cleanQuery);
        const inKeywords = item.keywords.some((kw) => kw.includes(cleanQuery));
        return inTitle || inSubtitle || inKeywords;
      })
    : SEARCH_ITEMS;

  // Handle arrow and enter navigation
  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev + 1) % results.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev - 1 + results.length) % results.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = results[selectedIndex];
      if (target) {
        navigate(target.path);
        handleClose();
      }
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="modal-overlay"
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.65)',
        backdropFilter: 'blur(4px)',
        zIndex: 9999,
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'center',
        paddingTop: '12vh',
      }}
      onClick={handleClose}
    >
      <div
        className="modal-content"
        style={{
          width: '100%',
          maxWidth: '640px',
          backgroundColor: 'var(--color-surface, #ffffff)',
          border: '1px solid var(--color-border, #e2e8f0)',
          borderRadius: '16px',
          boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04)',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Input Bar */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            padding: '16px 20px',
            borderBottom: '1px solid var(--color-border, #e2e8f0)',
          }}
        >
          <Icon name="search" size={20} style={{ color: 'var(--color-foreground-muted, #94a3b8)' }} />
          <input
            ref={inputRef}
            type="text"
            placeholder="Type a command, page, or search destination..."
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            onKeyDown={handleInputKeyDown}
            style={{
              flex: 1,
              border: 'none',
              outline: 'none',
              background: 'transparent',
              fontSize: '16px',
              fontWeight: 500,
              color: 'var(--color-foreground, #0f172a)',
            }}
          />
          {query ? (
            <button
              onClick={() => {
                setQuery('');
                setSelectedIndex(0);
                inputRef.current?.focus();
              }}
              style={{
                background: 'transparent',
                border: 'none',
                cursor: 'pointer',
                color: 'var(--color-foreground-muted)',
                padding: '4px',
              }}
            >
              <Icon name="close" size={16} />
            </button>
          ) : (
            <kbd
              style={{
                fontSize: '11px',
                backgroundColor: 'var(--color-surface-secondary, #f8fafc)',
                border: '1px solid var(--color-border, #e2e8f0)',
                borderRadius: '6px',
                padding: '2px 6px',
                color: 'var(--color-foreground-muted, #94a3b8)',
                fontWeight: 600,
              }}
            >
              ESC
            </kbd>
          )}
        </div>

        {/* Results List */}
        <div
          style={{
            maxHeight: '380px',
            overflowY: 'auto',
            padding: '8px',
          }}
        >
          {results.length === 0 ? (
            <div style={{ padding: '36px 20px', textAlign: 'center', color: 'var(--color-foreground-muted)' }}>
              <Icon name="search" size={28} style={{ opacity: 0.4, marginBottom: '8px' }} />
              <div style={{ fontSize: '14px', fontWeight: 600 }}>No results found for "{query}"</div>
              <div style={{ fontSize: '12px', marginTop: '4px' }}>Try searching for "campaigns", "staff", "inbox", or "billing"</div>
            </div>
          ) : (
            results.map((item, index) => {
              const isSelected = index === selectedIndex;
              return (
                <div
                  key={item.id}
                  onClick={() => {
                    navigate(item.path);
                    handleClose();
                  }}
                  onMouseEnter={() => setSelectedIndex(index)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '14px',
                    padding: '10px 14px',
                    borderRadius: '10px',
                    backgroundColor: isSelected ? 'var(--color-surface-secondary, #f1f5f9)' : 'transparent',
                    cursor: 'pointer',
                    transition: 'background-color 0.1s ease',
                  }}
                >
                  <div
                    style={{
                      width: '32px',
                      height: '32px',
                      borderRadius: '8px',
                      backgroundColor: isSelected ? 'rgba(37, 99, 235, 0.15)' : 'var(--color-surface-secondary, #f8fafc)',
                      color: isSelected ? 'var(--color-primary, #2563eb)' : 'var(--color-foreground-secondary, #64748b)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <Icon name={item.icon} size={16} />
                  </div>

                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span
                        style={{
                          fontSize: '14px',
                          fontWeight: 600,
                          color: isSelected ? 'var(--color-primary, #2563eb)' : 'var(--color-foreground, #0f172a)',
                        }}
                      >
                        {item.title}
                      </span>
                      <span
                        style={{
                          fontSize: '10px',
                          fontWeight: 700,
                          padding: '2px 6px',
                          borderRadius: '4px',
                          backgroundColor: 'var(--color-surface-secondary, #e2e8f0)',
                          color: 'var(--color-foreground-muted, #64748b)',
                          textTransform: 'uppercase',
                        }}
                      >
                        {item.category}
                      </span>
                    </div>
                    <div
                      style={{
                        fontSize: '12px',
                        color: 'var(--color-foreground-muted, #64748b)',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        marginTop: '2px',
                      }}
                    >
                      {item.subtitle}
                    </div>
                  </div>

                  {isSelected && (
                    <div style={{ display: 'flex', alignItems: 'center', color: 'var(--color-primary, #2563eb)' }}>
                      <Icon name="arrow-right" size={14} />
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Footer shortcuts hint */}
        <div
          style={{
            padding: '10px 16px',
            backgroundColor: 'var(--color-surface-secondary, #f8fafc)',
            borderTop: '1px solid var(--color-border, #e2e8f0)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: '11px',
            color: 'var(--color-foreground-muted, #94a3b8)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <span>
              <kbd style={{ padding: '1px 4px', border: '1px solid var(--color-border)', borderRadius: '3px' }}>↑</kbd>{' '}
              <kbd style={{ padding: '1px 4px', border: '1px solid var(--color-border)', borderRadius: '3px' }}>↓</kbd> to navigate
            </span>
            <span>
              <kbd style={{ padding: '1px 4px', border: '1px solid var(--color-border)', borderRadius: '3px' }}>↵</kbd> to select
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <img src="/logos/NotifyIQ.png" alt="NotifyIQ" style={{ height: '14px', width: 'auto' }} />
            <span>NotifyIQ Quick Navigator</span>
          </div>
        </div>
      </div>
    </div>
  );
}
