(function () {
  const api = window.desktopApi;
  if (!api || !api.onP2POffer) return;

  function waitForIceGather(pc, timeoutMs = 1500) {
    return new Promise((resolve) => {
      if (pc.iceGatheringState === "complete") return resolve();
      const t = setTimeout(resolve, timeoutMs);
      pc.addEventListener("icegatheringstatechange", () => {
        if (pc.iceGatheringState === "complete") {
          clearTimeout(t);
          resolve();
        }
      });
    });
  }

  api.onP2POffer(async ({ session_id, offer }) => {
    const pc = new RTCPeerConnection({
      iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
    });

    pc.ondatachannel = (evt) => {
      const dc = evt.channel;
      dc.binaryType = "arraybuffer";
      let meta = null;
      const chunks = [];

      dc.onmessage = async (msgEvt) => {
        if (typeof msgEvt.data === "string") {
          const msg = JSON.parse(msgEvt.data);
          if (msg.type === "meta") {
            meta = msg;
          } else if (msg.type === "eof" && meta) {
            const totalLen = chunks.reduce((acc, c) => acc + c.byteLength, 0);
            const merged = new Uint8Array(totalLen);
            let offset = 0;
            for (const c of chunks) {
              merged.set(new Uint8Array(c), offset);
              offset += c.byteLength;
            }
            const res = await api.saveP2PFile({
              sessionId: session_id,
              originalName: meta.original_name,
              ext: meta.ext,
              bytes: merged,
            });
            dc.send(JSON.stringify({ type: "ack", ...res }));
            setTimeout(() => pc.close(), 1000);
          }
        } else {
          chunks.push(msgEvt.data);
        }
      };
    };

    try {
      await pc.setRemoteDescription(new RTCSessionDescription(offer));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await waitForIceGather(pc, 1500);
      await api.sendP2PAnswer(session_id, pc.localDescription.toJSON());
    } catch {
      try {
        pc.close();
      } catch {
        // ignore
      }
    }
  });
})();
