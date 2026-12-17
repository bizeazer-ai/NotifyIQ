import { useEffect, useState, type FormEvent, type ChangeEvent } from 'react';
import type { ContactContract as Contact } from '@notifyiq/schemas';
import { apiClient } from '../../lib/api/apiClient';
import { config } from '../../app/config';
import { toast, swal } from '../../lib/alerts';
import { Icon } from '../../components/ui/Icon';
import { LoadingState } from '../../components/ui/LoadingState';
import { ErrorAlert } from '../../components/ui/ErrorAlert';
import { EmptyState } from '../../components/ui/EmptyState';
import ChatHistoryImportModal from '../../features/inbox/components/ChatHistoryImportModal';

export default function ContactsPage() {
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTagFilter, setActiveTagFilter] = useState('ALL');

  // WhatsApp Chat Export Import Modal State
  const [showChatImportModal, setShowChatImportModal] = useState(false);

  // Add Contact Modal State
  const [showAddModal, setShowAddModal] = useState(false);
  const [addName, setAddName] = useState('');
  const [addPhone, setAddPhone] = useState('');
  const [addTag, setAddTag] = useState('Customer');
  const [addConsentGiven, setAddConsentGiven] = useState(false);

  // Import CSV Modal State
  const [showImportModal, setShowImportModal] = useState(false);
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');

  const loadContacts = async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await apiClient.get<{ data: Contact[] }>('/api/contacts');
      if (response.data) {
        setContacts(response.data);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to fetch contact directory from backend.');
      setContacts([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadContacts();
  }, []);

  const handleCreateContact = async (e: FormEvent) => {
    e.preventDefault();
    if (!addName.trim() || !addPhone.trim()) return;

    try {
      await apiClient.post('/api/contacts', {
        name: addName,
        phone: addPhone,
        tags: [addTag],
        consentGiven: addConsentGiven,
      });

      setStatusMessage(`Contact "${addName}" created successfully!`);
      setShowAddModal(false);
      setAddName('');
      setAddPhone('');
      loadContacts();
      setTimeout(() => setStatusMessage(''), 3000);
    } catch (err: any) {
      toast.error(err.message, 'Create Contact Failed');
    }
  };

  const handleCsvFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      setCsvFile(e.target.files[0]);
    }
  };

  const handleImportCsvSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!csvFile) return;

    setImporting(true);
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const textContent = (reader.result as string) || '';
        await apiClient.post('/api/contacts/import-csv', { csvContent: textContent });
        setStatusMessage('Bulk CSV contact list imported successfully!');
        setShowImportModal(false);
        setCsvFile(null);
        loadContacts();
        setTimeout(() => setStatusMessage(''), 3500);
      } catch (err: any) {
        toast.error(err.message, 'CSV Import Failed');
      } finally {
        setImporting(false);
      }
    };
    reader.readAsText(csvFile);
  };

  const handleDownloadDemoCsv = () => {
    const demoContent = `Name,Phone,Tag\nRahul Sharma,+919876543210,Lead\nPriya Patel,+919123456789,Wholesale\nJohn Smith,+14155552671,Enterprise\nAakash Verma,+919811223344,Customer\n`;
    const blob = new Blob([demoContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'demo_contacts.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    toast.success('Sample demo CSV downloaded! Fill it with your contacts.');
  };

  const [isExportingDpdp, setIsExportingDpdp] = useState(false);

  const getAuthHeaders = (): Record<string, string> => {
    const ws = JSON.parse(localStorage.getItem('notifyiq_workspace') || '{}');
    const wsId = ws.id || ws._id || '';
    const token = localStorage.getItem('notifyiq_token') || '';
    return {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(wsId ? { 'x-workspace-id': wsId } : {}),
    };
  };

  const triggerBlobDownload = (blob: Blob, filename: string) => {
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.URL.revokeObjectURL(url);
  };

  const handleExportCsv = async () => {
    try {
      const response = await fetch(`${config.apiUrl}/api/contacts/export`, {
        headers: getAuthHeaders(),
      });

      if (!response.ok) {
        let errorMessage = `Export failed (${response.status})`;
        const contentType = response.headers.get('content-type') || '';
        if (contentType.includes('application/json')) {
          const errJson = await response.json().catch(() => null);
          if (errJson?.message) errorMessage = errJson.message;
        }
        throw new Error(errorMessage);
      }

      const blob = await response.blob();
      triggerBlobDownload(blob, 'contacts_export.csv');
    } catch (err: any) {
      toast.error(err.message || 'Failed to export contacts CSV', 'Export Failed');
    }
  };

  const handleExportDpdp = async () => {
    setIsExportingDpdp(true);
    try {
      const res = await apiClient.post<{ data: { downloadUrl: string; expiresAt: string } }>('/api/compliance/export');
      if (res.data?.downloadUrl) {
        const rawUrl = res.data.downloadUrl;
        const isLocalComplianceEndpoint =
          rawUrl.startsWith('/api/compliance/download/') || rawUrl.includes('/api/compliance/download/');

        if (isLocalComplianceEndpoint) {
          const finalUrl = rawUrl.startsWith('/') ? `${config.apiUrl}${rawUrl}` : rawUrl;
          const dlRes = await fetch(finalUrl, { headers: getAuthHeaders() });
          if (!dlRes.ok) {
            let errorMessage = `Download failed (${dlRes.status})`;
            const contentType = dlRes.headers.get('content-type') || '';
            if (contentType.includes('application/json')) {
              const errJson = await dlRes.json().catch(() => null);
              if (errJson?.message) errorMessage = errJson.message;
            }
            throw new Error(errorMessage);
          }
          const fileName = decodeURIComponent(rawUrl.split('/').pop() || 'compliance_export.zip');
          const blob = await dlRes.blob();
          triggerBlobDownload(blob, fileName);
        } else {
          window.open(rawUrl, '_blank', 'noopener,noreferrer');
        }
        toast.success('DPDP Compliance archive generated successfully! Download initiated.');
      }
    } catch (err: any) {
      toast.error(err.message || 'Failed to generate DPDP compliance export', 'Export Error');
    } finally {
      setIsExportingDpdp(false);
    }
  };

  const handleDelete = async (contactId: string, name: string) => {
    const confirmed = await swal.confirm(
      'Delete Contact?',
      `Are you sure you want to permanently delete "${name}" from contact directory?`,
      'Yes, Delete',
    );
    if (!confirmed) return;

    try {
      await apiClient.delete(`/api/contacts/${contactId}`);
      loadContacts();
    } catch (err: any) {
      toast.error(err.message, 'Deletion Failed');
    }
  };

  const getInitials = (nameStr?: string) => {
    if (!nameStr) return 'CT';
    const parts = nameStr.trim().split(' ');
    if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    return nameStr.substring(0, 2).toUpperCase();
  };

  const filteredContacts = contacts.filter((c) => {
    const matchesSearch =
      (c.name || 'WhatsApp User').toLowerCase().includes(searchQuery.toLowerCase()) ||
      c.phone.includes(searchQuery);

    const matchesTag =
      activeTagFilter === 'ALL' || (c.tags && c.tags.includes(activeTagFilter));

    return matchesSearch && matchesTag;
  });

  const totalConsentCount = contacts.filter((c) => c.consentGiven).length;

  return (
    <div className="page-container">
      {/* Header */}
      <header className="page-header">
        <div className="page-header-left">
          <h1 className="page-title">Contacts Directory</h1>
          <p className="page-subtitle">
            DPDP Compliance dashboard managing client consent, audience tags, and opt-out details.
          </p>
        </div>

        <div className="page-actions">
          <button className="btn btn-primary" onClick={() => setShowAddModal(true)}>
            <Icon name="plus" size={14} />
            <span>Add Contact</span>
          </button>
          <button className="btn btn-secondary" onClick={() => setShowImportModal(true)}>
            <Icon name="attachment" size={14} />
            <span>Import CSV</span>
          </button>
          <button
            className="btn btn-secondary"
            onClick={() => setShowChatImportModal(true)}
            title="Import WhatsApp .txt chat export to backfill messages & seed leads"
          >
            <Icon name="chats" size={14} />
            <span>Import WhatsApp Chat</span>
          </button>
          <button className="btn btn-secondary" onClick={handleExportCsv}>
            <Icon name="download" size={14} />
            <span>Export CSV</span>
          </button>
          <button
            className="btn btn-secondary"
            onClick={handleExportDpdp}
            disabled={isExportingDpdp}
            title="Download full DPDP Act Section 11 & GDPR Art 20 compliance export archive"
          >
            <Icon name={isExportingDpdp ? 'spinner' : 'shield'} size={14} />
            <span>{isExportingDpdp ? 'Generating Archive...' : 'DPDP Export'}</span>
          </button>
        </div>
      </header>

      {statusMessage && (
        <div className="status-message status-message-success">
          <Icon name="check" size={14} />
          <span>{statusMessage}</span>
        </div>
      )}

      {/* Metric Summary Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 'var(--space-4)', marginBottom: 'var(--space-6)' }}>
        <div className="card" style={{ padding: '16px 20px', display: 'flex', alignItems: 'center', gap: '14px' }}>
          <div style={{ width: '40px', height: '40px', borderRadius: 'var(--radius-md)', backgroundColor: 'var(--color-primary-muted)', color: 'var(--color-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="users" size={20} />
          </div>
          <div>
            <div style={{ fontSize: '11px', textTransform: 'uppercase', fontWeight: 700, color: 'var(--color-foreground-secondary)' }}>Total Directory</div>
            <div style={{ fontSize: '22px', fontWeight: 800, color: 'var(--color-foreground)' }}>{contacts.length}</div>
          </div>
        </div>

        <div className="card" style={{ padding: '16px 20px', display: 'flex', alignItems: 'center', gap: '14px' }}>
          <div style={{ width: '40px', height: '40px', borderRadius: 'var(--radius-md)', backgroundColor: 'var(--color-success-muted)', color: 'var(--color-success)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="check" size={20} />
          </div>
          <div>
            <div style={{ fontSize: '11px', textTransform: 'uppercase', fontWeight: 700, color: 'var(--color-foreground-secondary)' }}>Consent Verified</div>
            <div style={{ fontSize: '22px', fontWeight: 800, color: 'var(--color-foreground)' }}>{totalConsentCount}</div>
          </div>
        </div>

        <div className="card" style={{ padding: '16px 20px', display: 'flex', alignItems: 'center', gap: '14px' }}>
          <div style={{ width: '40px', height: '40px', borderRadius: 'var(--radius-md)', backgroundColor: 'var(--color-info-muted)', color: 'var(--color-info)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="shield" size={20} />
          </div>
          <div>
            <div style={{ fontSize: '11px', textTransform: 'uppercase', fontWeight: 700, color: 'var(--color-foreground-secondary)' }}>Compliance Status</div>
            <div style={{ fontSize: '14px', fontWeight: 700, color: 'var(--color-success)', marginTop: '4px' }}>DPDP Compliant</div>
          </div>
        </div>
      </div>

      {/* Search & Tag Filter Bar */}
      <div
        style={{
          marginBottom: 'var(--space-6)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 'var(--space-4)',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ position: 'relative', flex: 1, maxWidth: '380px' }}>
          <input
            type="text"
            className="form-input-styled"
            style={{ width: '100%', paddingLeft: '34px' }}
            placeholder="Filter by contact name or mobile number..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          <Icon name="search" size={14} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--color-foreground-muted)' }} />
        </div>

        <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
          {['ALL', 'Lead', 'Customer', 'VIP'].map((tag) => (
            <button
              key={tag}
              onClick={() => setActiveTagFilter(tag)}
              className={`filter-pill ${activeTagFilter === tag ? 'active' : ''}`}
            >
              {tag}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <LoadingState message="Fetching contacts directory..." />
      ) : error ? (
        <ErrorAlert message={error} onRetry={loadContacts} title="Contacts Directory Error" />
      ) : filteredContacts.length === 0 ? (
        <EmptyState
          title="No Contacts Found"
          description={searchQuery ? 'No contact records match your current search query or active filter.' : 'Your contact directory is currently empty. Add individual contacts or import via CSV.'}
          icon="users"
          actionLabel="+ Add First Contact"
          onAction={() => setShowAddModal(true)}
        />
      ) : (
        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
          <div className="table-container">
            <table className="table-styled">
              <thead>
                <tr>
                  <th>Contact</th>
                  <th>WhatsApp Number</th>
                  <th>Audience Tag</th>
                  <th>Consent Status</th>
                  <th>Date Added</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredContacts.map((contact) => (
                  <tr key={contact._id}>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <div
                          style={{
                            width: '32px',
                            height: '32px',
                            borderRadius: '50%',
                            backgroundColor: 'var(--color-primary-muted)',
                            color: 'var(--color-primary)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontWeight: 700,
                            fontSize: '11px',
                            border: '1px solid var(--color-border)',
                          }}
                        >
                          {getInitials(contact.name)}
                        </div>
                        <span style={{ fontWeight: 600, color: 'var(--color-foreground)' }}>{contact.name || 'WhatsApp User'}</span>
                      </div>
                    </td>
                    <td className="text-secondary" style={{ fontFamily: 'var(--font-mono)', fontSize: '13px' }}>{contact.phone}</td>
                    <td>
                      <span className="badge badge-primary">
                        {(contact.tags && contact.tags[0]) || 'Customer'}
                      </span>
                    </td>
                    <td>
                      <span className={`badge ${contact.consentGiven ? 'badge-success' : 'badge-error'}`}>
                        <Icon name={contact.consentGiven ? 'check' : 'close'} size={10} />
                        {contact.consentGiven ? 'Consent Verified' : 'No Consent'}
                      </span>
                    </td>
                    <td className="text-muted">{new Date(contact.createdAt).toLocaleDateString()}</td>
                    <td style={{ textAlign: 'right' }}>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm btn-icon"
                        onClick={() => handleDelete(contact._id, contact.name || 'WhatsApp User')}
                        title="Erase Contact & Purge Records"
                        aria-label="Erase Contact & Purge Records"
                      >
                        <Icon name="trash" size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add Contact Modal */}
      {showAddModal && (
        <div className="modal-overlay">
          <div className="modal-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--space-5)' }}>
              <h3 className="modal-title" style={{ margin: 0 }}>Add Single Contact</h3>
              <button className="btn-close" onClick={() => setShowAddModal(false)} title="Close">
                <Icon name="close" size={14} />
              </button>
            </div>
            <form onSubmit={handleCreateContact} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
              <div className="form-group">
                <label className="form-label-styled">Full Name</label>
                <input
                  type="text"
                  className="form-input-styled"
                  placeholder="e.g. Rahul Sharma"
                  value={addName}
                  onChange={(e) => setAddName(e.target.value)}
                  required
                />
              </div>
              <div className="form-group">
                <label className="form-label-styled">WhatsApp Number</label>
                <input
                  type="text"
                  className="form-input-styled"
                  placeholder="+919876543210"
                  value={addPhone}
                  onChange={(e) => setAddPhone(e.target.value)}
                  required
                />
              </div>
              <div className="form-group">
                <label className="form-label-styled">Audience Tag</label>
                <select
                  className="form-select"
                  value={addTag}
                  onChange={(e) => setAddTag(e.target.value)}
                >
                  <option value="Customer">Customer</option>
                  <option value="Lead">Lead</option>
                  <option value="VIP">VIP</option>
                </select>
              </div>

              <div className="form-group" style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '8px' }}>
                <input
                  type="checkbox"
                  id="addConsent"
                  checked={addConsentGiven}
                  onChange={(e) => setAddConsentGiven(e.target.checked)}
                />
                <label htmlFor="addConsent" style={{ fontSize: '13px', color: 'var(--color-foreground)', cursor: 'pointer', fontWeight: 600 }}>
                  Recipient has explicitly opted-in / provided DPDP consent
                </label>
              </div>

              <div className="modal-actions">
                <button type="button" className="btn btn-secondary" onClick={() => setShowAddModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary">
                  Save Contact
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Import CSV Modal */}
      {showImportModal && (
        <div className="modal-overlay">
          <div className="modal-card" style={{ maxWidth: '480px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--space-5)' }}>
              <h3 className="modal-title" style={{ margin: 0 }}>Bulk CSV Contact Import</h3>
              <button className="btn-close" onClick={() => setShowImportModal(false)} title="Close">
                <Icon name="close" size={14} />
              </button>
            </div>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                padding: 'var(--space-3) var(--space-4)',
                backgroundColor: 'rgba(5, 150, 105, 0.08)',
                border: '1px solid rgba(5, 150, 105, 0.2)',
                borderRadius: 'var(--radius-md)',
                marginBottom: 'var(--space-4)',
              }}
            >
              <div>
                <div style={{ fontSize: 'var(--text-xs)', fontWeight: 700, color: 'var(--color-primary)' }}>
                  Need formatting guidance?
                </div>
                <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)' }}>
                  Download ready-to-use CSV template
                </div>
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleDownloadDemoCsv}
                style={{ fontSize: '11px', whiteSpace: 'nowrap' }}
              >
                <Icon name="attachment" size={12} />
                <span>Demo CSV</span>
              </button>
            </div>
            <p className="text-secondary" style={{ fontSize: 'var(--text-xs)', marginBottom: 'var(--space-4)', lineHeight: 'var(--leading-relaxed)' }}>
              Upload a <code>.csv</code> file containing columns: <code>Name</code>, <code>Phone</code>, <code>Tag</code>.
            </p>

            <form onSubmit={handleImportCsvSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
              <div
                style={{
                  border: '2px dashed var(--color-border)',
                  borderRadius: 'var(--radius-lg)',
                  padding: 'var(--space-6)',
                  textAlign: 'center',
                  backgroundColor: 'var(--color-surface-secondary)',
                  transition: 'border-color var(--transition-fast)',
                }}
              >
                <input
                  type="file"
                  id="contact-csv-input"
                  accept=".csv"
                  onChange={handleCsvFileChange}
                  style={{ display: 'none' }}
                />
                <label htmlFor="contact-csv-input" style={{ cursor: 'pointer', display: 'block' }}>
                  <Icon name="attachment" size={24} style={{ color: 'var(--color-primary)', marginBottom: 'var(--space-2)' }} />
                  <div style={{ fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--color-foreground)' }}>
                    {csvFile ? csvFile.name : 'Select CSV File'}
                  </div>
                  <span className="text-muted" style={{ fontSize: 'var(--text-xs)' }}>CSV containing Name, Phone, Tag</span>
                </label>
              </div>

              <div className="modal-actions">
                <button type="button" className="btn btn-secondary" onClick={() => setShowImportModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={!csvFile || importing}>
                  {importing ? 'Importing...' : 'Import Contact List'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* WhatsApp Chat History Import Modal */}
      <ChatHistoryImportModal
        isOpen={showChatImportModal}
        onClose={() => setShowChatImportModal(false)}
        onSuccess={(summary) => {
          setStatusMessage(summary);
          loadContacts();
          setTimeout(() => setStatusMessage(''), 4500);
        }}
      />
    </div>
  );
}
