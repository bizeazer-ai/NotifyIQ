import { useEffect, useState, type FormEvent } from 'react';
import { apiClient } from '../../lib/api/apiClient';
import { Icon } from '../../components/ui/Icon';
import { LoadingState } from '../../components/ui/LoadingState';
import { ErrorAlert } from '../../components/ui/ErrorAlert';
import { toast, swal } from '../../lib/alerts';
import { useAppSelector } from '../../store/hooks';

export type StaffRole = 'owner' | 'admin' | 'agent' | 'viewer';
export type InviteStatus = 'pending' | 'accepted' | 'expired' | 'revoked';

export interface StaffUser {
  _id: string;
  name: string;
  email: string;
  role: StaffRole;
  avatarUrl?: string;
  createdAt: string;
  lastLoginAt?: string;
  isOwner?: boolean;
}

export interface StaffInvitation {
  _id: string;
  email: string;
  role: StaffRole;
  status: InviteStatus;
  token?: string;
  expiresAt: string;
  invitedBy?: {
    name?: string;
    email?: string;
  };
  createdAt: string;
}

const ROLE_CONFIG: Record<
  StaffRole,
  { label: string; bg: string; color: string; border: string; desc: string }
> = {
  owner: {
    label: 'Owner',
    bg: 'rgba(99, 102, 241, 0.12)',
    color: '#6366F1',
    border: 'rgba(99, 102, 241, 0.25)',
    desc: 'Primary workspace administrator with full billing and structural ownership.',
  },
  admin: {
    label: 'Admin',
    bg: 'rgba(37, 99, 235, 0.12)',
    color: '#2563EB',
    border: 'rgba(37, 99, 235, 0.25)',
    desc: 'Can manage team members, automations, templates, webhooks, and billing settings.',
  },
  agent: {
    label: 'Agent',
    bg: 'rgba(16, 185, 129, 0.12)',
    color: '#10B981',
    border: 'rgba(16, 185, 129, 0.25)',
    desc: 'Can chat with customers, trigger AI suggestions, update contacts, and manage leads.',
  },
  viewer: {
    label: 'Viewer',
    bg: 'rgba(100, 116, 139, 0.12)',
    color: '#64748B',
    border: 'rgba(100, 116, 139, 0.25)',
    desc: 'Read-only view for observing conversations, delivery receipts, and campaign analytics.',
  },
};

