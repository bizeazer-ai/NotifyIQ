import { useEffect, useState, type FormEvent } from 'react';
import { apiClient } from '../../lib/api/apiClient';
import { EmbeddedSignupButton, type EmbeddedSignupResult } from '../../components/waba/EmbeddedSignupButton';
import { Icon } from '../../components/ui/Icon';
import { LoadingState } from '../../components/ui/LoadingState';
import { ErrorAlert } from '../../components/ui/ErrorAlert';
import { toast } from '../../lib/alerts';

interface WabaProfile {
  about: string;
  address: string;
  description: string;
  email: string;
  vertical: string;
  websites: string[];
  profilePictureUrl?: string;
}

interface WabaStatus {
  isConnected: boolean;
  businessAccountId: string | null;
  phoneNumberId: string | null;
}

interface PhoneNumberOption {
  id: string;
  display_phone_number: string;
  verified_name: string;
  quality_rating?: string;
  code_verification_status?: string;
  status?: string;
  platform_type?: string;
}

interface MetaApiLogItem {
  _id: string;
  endpointUrl: string;
  httpMethod: string;
  responseStatus: number;
  requestPayload?: any;
  responseData?: any;
  errorMessage?: string;
  createdAt: string;
}

export default function WabaProfilePage() {
  const [status, setStatus] = useState<WabaStatus>({
    isConnected: false,
    businessAccountId: null,
    phoneNumberId: null,
  });
  const [phoneNumbers, setPhoneNumbers] = useState<PhoneNumberOption[]>([]);
  const [selectedPhoneId, setSelectedPhoneId] = useState<string>('');

  const [profile, setProfile] = useState<WabaProfile>({
    about: '',
    address: '',
    description: '',
    email: '',
    vertical: 'PROF_SERVICES',
    websites: [''],
  });

  const [apiLogs, setApiLogs] = useState<MetaApiLogItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [switchingPhone, setSwitchingPhone] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');

  // Register Phone Modal state
  const [showAddModal, setShowAddModal] = useState(false);
  const [newPhoneNumber, setNewPhoneNumber] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newCountryCode, setNewCountryCode] = useState('91');
  const [newPhonePin, setNewPhonePin] = useState('');
  const [registeringPhone, setRegisteringPhone] = useState(false);

  // Register Existing Phone Number to WhatsApp Cloud API Modal state
  const [showCloudRegisterModal, setShowCloudRegisterModal] = useState(false);
  const [cloudRegisterPhoneId, setCloudRegisterPhoneId] = useState('');
  const [cloudRegisterPin, setCloudRegisterPin] = useState('');
  const [registeringToCloud, setRegisteringToCloud] = useState(false);

  // Disconnect Modal state
  const [showDisconnectModal, setShowDisconnectModal] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);

  const handleDisconnectWaba = async () => {
    setDisconnecting(true);
    setStatusMessage('Disconnecting Meta WABA Account...');
    try {
      await apiClient.post('/api/waba/disconnect');
      setStatus({ isConnected: false, businessAccountId: null, phoneNumberId: null });
      setPhoneNumbers([]);
      setSelectedPhoneId('');
      setShowDisconnectModal(false);
      setStatusMessage('Meta WABA account disconnected successfully!');
      setTimeout(() => setStatusMessage(''), 4000);
    } catch (err: any) {
      setStatusMessage(`Failed to disconnect WABA: ${err.message || 'Unknown error'}`);
    } finally {
      setDisconnecting(false);
    }
  };


  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const statusRes = await apiClient.get<{ data: WabaStatus }>('/api/waba/status');
      if (statusRes.data) {
        setStatus(statusRes.data);
        if (statusRes.data.phoneNumberId) {
          setSelectedPhoneId(statusRes.data.phoneNumberId);
        }
      }

      const profileRes = await apiClient.get<{ data: WabaProfile }>('/api/waba/profile');
      if (profileRes.data) {
        setProfile(profileRes.data);
      }

      if (statusRes.data?.isConnected) {
        const phoneRes = await apiClient.get<{ data: PhoneNumberOption[] }>('/api/waba/phone-numbers');
        if (phoneRes.data && phoneRes.data.length > 0) {
          setPhoneNumbers(phoneRes.data);
          if (!statusRes.data.phoneNumberId) {
            setSelectedPhoneId(phoneRes.data[0].id);
          }
        }
        loadApiLogs();
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to connect to Meta WABA profile server.');
    } finally {
      setLoading(false);
    }
  };

  const loadApiLogs = async () => {
    try {
      const logsRes = await apiClient.get<{ data: MetaApiLogItem[] }>('/api/waba/api-logs');
      if (logsRes.data) {
        setApiLogs(logsRes.data);
      }
    } catch (err) {
      console.warn('Failed loading Meta API response logs:', err);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleSelectPhone = async (phoneId: string) => {
    if (!phoneId || phoneId === status.phoneNumberId) return;
    setSwitchingPhone(true);
    setStatusMessage(`Switching active WhatsApp Phone Number to ID: ${phoneId}...`);

    try {
      await apiClient.post('/api/waba/select-phone-number', { phoneNumberId: phoneId });
      setStatus((prev) => ({ ...prev, phoneNumberId: phoneId }));
      setSelectedPhoneId(phoneId);
      setStatusMessage(`Active WhatsApp Phone Number updated successfully to ID: ${phoneId}!`);
      loadApiLogs();
      setTimeout(() => setStatusMessage(''), 3500);
    } catch (err: any) {
      setStatusMessage(`Failed to switch phone number: ${err.message || 'Error occurred'}`);
    } finally {
      setSwitchingPhone(false);
    }
  };

  const handleRegisterPhoneSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!newPhoneNumber || !newDisplayName) return;
    if (newPhonePin && !/^\d{6}$/.test(newPhonePin)) {
      toast.error('Cloud registration PIN must be exactly 6 digits');
      return;
    }

    setRegisteringPhone(true);
    setStatusMessage('Registering new phone number on Meta Cloud API...');
    try {
      await apiClient.post<{ data: { phoneNumberId: string } }>('/api/waba/phone-numbers', {
        phoneNumber: newPhoneNumber,
        displayName: newDisplayName,
        countryCode: newCountryCode,
        ...(newPhonePin ? { pin: newPhonePin } : {}),
      });

      toast.success(`Phone number "${newDisplayName}" registered successfully on Meta API!`);
      setStatusMessage(`Phone number "${newDisplayName}" registered successfully on Meta API!`);
      setShowAddModal(false);
      setNewPhoneNumber('');
      setNewDisplayName('');
      setNewPhonePin('');
      loadData();
      setTimeout(() => setStatusMessage(''), 4000);
    } catch (err: any) {
      toast.error(err.message || 'Failed to register phone number');
      setStatusMessage(`Failed to register phone number: ${err.message || 'Error submitting to Meta API'}`);
    } finally {
      setRegisteringPhone(false);
    }
  };

  const openCloudRegisterModal = (targetPhoneId?: string) => {
    const targetId = targetPhoneId || selectedPhoneId || status.phoneNumberId || '';
    if (!targetId) {
      toast.warning('No Phone Number ID selected to register on WhatsApp Cloud API.');
      return;
    }
    setCloudRegisterPhoneId(targetId);
    setCloudRegisterPin('');
    setShowCloudRegisterModal(true);
  };

  const handleRegisterToCloudSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!cloudRegisterPhoneId) {
      toast.warning('Please select a Phone Number ID.');
      return;
    }
    if (!/^\d{6}$/.test(cloudRegisterPin)) {
      toast.error('Please enter a valid 6-digit numeric Two-Step Verification PIN.');
      return;
    }

    setRegisteringToCloud(true);
    setStatusMessage(`Registering Phone Number ID ${cloudRegisterPhoneId} to WhatsApp Cloud API...`);
    try {
      await apiClient.post(`/api/waba/phone-numbers/${cloudRegisterPhoneId}/register`, {
        pin: cloudRegisterPin,
      });
      toast.success('Phone number registered to WhatsApp Cloud API successfully!');
      setStatusMessage('Phone number registered to WhatsApp Cloud API successfully!');
      setShowCloudRegisterModal(false);
      setCloudRegisterPin('');
      loadData();
      loadApiLogs();
      setTimeout(() => setStatusMessage(''), 4500);
    } catch (err: any) {
      toast.error(err.message || 'WhatsApp Cloud registration failed');
      setStatusMessage(`Cloud registration failed: ${err.message || 'Check Meta API logs for details'}`);
    } finally {
      setRegisteringToCloud(false);
    }
  };

  const handleEmbeddedSignupSuccess = async (result?: EmbeddedSignupResult) => {
    await loadData();
    if (result?.cloudRegistered) {
      toast.success('WABA connected and phone number registered to WhatsApp Cloud API!');
      setStatusMessage('WABA connected and phone number registered to WhatsApp Cloud API!');
    } else if (result?.cloudRegistrationError) {
      toast.warning(`WABA connected, but Cloud registration requires attention: ${result.cloudRegistrationError}`);
      setStatusMessage(
        `WABA connected, but automatic Cloud registration did not complete (${result.cloudRegistrationError}). Click "Register to WhatsApp Cloud" to complete activation.`,
      );
      if (result.phoneNumberId) {
        openCloudRegisterModal(result.phoneNumberId);
      }
    } else if (result?.cloudRegistrationRequired) {
      toast.info('WABA connected! Click "Register to WhatsApp Cloud" with your 6-digit PIN if your number is not yet live.');
      setStatusMessage(
        'WABA connected! If your number status is PENDING, click "Register to WhatsApp Cloud" to activate it with a 6-digit PIN.',
      );
    }
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setStatusMessage('Syncing updated WABA profile details to Meta Graph API v20.0...');
    try {
      await apiClient.post('/api/waba/profile', profile);
      toast.success('WABA profile updated successfully on Meta Cloud API!');
      setStatusMessage('WABA profile updated successfully on Meta Cloud API!');
      loadApiLogs();
      setTimeout(() => setStatusMessage(''), 3500);
    } catch (err: any) {
      toast.error(`Profile save failed: ${err.message || 'Error updating Meta API'}`);
      setStatusMessage(`Profile save failed: ${err.message || 'Error updating Meta API'}`);
    } finally {
      setSavingProfile(false);
    }
  };

  return (
    <div className="page-container">
      <header className="page-header">
        <div className="page-header-left">
          <h1 className="page-title">Meta WABA Integration & Profile</h1>
          <p className="page-subtitle">
            Manage your connected Meta WhatsApp Business Account (WABA), add attached phone numbers, switch active numbers, and inspect Meta Graph API response logs.
          </p>
        </div>
      </header>

      {statusMessage && (
        <div className="status-message status-message-info">{statusMessage}</div>
      )}

      {loading ? (
        <LoadingState message="Fetching WABA profile details from Meta Graph API..." />
      ) : error ? (
        <ErrorAlert message={error} onRetry={loadData} title="Meta WABA Profile Error" />
      ) : (
        <div style={{ animation: 'slideUp 0.4s ease' }}>
          {/* Meta Connection & Phone Number Selector Card */}
          <div className="section-card" style={{ marginBottom: 'var(--space-8)' }}>
            {!status.isConnected ? (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--space-5)' }}>
                <div>
                  <h3 className="section-title" style={{ marginBottom: 'var(--space-2)' }}>
                    <Icon name="shield" className="section-title-icon" style={{ color: 'var(--color-primary)' }} />
                    <span>Meta Embedded Signup OAuth Setup</span>
                  </h3>
                  <p className="text-secondary" style={{ margin: 0, fontSize: 'var(--text-sm)', maxWidth: '600px', lineHeight: 'var(--leading-relaxed)' }}>
                    Connect your official Meta WhatsApp Business Account in under 2 minutes without leaving NotifyIQ. Exchanging tokens automatically registers webhooks and selects the first available phone number.
                  </p>
                </div>
                <EmbeddedSignupButton onSuccess={handleEmbeddedSignupSuccess} />
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--space-3)' }}>
                  <div>
                    <h3 className="section-title" style={{ marginBottom: 'var(--space-1)' }}>
                      <Icon name="shield" className="section-title-icon" style={{ color: 'var(--color-success)' }} />
                      <span>Meta WABA Account Connected & Active</span>
                    </h3>
                    <p className="text-secondary" style={{ margin: 0, fontSize: 'var(--text-xs)' }}>
                      Your workspace is linked to Meta Cloud API. Select active phone numbers, register numbers to WhatsApp Cloud, or inspect API audit logs.
                    </p>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', flexWrap: 'wrap' }}>
                    <button
                      className="btn btn-primary btn-sm"
                      onClick={() => openCloudRegisterModal()}
                      disabled={!selectedPhoneId && !status.phoneNumberId}
                      title="Call POST /{version}/{phoneNumberId}/register on Meta Graph API"
                    >
                      <Icon name="check" size={12} />
                      <span>Register to WhatsApp Cloud</span>
                    </button>
                    <button className="btn btn-secondary btn-sm" onClick={() => setShowAddModal(true)}>
                      <Icon name="plus" size={12} />
                      <span>Add New Phone Number</span>
                    </button>
                    <button
                      className="btn btn-secondary btn-sm"
                      style={{ color: 'var(--color-error, #ef4444)', borderColor: 'var(--color-error, #ef4444)' }}
                      onClick={() => setShowDisconnectModal(true)}
                    >
                      <Icon name="close" size={12} />
                      <span>Disconnect WABA</span>
                    </button>

                    <span className="badge badge-success">CONNECTED & VERIFIED</span>
                  </div>

                </div>

                <div style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: 'var(--space-4)',
                  backgroundColor: 'var(--color-surface-secondary)',
                  padding: 'var(--space-4)',
                  borderRadius: 'var(--radius-lg)',
                  border: '1px solid var(--color-border)',
                }}>
                  <div>
                    <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-foreground-muted)', textTransform: 'uppercase', fontWeight: 700, letterSpacing: '0.5px' }}>WABA Account ID</span>
                    <div style={{ fontSize: 'var(--text-base)', fontWeight: 700, color: 'var(--color-foreground)', marginTop: 'var(--space-1)', fontFamily: 'var(--font-mono)' }}>
                      {status.businessAccountId || 'N/A'}
                    </div>
                  </div>
                  <div>
                    <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-foreground-muted)', textTransform: 'uppercase', fontWeight: 700, letterSpacing: '0.5px' }}>Active Phone Number ID</span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: 'var(--space-1)', flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 'var(--text-base)', fontWeight: 700, color: 'var(--color-primary)', fontFamily: 'var(--font-mono)' }}>
                        {status.phoneNumberId || 'None Selected'}
                      </span>
                      {(() => {
                        const activePn = phoneNumbers.find((pn) => pn.id === (selectedPhoneId || status.phoneNumberId));
                        if (!activePn?.status) return null;
                        const isLive = activePn.status === 'CONNECTED';
                        return (
                          <span className={`badge ${isLive ? 'badge-success' : 'badge-warning'}`} style={{ fontSize: '10px' }}>
                            CLOUD: {activePn.status}
                          </span>
                        );
                      })()}
                    </div>
                  </div>
                </div>

                {/* Cloud Registration Helper Banner when active number isn't CONNECTED yet */}
                {(() => {
                  const activePn = phoneNumbers.find((pn) => pn.id === (selectedPhoneId || status.phoneNumberId));
                  if (activePn && activePn.status && activePn.status !== 'CONNECTED') {
                    return (
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '12px',
                          flexWrap: 'wrap',
                          padding: '12px 16px',
                          borderRadius: 'var(--radius-md)',
                          backgroundColor: 'rgba(245, 158, 11, 0.1)',
                          border: '1px solid rgba(245, 158, 11, 0.35)',
                        }}
                      >
                        <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-foreground)' }}>
                          <strong>Cloud Registration Needed:</strong> Phone number{' '}
                          <code>{activePn.display_phone_number}</code> currently has status{' '}
                          <strong>{activePn.status}</strong>. Register it to WhatsApp Cloud API with a 6-digit PIN so you can send &amp; receive messages.
                        </div>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => openCloudRegisterModal(activePn.id)}
                        >
                          Register Now
                        </button>
                      </div>
                    );
                  }
                  return null;
                })()}

                {/* Phone Number Select Dropdown */}
                <div className="form-group">
                  <label className="form-label-styled">Select Active WhatsApp Phone Number</label>
                  <div style={{ display: 'flex', gap: 'var(--space-3)', flexWrap: 'wrap' }}>
                    <select
                      className="form-select"
                      value={selectedPhoneId}
                      onChange={(e) => handleSelectPhone(e.target.value)}
                      disabled={switchingPhone}
                      style={{ flex: 1, minWidth: '260px' }}
                    >
                      {phoneNumbers.length === 0 && (
                        <option value={status.phoneNumberId || ''}>
                          {status.phoneNumberId ? `Phone Number ID: ${status.phoneNumberId}` : 'Loading Phone Numbers...'}
                        </option>
                      )}
                      {phoneNumbers.map((pn) => (
                        <option key={pn.id} value={pn.id}>
                          {pn.display_phone_number} — {pn.verified_name} (ID: {pn.id}) {pn.status ? `[${pn.status}]` : ''} {pn.id === status.phoneNumberId ? '[ACTIVE]' : ''}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      className={`btn ${selectedPhoneId === status.phoneNumberId ? 'btn-secondary' : 'btn-primary'}`}
                      onClick={() => handleSelectPhone(selectedPhoneId)}
                      disabled={switchingPhone || selectedPhoneId === status.phoneNumberId}
                    >
                      {switchingPhone ? 'Switching...' : selectedPhoneId === status.phoneNumberId ? 'Active Number' : 'Set as Active Number'}
                    </button>

                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => openCloudRegisterModal(selectedPhoneId)}
                      disabled={!selectedPhoneId}
                    >
                      Register to Cloud
                    </button>
                  </div>
                  <span className="form-hint">
                    Querying attached phone numbers via Meta API: <code>GET /{'{wabaId}'}/phone_numbers</code> and registering via <code>POST /{'{phoneNumberId}'}/register</code>.
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Modal Dialog for Registering an Existing Phone Number to WhatsApp Cloud API */}
          {showCloudRegisterModal && (
            <div className="modal-overlay">
              <div className="modal-card" style={{ maxWidth: '480px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--space-4)' }}>
                  <h3 className="modal-title" style={{ marginBottom: 0 }}>Register Phone Number to WhatsApp Cloud</h3>
                  <button className="btn-close" onClick={() => setShowCloudRegisterModal(false)} title="Close">
                    <Icon name="close" size={14} />
                  </button>
                </div>

                <p className="text-secondary" style={{ fontSize: 'var(--text-xs)', marginBottom: 'var(--space-4)', lineHeight: '1.5' }}>
                  Completes Meta Cloud API activation for your Embedded Signup phone number by calling{' '}
                  <code>POST /{'{version}'}/{'{phoneNumberId}'}/register</code> with <code>messaging_product: &quot;whatsapp&quot;</code> and your 6-digit Two-Step Verification PIN.
                </p>

                <form onSubmit={handleRegisterToCloudSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
                  <div className="form-group">
                    <label className="form-label-styled">Phone Number ID</label>
                    <select
                      className="form-select"
                      value={cloudRegisterPhoneId}
                      onChange={(e) => setCloudRegisterPhoneId(e.target.value)}
                      required
                    >
                      {phoneNumbers.length === 0 && status.phoneNumberId && (
                        <option value={status.phoneNumberId}>{status.phoneNumberId}</option>
                      )}
                      {phoneNumbers.map((pn) => (
                        <option key={pn.id} value={pn.id}>
                          {pn.display_phone_number} — {pn.verified_name} ({pn.id}) {pn.status ? `[${pn.status}]` : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="form-group">
                    <label className="form-label-styled">6-Digit Two-Step Verification PIN *</label>
                    <input
                      type="password"
                      inputMode="numeric"
                      maxLength={6}
                      pattern="\d{6}"
                      className="form-input-styled"
                      placeholder="e.g. 123456"
                      value={cloudRegisterPin}
                      onChange={(e) => setCloudRegisterPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      style={{ fontFamily: 'monospace', letterSpacing: '3px' }}
                      required
                    />
                    <span className="form-hint">
                      Enter an existing 6-digit 2FA PIN if already set on this number, or choose a new 6-digit PIN for first-time Cloud registration.
                    </span>
                  </div>

                  <div className="modal-actions">
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => setShowCloudRegisterModal(false)}
                      disabled={registeringToCloud}
                    >
                      Cancel
                    </button>
                    <button type="submit" className="btn btn-primary" disabled={registeringToCloud}>
                      {registeringToCloud ? 'Registering on Cloud API...' : 'Register to WhatsApp Cloud'}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* Modal Dialog for Registering a New Phone Number */}
          {showAddModal && (
            <div className="modal-overlay">
              <div className="modal-card" style={{ maxWidth: '480px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--space-4)' }}>
                  <h3 className="modal-title" style={{ marginBottom: 0 }}>Register New Phone Number on Meta API</h3>
                  <button className="btn-close" onClick={() => setShowAddModal(false)} title="Close"><Icon name="close" size={14} /></button>
                </div>

                <form onSubmit={handleRegisterPhoneSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
                  <div className="form-group">
                    <label className="form-label-styled">Verified Business Display Name</label>
                    <input
                      type="text"
                      className="form-input-styled"
                      placeholder="e.g. NotifyIQ Customer Support"
                      value={newDisplayName}
                      onChange={(e) => setNewDisplayName(e.target.value)}
                      required
                    />
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 'var(--space-3)' }}>
                    <div className="form-group">
                      <label className="form-label-styled">Country Code</label>
                      <input
                        type="text"
                        className="form-input-styled"
                        placeholder="91"
                        value={newCountryCode}
                        onChange={(e) => setNewCountryCode(e.target.value)}
                        required
                      />
                    </div>
                    <div className="form-group">
                      <label className="form-label-styled">Phone Number (digits only)</label>
                      <input
                        type="text"
                        className="form-input-styled"
                        placeholder="9876543210"
                        value={newPhoneNumber}
                        onChange={(e) => setNewPhoneNumber(e.target.value)}
                        required
                      />
                    </div>
                  </div>

                  <div className="form-group">
                    <label className="form-label-styled">6-Digit Cloud Registration PIN (Optional)</label>
                    <input
                      type="password"
                      inputMode="numeric"
                      maxLength={6}
                      className="form-input-styled"
                      placeholder="6-digit PIN to immediately call /register"
                      value={newPhonePin}
                      onChange={(e) => setNewPhonePin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    />
                  </div>

                  <div className="modal-actions">
                    <button type="button" className="btn btn-secondary" onClick={() => setShowAddModal(false)}>Cancel</button>
                    <button type="submit" className="btn btn-primary" disabled={registeringPhone}>
                      {registeringPhone ? 'Submitting to Meta...' : 'Submit to Meta Graph API'}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* Modal Dialog for Disconnecting Meta WABA Account */}
          {showDisconnectModal && (
            <div className="modal-overlay">
              <div className="modal-card" style={{ maxWidth: '440px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--space-4)' }}>
                  <h3 className="modal-title" style={{ marginBottom: 0, color: 'var(--color-error, #ef4444)' }}>
                    Disconnect Meta WABA Account?
                  </h3>
                  <button className="btn-close" onClick={() => setShowDisconnectModal(false)} title="Close"><Icon name="close" size={14} /></button>
                </div>

                <p className="text-secondary" style={{ fontSize: 'var(--text-sm)', marginBottom: 'var(--space-5)', lineHeight: '1.5' }}>
                  Are you sure you want to disconnect your Meta WhatsApp Business Account? Incoming webhooks and outbound messaging will stop working for this workspace until you reconnect.
                </p>

                <div className="modal-actions">
                  <button type="button" className="btn btn-secondary" onClick={() => setShowDisconnectModal(false)} disabled={disconnecting}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger"
                    onClick={handleDisconnectWaba}
                    disabled={disconnecting}
                    style={{ backgroundColor: 'var(--color-error, #ef4444)', color: '#ffffff', border: 'none' }}
                  >
                    {disconnecting ? 'Disconnecting...' : 'Yes, Disconnect Account'}
                  </button>
                </div>
              </div>
            </div>
          )}


          {/* WABA Business Profile Editor - 2 Column Layout with Live WhatsApp Mobile Preview */}
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.2fr) minmax(0, 1fr)', gap: 'var(--space-6)', alignItems: 'start', marginBottom: 'var(--space-8)', width: '100%' }}>
            {/* Column 1: Profile Editor Form */}
            <div className="section-card" style={{ width: '100%' }}>
              <h3 className="section-title">
                <Icon name="gear" className="section-title-icon" style={{ color: 'var(--color-primary)' }} />
                <span>WhatsApp Business Profile Editor</span>
              </h3>

              <form onSubmit={handleSaveProfile} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }}>
                <div className="form-group">
                  <label className="form-label-styled">About / Tagline</label>
                  <input
                    type="text"
                    className="form-input-styled"
                    value={profile.about}
                    onChange={(e) => setProfile({ ...profile, about: e.target.value })}
                    placeholder="Short tagline shown under your business name"
                  />
                </div>

                <div className="form-group">
                  <label className="form-label-styled">Business Description</label>
                  <textarea
                    className="form-textarea"
                    rows={3}
                    value={profile.description}
                    onChange={(e) => setProfile({ ...profile, description: e.target.value })}
                    placeholder="Detailed business description"
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-5)' }}>
                  <div className="form-group">
                    <label className="form-label-styled">Support Email</label>
                    <input
                      type="email"
                      className="form-input-styled"
                      value={profile.email}
                      onChange={(e) => setProfile({ ...profile, email: e.target.value })}
                      placeholder="support@company.com"
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label-styled">Industry Category / Vertical</label>
                    <select
                      className="form-select"
                      value={profile.vertical}
                      onChange={(e) => setProfile({ ...profile, vertical: e.target.value })}
                    >
                      <option value="PROF_SERVICES">Professional Services</option>
                      <option value="RETAIL">Retail & E-commerce</option>
                      <option value="FINANCE">Financial Services</option>
                      <option value="EDUCATION">Education</option>
                      <option value="ENTERTAIN">Entertainment</option>
                      <option value="OTHER">Other Industry</option>
                    </select>
                  </div>
                </div>

                <div className="form-group">
                  <label className="form-label-styled">Business Address</label>
                  <input
                    type="text"
                    className="form-input-styled"
                    value={profile.address}
                    onChange={(e) => setProfile({ ...profile, address: e.target.value })}
                    placeholder="Physical business office location"
                  />
                </div>

                <div className="form-group">
                  <label className="form-label-styled">Website URL</label>
                  <input
                    type="url"
                    className="form-input-styled"
                    value={profile.websites?.[0] || ''}
                    onChange={(e) => setProfile({ ...profile, websites: [e.target.value] })}
                    placeholder="https://company.com"
                  />
                </div>

                <button
                  type="submit"
                  className="btn btn-primary btn-lg"
                  disabled={savingProfile}
                  style={{ alignSelf: 'flex-start' }}
                >
                  {savingProfile ? 'Syncing to Meta...' : 'Save & Publish Profile to WhatsApp'}
                </button>
              </form>
            </div>

            {/* Column 2: Live WhatsApp Business Profile Mobile Card Mockup */}
            <div className="section-card" style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <h3 className="section-title" style={{ margin: 0 }}>
                    <Icon name="shield" className="section-title-icon" style={{ color: '#25D366' }} />
                    <span>WhatsApp Mobile Card Preview</span>
                  </h3>
                  <p className="text-secondary" style={{ fontSize: 'var(--text-xs)', margin: 0 }}>
                    Live view of your official business account card as shown to WhatsApp contacts.
                  </p>
                </div>
                <span className="badge badge-success" style={{ fontSize: '10px' }}>LIVE SYNC</span>
              </div>

              {/* Phone Mockup Wrapper */}
              <div style={{
                borderRadius: '24px',
                border: '8px solid #1f2937',
                backgroundColor: 'var(--color-surface-secondary)',
                overflow: 'hidden',
                boxShadow: '0 12px 32px rgba(0, 0, 0, 0.25)',
                maxWidth: '380px',
                margin: '0 auto',
                width: '100%',
              }}>
                {/* WhatsApp Green Top Header */}
                <div style={{
                  backgroundColor: '#075E54',
                  color: '#ffffff',
                  padding: '12px 16px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <span style={{ fontSize: '16px', cursor: 'pointer' }}>←</span>
                    <span style={{ fontWeight: 600, fontSize: '14px' }}>Business Details</span>
                  </div>
                  <span style={{ fontSize: '16px' }}>⋮</span>
                </div>

                {/* Profile Hero Avatar & Name */}
                <div style={{
                  padding: '20px 16px',
                  backgroundColor: 'var(--color-surface)',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  textAlign: 'center',
                  borderBottom: '1px solid var(--color-border)',
                }}>
                  <div style={{
                    width: '76px',
                    height: '76px',
                    borderRadius: '50%',
                    backgroundColor: '#128C7E',
                    color: '#ffffff',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '28px',
                    fontWeight: 700,
                    marginBottom: '10px',
                    position: 'relative',
                    boxShadow: '0 4px 12px rgba(18, 140, 126, 0.3)',
                  }}>
                    {(phoneNumbers.find((p) => p.id === selectedPhoneId)?.verified_name?.[0] || 'N').toUpperCase()}
                    <div style={{
                      position: 'absolute',
                      bottom: '0',
                      right: '0',
                      width: '22px',
                      height: '22px',
                      borderRadius: '50%',
                      backgroundColor: '#25D366',
                      color: '#ffffff',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: '11px',
                      fontWeight: 800,
                      border: '2px solid #ffffff',
                    }}>
                      <Icon name="check" size={10} />
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', justifyContent: 'center' }}>
                    <h4 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>
                      {phoneNumbers.find((p) => p.id === selectedPhoneId)?.verified_name || 'NotifyIQ Business'}
                    </h4>
                  </div>

                  <div style={{ fontSize: '12px', color: '#25D366', fontWeight: 600, marginTop: '2px' }}>
                    Official Business Account
                  </div>

                  <div style={{ fontSize: '12px', color: 'var(--color-foreground-muted)', marginTop: '2px', fontFamily: 'monospace' }}>
                    {phoneNumbers.find((p) => p.id === selectedPhoneId)?.display_phone_number || '+91 98765 43210'}
                  </div>
                </div>

                {/* Profile Details List */}
                <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '14px', backgroundColor: 'var(--color-surface)' }}>
                  {/* About */}
                  <div>
                    <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)', textTransform: 'uppercase', fontWeight: 600, marginBottom: '2px' }}>
                      About
                    </div>
                    <div style={{ fontSize: '13px', lineHeight: '1.4' }}>
                      {profile.about || 'Hey there! We are using WhatsApp for business support.'}
                    </div>
                  </div>

                  {/* Description */}
                  {profile.description && (
                    <div>
                      <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)', textTransform: 'uppercase', fontWeight: 600, marginBottom: '2px' }}>
                        Description
                      </div>
                      <div style={{ fontSize: '12px', color: 'var(--color-foreground-secondary)', lineHeight: '1.4' }}>
                        {profile.description}
                      </div>
                    </div>
                  )}

                  {/* Category */}
                  <div>
                    <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)', textTransform: 'uppercase', fontWeight: 600, marginBottom: '2px' }}>
                      Category
                    </div>
                    <div style={{ display: 'inline-block', backgroundColor: 'rgba(37, 211, 102, 0.1)', color: '#128C7E', padding: '2px 8px', borderRadius: '4px', fontSize: '11px', fontWeight: 600 }}>
                      {profile.vertical || 'PROF_SERVICES'}
                    </div>
                  </div>

                  {/* Address */}
                  {profile.address && (
                    <div>
                      <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)', textTransform: 'uppercase', fontWeight: 600, marginBottom: '2px' }}>
                        Address
                      </div>
                      <div style={{ fontSize: '12px', color: 'var(--color-foreground-secondary)' }}>
                        {profile.address}
                      </div>
                    </div>
                  )}

                  {/* Email */}
                  {profile.email && (
                    <div>
                      <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)', textTransform: 'uppercase', fontWeight: 600, marginBottom: '2px' }}>
                        Email
                      </div>
                      <div style={{ fontSize: '12px', color: 'var(--color-primary)' }}>
                        {profile.email}
                      </div>
                    </div>
                  )}

                  {/* Website */}
                  {profile.websites?.[0] && (
                    <div>
                      <div style={{ fontSize: '11px', color: 'var(--color-foreground-muted)', textTransform: 'uppercase', fontWeight: 600, marginBottom: '2px' }}>
                        Website
                      </div>
                      <div style={{ fontSize: '12px', color: 'var(--color-primary)' }}>
                        {profile.websites[0]}
                      </div>
                    </div>
                  )}
                </div>

                {/* Bottom Meta Status */}
                <div style={{
                  padding: '8px 12px',
                  backgroundColor: 'var(--color-surface-secondary)',
                  borderTop: '1px solid var(--color-border)',
                  fontSize: '10px',
                  color: 'var(--color-foreground-muted)',
                  textAlign: 'center',
                }}>
                  Meta Cloud API v20.0 Verified
                </div>
              </div>
            </div>
          </div>

          {/* Meta Graph API Response Audit Logs Section */}
          {status.isConnected && (
            <div className="section-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--space-4)' }}>
                <h3 className="section-title" style={{ marginBottom: 0 }}>
                  <Icon name="brain" className="section-title-icon" style={{ color: 'var(--color-primary)' }} />
                  <span>Meta Graph API Request & Response Logs ({apiLogs.length})</span>
                </h3>
                <button className="btn btn-secondary btn-sm" onClick={loadApiLogs}>
                  <Icon name="refresh" size={12} />
                  <span>Refresh Logs</span>
                </button>
              </div>

              {apiLogs.length === 0 ? (
                <p className="text-muted" style={{ fontSize: 'var(--text-xs)' }}>No Meta Graph API calls logged yet for this workspace.</p>
              ) : (
                <div className="table-container">
                  <table className="table-styled">
                    <thead>
                      <tr>
                        <th>Timestamp</th>
                        <th>Method</th>
                        <th>Status</th>
                        <th>Endpoint URL</th>
                        <th>Response Details</th>
                      </tr>
                    </thead>
                    <tbody>
                      {apiLogs.map((log) => (
                        <tr key={log._id}>
                          <td className="text-secondary" style={{ whiteSpace: 'nowrap' }}>
                            {new Date(log.createdAt).toLocaleString()}
                          </td>
                          <td style={{ fontWeight: 700, color: 'var(--color-primary)' }}>
                            {log.httpMethod}
                          </td>
                          <td>
                            <span className={`badge ${log.responseStatus < 300 ? 'badge-success' : 'badge-error'}`}>
                              {log.responseStatus}
                            </span>
                          </td>
                          <td style={{ fontFamily: 'var(--font-mono)', wordBreak: 'break-all', maxWidth: '300px' }}>
                            {log.endpointUrl}
                          </td>
                          <td className="text-secondary">
                            {log.errorMessage ? (
                              <span className="text-error">Error: {log.errorMessage}</span>
                            ) : (
                              <pre style={{
                                margin: 0,
                                fontSize: '10px',
                                background: 'var(--color-surface-secondary)',
                                padding: 'var(--space-2)',
                                borderRadius: 'var(--radius-xs)',
                                maxWidth: '320px',
                                maxHeight: '60px',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                              }}>
                                {JSON.stringify(log.responseData || log.requestPayload || {}, null, 2)}
                              </pre>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
