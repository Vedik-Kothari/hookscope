import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { sendSample, TEST_WEBHOOK_PRESETS } from '../api/endpoints';
import { mask } from '../inspect';

function template(name) {
  const preset = TEST_WEBHOOK_PRESETS[name];
  return { name, query: preset.query, method: preset.method, body: preset.body() || '',
    json: preset.headers['Content-Type'] === 'application/json',
    headers: JSON.stringify(preset.headers, null, 2) };
}

export default function Playground({ token }) {
  const [sample, setSample] = useState(() => template('Payment successful'));
  const field = key => ({ value: sample[key], onChange: e => setSample({ ...sample, [key]: e.target.value }) });
  const send = useMutation({
    mutationFn: () => {
      // Header editing uses JSON to keep values and names unambiguous.
      const headers = JSON.parse(sample.headers);
      if (!headers || Array.isArray(headers) || typeof headers !== 'object' ||
          Object.values(headers).some(value => typeof value !== 'string')) {
        throw new Error('Use a JSON object with string header values.');
      }
      if (sample.json && !['GET', 'HEAD'].includes(sample.method)) JSON.parse(sample.body);
      return sendSample(token, { ...sample, headers });
    },
  });
  return <div className="tool split">
    <form onSubmit={e => { e.preventDefault(); send.mutate(); }}>
      <h2>Playground</h2>
      <p>Use synthetic data. Send twice for a potential duplicate, then edit the amount and compare.</p>
      <div className="fields">
        <label>Example<select value={sample.name} onChange={e => setSample(template(e.target.value))}>
          {Object.entries(TEST_WEBHOOK_PRESETS).map(([k,v]) => <option key={k} value={k}>{v.label}</option>)}
        </select></label>
        <label>Method<select {...field('method')}>{['GET','POST','PATCH','PUT','DELETE','HEAD'].map(m => <option key={m}>{m}</option>)}</select></label>
      </div>
      <label>Query string<input {...field('query')} /></label>
      <label>Headers · JSON<textarea rows="3" {...field('headers')} /></label>
      {!['GET','HEAD'].includes(sample.method) && <>
        <label><input type="checkbox" checked={sample.json} onChange={e => setSample({ ...sample, json: e.target.checked })} /> Validate JSON · uncheck for raw text</label>
        <label>Body<textarea rows="8" {...field('body')} /></label>
      </>}
      <button className="btn btn-primary" disabled={send.isPending}>{send.isPending ? 'Sending…' : 'Send to this endpoint'}</button>
    </form>
    <section aria-live="polite">
      <h2>Receiver response</h2>
      {send.isIdle && <p>Try HTTP 500 in Response to simulate a failure. The delivery will still appear in the feed.</p>}
      {send.error && <p className="error-text">{send.error instanceof SyntaxError ? 'Check the JSON in headers and body.' : send.error.message}</p>}
      {send.data && <>
        <strong>HTTP {send.data.status} · {send.data.ms} ms</strong>
        <p>Browser-visible headers</p><pre>{JSON.stringify(mask(send.data.headers), null, 2)}</pre>
        <p>Body</p><pre>{send.data.body || '(empty)'}</pre>
      </>}
    </section>
  </div>;
}
