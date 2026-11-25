import { useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { apiClient } from '../../lib/api/apiClient';
import { AppFooter } from '../../components/layout/AppFooter';
import { Icon } from '../../components/ui/Icon';
import { toast } from '../../lib/alerts';

interface AcceptInviteResponse {
  message: string;
  data: {
    _id: string;
    email: string;
    name: string;
    role: string;
    token?: string;
  };
}

export default function AcceptInvitePage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') || '';

  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  const handleAccept = async (e: FormEvent) => {
    e.preventDefault();

    if (!token) {
      setErrorMsg('Missing or invalid invitation token. Please check your invitation email link.');
      return;
    }

    if (!name.trim()) {
      setErrorMsg('Please enter your full name.');
      return;
    }

    if (!password) {
      setErrorMsg('Please enter a secure password.');
      return;
    }

    if (password.length < 8) {
      setErrorMsg('Password must be at least 8 characters long.');
      return;
    }

    if (password !== confirmPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }

    setErrorMsg(null);
    setLoading(true);

    try {
      const response = await apiClient.post<AcceptInviteResponse>('/api/staff/accept-invite', {
        token,
        name: name.trim(),
        password,
      });

      setSuccessMsg(
        response.message || 'Invitation accepted successfully! Redirecting to sign in...',
      );
      toast.success('Welcome to NotifyIQ! Your account has been activated.');

      setTimeout(() => {
        navigate('/login');
      }, 2000);
    } catch (err: any) {
      const msg = err.message || 'Failed to accept invitation. The invitation link may have expired or been revoked.';
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-container">
      <div className="auth-card">
        {/* Brand Logo Header */}
        <div className="auth-header" style={{ textAlign: 'center', marginBottom: '20px' }}>
          <img
            src="/logos/NotifyIQ.png"
            alt="NotifyIQ"
            style={{ height: '42px', margin: '0 auto 12px', display: 'block', objectFit: 'contain' }}
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).src = '/logos/NotifyIQ.svg';
            }}
          />
          <h1 className="auth-title">Join Your Team</h1>
          <p className="auth-subtitle">
            Complete your collaborator profile to access your NotifyIQ workspace.
          </p>
        </div>

        {/* Missing Token Warning */}
        {!token && (
          <div className="alert alert-error" style={{ marginBottom: '16px', display: 'flex', gap: '8px', alignItems: 'center' }}>
            <Icon name="alert" size={16} />
            <span>No invitation token provided. Please open the link sent to your work email.</span>
          </div>
        )}

        {/* Error Alert */}
        {errorMsg && (
          <div className="alert alert-error" style={{ marginBottom: '16px', display: 'flex', gap: '8px', alignItems: 'center' }}>
            <Icon name="alert" size={16} />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Success Alert */}
        {successMsg && (
          <div className="alert alert-success" style={{ marginBottom: '16px', display: 'flex', gap: '8px', alignItems: 'center' }}>
            <Icon name="check" size={16} />
            <span>{successMsg}</span>
          </div>
        )}

        <form onSubmit={handleAccept}>
          <div className="form-group">
            <label className="form-label" htmlFor="fullName">
              Full Name *
            </label>
            <input
              id="fullName"
              type="text"
              className="input"
              placeholder="e.g. Rahul Sharma"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              disabled={loading || !token || !!successMsg}
              style={{ width: '100%', height: '42px' }}
            />
          </div>

          <div className="form-group" style={{ marginTop: '14px' }}>
            <label className="form-label" htmlFor="password">
              Create Password (min 8 characters) *
            </label>
            <div style={{ position: 'relative' }}>
              <input
                id="password"
                type={showPassword ? 'text' : 'password'}
                className="input"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                disabled={loading || !token || !!successMsg}
                style={{ width: '100%', height: '42px', paddingRight: '40px' }}
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                style={{
                  position: 'absolute',
                  right: '10px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  color: 'var(--color-foreground-muted)',
                }}
                tabIndex={-1}
              >
                <Icon name={showPassword ? 'eye-off' : 'eye'} size={16} />
              </button>
            </div>
          </div>

          <div className="form-group" style={{ marginTop: '14px' }}>
            <label className="form-label" htmlFor="confirmPassword">
              Confirm Password *
            </label>
            <input
              id="confirmPassword"
              type={showPassword ? 'text' : 'password'}
              className="input"
              placeholder="••••••••"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
              disabled={loading || !token || !!successMsg}
              style={{ width: '100%', height: '42px' }}
            />
          </div>

          <button
            type="submit"
            className="btn btn-primary"
            disabled={loading || !token || !name || !password || !confirmPassword || !!successMsg}
            style={{ width: '100%', height: '42px', marginTop: '20px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}
          >
            {loading && <Icon name="spinner" size={16} className="animate-spin" />}
            <span>{loading ? 'Activating Account...' : 'Accept Invitation & Join'}</span>
          </button>
        </form>

        <div style={{ marginTop: '20px', textAlign: 'center', fontSize: '13px', color: 'var(--color-foreground-secondary)' }}>
          Already have an active account?{' '}
          <Link to="/login" style={{ color: 'var(--color-primary)', fontWeight: 600, textDecoration: 'none' }}>
            Sign In
          </Link>
        </div>
      </div>

      <AppFooter />
    </div>
  );
}
