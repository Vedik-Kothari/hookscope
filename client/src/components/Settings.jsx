import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '../api/client';

const presets = ['200 Success', '202 Accepted', '400 Bad request', '401 Unauthorized', '429 Rate limited', '500 Server error', '503 Unavailable', '200 Slow response'];
function preset(label) {
  const status = parseInt(label, 10);
  return { status, type: 'json', delayMs: label.includes('Slow') ? 2000 : 0,
    body: JSON.stringify({ ok: status < 400 }), headers: status === 429 ? { 'Retry-After': '30' } : {} };
}

export default function Settings({ endpoint }) {
  const cache = useQueryClient();
  const [config, setConfig] = useState(endpoint.response || preset(presets[0]));
  const [notice, setNotice] = useState('');
  const [header, setHeader] = useState(endpoint.signatureHeader || 'x-webhook-signature');
  const save = useMutation({
    gcTime: 0,
    mutationFn: changes => apiRequest('/api/endpoints/' + endpoint._id, {
      method: 'PATCH', body: JSON.stringify(changes),
    }),
    onMutate: () => setNotice(''),
    onSettled: (_, error) => {
      if (error) {
        setNotice(error.message);
        return;
      }
      setNotice('Saved');
      cache.invalidateQueries({ queryKey: ['captures', endpoint._id] });
      cache.invalidateQueries({ queryKey: ['endpoints'] });
    },
  });
  function update(field, value) {
    setNotice('');
    save.reset();
    setConfig({ ...config, [field]: value });
  }
  function updateHeader(name, value) {
    const headers = { ...config.headers };
    if (value) headers[name] = value;
    else delete headers[name];
    update('headers', headers);
  }
  return <section className="tool">
    <div className="split">
      <form onSubmit={e => { e.preventDefault(); save.mutate({ response: config }); }}>
        <h2>Simulate a receiver</h2>
        <label>Load preset<select value="" onChange={e => { setNotice(''); save.reset(); setConfig(preset(e.target.value)); }}>
          <option disabled value="">Choose a response…</option>
          {presets.map(label => <option key={label}>{label}</option>)}
        </select></label>
        <div className="fields">
          <label>HTTP status<input required type="number" min="200" max="599" value={config.status} onChange={e => update('status', Number(e.target.value))} /></label>
          <label>Delay (0–3000 ms)<input required type="number" min="0" max="3000" value={config.delayMs} onChange={e => update('delayMs', Number(e.target.value))} /></label>
        </div>
        <label>Content type<select value={config.type} onChange={e => update('type', e.target.value)}>
          <option value="json">JSON</option><option value="text">Plain text</option>
        </select></label>
        <label>Public response body<textarea maxLength="4096" rows="4" value={config.body} onChange={e => update('body', e.target.value)} /></label>
        <div className="fields">{['Retry-After','X-Demo-Event'].map(name =>
          <label key={name}>{name}<input value={config.headers?.[name] || ''} onChange={e => updateHeader(name, e.target.value)} /></label>)}</div>
        <div className="fields">
          <button className="btn btn-primary" disabled={save.isPending}>Save response</button>
          <button className="btn btn-secondary" type="button" disabled={save.isPending} onClick={() => {
            const response = preset(presets[0]);
            setConfig(response);
            save.mutate({ response });
          }}>Reset to 200</button>
        </div>
      </form>
      <form onSubmit={e => {
        e.preventDefault();
        const secret = e.target.elements.secret.value;
        e.target.reset();
        save.mutate({ signing: { header, secret } }, { onSettled: () => save.reset() });
      }}>
        <h2>Verify signatures</h2>
        <p>{endpoint.signatureHeader || 'Not configured'} · HMAC-SHA256 of original bytes, sent as sha256= followed by 64 hex digits. Invalid deliveries remain visible.</p>
        <label>Header<select value={header} onChange={e => setHeader(e.target.value)}>
          <option>x-webhook-signature</option><option>x-signature-256</option>
        </select></label>
        <label>New signing secret<input required name="secret" type="password" autoComplete="new-password" minLength="8" maxLength="256" /></label>
        <div className="fields"><button className="btn btn-secondary" disabled={save.isPending}>Save secret</button>
          {endpoint.signatureHeader && <button className="btn btn-danger" type="button" disabled={save.isPending} onClick={() => save.mutate({ signing: null })}>Disable verification</button>}</div>
      </form>
    </div>
    <div role="status">{save.error ? <p className="error-text">{save.error.message}</p> : notice}</div>
  </section>;
}
