// Runs in https://www.youtube.com/* MAIN world so it has access to window.ytcfg and cookies.
window.addEventListener('message', async (event) => {
  if (event.source !== window || event.data?.type !== 'WL_INNERTUBE_REQ') return;
  const { id, payload } = event.data;

  const result = await executeInnerTube(payload);
  window.postMessage({ type: 'WL_INNERTUBE_RES', id, result }, '*');
});

async function executeInnerTube(payload) {
  try {
    const ytcfg = window.ytcfg;
    if (!ytcfg || typeof ytcfg.get !== 'function') {
      return { ok: false, error: 'YouTube page context (ytcfg) not ready. Refresh youtube.com and retry.' };
    }

    const apiKey = ytcfg.get('INNERTUBE_API_KEY');
    const context = ytcfg.get('INNERTUBE_CONTEXT');
    const sessionIndex = String(ytcfg.get('SESSION_INDEX') ?? '0');

    if (!apiKey || !context) {
      return { ok: false, error: 'Missing INNERTUBE_API_KEY or INNERTUBE_CONTEXT. Make sure you are signed into YouTube.' };
    }

    const sapisid = getCookie('SAPISID') || getCookie('__Secure-3PAPISID');
    if (!sapisid) {
      return { ok: false, error: 'Not signed into YouTube (SAPISID cookie not found).' };
    }

    const origin = window.location.origin;
    const ts = Math.floor(Date.now() / 1000);
    const enc = new TextEncoder().encode(`${ts} ${sapisid} ${origin}`);
    const digest = await crypto.subtle.digest('SHA-1', enc);
    const hash = Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');

    const res = await fetch(`${origin}/youtubei/v1/${payload.endpoint}?key=${encodeURIComponent(apiKey)}`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `SAPISIDHASH ${ts}_${hash}`,
        'X-Origin': origin,
        'X-Goog-AuthUser': sessionIndex
      },
      body: JSON.stringify({
        context,
        ...payload.body
      })
    });

    const text = await res.text();
    let data = null;
    try {
      data = JSON.parse(text);
    } catch {
      return { ok: false, status: res.status, error: `[${payload.endpoint}] Non-JSON response (${res.status}): ${text.slice(0, 200)}` };
    }

    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: `[${payload.endpoint}] ${data?.error?.message || `HTTP ${res.status}`}`
      };
    }

    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: err?.message || String(err) };
  }
}

function getCookie(name) {
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}
