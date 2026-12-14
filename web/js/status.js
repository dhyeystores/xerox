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
    filesSummary: document.getElementById("filesSummary"),
    totalPrice: document.getElementById("totalPrice"),
    estimateNote: document.getElementById("estimateNote"),
  };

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
      els.errorBox.classList.add("hidden");
    } catch (err) {
      els.errorBox.textContent = err.message || "Could not load status.";
      els.errorBox.classList.remove("hidden");
    }
  }

  refresh();
  setInterval(refresh, 5000);
})();
