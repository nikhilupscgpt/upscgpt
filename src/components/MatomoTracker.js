'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';

const MATOMO_URL = 'https://analytics.upscgpt.in/';
const MATOMO_SITE_ID = '1';
const PROD_HOSTS = new Set(['upscgpt.in', 'www.upscgpt.in']);
const CONSENT_KEY = 'upsc_analytics_consent_v1';

export default function MatomoTracker() {
  const pathname = usePathname();
  const initializedRef = useRef(false);
  const [consented, setConsented] = useState(false);

  useEffect(() => {
    const syncConsent = () => {
      try {
        setConsented(window.localStorage.getItem(CONSENT_KEY) === 'granted');
      } catch {
        setConsented(false);
      }
    };
    syncConsent();
    window.addEventListener('upscgpt:consent-updated', syncConsent);
    return () => window.removeEventListener('upscgpt:consent-updated', syncConsent);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !consented) return;
    if (!PROD_HOSTS.has(window.location.hostname)) return;
    if (!pathname || pathname.startsWith('/admin')) return;

    const paq = (window._paq = window._paq || []);

    if (!initializedRef.current) {
      initializedRef.current = true;
      paq.push(['setTrackerUrl', `${MATOMO_URL}matomo.php`]);
      paq.push(['setSiteId', MATOMO_SITE_ID]);
      paq.push(['enableLinkTracking']);

      if (!document.getElementById('matomo-tracker-script')) {
        const script = document.createElement('script');
        script.id = 'matomo-tracker-script';
        script.async = true;
        script.src = `${MATOMO_URL}matomo.js`;
        const firstScript = document.getElementsByTagName('script')[0];
        if (firstScript?.parentNode) {
          firstScript.parentNode.insertBefore(script, firstScript);
        } else {
          document.head.appendChild(script);
        }
      }
    }

    paq.push(['setCustomUrl', window.location.href]);
    paq.push(['setDocumentTitle', document.title]);
    paq.push(['trackPageView']);
  }, [pathname, consented]);

  return null;
}
