const RealtimeTransport = require("./transport");

class WebSocketTransport extends RealtimeTransport {
  constructor(relayUrl, shopId, apiClient, getSince, setSince) {
    super();
    this.relayUrl = relayUrl.replace(/\/+$/, "");
    this.shopId = shopId;
    this.apiClient = apiClient;
    this.getSince = getSince;
    this.setSince = setSince;
    this.ws = null;
    this.running = false;
    this.backoffMs = 1000;
    this.heartbeatTimer = null;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this._connect();
  }

  stop() {
    this.running = false;
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }

  async _catchUpMissed() {
    try {
      const since = this.getSince();
      const res = await this.apiClient.poll(since);
      if (res.last_event_id && res.last_event_id > since) {
        this.setSince(res.last_event_id);
      }
      for (const ev of res.events || []) {
        this.emit("event", ev);
      }
    } catch {
      // ignore
    }
  }

  _connect() {
    if (!this.running) return;
    const wsUrl = `${this.relayUrl}/ws/${encodeURIComponent(this.shopId)}`;
    const ws = new WebSocket(wsUrl);
    this.ws = ws;

    ws.onopen = async () => {
      this.backoffMs = 1000;
      this.emit("online");
      await this._catchUpMissed();
      this.heartbeatTimer = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send("ping");
        }
      }, 25000);
    };

    ws.onmessage = (evt) => {
      if (evt.data === "pong") return;
      try {
        const ev = JSON.parse(evt.data);
        if (ev.event_id && ev.event_id > this.getSince()) {
          this.setSince(ev.event_id);
        }
        this.emit("event", ev);
      } catch {
        // ignore malformed frames
      }
    };

    ws.onclose = () => {
      if (this.heartbeatTimer) {
        clearInterval(this.heartbeatTimer);
        this.heartbeatTimer = null;
      }
      if (!this.running) return;
      this.emit("offline", "WebSocket disconnected");
      setTimeout(() => this._connect(), this.backoffMs);
      this.backoffMs = Math.min(this.backoffMs * 2, 15000);
    };

    ws.onerror = () => {
      // onclose will handle reconnect
    };
  }
}

module.exports = WebSocketTransport;
