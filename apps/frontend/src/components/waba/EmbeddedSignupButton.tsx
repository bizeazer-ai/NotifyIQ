import { useEffect, useRef, useState } from 'react';
import { apiClient } from '../../lib/api/apiClient';

export interface EmbeddedSignupResult {
  success?: boolean;
  cloudRegistered?: boolean;
  cloudRegistrationRequired?: boolean;
  cloudRegistrationError?: string;
  phoneNumberId?: string;
}

interface EmbeddedSignupButtonProps {
  onSuccess?: (result?: EmbeddedSignupResult) => void;
}

interface EmbeddedSessionInfo {
  wabaId?: string;
  phoneNumberId?: string;
  businessId?: string;
}

const META_APP_ID = import.meta.env.VITE_META_APP_ID || '1828361721642091';
const META_CONFIG_ID = import.meta.env.VITE_META_CONFIG_ID || '1846345016362751';

const EMBEDDED_SIGNUP_EXTRAS = {
  version: 'v4',
  sessionInfoVersion: '3',
  featureType: 'whatsapp_business_app_onboarding',
};

const ALLOWED_META_ORIGINS = new Set([
  'https://www.facebook.com',
  'https://web.facebook.com',
  'https://business.facebook.com',
]);

export function EmbeddedSignupButton({ onSuccess }: EmbeddedSignupButtonProps) {
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [registrationPin, setRegistrationPin] = useState('');
  const sessionInfoRef = useRef<EmbeddedSessionInfo | null>(null);
  const callbackDispatchedRef = useRef(false);

  const hostedOnboardingUrl = `https://business.facebook.com/messaging/whatsapp/onboard/?app_id=${encodeURIComponent(
    META_APP_ID,
  )}&config_id=${encodeURIComponent(META_CONFIG_ID)}&extras=${encodeURIComponent(
    JSON.stringify(EMBEDDED_SIGNUP_EXTRAS),
  )}`;

  const triggerCallback = async (
    code: string,
    wabaId?: string,
    phoneNumberId?: string,
  ) => {
    if (callbackDispatchedRef.current) return;
    callbackDispatchedRef.current = true;
    setLoading(true);
    setErrorMsg('');

    try {
      const cleanPin = registrationPin.trim();
      const res = await apiClient.post<{ data?: EmbeddedSignupResult }>(
        '/api/waba/embedded-signup/callback',
        {
          code,
          ...(wabaId ? { wabaId } : {}),
          ...(phoneNumberId ? { phoneNumberId } : {}),
          ...(/^\d{6}$/.test(cleanPin) ? { pin: cleanPin } : {}),
        },
      );
      if (onSuccess) onSuccess(res?.data);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Meta signup integration error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const handleMetaMessage = (event: MessageEvent) => {
      if (!ALLOWED_META_ORIGINS.has(event.origin)) return;

      try {
        const payload =
          typeof event.data === 'string' ? JSON.parse(event.data) : event.data;

        if (!payload || payload.type !== 'WA_EMBEDDED_SIGNUP') return;

        if (
          payload.event === 'FINISH' ||
          payload.event === 'FINISH_ONLY_WABA' ||
          payload.event === 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING'
        ) {
          sessionInfoRef.current = {
            wabaId: payload.data?.waba_id,
            phoneNumberId: payload.data?.phone_number_id,
            businessId: payload.data?.business_id,
          };
        } else if (payload.event === 'CANCEL') {
          setLoading(false);
          const step = payload.data?.current_step
            ? ` (stopped at: ${payload.data.current_step})`
            : '';
          setErrorMsg(`Meta Embedded Signup was cancelled${step}.`);
        } else if (payload.event === 'ERROR') {
          setLoading(false);
          setErrorMsg(
            payload.data?.error_message ||
              'Meta Embedded Signup reported an error during onboarding.',
          );
        }
      } catch {
        // Ignore non-JSON cross-origin postMessages from Facebook SDK
      }
    };

    window.addEventListener('message', handleMetaMessage);
    return () => window.removeEventListener('message', handleMetaMessage);
  }, []);

  const ensureFacebookSdkInitialized = (): boolean => {
    const fb = (window as any).FB;
    if (!fb || typeof fb.login !== 'function') {
      return false;
    }

    if ((window as any).__fbInitializedAppId !== META_APP_ID) {
      fb.init({
        appId: META_APP_ID,
        autoLogAppEvents: true,
        cookie: true,
        xfbml: true,
        version: 'v24.0',
      });
      (window as any).__fbInitializedAppId = META_APP_ID;
    }
    return true;
  };

  const handleLaunchPopup = () => {
    setErrorMsg('');
    const trimmedPin = registrationPin.trim();
    if (trimmedPin && !/^\d{6}$/.test(trimmedPin)) {
      setErrorMsg('Two-step verification PIN must be 6 digits (or leave it empty and register later).');
      return;
    }

    sessionInfoRef.current = null;
    callbackDispatchedRef.current = false;

    if (!ensureFacebookSdkInitialized()) {
      setErrorMsg(
        'Facebook SDK is blocked or still loading. Disable any ad/tracker blocker or use the direct Meta Onboarding link below.',
      );
      return;
    }

    if (
      window.location.protocol !== 'https:' &&
      window.location.hostname !== 'localhost' &&
      window.location.hostname !== '127.0.0.1'
    ) {
      setErrorMsg('Meta Embedded Signup requires HTTPS.');
      return;
    }

    setLoading(true);

    try {
      (window as any).FB.login(
        function (response: { authResponse?: { code?: string } | null; status?: string }) {
          const code = response?.authResponse?.code;
          if (code) {
            // Brief settle delay so WA_EMBEDDED_SIGNUP postMessage asset IDs are captured if slightly delayed
            setTimeout(() => {
              const session = sessionInfoRef.current;
              void triggerCallback(code, session?.wabaId, session?.phoneNumberId);
            }, 450);
          } else {
            setLoading(false);
            setErrorMsg(
              'Meta authorization was not completed. Please ensure popups are allowed and your Meta App is configured for this domain.',
            );
          }
        },
        {
          config_id: META_CONFIG_ID,
          response_type: 'code',
          override_default_response_type: true,
          extras: EMBEDDED_SIGNUP_EXTRAS,
        },
      );
    } catch (err: any) {
      setLoading(false);
      setErrorMsg(
        err?.message ||
          'Failed to open Meta Embedded Signup popup (HTTPS is required by Facebook Login).',
      );
    }
  };

  return (
    <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-end', gap: '10px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
        <input
          type="password"
          inputMode="numeric"
          maxLength={6}
          value={registrationPin}
          onChange={(e) => setRegistrationPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
          placeholder="6-digit Cloud PIN (optional)"
          title="Optional 6-digit Two-Step Verification PIN to automatically register your phone number on WhatsApp Cloud API right after Embedded Signup"
          className="form-input-styled"
          style={{
            width: '190px',
            height: '42px',
            fontSize: '13px',
            fontFamily: 'monospace',
          }}
        />
        <button
          type="button"
          onClick={handleLaunchPopup}
          disabled={loading}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            padding: '12px 24px',
            borderRadius: '8px',
            backgroundColor: '#1877F2',
            color: '#fff',
            fontWeight: 'bold',
            fontSize: '14px',
            border: 'none',
            cursor: loading ? 'not-allowed' : 'pointer',
            boxShadow: '0 1px 2px rgba(0, 0, 0, 0.05)',
            opacity: loading ? 0.75 : 1,
          }}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
            <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
          </svg>
          <span>{loading ? 'Connecting with Meta Facebook...' : 'Continue with Meta Embedded Signup'}</span>
        </button>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
        <span style={{ fontSize: '11px', color: 'var(--color-foreground-muted)' }}>
          Enter a 6-digit PIN to auto-register on Cloud API, or register anytime after signup.
        </span>
        <a
          href={hostedOnboardingUrl}
          target="_blank"
          rel="noopener noreferrer"
          style={{
            fontSize: '12px',
            color: 'var(--color-foreground-muted)',
            textDecoration: 'underline',
          }}
        >
          Open Meta Hosted Onboarding Link ↗
        </a>
      </div>

      {errorMsg && (
        <div style={{ color: 'var(--sentiment-urgent)', fontSize: '12px', maxWidth: '460px', textAlign: 'right' }}>
          {errorMsg}
        </div>
      )}
    </div>
  );
}
