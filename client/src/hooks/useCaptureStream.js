import { useEffect, useRef, useState } from 'react';
import { getStreamUrl } from '../api/endpoints';

export function useCaptureStream({ endpointId, enabled = true, onCapture, onReconnect }) {
  const [status, setStatus] = useState('reconnecting');
  const onCaptureRef = useRef(onCapture);
  const onReconnectRef = useRef(onReconnect);

  onCaptureRef.current = onCapture;
  onReconnectRef.current = onReconnect;

  useEffect(() => {
    if (!endpointId || !enabled) {
      return undefined;
    }

    let es = null;
    let retryTimer = null;
    let closedByEffect = false;

    const connect = () => {
      if (closedByEffect) return;
      setStatus('reconnecting');
      es = new EventSource(getStreamUrl(endpointId));

      es.onopen = () => {
        if (closedByEffect) return;
        setStatus('live');
        // Close the gap between the initial GET and subscribing, including reconnects.
        onReconnectRef.current?.();
      };

      es.addEventListener('capture', (event) => {
        try {
          if (closedByEffect) return;
          const parsed = JSON.parse(event.data);
          onCaptureRef.current?.(parsed);
        } catch {
          // Ignore malformed event payloads
        }
      });

      es.onerror = () => {
        if (closedByEffect) return;
        setStatus('reconnecting');

        // Re-open explicitly if the browser permanently closed the stream (e.g. 5xx/network loss)
        if (es && es.readyState === EventSource.CLOSED) {
          es.close();
          retryTimer = setTimeout(connect, 2500);
        }
      };
    };

    connect();

    return () => {
      closedByEffect = true;
      if (retryTimer) {
        clearTimeout(retryTimer);
      }
      if (es) {
        es.close();
      }
    };
  }, [endpointId, enabled]);

  return status;
}
