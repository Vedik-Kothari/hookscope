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

export async function fetchHealth() {
  const response = await fetch(`${API_BASE}/health`);
  if (!response.ok) {
    throw new Error('Backend offline');
  }
  return response.json();
}

export const TEST_WEBHOOK_PRESETS = {
  invoice: {
    label: 'POST · invoice.paid (JSON)',
    method: 'POST',
    query: '?source=playground&env=prod',
    headers: { 'Content-Type': 'application/json' },
    body: () =>
      JSON.stringify({
        event: 'invoice.paid',
        source: 'hookscope-playground',
        sentAt: new Date().toISOString(),
        data: {
          invoiceId: `inv_${Math.random().toString(36).slice(2, 8)}`,
          amount: 4900,
          currency: 'usd',
          paid: true,
        },
      }),
  },
  userPut: {
    label: 'PUT · user.updated (JSON)',
    method: 'PUT',
    query: '?version=2',
    headers: { 'Content-Type': 'application/json' },
    body: () =>
      JSON.stringify({
        event: 'user.updated',
        userId: `usr_${Math.random().toString(36).slice(2, 8)}`,
        changes: { plan: 'pro', seats: 5 },
      }),
  },
  form: {
    label: 'POST · form-urlencoded',
    method: 'POST',
    query: '',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: () => `event=lead.captured&email=dev%40hookscope.io&plan=team`,
  },
  pingGet: {
    label: 'GET · status.ping',
    method: 'GET',
    query: '?check=alive&region=ap-south-1',
    headers: {},
    body: () => undefined,
  },
};

const examples = {
  'GitHub push': { event: 'push', ref: 'refs/heads/main', repository: { name: 'demo-shop' } },
  'Payment successful': { event: 'payment.succeeded', id: 'pay_demo_42', amount: 4900, currency: 'USD' },
  'Payment failed': { event: 'payment.failed', id: 'pay_demo_42', error: 'declined' },
  'Order created': { event: 'order.created', order: { id: 17, status: 'new' } },
  'Order updated': { event: 'order.updated', order: { id: 17, status: 'shipped' } },
  'Custom event': { event: 'demo' },
};
for (const [label, event] of Object.entries(examples)) {
  TEST_WEBHOOK_PRESETS[label] = { label, method: 'POST', headers: { 'Content-Type': 'application/json' },
    query: '?source=demo', body: () => JSON.stringify(event, null, 2) };
}

export async function sendSample(token, sample) {
  if (!/^[\w-]{12}$/.test(token)) throw new Error('Invalid capture URL');
  const url = new URL(getHookUrl(token), location.origin);
  url.search = sample.query;
  const start = performance.now();
  const response = await fetch(url, {
    method: sample.method, headers: sample.headers, redirect: 'manual', credentials: 'omit',
    body: ['GET', 'HEAD'].includes(sample.method) ? undefined : sample.body,
    signal: AbortSignal.timeout(10000),
  });
  const body = await response.text();
  return { status: response.status, ms: Math.round(performance.now() - start),
    headers: Object.fromEntries(response.headers), body };
}

export async function sendTestWebhook(token, presetKey = 'invoice') {
  const preset = TEST_WEBHOOK_PRESETS[presetKey] || TEST_WEBHOOK_PRESETS.invoice;
  return sendSample(token, { ...preset, body: preset.body() });
}

export function getHookUrl(token) {
  return `${API_BASE}/hook/${token}`;
}

export function getStreamUrl(id) {
  const ownerId = encodeURIComponent(getOwnerId());
  return `${API_BASE}/api/endpoints/${id}/stream?ownerId=${ownerId}`;
}
