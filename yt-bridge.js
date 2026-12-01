// Runs in ISOLATED world on https://www.youtube.com/* and bridges messages to yt-main.js.
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== 'EXEC_INNERTUBE') return false;

  const id = `${Date.now()}_${Math.random().toString(36).slice(2)}`;

  const listener = (event) => {
    if (event.source !== window || event.data?.type !== 'WL_INNERTUBE_RES' || event.data.id !== id) {
      return;
    }
    window.removeEventListener('message', listener);
    sendResponse(event.data.result);
  };

  window.addEventListener('message', listener);
  window.postMessage({ type: 'WL_INNERTUBE_REQ', id, payload: message.payload }, '*');

  return true;
});
