const STORAGE_KEY = 'hookscope_owner_id';
let memoryOwnerId = null;

function generateUuid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function getOwnerId() {
  if (memoryOwnerId) {
    return memoryOwnerId;
  }

  try {
    const existing = window.localStorage.getItem(STORAGE_KEY);
    if (existing && existing.trim()) {
      memoryOwnerId = existing.trim();
      return memoryOwnerId;
    }
    const created = generateUuid();
    window.localStorage.setItem(STORAGE_KEY, created);
    memoryOwnerId = created;
    return created;
  } catch {
    memoryOwnerId = generateUuid();
    return memoryOwnerId;
  }
}
