import { apiFetch } from '@/lib/archive-fetch';

// Only in-memory previews live here. Server authorization and retention stay in the ride API.
const cache = new Map();
const abortReason = signal => signal.reason || new DOMException('Téléchargement annulé', 'AbortError');

function retryDelay(ms, signal) {
  return new Promise((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(abortReason(signal));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort);
      resolve();
    }, ms);
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
  });
}

async function download(rideId, id, signal) {
  let last;
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      const res = await apiFetch(`/api/rides/${encodeURIComponent(rideId)}/media?messageId=${encodeURIComponent(id)}`, { signal });
      const data = await res.json();
      if (!res.ok || !data.url) throw new Error(data.error || 'indisponible');
      if (signal.aborted) throw abortReason(signal);
      const file = await fetch(data.url, { signal, cache: "no-store" });
      if (!file.ok) throw new Error('indisponible');
      const blob = await file.blob();
      if (!blob.size) throw new Error('vide');
      if (signal.aborted) throw abortReason(signal);
      return URL.createObjectURL(blob);
    } catch (error) {
      if (signal.aborted) throw abortReason(signal);
      last = error;
      await retryDelay(Math.min(4000, 600 * 2 ** attempt), signal);
    }
  }
  throw last;
}

export function loadChatMedia(rideId, message) {
  const key = `${rideId}:${message.id}`;
  if (!cache.has(key)) {
    const entry = { controller: new AbortController(), url: null };
    entry.promise = download(rideId, message.id, entry.controller.signal).then(url => {
      if (entry.controller.signal.aborted) {
        URL.revokeObjectURL(url);
        throw abortReason(entry.controller.signal);
      }
      entry.url = url;
      return url;
    }).catch(error => {
      if (cache.get(key) === entry) cache.delete(key);
      throw error;
    });
    cache.set(key, entry);
  }
  return cache.get(key).promise;
}

export function clearChatMedia() {
  for (const { controller, url } of cache.values()) {
    controller.abort();
    if (url) URL.revokeObjectURL(url);
  }
  cache.clear();
}

/** Wait for the file before notifying. A sign-out also cancels the queued notification. */
export async function whenChatMessageReady(rideId, message) {
  if (!['audio', 'image'].includes(message?.type) || !rideId || !message.id) return;
  try { await loadChatMedia(rideId, message); } catch (error) {
    if (error?.name === 'AbortError') return false;
  }
}
