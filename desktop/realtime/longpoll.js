const RealtimeTransport = require("./transport");

class LongPollTransport extends RealtimeTransport {
  constructor(apiClient, getSince, setSince) {
    super();
    this.apiClient = apiClient;
    this.getSince = getSince;
    this.setSince = setSince;
    this.running = false;
    this.isOffline = false;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this._loop();
  }

  stop() {
    this.running = false;
  }

  async _loop() {
    let backoffMs = 1000;
    while (this.running) {
      try {
        const since = this.getSince();
        const res = await this.apiClient.poll(since);
        if (this.isOffline) {
          this.isOffline = false;
          this.emit("online");
        }
        backoffMs = 1000;

        if (res.last_event_id && res.last_event_id > since) {
          this.setSince(res.last_event_id);
        }
        for (const ev of res.events || []) {
          this.emit("event", ev);
        }
      } catch (err) {
        if (!this.isOffline) {
          this.isOffline = true;
          this.emit("offline", err.message || "Connection lost");
        }
        await new Promise((r) => setTimeout(r, backoffMs));
        backoffMs = Math.min(backoffMs * 2, 15000);
      }
    }
  }
}

module.exports = LongPollTransport;