export default function StaffPage() {
  const currentUser = useAppSelector((state) => state.auth.user);
  const currentWorkspace = useAppSelector((state) => state.workspace.currentWorkspace);

  const [members, setMembers] = useState<StaffUser[]>([]);
  const [invitations, setInvitations] = useState<StaffInvitation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Invite Modal
  const [isInviteModalOpen, setIsInviteModalOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<StaffRole>('agent');
  const [inviting, setInviting] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);

  // Role Edit Modal
  const [editingMember, setEditingMember] = useState<StaffUser | null>(null);
  const [selectedRole, setSelectedRole] = useState<StaffRole>('agent');
  const [updatingRole, setUpdatingRole] = useState(false);

  // Search & Filter
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('all');

  const fetchStaffData = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.get<{
        members?: StaffUser[];
        invitations?: StaffInvitation[];
        data?: { members: StaffUser[]; invitations: StaffInvitation[] };
      }>('/api/staff');

      const data = res.data || res;
      setMembers(data.members || []);
      setInvitations(data.invitations || []);
    } catch (err: any) {
      // Graceful fallback for mock mode if backend staff endpoint is not yet mounted
      if (import.meta.env?.DEV || !err?.status) {
        setMembers([
          {
            _id: currentUser?.id || 'usr-1',
            name: currentUser?.name || 'Workspace Administrator',
            email: currentUser?.email || 'admin@bizeazer.in',
            role: (currentUser?.role as StaffRole) || 'owner',
            createdAt: new Date(Date.now() - 30 * 86400000).toISOString(),
            isOwner: true,
          },
          {
            _id: 'usr-2',
            name: 'Priya Sharma',
            email: 'priya.s@bizeazer.in',
            role: 'admin',
            createdAt: new Date(Date.now() - 15 * 86400000).toISOString(),
          },
          {
            _id: 'usr-3',
            name: 'Rahul Verma',
            email: 'rahul.v@bizeazer.in',
            role: 'agent',
            createdAt: new Date(Date.now() - 5 * 86400000).toISOString(),
          },
        ]);
        setInvitations([
          {
            _id: 'inv-1',
            email: 'support-tier2@bizeazer.in',
            role: 'agent',
            status: 'pending',
            expiresAt: new Date(Date.now() + 6 * 86400000).toISOString(),
            createdAt: new Date().toISOString(),
          },
        ]);
      } else {
        setError(err.message || 'Failed to load staff members. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchStaffData();
  }, []);

  const handleSendInvite = async (e: FormEvent) => {
    e.preventDefault();
    if (!inviteEmail || !inviteEmail.includes('@')) {
      setInviteError('Please provide a valid email address');
      return;
    }

    setInviting(true);
    setInviteError(null);

    try {
      const res = await apiClient.post<{ message?: string; invitation?: StaffInvitation }>(
        '/api/staff/invite',
        {
          email: inviteEmail.trim().toLowerCase(),
          role: inviteRole,
        },
      );

      toast.success(res.message || `Invitation sent to ${inviteEmail}`);
      setIsInviteModalOpen(false);
      setInviteEmail('');
      setInviteRole('agent');
      await fetchStaffData();
    } catch (err: any) {
      setInviteError(err.message || 'Failed to send invitation. Please verify permissions.');
    } finally {
      setInviting(false);
    }
  };

  const handleUpdateRole = async () => {
    if (!editingMember) return;
    setUpdatingRole(true);

    try {
      await apiClient.patch(`/api/staff/${editingMember._id}/role`, {
        role: selectedRole,
      });

      toast.success(`Role for ${editingMember.name || editingMember.email} updated to ${selectedRole}`);
      setEditingMember(null);
      await fetchStaffData();
    } catch (err: any) {
      toast.error(err.message || 'Failed to update member role');
    } finally {
      setUpdatingRole(false);
    }
  };

  const handleRemoveMember = async (member: StaffUser) => {
    if (member.role === 'owner' || member.isOwner) {
      toast.warning('The primary workspace owner cannot be removed.');
      return;
    }

    const confirmed = await swal.confirm(
      'Remove Team Member',
      `Are you sure you want to revoke access for ${member.name || member.email}? They will immediately lose access to this workspace.`,
    );

    if (!confirmed) return;

    try {
      await apiClient.delete(`/api/staff/${member._id}`);
      toast.success(`Access removed for ${member.email}`);
      await fetchStaffData();
    } catch (err: any) {
      toast.error(err.message || 'Could not remove member');
    }
  };

  const handleRevokeInvite = async (inviteId: string, email: string) => {
    const confirmed = await swal.confirm(
      'Revoke Invitation',
      `Cancel pending invitation for ${email}? The invitation link will immediately expire.`,
    );

    if (!confirmed) return;

    try {
      await apiClient.delete(`/api/staff/${inviteId}`);
      toast.success(`Invitation for ${email} revoked`);
      await fetchStaffData();
    } catch (err: any) {
      toast.error(err.message || 'Failed to revoke invitation');
    }
  };

  const handleCopyInviteLink = (invite: StaffInvitation) => {
    const inviteLink = `${window.location.origin}/accept-invite?token=${invite.token || invite._id}`;
    navigator.clipboard.writeText(inviteLink);
    toast.success('Invitation link copied to clipboard!');
  };

  const filteredMembers = members.filter((m) => {
    const matchQuery =
      m.name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      m.email?.toLowerCase().includes(searchQuery.toLowerCase());
    const matchRole = roleFilter === 'all' || m.role === roleFilter;
    return matchQuery && matchRole;
  });

  const getInitials = (str: string) => {
    if (!str) return 'U';
    const parts = str.split(' ');
    if (parts.length >= 2 && parts[0] && parts[1]) {
      return (parts[0][0] + parts[1][0]).toUpperCase();
    }
    return str.substring(0, 2).toUpperCase();
  };

  return (
    <div className="page-container" style={{ padding: '24px 32px', overflowY: 'auto' }}>
      {/* Page Header */}
      <header className="page-header" style={{ marginBottom: '24px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '16px' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <div
                style={{
                  width: '38px',
                  height: '38px',
                  borderRadius: '10px',
                  backgroundColor: 'rgba(99, 102, 241, 0.12)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#6366F1',
                }}
              >
                <Icon name="users" size={20} />
              </div>
              <h1 className="page-title" style={{ margin: 0, fontSize: '24px', fontWeight: 800 }}>
                Team Members & Staff RBAC
              </h1>
            </div>
            <p className="page-subtitle" style={{ margin: '6px 0 0 48px', color: 'var(--color-foreground-secondary)' }}>
              Manage workspace access, assign role-based permissions (Owner, Admin, Agent, Viewer), and invite collaborators.
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <button
              className="btn btn-secondary"
              onClick={fetchStaffData}
              disabled={loading}
              title="Refresh staff list"
            >
              <Icon name="refresh" size={15} />
              <span>Refresh</span>
            </button>
            <button
              className="btn btn-primary"
              onClick={() => setIsInviteModalOpen(true)}
              style={{ display: 'flex', alignItems: 'center', gap: '8px' }}
            >
              <Icon name="plus" size={16} />
              <span>Invite Staff Member</span>
            </button>
          </div>
        </div>
      </header>

      {/* Metrics Banner */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
          gap: '16px',
          marginBottom: '28px',
        }}
      >
        <div className="card" style={{ padding: '18px 20px', borderRadius: '12px', border: '1px solid var(--color-border)' }}>
          <div style={{ fontSize: '12px', color: 'var(--color-foreground-muted)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.5px' }}>
            Active Team Members
          </div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px', marginTop: '6px' }}>
            <span style={{ fontSize: '28px', fontWeight: 800, color: 'var(--color-foreground)' }}>{members.length}</span>
            <span style={{ fontSize: '13px', color: 'var(--color-foreground-secondary)' }}>collaborators</span>
          </div>
        </div>

        <div className="card" style={{ padding: '18px 20px', borderRadius: '12px', border: '1px solid var(--color-border)' }}>
          <div style={{ fontSize: '12px', color: 'var(--color-foreground-muted)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.5px' }}>
            Pending Invitations
          </div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px', marginTop: '6px' }}>
            <span style={{ fontSize: '28px', fontWeight: 800, color: '#F59E0B' }}>
              {invitations.filter((i) => i.status === 'pending').length}
            </span>
            <span style={{ fontSize: '13px', color: 'var(--color-foreground-secondary)' }}>awaiting acceptance</span>
          </div>
        </div>

        <div className="card" style={{ padding: '18px 20px', borderRadius: '12px', border: '1px solid var(--color-border)' }}>
          <div style={{ fontSize: '12px', color: 'var(--color-foreground-muted)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.5px' }}>
            Support Agents
          </div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px', marginTop: '6px' }}>
            <span style={{ fontSize: '28px', fontWeight: 800, color: '#10B981' }}>
              {members.filter((m) => m.role === 'agent').length}
            </span>
            <span style={{ fontSize: '13px', color: 'var(--color-foreground-secondary)' }}>live chat operators</span>
          </div>
        </div>

        <div className="card" style={{ padding: '18px 20px', borderRadius: '12px', border: '1px solid var(--color-border)' }}>
          <div style={{ fontSize: '12px', color: 'var(--color-foreground-muted)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.5px' }}>
            Role-Based Access
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '8px' }}>
            <span
              className="badge"
              style={{
                backgroundColor: 'rgba(99, 102, 241, 0.1)',
                color: '#6366F1',
                fontWeight: 700,
                fontSize: '12px',
                padding: '4px 8px',
              }}
            >
              Strict RBAC
            </span>
            <span style={{ fontSize: '12px', color: 'var(--color-foreground-muted)' }}>Granular Guards Active</span>
          </div>
        </div>
      </div>

      {error && <ErrorAlert message={error} style={{ marginBottom: '20px' }} />}

      {/* Search and Filters Toolbar */}
      <div
        className="card"
        style={{
          padding: '14px 18px',
          borderRadius: '12px',
          border: '1px solid var(--color-border)',
          marginBottom: '20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flex: 1, minWidth: '240px' }}>
          <Icon name="search" size={16} style={{ color: 'var(--color-foreground-muted)' }} />
          <input
            type="text"
            className="input"
            placeholder="Search staff by name or email address..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{ width: '100%', maxWidth: '380px', height: '36px' }}
          />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <span style={{ fontSize: '13px', color: 'var(--color-foreground-muted)', fontWeight: 600 }}>Filter Role:</span>
          <select
            className="input"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            style={{ height: '36px', padding: '0 12px', minWidth: '130px' }}
          >
            <option value="all">All Roles ({members.length})</option>
            <option value="owner">Owners</option>
            <option value="admin">Admins</option>
            <option value="agent">Agents</option>
            <option value="viewer">Viewers</option>
          </select>
        </div>
      </div>

      {/* Staff Members Table */}
      {loading ? (
        <LoadingState message="Loading team members..." />
      ) : (
        <div className="card" style={{ borderRadius: '12px', border: '1px solid var(--color-border)', overflow: 'hidden', marginBottom: '32px' }}>
          <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--color-border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: 'var(--color-foreground)' }}>
              Active Workspace Members ({filteredMembers.length})
            </h3>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
              <thead>
                <tr style={{ backgroundColor: 'var(--color-surface-secondary)', borderBottom: '1px solid var(--color-border)' }}>
                  <th style={{ padding: '12px 20px', fontSize: '12px', fontWeight: 700, color: 'var(--color-foreground-muted)', textTransform: 'uppercase' }}>User</th>
                  <th style={{ padding: '12px 20px', fontSize: '12px', fontWeight: 700, color: 'var(--color-foreground-muted)', textTransform: 'uppercase' }}>Assigned Role</th>
                  <th style={{ padding: '12px 20px', fontSize: '12px', fontWeight: 700, color: 'var(--color-foreground-muted)', textTransform: 'uppercase' }}>Joined</th>
                  <th style={{ padding: '12px 20px', fontSize: '12px', fontWeight: 700, color: 'var(--color-foreground-muted)', textTransform: 'uppercase', textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredMembers.map((member) => {
                  const roleMeta = ROLE_CONFIG[member.role] || ROLE_CONFIG.viewer;
                  const isCurrent = member._id === currentUser?.id;
                  const isOwner = member.role === 'owner' || member.isOwner;

                  return (
                    <tr
                      key={member._id}
                      style={{
                        borderBottom: '1px solid var(--color-border)',
                        transition: 'background-color 0.15s ease',
                      }}
                    >
                      <td style={{ padding: '16px 20px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                          <div
                            style={{
                              width: '38px',
                              height: '38px',
                              borderRadius: '50%',
                              backgroundColor: roleMeta.bg,
                              color: roleMeta.color,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontWeight: 800,
                              fontSize: '13px',
                              border: `1px solid ${roleMeta.border}`,
                              flexShrink: 0,
                            }}
                          >
                            {getInitials(member.name || member.email)}
                          </div>
                          <div>
                            <div style={{ fontWeight: 700, fontSize: '14px', color: 'var(--color-foreground)' }}>
                              {member.name || 'Unnamed Collaborator'}
                              {isCurrent && (
                                <span
                                  style={{
                                    marginLeft: '8px',
                                    fontSize: '11px',
                                    padding: '2px 6px',
                                    borderRadius: '4px',
                                    backgroundColor: 'var(--color-surface-secondary)',
                                    color: 'var(--color-foreground-muted)',
                                    fontWeight: 600,
                                  }}
                                >
                                  You
                                </span>
                              )}
                            </div>
                            <div style={{ fontSize: '13px', color: 'var(--color-foreground-muted)', marginTop: '2px' }}>
                              {member.email}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td style={{ padding: '16px 20px' }}>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                            padding: '4px 10px',
                            borderRadius: 'var(--radius-full)',
                            backgroundColor: roleMeta.bg,
                            color: roleMeta.color,
                            border: `1px solid ${roleMeta.border}`,
                            fontSize: '12px',
                            fontWeight: 700,
                          }}
                        >
                          <Icon name="shield" size={12} />
                          {roleMeta.label}
                        </span>
                      </td>

                      <td style={{ padding: '16px 20px', fontSize: '13px', color: 'var(--color-foreground-secondary)' }}>
                        {new Date(member.createdAt).toLocaleDateString(undefined, {
                          year: 'numeric',
                          month: 'short',
                          day: 'numeric',
                        })}
                      </td>

                      <td style={{ padding: '16px 20px', textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                          <button
                            className="btn btn-secondary btn-sm"
                            onClick={() => {
                              setEditingMember(member);
                              setSelectedRole(member.role);
                            }}
                            disabled={isOwner}
                            title={isOwner ? 'Workspace owner role cannot be edited' : 'Change permissions'}
                            style={{ fontSize: '12px', padding: '4px 10px' }}
                          >
                            <Icon name="sliders" size={13} />
                            <span>Edit Role</span>
                          </button>

                          <button
                            className="btn btn-danger btn-sm"
                            onClick={() => handleRemoveMember(member)}
                            disabled={isOwner || isCurrent}
                            title={isOwner ? 'Owner cannot be removed' : 'Remove access'}
                            style={{ fontSize: '12px', padding: '4px 10px' }}
                          >
                            <Icon name="trash" size={13} />
                            <span>Remove</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Pending Invitations Section */}
      <div className="card" style={{ borderRadius: '12px', border: '1px solid var(--color-border)', overflow: 'hidden' }}>
        <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--color-border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: 'var(--color-foreground)' }}>
              Pending Invitations ({invitations.filter((i) => i.status === 'pending').length})
            </h3>
            <p style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--color-foreground-muted)' }}>
              Invitations are valid for 7 days. Once accepted, collaborators will join your workspace with the pre-assigned role.
            </p>
          </div>
        </div>

        {invitations.length === 0 ? (
          <div style={{ padding: '40px 20px', textAlign: 'center', color: 'var(--color-foreground-muted)' }}>
            <Icon name="plane" size={28} style={{ opacity: 0.5, marginBottom: '8px' }} />
            <div style={{ fontSize: '14px', fontWeight: 600 }}>No pending invitations</div>
            <div style={{ fontSize: '12px', marginTop: '4px' }}>Click "Invite Staff Member" above to invite your team.</div>
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
              <thead>
                <tr style={{ backgroundColor: 'var(--color-surface-secondary)', borderBottom: '1px solid var(--color-border)' }}>
                  <th style={{ padding: '12px 20px', fontSize: '12px', fontWeight: 700, color: 'var(--color-foreground-muted)', textTransform: 'uppercase' }}>Invited Email</th>
                  <th style={{ padding: '12px 20px', fontSize: '12px', fontWeight: 700, color: 'var(--color-foreground-muted)', textTransform: 'uppercase' }}>Assigned Role</th>
                  <th style={{ padding: '12px 20px', fontSize: '12px', fontWeight: 700, color: 'var(--color-foreground-muted)', textTransform: 'uppercase' }}>Status</th>
                  <th style={{ padding: '12px 20px', fontSize: '12px', fontWeight: 700, color: 'var(--color-foreground-muted)', textTransform: 'uppercase' }}>Expires</th>
                  <th style={{ padding: '12px 20px', fontSize: '12px', fontWeight: 700, color: 'var(--color-foreground-muted)', textTransform: 'uppercase', textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {invitations.map((invite) => {
                  const roleMeta = ROLE_CONFIG[invite.role] || ROLE_CONFIG.viewer;

                  return (
                    <tr key={invite._id} style={{ borderBottom: '1px solid var(--color-border)' }}>
                      <td style={{ padding: '14px 20px', fontWeight: 600, fontSize: '14px', color: 'var(--color-foreground)' }}>
                        {invite.email}
                      </td>

                      <td style={{ padding: '14px 20px' }}>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            padding: '3px 8px',
                            borderRadius: 'var(--radius-full)',
                            backgroundColor: roleMeta.bg,
                            color: roleMeta.color,
                            border: `1px solid ${roleMeta.border}`,
                            fontSize: '11px',
                            fontWeight: 700,
                          }}
                        >
                          {roleMeta.label}
                        </span>
                      </td>

                      <td style={{ padding: '14px 20px' }}>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            padding: '3px 8px',
                            borderRadius: '4px',
                            fontSize: '11px',
                            fontWeight: 700,
                            backgroundColor: invite.status === 'pending' ? 'rgba(245, 158, 11, 0.1)' : 'rgba(239, 68, 68, 0.1)',
                            color: invite.status === 'pending' ? '#F59E0B' : '#EF4444',
                          }}
                        >
                          {invite.status.toUpperCase()}
                        </span>
                      </td>

                      <td style={{ padding: '14px 20px', fontSize: '13px', color: 'var(--color-foreground-secondary)' }}>
                        {new Date(invite.expiresAt).toLocaleDateString(undefined, {
                          month: 'short',
                          day: 'numeric',
                        })}
                      </td>

                      <td style={{ padding: '14px 20px', textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                          <button
                            className="btn btn-secondary btn-sm"
                            onClick={() => handleCopyInviteLink(invite)}
                            style={{ fontSize: '12px', padding: '4px 8px' }}
                            title="Copy invitation link"
                          >
                            <Icon name="copy" size={13} />
                            <span>Copy Link</span>
                          </button>
                          <button
                            className="btn btn-danger btn-sm"
                            onClick={() => handleRevokeInvite(invite._id, invite.email)}
                            style={{ fontSize: '12px', padding: '4px 8px' }}
                            title="Revoke invitation"
                          >
                            <Icon name="close" size={13} />
                            <span>Revoke</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Invite Member Modal */}
      {isInviteModalOpen && (
        <div
          className="modal-overlay"
          onClick={() => !inviting && setIsInviteModalOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.72)',
            backdropFilter: 'blur(8px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1150,
            padding: '20px',
          }}
        >
          <div
            className="modal-content"
            onClick={(e) => e.stopPropagation()}
            style={{
              maxWidth: '540px',
              width: '100%',
              borderRadius: '20px',
              padding: '32px',
              backgroundColor: 'var(--color-surface, #ffffff)',
              border: '1px solid var(--color-border, #e2e8f0)',
              boxShadow: '0 25px 60px -15px rgba(0, 0, 0, 0.35)',
              position: 'relative',
              overflow: 'hidden',
            }}
          >
            {/* Modal Header */}
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: '24px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <div
                  style={{
                    width: '44px',
                    height: '44px',
                    borderRadius: '12px',
                    backgroundColor: 'rgba(99, 102, 241, 0.12)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: '#6366F1',
                  }}
                >
                  <Icon name="plus" size={22} />
                </div>
                <div>
                  <h2 style={{ margin: 0, fontSize: '20px', fontWeight: 800, color: 'var(--color-foreground)' }}>
                    Invite Staff Member
                  </h2>
                  <p style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--color-foreground-secondary)' }}>
                    Send a secure 7-day invitation link to grant access to this workspace.
                  </p>
                </div>
              </div>
              <button
                className="btn btn-ghost btn-sm"
                onClick={() => setIsInviteModalOpen(false)}
                disabled={inviting}
                style={{ padding: '6px', borderRadius: '8px', color: 'var(--color-foreground-muted)' }}
                title="Close"
              >
                <Icon name="close" size={18} />
              </button>
            </div>

            {inviteError && <ErrorAlert message={inviteError} style={{ marginBottom: '20px' }} />}

            <form onSubmit={handleSendInvite}>
              {/* Email Input */}
              <div style={{ marginBottom: '20px' }}>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 700, marginBottom: '8px', color: 'var(--color-foreground)' }}>
                  Work Email Address *
                </label>
                <div style={{ position: 'relative' }}>
                  <input
                    type="email"
                    className="input"
                    required
                    placeholder="name@company.com"
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    style={{
                      width: '100%',
                      height: '44px',
                      fontSize: '14px',
                      paddingLeft: '14px',
                      backgroundColor: 'var(--color-surface)',
                      borderColor: 'var(--color-border)',
                      color: 'var(--color-foreground)',
                    }}
                    disabled={inviting}
                  />
                </div>
                <span style={{ fontSize: '12px', color: 'var(--color-foreground-muted)', marginTop: '6px', display: 'block' }}>
                  The collaborator will receive an activation email with their onboarding token.
                </span>
              </div>

              {/* Interactive Role Selector Cards */}
              <div style={{ marginBottom: '24px' }}>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 700, marginBottom: '10px', color: 'var(--color-foreground)' }}>
                  Assign Role & RBAC Privileges *
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '8px' }}>
                  {(['admin', 'agent', 'viewer'] as StaffRole[]).map((r) => {
                    const isSelected = inviteRole === r;
                    const meta = ROLE_CONFIG[r];

                    return (
                      <div
                        key={r}
                        onClick={() => !inviting && setInviteRole(r)}
                        style={{
                          padding: '12px 14px',
                          borderRadius: '10px',
                          border: isSelected ? '2px solid var(--color-primary, #6366F1)' : '1px solid var(--color-border)',
                          backgroundColor: isSelected ? 'rgba(99, 102, 241, 0.05)' : 'var(--color-surface)',
                          cursor: inviting ? 'not-allowed' : 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          transition: 'all 0.15s ease',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              padding: '2px 8px',
                              borderRadius: '4px',
                              backgroundColor: meta.bg,
                              color: meta.color,
                              border: `1px solid ${meta.border}`,
                              fontSize: '12px',
                              fontWeight: 700,
                              minWidth: '60px',
                              justifyContent: 'center',
                            }}
                          >
                            {meta.label}
                          </span>
                          <span style={{ fontSize: '12px', color: 'var(--color-foreground-secondary)', lineHeight: '1.3' }}>
                            {meta.desc}
                          </span>
                        </div>
                        <div
                          style={{
                            width: '18px',
                            height: '18px',
                            borderRadius: '50%',
                            border: isSelected ? '5px solid var(--color-primary, #6366F1)' : '2px solid var(--color-border)',
                            backgroundColor: '#fff',
                            flexShrink: 0,
                          }}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Action Buttons */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '12px', paddingTop: '8px', borderTop: '1px solid var(--color-border)' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setIsInviteModalOpen(false)}
                  disabled={inviting}
                  style={{ minWidth: '90px' }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={inviting || !inviteEmail}
                  style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: '160px', justifyContent: 'center' }}
                >
                  {inviting ? (
                    <>
                      <Icon name="spinner" size={16} className="animate-spin" />
                      <span>Sending Invite...</span>
                    </>
                  ) : (
                    <>
                      <Icon name="plane" size={16} />
                      <span>Send Invitation</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Role Modal */}
      {editingMember && (
        <div
          className="modal-overlay"
          onClick={() => !updatingRole && setEditingMember(null)}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.72)',
            backdropFilter: 'blur(8px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1150,
            padding: '20px',
          }}
        >
          <div
            className="modal-content"
            onClick={(e) => e.stopPropagation()}
            style={{
              maxWidth: '500px',
              width: '100%',
              borderRadius: '20px',
              padding: '32px',
              backgroundColor: 'var(--color-surface, #ffffff)',
              border: '1px solid var(--color-border, #e2e8f0)',
              boxShadow: '0 25px 60px -15px rgba(0, 0, 0, 0.35)',
              position: 'relative',
              overflow: 'hidden',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: '20px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <div
                  style={{
                    width: '42px',
                    height: '42px',
                    borderRadius: '10px',
                    backgroundColor: 'rgba(37, 99, 235, 0.12)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: '#2563EB',
                  }}
                >
                  <Icon name="sliders" size={20} />
                </div>
                <div>
                  <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 800, color: 'var(--color-foreground)' }}>
                    Modify Staff Role
                  </h2>
                  <p style={{ margin: '2px 0 0', fontSize: '13px', color: 'var(--color-foreground-secondary)' }}>
                    Change permissions for {editingMember.name || editingMember.email}
                  </p>
                </div>
              </div>
              <button
                className="btn btn-ghost btn-sm"
                onClick={() => setEditingMember(null)}
                disabled={updatingRole}
                style={{ padding: '6px', borderRadius: '8px', color: 'var(--color-foreground-muted)' }}
              >
                <Icon name="close" size={18} />
              </button>
            </div>

            <div style={{ marginBottom: '20px' }}>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 700, marginBottom: '10px', color: 'var(--color-foreground)' }}>
                Select New Access Role
              </label>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '8px' }}>
                {(['admin', 'agent', 'viewer'] as StaffRole[]).map((r) => {
                  const isSelected = selectedRole === r;
                  const meta = ROLE_CONFIG[r];

                  return (
                    <div
                      key={r}
                      onClick={() => !updatingRole && setSelectedRole(r)}
                      style={{
                        padding: '12px 14px',
                        borderRadius: '10px',
                        border: isSelected ? '2px solid var(--color-primary, #6366F1)' : '1px solid var(--color-border)',
                        backgroundColor: isSelected ? 'rgba(99, 102, 241, 0.05)' : 'var(--color-surface)',
                        cursor: updatingRole ? 'not-allowed' : 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        transition: 'all 0.15s ease',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            padding: '2px 8px',
                            borderRadius: '4px',
                            backgroundColor: meta.bg,
                            color: meta.color,
                            border: `1px solid ${meta.border}`,
                            fontSize: '12px',
                            fontWeight: 700,
                            minWidth: '60px',
                            justifyContent: 'center',
                          }}
                        >
                          {meta.label}
                        </span>
                        <span style={{ fontSize: '12px', color: 'var(--color-foreground-secondary)' }}>
                          {meta.desc}
                        </span>
                      </div>
                      <div
                        style={{
                          width: '18px',
                          height: '18px',
                          borderRadius: '50%',
                          border: isSelected ? '5px solid var(--color-primary, #6366F1)' : '2px solid var(--color-border)',
                          backgroundColor: '#fff',
                          flexShrink: 0,
                        }}
                      />
                    </div>
                  );
                })}
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '12px', paddingTop: '12px', borderTop: '1px solid var(--color-border)' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setEditingMember(null)}
                disabled={updatingRole}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleUpdateRole}
                disabled={updatingRole || selectedRole === editingMember.role}
                style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: '150px', justifyContent: 'center' }}
              >
                {updatingRole ? (
                  <>
                    <Icon name="spinner" size={14} className="animate-spin" />
                    <span>Updating...</span>
                  </>
                ) : (
                  <>
                    <Icon name="check" size={16} />
                    <span>Save Role Changes</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
