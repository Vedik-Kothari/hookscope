import { getOwnerId } from './ownerId';

export const API_BASE = (import.meta.env.VITE_API_URL || 'http://localhost:4000').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export async function apiRequest(path, options = {}) {
  const headers = new Headers(options.headers || {});
  headers.set('x-owner-id', getOwnerId());

  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  const payload = await response.json().catch(() => null);

  if (!response.ok) {
    const errInfo = payload?.error || {};
    throw new ApiError(
      response.status,
      errInfo.code || 'REQUEST_FAILED',
      errInfo.message || `Request failed (${response.status})`
    );
  }

  return payload;
}
