window.P2PClient = {
  waitForIceGather(pc, timeoutMs = 1500) {
    return new Promise((resolve) => {
      if (pc.iceGatheringState === "complete") return resolve();
      const timer = setTimeout(resolve, timeoutMs);
      pc.addEventListener("icegatheringstatechange", () => {
        if (pc.iceGatheringState === "complete") {
          clearTimeout(timer);
          resolve();
        }
      });
    });
  },

  async sendFile(apiBase, shopId, file, ext, onProgress) {
    if (!window.RTCPeerConnection) {
      throw new Error("WebRTC not supported");
    }

    const pc = new RTCPeerConnection({
      iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
    });
    const dc = pc.createDataChannel("file-transfer", { ordered: true });
    dc.binaryType = "arraybuffer";

    try {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await this.waitForIceGather(pc, 1500);

      const offerRes = await fetch(`${apiBase}/api/p2p/offer`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shop_id: shopId, offer: pc.localDescription.toJSON() }),
      });
      if (!offerRes.ok) throw new Error("P2P signaling failed");
      const { session_id } = await offerRes.json();

      // Poll for desktop answer for up to 5 seconds
      let answer = null;
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 500));
        const ansRes = await fetch(`${apiBase}/api/p2p/answer/${encodeURIComponent(session_id)}`);
        if (ansRes.ok) {
          const data = await ansRes.json();
          if (data.ready && data.answer) {
            answer = data.answer;
            break;
          }
        }
      }
      if (!answer) throw new Error("Shop PC did not answer P2P in time");

      await pc.setRemoteDescription(new RTCSessionDescription(answer));

      // Wait for DataChannel open (up to 4s)
      await new Promise((resolve, reject) => {
        if (dc.readyState === "open") return resolve();
        const t = setTimeout(() => reject(new Error("P2P DataChannel timeout")), 4000);
        dc.onopen = () => {
          clearTimeout(t);
          resolve();
        };
        dc.onerror = () => {
          clearTimeout(t);
          reject(new Error("P2P DataChannel error"));
        };
      });

      const ackPromise = new Promise((resolve, reject) => {
        const t = setTimeout(() => reject(new Error("P2P ack timeout")), 20000);
        dc.onmessage = (evt) => {
          if (typeof evt.data !== "string") return;
          try {
            const msg = JSON.parse(evt.data);
            if (msg.type === "ack") {
              clearTimeout(t);
              if (msg.ok && msg.media_url) resolve(msg);
              else reject(new Error(msg.error || "Shop PC rejected P2P file"));
            }
          } catch {
            // ignore
          }
        };
      });

      dc.send(
        JSON.stringify({
          type: "meta",
          original_name: file.name,
          ext,
          size: file.size,
        })
      );

      const buffer = await file.arrayBuffer();
      const CHUNK = 32 * 1024;
      for (let offset = 0; offset < buffer.byteLength; offset += CHUNK) {
        while (dc.bufferedAmount > 512 * 1024) {
          await new Promise((r) => setTimeout(r, 25));
        }
        const slice = buffer.slice(offset, offset + CHUNK);
        dc.send(slice);
        if (typeof onProgress === "function") {
          onProgress(Math.min(99, Math.round(((offset + slice.byteLength) / buffer.byteLength) * 100)));
        }
      }

      dc.send(JSON.stringify({ type: "eof" }));
      const ack = await ackPromise;
      if (typeof onProgress === "function") onProgress(100);
      return { success: true, url: ack.media_url, transport: "p2p" };
    } finally {
      try {
        dc.close();
        pc.close();
      } catch {
        // ignore
      }
    }
  },
};
