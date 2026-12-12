const METHOD_COLORS = {
  GET: 'badge-get',
  POST: 'badge-post',
  PUT: 'badge-put',
  PATCH: 'badge-patch',
  DELETE: 'badge-delete',
};

export default function MethodBadge({ method }) {
  const upper = (method || 'GET').toUpperCase();
  const variant = METHOD_COLORS[upper] || 'badge-other';
  return <span className={`method-badge ${variant}`}>{upper}</span>;
}
