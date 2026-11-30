import { useState, type FormEvent } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useAppDispatch } from '../../store/hooks';
import { loginStart, loginSuccess, loginFailure } from '../../store/slices/authSlice';
import { setCurrentWorkspace } from '../../store/slices/workspaceSlice';
import { apiClient, ApiError } from '../../lib/api/apiClient';
import { AppFooter } from '../../components/layout/AppFooter';
import { Icon } from '../../components/ui/Icon';
import { useWhiteLabel } from '../../app/WhiteLabelProvider';

interface LoginResponse {
  data: {
    token: string;
    user: {
      id: string;
      email: string;
      name?: string;
      role: string;
      isEmailVerified?: boolean;
    };
    workspace: {
      id: string;
      name: string;
      slug: string;
      referralSource?: string | null;
    };
  };
}

interface MatchedWorkspace {
  id: string;
  name: string;
  slug: string;
  role?: string;
}

export default function LoginPage() {
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const { branding, isWhiteLabeled } = useWhiteLabel();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [unverifiedEmail, setUnverifiedEmail] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [matchingWorkspaces, setMatchingWorkspaces] = useState<MatchedWorkspace[] | null>(null);
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password.trim()) {
      setErrorMsg('Please enter both email and password.');
      return;
    }

    setErrorMsg(null);
    setUnverifiedEmail(null);
    setLoading(true);
    dispatch(loginStart());

    try {
      const response = await apiClient.post<LoginResponse>('/api/auth/login', {
        email: email.trim(),
        password,
        passwordLegacy: password,
      });

      const { token, user, workspace } = response.data;

      // Update Redux states
      dispatch(loginSuccess({ token, user }));
      dispatch(setCurrentWorkspace(workspace));

      // Redirect to home dashboard
      navigate('/');
    } catch (err) {
      if (err instanceof ApiError) {
        // Handle 409 MultipleWorkspacesFound
        if (
          err.status === 409 &&
          (err.data?.error === 'MultipleWorkspacesFound' || Array.isArray(err.data?.workspaces))
        ) {
          const wsList: MatchedWorkspace[] = err.data?.workspaces || [];
          if (wsList.length > 0) {
            setMatchingWorkspaces(wsList);
            setErrorMsg(null);
            setLoading(false);
            return;
          }
        }

        setErrorMsg(err.message);
        if (
          err.status === 403 ||
          err.data?.requiresVerification ||
          err.message?.toLowerCase().includes('verify')
        ) {
          setUnverifiedEmail(err.data?.email || email.trim());
        }
      } else {
        setErrorMsg('Invalid credentials. Please try again.');
      }
      dispatch(loginFailure(err instanceof Error ? err.message : 'Login failed'));
    } finally {
      setLoading(false);
    }
  };

  const handleSelectWorkspace = async (wsId: string) => {
    setSelectedWorkspaceId(wsId);
    setLoading(true);
    setErrorMsg(null);
    dispatch(loginStart());

    try {
      const response = await apiClient.post<LoginResponse>('/api/auth/login', {
        email: email.trim(),
        password,
        passwordLegacy: password,
        workspaceId: wsId,
      });

      const { token, user, workspace } = response.data;

      // Update Redux states
      dispatch(loginSuccess({ token, user }));
      dispatch(setCurrentWorkspace(workspace));

      // Redirect to home dashboard
      navigate('/');
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to authenticate into the selected workspace.');
      dispatch(loginFailure(err.message || 'Login failed'));
    } finally {
      setLoading(false);
      setSelectedWorkspaceId(null);
    }
  };

  return (
    <div className="auth-container">
      <div className="auth-card">
        {/* Brand Logo Header */}
        <div className="auth-header" style={{ textAlign: 'center', marginBottom: '24px' }}>
          {branding.logoUrl ? (
            <img
              src={branding.logoUrl}
              alt={branding.brandName || 'Portal Logo'}
              style={{ height: '46px', margin: '0 auto 12px', display: 'block', objectFit: 'contain' }}
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).src = '/logos/NotifyIQ.png';
              }}
            />
          ) : (
            <img
              src="/logos/NotifyIQ.png"
              alt="NotifyIQ"
              style={{ height: '42px', margin: '0 auto 12px', display: 'block', objectFit: 'contain' }}
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).src = '/logos/NotifyIQ.svg';
              }}
            />
          )}
          <h2 className="auth-title" style={{ margin: '0 0 4px', fontSize: '20px', fontWeight: 800 }}>
            {matchingWorkspaces
              ? 'Select Workspace'
              : isWhiteLabeled && branding.brandName
              ? `Sign in to ${branding.brandName}`
              : 'Welcome back'}
          </h2>
          <p className="auth-subtitle" style={{ margin: 0, fontSize: '13px', color: 'var(--color-foreground-secondary)' }}>
            {matchingWorkspaces
              ? 'Multiple workspaces found with matching credentials. Choose one to continue:'
              : isWhiteLabeled
              ? 'Enter your credentials to access your dedicated communications console'
              : 'Sign in to manage your WABA automations'}
          </p>
        </div>

        {errorMsg && (
          <div className="auth-error">
            <div>{errorMsg}</div>
            {unverifiedEmail && (
              <div style={{ marginTop: '8px', paddingTop: '8px', borderTop: '1px solid rgba(220,38,38,0.2)' }}>
                <Link
                  to={`/verify-email?email=${encodeURIComponent(unverifiedEmail)}`}
                  style={{ color: 'var(--color-primary)', fontWeight: 700, textDecoration: 'underline' }}
                >
                  Verify your email address now
                </Link>
              </div>
            )}
          </div>
        )}

        {matchingWorkspaces ? (
          /* Workspace Selection Mode */
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {matchingWorkspaces.map((ws) => {
                const isThisLoading = loading && selectedWorkspaceId === ws.id;

                return (
                  <button
                    key={ws.id}
                    type="button"
                    onClick={() => !loading && handleSelectWorkspace(ws.id)}
                    disabled={loading}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '14px 16px',
                      borderRadius: '10px',
                      border: '1px solid var(--color-border)',
                      backgroundColor: 'var(--color-surface)',
                      cursor: loading ? 'not-allowed' : 'pointer',
                      textAlign: 'left',
                      transition: 'all 0.15s ease',
                      outline: 'none',
                    }}
                    onMouseEnter={(e) => {
                      if (!loading) {
                        e.currentTarget.style.borderColor = 'var(--color-primary)';
                        e.currentTarget.style.backgroundColor = 'var(--color-surface-hover, rgba(99, 102, 241, 0.04))';
                      }
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.borderColor = 'var(--color-border)';
                      e.currentTarget.style.backgroundColor = 'var(--color-surface)';
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                      <div
                        style={{
                          width: '38px',
                          height: '38px',
                          borderRadius: '8px',
                          backgroundColor: 'rgba(99, 102, 241, 0.1)',
                          color: '#6366F1',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontWeight: 800,
                          fontSize: '14px',
                        }}
                      >
                        {ws.name ? ws.name.substring(0, 2).toUpperCase() : 'WS'}
                      </div>
                      <div>
                        <div style={{ fontWeight: 700, fontSize: '14px', color: 'var(--color-foreground)' }}>
                          {ws.name}
                        </div>
                        <div style={{ fontSize: '12px', color: 'var(--color-foreground-muted)' }}>
                          /{ws.slug}
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      {ws.role && (
                        <span
                          style={{
                            fontSize: '11px',
                            fontWeight: 700,
                            padding: '2px 8px',
                            borderRadius: '4px',
                            textTransform: 'uppercase',
                            backgroundColor:
                              ws.role === 'owner' || ws.role === 'admin'
                                ? 'rgba(99, 102, 241, 0.12)'
                                : 'rgba(100, 116, 139, 0.12)',
                            color:
                              ws.role === 'owner' || ws.role === 'admin'
                                ? '#6366F1'
                                : '#64748B',
                          }}
                        >
                          {ws.role}
                        </span>
                      )}

                      {isThisLoading ? (
                        <Icon name="spinner" size={16} className="animate-spin" style={{ color: 'var(--color-primary)' }} />
                      ) : (
                        <Icon name="chevron-right" size={16} style={{ color: 'var(--color-foreground-muted)' }} />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setMatchingWorkspaces(null);
                setSelectedWorkspaceId(null);
                setErrorMsg(null);
              }}
              disabled={loading}
              style={{ marginTop: '8px', width: '100%', fontSize: '13px' }}
            >
              ← Sign in with different credentials
            </button>
          </div>
        ) : (
          /* Standard Login Form */
          <form className="auth-form" onSubmit={handleSubmit}>
            <div className="form-group">
              <label className="form-label" htmlFor="email-input">
                Email Address
              </label>
              <input
                id="email-input"
                type="email"
                className="form-input"
                placeholder="name@company.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={loading}
                required
              />
            </div>

            <div className="form-group">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label className="form-label" htmlFor="password-input">
                  Password
                </label>
                <Link
                  to="/forgot-password"
                  className="auth-link"
                  style={{ fontSize: '12px', fontWeight: 500 }}
                >
                  Forgot password?
                </Link>
              </div>
              <input
                id="password-input"
                type="password"
                className="form-input"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={loading}
                required
              />
            </div>

            <button type="submit" className="auth-btn" disabled={loading}>
              {loading ? 'Signing in...' : 'Sign In'}
            </button>
          </form>
        )}

        <div className="auth-footer" style={{ marginTop: '20px' }}>
          Don't have an account?{' '}
          <Link to="/register" className="auth-link">
            Sign up
          </Link>
        </div>
      </div>
      <AppFooter style={{ background: 'transparent', borderTop: 'none', maxWidth: '440px', marginTop: 'var(--space-2)' }} />
    </div>
  );
}
