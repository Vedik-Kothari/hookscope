const sensitive = /authorization|cookie|password|passwd|secret|token|api[-_ ]?key|signature|credential|session|private[-_ ]?key|owner[-_ ]?id/i;
const hidden = '[masked]';

export function mask(value) {
  if (Array.isArray(value)) return value.map(mask);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) =>
      [key, sensitive.test(key) ? hidden : mask(item)]
    ));
  }
  if (typeof value === 'string' && /bearer\s|basic\s|password=|api_key=|token=|secret=/i.test(value)) return hidden;
  return value;
}

export function protect(row) {
  const { _id, method, createdAt, size, signature, delayMs, responseStatus, duplicateOf } = row;
  const bodyParsed = mask(row.bodyParsed);
  let body = row.body || '';
  if (bodyParsed !== undefined) {
    // Preserve whitespace only when the original JSON has no masked or discarded fields.
    if (JSON.stringify(row.bodyParsed) !== JSON.stringify(bodyParsed) ||
        sensitive.test(body) || body.includes('\\u')) body = JSON.stringify(bodyParsed);
  } else if (sensitive.test(body) || /bearer\s|basic\s|%[a-f0-9]{2}/i.test(body)) {
    body = hidden;
  }
  return { _id, method, createdAt, size, signature, responseStatus, delayMs, duplicateOf,
    path: '/hook/<token>', headers: mask(row.headers), query: mask(row.query), bodyParsed, body };
}

export function curl(row) {
  const clean = protect(row);
  const quote = value => "'" + value.replaceAll("'", "'\\''") + "'";
  const data = clean.body ? ' --data-raw ' + quote(clean.body) : '';
  const type = clean.bodyParsed !== undefined ? " -H 'Content-Type: application/json'" : '';
  return 'curl -X ' + quote(clean.method) + " 'https://example.invalid/hook/REPLACE_ME'" + type + data;
}

export function download(rows) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(rows.map(protect), null, 2)], { type: 'application/json' }));
  link.download = 'hookscope.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export function compare(left, right, path = '', rows = []) {
  // Walk matching containers by key. Arrays use positional indices.
  const containers = left && right && typeof left === 'object' && typeof right === 'object';
  if (containers && Array.isArray(left) === Array.isArray(right)) {
    const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
    if (keys.size) {
      for (const key of keys) {
        const label = Array.isArray(left) ? '[' + key + ']' : (path ? '.' : '') + key;
        compare(Object.hasOwn(left, key) ? left[key] : undefined,
          Object.hasOwn(right, key) ? right[key] : undefined, path + label, rows);
      }
      return rows;
    }
  }
  let change = 'modified';
  if (left === undefined && right === undefined) change = 'unchanged';
  else if (left === undefined) change = 'added';
  else if (right === undefined) change = 'removed';
  else if (Object.is(left, right) || (containers && Array.isArray(left) === Array.isArray(right))) change = 'unchanged';
  rows.push({ path, left, right, change });
  return rows;
}

export function comparable(row) {
  const { method, headers, query, bodyParsed, body, size, createdAt } = protect(row);
  return { method, size, createdAt, headers, query, payload: bodyParsed === undefined ? body : bodyParsed, raw: body };
}
