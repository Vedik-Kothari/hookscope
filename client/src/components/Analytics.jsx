import { useQuery } from '@tanstack/react-query';
import { apiRequest } from '../api/client';

export default function Analytics({ id }) {
  const query = useQuery({
    queryKey: ['analytics', id],
    queryFn: () => apiRequest('/api/endpoints/' + id + '/analytics'),
  });
  if (query.error) return <button className="btn btn-secondary" onClick={() => query.refetch()}>Analytics unavailable · Retry</button>;
  const data = query.data;
  if (!data) return <p className="skeleton">Loading metrics…</p>;
  const groups = { hours: 'Volume · active hours (UTC)', methods: 'Methods', signatures: 'Signatures',
    statuses: 'Configured statuses', replays: 'Replay outcomes · last 10 per request' };
  return <section className="tool">
    <h2>{data.total} retained · {data.average} B average · {data.duplicates} potential duplicates</h2>
    <p>All retained deliveries across filters · latest 200 · expires after about 24 hours</p>
    <div className="metrics">{Object.entries(groups).map(([key, title]) => {
      const entries = Object.entries(data[key]).sort();
      const max = Math.max(1, ...Object.values(data[key]));
      return <section key={key}>
        <h3>{title}</h3>
        {!entries.length && <p>No data yet</p>}
        {entries.map(([label, count]) => <div className="metric" key={label}>
          <span>{key === 'hours' ? label.replace('T', ' ') : label}</span><meter aria-label={label} max={max} value={count} />{count}
        </div>)}
      </section>;
    })}</div>
  </section>;
}
