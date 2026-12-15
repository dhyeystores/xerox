class ApiClient {
  constructor(getBaseUrl, getDeviceKey) {
    this.getBaseUrl = getBaseUrl;
    this.getDeviceKey = getDeviceKey;
  }

  async request(method, path, body = null) {
    const base = this.getBaseUrl().replace(/\/+$/, "");
    const headers = { "Content-Type": "application/json" };
    const key = this.getDeviceKey();
    if (key) headers["X-Device-Key"] = key;

    const res = await fetch(`${base}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.detail || data.error || `HTTP ${res.status}`);
    }
    return data;
  }

  pair(shopId, pairingCode) {
    return this.request("POST", "/api/desktop/pair", {
      shop_id: shopId,
      pairing_code: pairingCode,
    });
  }

  poll(since) {
    return this.request("GET", `/api/desktop/poll?since=${encodeURIComponent(since)}`);
  }

  listJobs(status = "active") {
    return this.request("GET", `/api/desktop/jobs?status=${encodeURIComponent(status)}`);
  }

  patchJob(jobId, patch) {
    return this.request("PATCH", `/api/jobs/${encodeURIComponent(jobId)}`, patch);
  }

  markCollected(jobId) {
    return this.request("POST", `/api/jobs/${encodeURIComponent(jobId)}/collected`);
  }

  updateShop(patch) {
    return this.request("PATCH", "/api/desktop/shop", patch);
  }

  getShop(shopId) {
    return this.request("GET", `/api/shop/${encodeURIComponent(shopId)}`);
  }

  getSummary(period = "today") {
    return this.request("GET", `/api/desktop/summary?period=${encodeURIComponent(period)}`);
  }

  clearQueue(scope = "all") {
    return this.request("POST", "/api/desktop/clear", { scope });
  }

  getP2POffer(sessionId) {
    return this.request("GET", `/api/p2p/offer/${encodeURIComponent(sessionId)}`);
  }

  postP2PAnswer(sessionId, answer) {
    return this.request("POST", `/api/p2p/answer/${encodeURIComponent(sessionId)}`, { answer });
  }
}

module.exports = ApiClient;
