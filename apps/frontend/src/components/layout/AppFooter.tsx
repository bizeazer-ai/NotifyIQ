import React from 'react';
import { useWhiteLabel } from '../../app/WhiteLabelProvider';

interface AppFooterProps {
  className?: string;
  style?: React.CSSProperties;
}

export function AppFooter({ className = '', style }: AppFooterProps) {
  const { branding, isWhiteLabeled } = useWhiteLabel();

  if (isWhiteLabeled) {
    return (
      <footer className={`app-footer ${className}`} style={style}>
        <div>
          &copy; {new Date().getFullYear()} <strong>{branding.brandName || 'WhatsApp Platform'}.</strong>{' '}
          {branding.copyrightText || 'All rights reserved.'}{' '}
          {branding.supportUrl && (
            <a
              href={branding.supportUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="footer-link"
              style={{ marginLeft: '6px' }}
            >
              Support & Helpdesk
            </a>
          )}
        </div>
      </footer>
    );
  }

  return (
    <footer className={`app-footer ${className}`} style={style}>
      <div>
        &copy; 2026 <strong> NotifyIQ. </strong> All rights reserved. NotifyIQ is a product of{' '}
        <a
          href="https://www.aadiitservices.com"
          target="_blank"
          rel="noopener noreferrer"
          className="footer-link"
        >
          Aadi IT Services LLP
        </a>
      </div>
    </footer>
  );
}

export default AppFooter;
