import { BASE_URL } from '../config.js';
import { fetchWithAuth } from './login.js';

const RETRY_MS = 3000;

export function watchDownloads(onSnapshot) {
  const controller = new AbortController();
  (async () => {
    while (!controller.signal.aborted) {
      try {
        const res = await fetchWithAuth(`${BASE_URL}/models/downloads/stream`, { signal: controller.signal });
        if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const messages = buffer.split('\n\n');
          buffer = messages.pop();
          for (const message of messages) {
            if (!message.startsWith('data: ')) continue;
            try {
              onSnapshot(JSON.parse(message.slice(6)).downloads || {});
            } catch (err) {
              console.error('[downloads] error aplicando estado:', err);
            }
          }
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        console.warn('[downloads] stream interrumpido:', err.message);
      }
      if (!controller.signal.aborted) await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
    }
  })();
  return () => controller.abort();
}
