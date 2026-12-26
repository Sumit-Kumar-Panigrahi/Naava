const YOUTUBE_IFRAME_API_URL = 'https://www.youtube.com/iframe_api';
const YOUTUBE_API_TIMEOUT_MS = 15000;

let apiPromise = null;

export function loadYouTubeIframeApi() {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('YouTube IFrame API requires a browser environment.'));
  }
  if (window.YT && typeof window.YT.Player === 'function') {
    return Promise.resolve(window.YT);
  }
  if (apiPromise) return apiPromise;

  apiPromise = new Promise((resolve, reject) => {
    let timeoutId = null;
    let scriptElement = null;

    const cleanup = () => {
      if (timeoutId) clearTimeout(timeoutId);
      timeoutId = null;
      if (scriptElement) {
        scriptElement.remove();
        scriptElement = null;
      }
    };

    const fail = () => {
      cleanup();
      apiPromise = null;
      reject(new Error('Unable to load the YouTube IFrame API.'));
    };

    const previousReadyHandler = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (typeof previousReadyHandler === 'function') {
        try {
          previousReadyHandler();
        } catch {
          // A previous callback must not block player initialization.
        }
      }
      if (window.YT && typeof window.YT.Player === 'function') {
        cleanup();
        resolve(window.YT);
      } else {
        fail();
      }
    };

    const existingScript = document.querySelector(`script[src="${YOUTUBE_IFRAME_API_URL}"]`);
    if (!existingScript) {
      scriptElement = document.createElement('script');
      scriptElement.src = YOUTUBE_IFRAME_API_URL;
      scriptElement.async = true;
      scriptElement.onerror = fail;
      document.head.appendChild(scriptElement);
    }

    timeoutId = setTimeout(fail, YOUTUBE_API_TIMEOUT_MS);
  });

  return apiPromise;
}
