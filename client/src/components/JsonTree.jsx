import { useState } from 'react';

function JsonNode({ label, value, depth = 0, isLast = true }) {
  const isArray = Array.isArray(value);
  const isObject = value !== null && typeof value === 'object';
  const [expanded, setExpanded] = useState(depth < 2);

  if (!isObject) {
    let rendered;
    let valueClass = 'json-primitive';
    if (typeof value === 'string') {
      rendered = `"${value}"`;
      valueClass = 'json-string';
    } else if (typeof value === 'number') {
      rendered = String(value);
      valueClass = 'json-number';
    } else if (typeof value === 'boolean') {
      rendered = String(value);
      valueClass = 'json-boolean';
    } else {
      rendered = 'null';
      valueClass = 'json-null';
    }

    return (
      <div className="json-line" style={{ paddingLeft: `${depth * 16}px` }}>
        {label !== undefined && (
          <>
            <span className="json-key">{typeof label === 'string' ? `"${label}"` : label}</span>
            <span className="json-punct">: </span>
          </>
        )}
        <span className={valueClass}>{rendered}</span>
        {!isLast && <span className="json-punct">,</span>}
      </div>
    );
  }

  const entries = isArray ? value.map((item, idx) => [idx, item]) : Object.entries(value);
  const openBracket = isArray ? '[' : '{';
  const closeBracket = isArray ? ']' : '}';

  if (entries.length === 0) {
    return (
      <div className="json-line" style={{ paddingLeft: `${depth * 16}px` }}>
        {label !== undefined && (
          <>
            <span className="json-key">{typeof label === 'string' ? `"${label}"` : label}</span>
            <span className="json-punct">: </span>
          </>
        )}
        <span className="json-punct">
          {openBracket}
          {closeBracket}
          {!isLast ? ',' : ''}
        </span>
      </div>
    );
  }

  return (
    <div>
      <div className="json-line" style={{ paddingLeft: `${depth * 16}px` }}>
        <button
          type="button"
          className="json-toggle"
          onClick={() => setExpanded((prev) => !prev)}
          aria-label={expanded ? 'Collapse node' : 'Expand node'}
        >
          {expanded ? '▾' : '▸'}
        </button>
        {label !== undefined && (
          <>
            <span className="json-key">{typeof label === 'string' ? `"${label}"` : label}</span>
            <span className="json-punct">: </span>
          </>
        )}
        <span className="json-punct">{openBracket}</span>
        {!expanded && (
          <span className="json-collapsed" onClick={() => setExpanded(true)}>
            {' '}
            {isArray ? `${entries.length} items` : `${entries.length} keys`}{' '}
            <span className="json-punct">
              {closeBracket}
              {!isLast ? ',' : ''}
            </span>
          </span>
        )}
      </div>
      {expanded && (
        <>
          {entries.map(([k, v], index) => (
            <JsonNode
              key={String(k)}
              label={isArray ? undefined : k}
              value={v}
              depth={depth + 1}
              isLast={index === entries.length - 1}
            />
          ))}
          <div className="json-line" style={{ paddingLeft: `${depth * 16}px` }}>
            <span className="json-punct">
              {closeBracket}
              {!isLast ? ',' : ''}
            </span>
          </div>
        </>
      )}
    </div>
  );
}

export default function JsonTree({ data }) {
  return (
    <div className="json-tree" role="region" aria-label="JSON body viewer">
      <JsonNode value={data} depth={0} isLast />
    </div>
  );
}
