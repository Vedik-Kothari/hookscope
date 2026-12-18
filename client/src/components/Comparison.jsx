import { useMemo, useState } from 'react';
import { comparable, compare } from '../inspect';

export default function Comparison({ selected }) {
  const [hide, setHide] = useState(true);
  const rows = useMemo(() => compare(...selected.map(comparable)), [selected]);
  const counts = ['added', 'removed', 'modified', 'unchanged'].map(kind =>
    rows.filter(row => row.change === kind).length + ' ' + kind);
  const visible = rows.filter(row => !hide || row.change !== 'unchanged');
  return <section className="tool">
    <h2>Compare deliveries</h2>
    <p>{counts.join(' · ')}</p>
    <label><input type="checkbox" checked={hide} onChange={e => setHide(e.target.checked)} /> Hide unchanged</label>
    <p className="muted-text">Selection order · Arrays by index · Masked values may hide changes. Counts include raw text.</p>
    <div className="table-wrap">
      <table className="kv-table diff">
        <thead><tr><th>Field</th>{selected.map(r => <th key={r._id}>{r._id.slice(-8)}</th>)}</tr></thead>
        <tbody>{visible.slice(0, 500).map((row, i) => <tr key={i} className={row.change}>
          <td>{row.path}<br /><small>{row.change}</small></td>
          <td>{JSON.stringify(row.left) ?? '—'}</td><td>{JSON.stringify(row.right) ?? '—'}</td>
        </tr>)}</tbody>
      </table>
    </div>
    {!visible.length && <p>No visible differences.</p>}
    {visible.length > 500 && <p>Showing the first 500 rows.</p>}
  </section>;
}
