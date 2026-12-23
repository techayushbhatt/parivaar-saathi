const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api';

export class ApiError extends Error {
  constructor(message, status, code = 'API_ERROR', details = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let onUnauthorizedHandler = null;

export function setOnUnauthorized(handler) {
  onUnauthorizedHandler = handler;
}

export async function apiRequest(path, options = {}) {
  const {
    method = 'GET',
    body,
    headers = {},
    skipAuthRedirect = false,
    timeoutMs = 30000,
    retries = method === 'GET' ? 1 : 0,
  } = options;
  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;

  const fetchHeaders = { ...headers };
  if (!isFormData && body !== undefined && !fetchHeaders['Content-Type']) {
    fetchHeaders['Content-Type'] = 'application/json';
  }

  let attempt = 0;
  let lastErr = null;

  while (attempt <= retries) {
    attempt += 1;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = controller
      ? setTimeout(() => {
          controller.abort();
        }, timeoutMs)
      : null;

    let response;
    try {
      response = await fetch(`${API_BASE}${path}`, {
        method,
        credentials: 'include',
        headers: fetchHeaders,
        body: isFormData ? body : body !== undefined ? JSON.stringify(body) : undefined,
        signal: controller?.signal,
      });
    } catch (err) {
      if (timeoutId) clearTimeout(timeoutId);
      const isTimeout = err?.name === 'AbortError';
      lastErr = new ApiError(
        isTimeout
          ? 'The server took too long to respond (request timed out). Your unsaved changes were kept — please retry.'
          : 'Unable to reach the server. Please verify your internet connection and that the backend is running.',
        0,
        isTimeout ? 'TIMEOUT_ERROR' : 'NETWORK_ERROR'
      );
      if (attempt <= retries && method === 'GET') {
        await new Promise((r) => setTimeout(r, 400));
        continue;
      }
      throw lastErr;
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }

    let payload = null;
    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      payload = await response.json().catch(() => null);
    }

    if (!response.ok) {
      if (response.status >= 500 && attempt <= retries && method === 'GET') {
        await new Promise((r) => setTimeout(r, 400));
        continue;
      }
      if (response.status === 401 && !skipAuthRedirect && onUnauthorizedHandler) {
        onUnauthorizedHandler();
      }
      const message =
        payload?.error?.message ||
        payload?.message ||
        `Request failed with status ${response.status}`;
      throw new ApiError(
        message,
        response.status,
        payload?.error?.code || 'API_ERROR',
        payload?.error?.details || null
      );
    }

    return payload;
  }

  throw lastErr;
}

export const api = {
  get: (path, opts) => apiRequest(path, { ...opts, method: 'GET' }),
  post: (path, body, opts) => apiRequest(path, { ...opts, method: 'POST', body }),
  patch: (path, body, opts) => apiRequest(path, { ...opts, method: 'PATCH', body }),
  delete: (path, opts) => apiRequest(path, { ...opts, method: 'DELETE' }),
};

export default api;
