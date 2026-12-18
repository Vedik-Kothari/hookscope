const HEARTBEAT_INTERVAL_MS = 25000;

class SseHub {
  constructor() {
    this.clients = new Map();
  }

  subscribe(endpointId, req, res) {
    const key = String(endpointId);
    if (res.destroyed) return;
    if (!this.clients.has(key)) {
      this.clients.set(key, new Set());
    }

    const subscribers = this.clients.get(key);
    subscribers.add(res);

    const heartbeat = setInterval(() => {
      try {
        res.write(': heartbeat\n\n');
      } catch {
        cleanup();
      }
    }, HEARTBEAT_INTERVAL_MS);
    if (typeof heartbeat.unref === 'function') {
      heartbeat.unref();
    }

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) {
        return;
      }
      cleaned = true;
      clearInterval(heartbeat);
      const set = this.clients.get(key);
      if (set) {
        set.delete(res);
        if (set.size === 0) {
          this.clients.delete(key);
        }
      }
    };

    res.on('error', cleanup);
    req.on('close', cleanup);
    res.on('close', cleanup);

    return cleanup;
  }

  publish(endpointId, capture) {
    const key = String(endpointId);
    const subscribers = this.clients.get(key);
    if (!subscribers || subscribers.size === 0) {
      return;
    }

    const frame = `id: ${capture._id}\nevent: capture\ndata: ${JSON.stringify(capture)}\n\n`;
    for (const res of Array.from(subscribers)) {
      try {
        if (res.writableLength > 2 * 1024 * 1024) {
          res.destroy();
          continue;
        }
        res.write(frame);
      } catch {
        res.destroy();
      }
    }

    if (subscribers.size === 0) {
      this.clients.delete(key);
    }
  }

  getClientCount(endpointId) {
    const set = this.clients.get(String(endpointId));
    return set ? set.size : 0;
  }

  closeEndpoint(endpointId) {
    const subscribers = this.clients.get(String(endpointId));
    if (!subscribers) return;
    for (const res of subscribers) res.end();
    this.clients.delete(String(endpointId));
  }

  closeAll() {
    for (const subscribers of this.clients.values()) {
      for (const res of subscribers) {
        try {
          res.end();
        } catch {
          // Ignore already-closed sockets during shutdown
        }
      }
    }
    this.clients.clear();
  }
}

module.exports = new SseHub();
module.exports.HEARTBEAT_INTERVAL_MS = HEARTBEAT_INTERVAL_MS;
