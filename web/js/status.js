(function () {
  const cfg = window.APP_CONFIG;
  const params = new URLSearchParams(window.location.search);
  const jobId = params.get("job");

  const els = {
    shopName: document.getElementById("shopName"),
    jobIdLabel: document.getElementById("jobIdLabel"),
    statusBadge: document.getElementById("statusBadge"),
    errorBox: document.getElementById("errorBox"),
    tokenNum: document.getElementById("tokenNum"),
    statusMessage: document.getElementById("statusMessage"),
    rejectBox: document.getElementById("rejectBox"),
    jobTimeline: document.getElementById("jobTimeline"),
    filesSummary: document.getElementById("filesSummary"),
    totalPrice: document.getElementById("totalPrice"),
    estimateNote: document.getElementById("estimateNote"),
    readyUpiCard: document.getElementById("readyUpiCard"),
    readyUpiAmount: document.getElementById("readyUpiAmount"),
    readyUpiQr: document.getElementById("readyUpiQr"),
    readyUpiLink: document.getElementById("readyUpiLink"),
    printAnotherLink: document.getElementById("printAnotherLink"),
    readyMotionBanner: document.getElementById("readyMotionBanner"),
    soundAlertBtn: document.getElementById("soundAlertBtn"),
  };
  let lastUpiRendered = "";
  let prevStatus = null;
  let audioCtx = null;
  let currentShopId = "";

  function unlockAudio() {
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === "suspended") audioCtx.resume();
      els.soundAlertBtn.textContent = "Sound Alert Enabled ✓";
      els.soundAlertBtn.disabled = true;
    } catch {
      // ignore
    }
  }

  function playReadyAlert() {
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === "suspended") audioCtx.resume();
      const now = audioCtx.currentTime;
      [587.33, 880].forEach((freq, i) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, now + i * 0.16);
        gain.gain.setValueAtTime(0.18, now + i * 0.16);
        gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.16 + 0.4);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now + i * 0.16);
        osc.stop(now + i * 0.16 + 0.4);
      });
    } catch {
      // ignore autoplay block
    }
    if (navigator.vibrate) {
      navigator.vibrate([200, 100, 200]);
    }
  }

  els.soundAlertBtn?.addEventListener("click", () => {
    unlockAudio();
    playReadyAlert();
  });

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  const STATUS_TEXT = {
    uploaded: "Received — waiting in queue",
    queued: "Received — waiting in queue",
    printing: "Printing now...",
    ready: "Ready for pickup!",
    collected: "Collected",
    rejected: "Rejected by shop",
    failed: "Print issue — check at counter",
    expired: "Expired",
  };

  function formatTime(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }

  function buildTimelineItems(job) {
    const s = job.status;
    const createdIso = job.created_at || "";
    const updatedIso = job.updated_at || "";

    const items = [
      {
        title: "Job Received",
        detail: `Token #${job.token_number} added to shop queue`,
        state: "done",
        iso: createdIso,
      },
    ];

    if (s === "rejected" || s === "failed" || s === "expired") {
      items.push({
        title: s === "rejected" ? "Job Rejected" : s === "failed" ? "Print Failed" : "Job Expired",
        detail: job.reject_reason || "Please check with the shop counter",
        state: "error",
        iso: updatedIso,
      });
      return items;
    }

    const isPrintingDone = s === "ready" || s === "collected";
    const isPrintingNow = s === "printing" || s === "queued" || s === "uploaded";
    items.push({
      title: isPrintingDone ? "Printed" : s === "printing" ? "Printing Now" : "Waiting to Print",
      detail: isPrintingDone
        ? "All files printed at the shop"
        : s === "printing"
        ? "Your documents are currently printing"
        : "Queued in shop printer",
      state: isPrintingDone ? "done" : isPrintingNow ? "loading" : "pending",
      iso: s === "printing" || isPrintingDone ? updatedIso : "",
    });

    if (s === "ready" || s === "collected") {
      items.push({
        title: "Ready for Pickup",
        detail: "Show your token at the counter",
        state: "done",
        iso: updatedIso,
      });
    }

    if (s === "collected") {
      items.push({
        title: "Collected & Files Deleted",
        detail: "Job handed over; uploaded files removed for privacy",
        state: "done",
        iso: updatedIso,
      });
    }

    return items;
  }

  function renderTimeline(job) {
    const items = buildTimelineItems(job);
    els.jobTimeline.innerHTML = items
      .map((item) => {
        const cls =
          item.state === "done"
            ? "is-done"
            : item.state === "loading"
            ? "is-loading"
            : item.state === "error"
            ? "is-error"
            : "is-pending";
        const timeStr = item.iso ? formatTime(item.iso) : "Pending";
        const timeHtml = item.iso
          ? `<time datetime="${escapeHtml(item.iso)}">${escapeHtml(timeStr)}</time>`
          : `<span>${escapeHtml(timeStr)}</span>`;
        return `
          <li class="timeline-item ${cls}">
            <div class="timeline-opposite">${timeHtml}</div>
            <div class="timeline-separator">
              <span class="timeline-dot"></span>
              <span class="timeline-connector"></span>
            </div>
            <div class="timeline-content">
              <div class="timeline-title">${escapeHtml(item.title)}</div>
              <div class="timeline-detail">${escapeHtml(item.detail)}</div>
            </div>
          </li>
        `;
      })
      .join("");
  }

  async function refresh() {
    if (!jobId) {
      els.errorBox.textContent = "Missing job ID in URL.";
      els.errorBox.classList.remove("hidden");
      return;
    }

    try {
      const res = await fetch(`${cfg.API_BASE}/api/jobs/${encodeURIComponent(jobId)}/status`);
      if (!res.ok) throw new Error("Job not found");
      const job = await res.json();

      els.shopName.textContent = job.shop_name || "Print Shop";
      els.jobIdLabel.textContent = `Job: ${job.job_id}`;
      els.tokenNum.textContent = `#${job.token_number}`;
      els.statusBadge.textContent = job.status;
      els.statusBadge.className =
        job.status === "ready" || job.status === "collected"
          ? "badge badge-open"
          : job.status === "rejected" || job.status === "failed"
          ? "badge badge-closed"
          : "badge badge-warn";

      els.statusMessage.textContent = STATUS_TEXT[job.status] || job.status;
      els.readyMotionBanner.classList.toggle("hidden", job.status !== "ready");
      if (job.status === "ready" && prevStatus !== "ready") {
        playReadyAlert();
      }
      prevStatus = job.status;
      renderTimeline(job);
      if (job.reject_reason) {
        els.rejectBox.textContent = `Reason: ${job.reject_reason}`;
        els.rejectBox.classList.remove("hidden");
      } else {
        els.rejectBox.classList.add("hidden");
      }

      els.filesSummary.innerHTML = "";
      for (const f of job.files || []) {
        const row = document.createElement("div");
        row.className = "price-row";
        row.innerHTML = `
          <span>${escapeHtml(f.original_name)} (${f.page_count}p × ${f.options.copies})</span>
          <strong>₹${Number(f.line_price).toFixed(2)}</strong>
        `;
        els.filesSummary.appendChild(row);
      }

      els.totalPrice.textContent = `₹${Number(job.total_price).toFixed(2)}`;
      els.estimateNote.classList.toggle("hidden", !job.price_is_estimate);
      if (job.shop_id) currentShopId = job.shop_id;
      if (els.printAnotherLink && job.shop_id) {
        els.printAnotherLink.href = `/?shop=${encodeURIComponent(job.shop_id)}`;
      }

      const showReadyUpi =
        job.status === "ready" &&
        job.payment?.status !== "paid" &&
        Boolean(job.upi_id);
      els.readyUpiCard.classList.toggle("hidden", !showReadyUpi);
      if (showReadyUpi) {
        const amt = Number(job.total_price).toFixed(2);
        const upiUrl = `https://upi.dhyey.cc/upi_pay?upi=${encodeURIComponent(job.upi_id)}-${amt}`;
        els.readyUpiAmount.textContent = amt;
        els.readyUpiLink.href = upiUrl;
        if (lastUpiRendered !== upiUrl) {
          lastUpiRendered = upiUrl;
          els.readyUpiQr.innerHTML = "";
          if (window.QRCode) {
            new window.QRCode(els.readyUpiQr, { text: upiUrl, width: 150, height: 150 });
          }
        }
        const proofStatusEl = document.getElementById("statusProofStatus");
        if (job.payment?.screenshot_url && proofStatusEl && !proofStatusEl.textContent) {
          proofStatusEl.textContent = "Payment screenshot sent ✓";
          proofStatusEl.style.color = "#059669";
        }
      }

      els.errorBox.classList.add("hidden");
    } catch (err) {
      els.errorBox.textContent = err.message || "Could not load status.";
      els.errorBox.classList.remove("hidden");
    }
  }

  const statusProofInput = document.getElementById("statusProofInput");
  const statusProofStatus = document.getElementById("statusProofStatus");
  statusProofInput?.addEventListener("change", async (evt) => {
    const file = evt.target.files?.[0];
    if (!file || !jobId || !currentShopId) return;
    statusProofStatus.textContent = "Uploading screenshot...";
    try {
      const tRes = await fetch(`${cfg.API_BASE}/api/upload-ticket`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shop_id: currentShopId }),
      });
      if (!tRes.ok) throw new Error("Could not get upload ticket");
      const { ticket, upload_url } = await tRes.json();
      const targetUrl = upload_url.startsWith("/") ? `${cfg.API_BASE}${upload_url}` : upload_url;
      const up = await window.MediaClient.uploadFile(targetUrl, ticket, file);
      const pRes = await fetch(`${cfg.API_BASE}/api/jobs/${encodeURIComponent(jobId)}/payment-proof`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ screenshot_url: up.url }),
      });
      if (!pRes.ok) throw new Error("Failed to attach screenshot");
      statusProofStatus.textContent = "Payment screenshot sent to shop ✓";
      statusProofStatus.style.color = "#059669";
      refresh();
    } catch (err) {
      statusProofStatus.textContent = err.message || "Failed to upload screenshot";
      statusProofStatus.style.color = "#dc2626";
    }
  });

  refresh();
  setInterval(refresh, 5000);
})();
