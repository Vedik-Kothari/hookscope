import { API_BASE, apiRequest } from './client';
import { getOwnerId } from './ownerId';

export async function listEndpoints() {
  const data = await apiRequest('/api/endpoints');
  return data.endpoints;
}

export async function createEndpoint(name) {
  const data = await apiRequest('/api/endpoints', {
    method: 'POST',
    body: JSON.stringify({ name }),
  });
  return data.endpoint;
}

export async function deleteEndpoint(id) {
  return apiRequest(`/api/endpoints/${id}`, {
    method: 'DELETE',
  });
}

export async function listCaptures({ id, limit = 50, before, method, q }) {
  const params = new URLSearchParams();
  params.set('limit', String(limit));
  if (before) params.set('before', before);
  if (method) params.set('method', method);
  if (q) params.set('q', q);

  return apiRequest(`/api/endpoints/${id}/requests?${params.toString()}`);
}

export async function clearCaptures(id) {
  return apiRequest(`/api/endpoints/${id}/requests`, {
    method: 'DELETE',
  });
}

export async function replayRequest(id, targetUrl) {
  const data = await apiRequest(`/api/requests/${id}/replay`, {
    method: 'POST',
    body: JSON.stringify({ targetUrl }),
  });
  return data.replay;
}

export function getHookUrl(token) {
  return `${API_BASE}/hook/${token}`;
}

export function getStreamUrl(id) {
  const ownerId = encodeURIComponent(getOwnerId());
  return `${API_BASE}/api/endpoints/${id}/stream?ownerId=${ownerId}`;
}
