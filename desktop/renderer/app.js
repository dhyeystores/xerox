(function () {
  const api = window.desktopApi;
  const state = {
    settings: null,
    shop: null,
    capabilities: {},
    jobs: [],
    downloadedPaths: {},
  };

  const els = {
    offlineBanner: document.getElementById("offlineBanner"),
    pairView: document.getElementById("pairView"),
    pairForm: document.getElementById("pairForm"),
    pairError: document.getElementById("pairError"),
    mainView: document.getElementById("mainView"),
    shopTitle: document.getElementById("shopTitle"),
    shopIdTag: document.getElementById("shopIdTag"),
    shopOpenToggle: document.getElementById("shopOpenToggle"),
    shopOpenText: document.getElementById("shopOpenText"),
    alertBanner: document.getElementById("alertBanner"),
    emptyQueue: document.getElementById("emptyQueue"),
    jobsGrid: document.getElementById("jobsGrid"),
    refreshBtn: document.getElementById("refreshBtn"),
    settingsBtn: document.getElementById("settingsBtn"),
    previewModal: document.getElementById("previewModal"),
    previewTitle: document.getElementById("previewTitle"),
    previewBody: document.getElementById("previewBody"),
    closePreviewBtn: document.getElementById("closePreviewBtn"),
    settingsModal: document.getElementById("settingsModal"),
    settingsForm: document.getElementById("settingsForm"),
    closeSettingsBtn: document.getElementById("closeSettingsBtn"),
    editJobModal: document.getElementById("editJobModal"),
    editJobForm: document.getElementById("editJobForm"),
    editJobTitle: document.getElementById("editJobTitle"),
    editJobFiles: document.getElementById("editJobFiles"),
    editTotalPrice: document.getElementById("editTotalPrice"),
    closeEditJobBtn: document.getElementById("closeEditJobBtn"),
    rejectModal: document.getElementById("rejectModal"),
    rejectModalTitle: document.getElementById("rejectModalTitle"),
    rejectForm: document.getElementById("rejectForm"),
    rejectReasonInput: document.getElementById("rejectReasonInput"),
    closeRejectBtn: document.getElementById("closeRejectBtn"),
    clearDataBtn: document.getElementById("clearDataBtn"),
    clearDataModal: document.getElementById("clearDataModal"),
    closeClearBtn: document.getElementById("closeClearBtn"),
    clearFinishedBtn: document.getElementById("clearFinishedBtn"),
    clearEverythingBtn: document.getElementById("clearEverythingBtn"),
    analyticsBtn: document.getElementById("analyticsBtn"),
    analyticsModal: document.getElementById("analyticsModal"),
    analyticsBody: document.getElementById("analyticsBody"),
    closeAnalyticsBtn: document.getElementById("closeAnalyticsBtn"),
    exportCsvBtn: document.getElementById("exportCsvBtn"),
    updateInstallBtn: document.getElementById("updateInstallBtn"),
    checkUpdatesBtn: document.getElementById("checkUpdatesBtn"),
    updateStatusText: document.getElementById("updateStatusText"),
  };
  let editingJob = null;
  let rejectingJob = null;
  let lastSummary = null;

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function playChime() {
    if (!state.settings || !state.settings.soundEnabled) return;
    try {
      const ctx = new AudioContext();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      gain.gain.setValueAtTime(0.12, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.35);
    } catch {
      // ignore audio context errors
    }
  }

  function showAlert(msg) {
    els.alertBanner.textContent = msg;
    els.alertBanner.classList.remove("hidden");
  }

  function clearAlert() {
    els.alertBanner.classList.add("hidden");
  }

  function timeAgo(iso) {
    const mins = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
    if (mins < 1) return "just now";
    if (mins < 60) return `${mins}m ago`;
    return `${Math.floor(mins / 60)}h ${mins % 60}m ago`;
  }

  function renderJobs() {
    els.jobsGrid.innerHTML = "";
    els.emptyQueue.classList.toggle("hidden", state.jobs.length > 0);

    for (const job of state.jobs) {
      const row = document.createElement("div");
      row.className = `queue-row status-${job.status}`;
      const fileMap = state.downloadedPaths[job.job_id] || {};

      const filesHtml = (job.files || [])
        .map((f) => {
          const dl = fileMap[f.file_id];
          const dlStatus = !dl
            ? "Downloading..."
            : dl.ok
            ? "Ready locally"
            : `Error: ${dl.error}`;
          const o = f.options || {};
          const isPreviewable = ["pdf", "jpg", "jpeg", "png"].includes((f.ext || "").toLowerCase());

          return `
            <div style="padding:4px 0;border-bottom:1px dashed #e5e7eb;">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                <strong>${escapeHtml(f.original_name)}</strong>
                <span class="muted">${f.page_count}p (${f.page_count_source}) • ${escapeHtml(dlStatus)}</span>
              </div>
              <div class="pref-pills">
                <span class="pref-pill ${o.color === "color" ? "is-color" : "is-bw"}">${o.color === "color" ? "COLOUR" : "B/W"}</span>
                <span class="pref-pill">${escapeHtml(o.paper || "A4")}</span>
                <span class="pref-pill">${o.sides === "double" ? "Double-Sided" : "Single-Sided"}</span>
                <span class="pref-pill">${o.copies || 1}x Copies</span>
                ${o.pages_per_sheet > 1 ? `<span class="pref-pill">${o.pages_per_sheet} pages/sheet</span>` : ""}
                ${o.page_range && o.page_range !== "all" ? `<span class="pref-pill">Pages: ${escapeHtml(o.page_range)}</span>` : ""}
                ${o.binding ? `<span class="pref-pill is-addon">Binding</span>` : ""}
                ${o.stapling ? `<span class="pref-pill is-addon">Stapling</span>` : ""}
              </div>
              ${
                dl && dl.pageMismatch
                  ? `<div style="color:#b45309;font-size:0.78rem;font-weight:600;margin-top:3px;">⚠ Local PDF count: ${dl.localPageCount} pages (mismatch)</div>`
                  : ""
              }
              ${
                dl && dl.ok
                  ? `<div class="file-row-actions">
                      ${isPreviewable ? `<button class="btn btn-secondary btn-sm" data-preview="${job.job_id}:${f.file_id}">Preview</button>` : ""}
                      <button class="btn btn-secondary btn-sm" data-open="${job.job_id}:${f.file_id}">Open</button>
                    </div>`
                  : ""
              }
            </div>
          `;
        })
        .join("");

      row.innerHTML = `
        <div>
          <div class="token-badge">#${job.token_number}</div>
          <span class="status-pill">${escapeHtml(job.status)}</span>
          <div class="muted" style="margin-top:4px;">${timeAgo(job.created_at)}</div>
        </div>
        <div>
          <div><strong>${escapeHtml(job.customer_name)}</strong></div>
          <div class="muted">${escapeHtml(job.customer_phone)}</div>
          ${
            job.payment?.status === "paid"
              ? `<span style="display:inline-block;margin-top:4px;padding:2px 7px;border-radius:999px;background:#d1fae5;color:#065f46;font-size:0.7rem;font-weight:700;">PAID IN ADVANCE</span>`
              : `<div class="muted">${job.payment?.mode || "counter"} (${job.payment?.status || "pending"})</div>`
          }
          ${job.notes ? `<div class="muted" style="margin-top:4px;">Note: ${escapeHtml(job.notes)}</div>` : ""}
        </div>
        <div>${filesHtml}</div>
        <div>
          <strong style="font-size:1.05rem;">₹${Number(job.total_price).toFixed(2)}</strong>
          ${job.price_is_estimate ? `<div class="muted">(est.)</div>` : ""}
        </div>
        <div class="job-actions" style="margin-top:0;justify-content:flex-end;">
          <button class="btn btn-primary btn-sm" data-action="open_all" data-id="${job.job_id}">Open</button>
          <button class="btn btn-secondary btn-sm" data-action="print" data-id="${job.job_id}">Quick Print</button>
          ${
            job.payment?.screenshot_url
              ? `<button class="btn btn-secondary btn-sm" data-proof="${escapeHtml(job.payment.screenshot_url)}" data-token="${job.token_number}">Payment Proof</button>`
              : ""
          }
          ${
            job.payment?.status !== "paid"
              ? `<button class="btn btn-success btn-sm" data-action="mark_paid" data-id="${job.job_id}">Mark Paid</button>`
              : ""
          }
          <button class="btn btn-secondary btn-sm" data-action="edit" data-id="${job.job_id}">Edit</button>
          <button class="btn btn-success btn-sm" data-action="ready" data-id="${job.job_id}">Ready</button>
          <button class="btn btn-secondary btn-sm" data-action="collected" data-id="${job.job_id}">Collected</button>
          <button class="btn btn-danger btn-sm" data-action="reject" data-id="${job.job_id}">Reject</button>
        </div>
      `;

      row.querySelectorAll("[data-preview]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const [jid, fid] = btn.dataset.preview.split(":");
          openPreview(jid, fid);
        });
      });

      row.querySelectorAll("[data-open]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const [jid, fid] = btn.dataset.open.split(":");
          const entry = (state.downloadedPaths[jid] || {})[fid];
          if (entry?.localPath) await api.openFile(entry.localPath);
        });
      });

      row.querySelectorAll("[data-action]").forEach((btn) => {
        btn.addEventListener("click", () => handleJobAction(btn.dataset.action, job, btn));
      });

      row.querySelectorAll("[data-proof]").forEach((btn) => {
        btn.addEventListener("click", () => {
          els.previewTitle.textContent = `Payment Screenshot — Token #${btn.dataset.token}`;
          els.previewBody.innerHTML = `<img src="${escapeHtml(btn.dataset.proof)}" alt="Payment Proof" />`;
          els.previewModal.classList.remove("hidden");
        });
      });

      els.jobsGrid.appendChild(row);
    }
  }

  function openPreview(jobId, fileId) {
    const job = state.jobs.find((j) => j.job_id === jobId);
    const fileMeta = job?.files.find((f) => f.file_id === fileId);
    const entry = (state.downloadedPaths[jobId] || {})[fileId];
    if (!entry?.localPath) return;

    els.previewTitle.textContent = fileMeta?.original_name || "Preview";
    const fileUrl = `file:///${entry.localPath.replace(/\\/g, "/")}`;
    const ext = (fileMeta?.ext || "").toLowerCase();
    els.previewBody.innerHTML =
      ext === "pdf"
        ? `<iframe src="${escapeHtml(fileUrl)}"></iframe>`
        : `<img src="${escapeHtml(fileUrl)}" alt="Preview" />`;
    els.previewModal.classList.remove("hidden");
  }

  async function handleJobAction(action, job, btn) {
    clearAlert();
    if (action === "edit") {
      openEditJobModal(job);
      return;
    }
    if (action === "reject") {
      openRejectModal(job);
      return;
    }

    if (btn) {
      if (btn.disabled) return;
      btn.disabled = true;
      btn.classList.add("btn-clicked");
      btn.textContent =
        action === "open_all"
          ? "Opening..."
          : action === "print"
          ? "Printing..."
          : action === "mark_paid"
          ? "Saving..."
          : action === "ready"
          ? "Marking..."
          : "Working...";
    }

    try {
      if (action === "open_all") {
        const fileMap = state.downloadedPaths[job.job_id] || {};
        const entries = Object.values(fileMap).filter((e) => e && e.ok && e.localPath);
        if (entries.length === 0) {
          throw new Error("Files are still downloading. Please wait a moment.");
        }
        for (const entry of entries) {
          await api.openFile(entry.localPath);
        }
        await api.updateJob(job.job_id, { status: "printing" }).catch(() => {});
      } else if (action === "print") {
        if (job.status === "printing") {
          const ok = window.confirm(
            `Job #${job.token_number} is already marked as "printing". Re-print anyway?`
          );
          if (!ok) {
            if (btn) {
              btn.disabled = false;
              btn.classList.remove("btn-clicked");
              btn.textContent = "Quick Print";
            }
            return;
          }
        }
        const res = await api.printJob(job);
        if (res && res.manual) {
          showAlert(
            `Job #${job.token_number} opened in default app. Please print manually, then click "Ready".`
          );
        }
      } else if (action === "mark_paid") {
        await api.updateJob(job.job_id, { payment_status: "paid" });
      } else if (action === "ready") {
        await api.updateJob(job.job_id, { status: "ready" });
      } else if (action === "collected") {
        await api.markCollected(job.job_id);
      }
      await loadJobs();
    } catch (err) {
      showAlert(err.message || "Action failed");
      await loadJobs();
    }
  }

  async function loadJobs() {
    try {
      state.jobs = await api.refreshJobs();
      renderJobs();
      const summary = await api.getSummary().catch(() => null);
      if (summary) {
        lastSummary = summary;
        document.getElementById("sumJobs").textContent = summary.jobs_done;
        document.getElementById("sumFailed").textContent = (summary.failed_jobs || 0) + (summary.rejected_jobs || 0);
        document.getElementById("sumPages").textContent = summary.pages_printed;
        document.getElementById("sumCollected").textContent = `₹${Number(summary.total_collected).toFixed(2)}`;
      }
    } catch (err) {
      showAlert(err.message || "Failed to load jobs");
    }
  }

  async function openSettings() {
    const printers = await api.listPrinters();
    const sel = document.getElementById("setPrinter");
    sel.innerHTML = `<option value="">-- Select Printer --</option>` +
      printers.map((p) => {
        const label = p.toLowerCase().includes("print to pdf")
          ? `${p} (virtual — asks where to save)`
          : p;
        return `<option value="${escapeHtml(p)}">${escapeHtml(label)}</option>`;
      }).join("");
    sel.value = state.settings.defaultPrinter || "";

    document.getElementById("setSumatra").value = state.settings.sumatraPath || "";
    document.getElementById("sumatraStatus").textContent = state.capabilities.sumatraAvailable
      ? "(Found)"
      : "(Not found)";
    document.getElementById("setDownloadDir").value = state.settings.downloadDir || "";
    document.getElementById("setSound").checked = state.settings.soundEnabled !== false;

    const oc = state.capabilities.officeCom || {};
    const lo = state.capabilities.libreOfficePath ? "Found" : "Not found";
    document.getElementById("officeStatusText").textContent =
      `Office COM — Word: ${oc.word ? "Yes" : "No"}, PPT: ${oc.powerpoint ? "Yes" : "No"}, Excel: ${oc.excel ? "Yes" : "No"} | LibreOffice: ${lo}`;
    document.getElementById("setTransport").value = state.settings.realtimeTransport || "longpoll";
    document.getElementById("setRelayUrl").value = state.settings.relayUrl || "ws://localhost:8765";

    document.getElementById("setShopName").value = state.shop?.name || state.settings.shopName || "";
    document.getElementById("setShopArea").value = state.shop?.area || "";
    document.getElementById("setShopAddress").value = state.shop?.address || "";
    document.getElementById("setUpiId").value = state.shop?.upi_id || "";
    document.getElementById("setRazorpay").checked = Boolean(state.shop?.razorpay_enabled);

    const gf = state.shop?.geofence || {};
    document.getElementById("setGeoEnabled").checked = Boolean(gf.enabled);
    document.getElementById("setGeoMapLink").value = gf.map_link || "";
    document.getElementById("setGeoRadius").value = gf.radius_meters ?? 150;
    document.getElementById("setGeoStatus").textContent =
      gf.lat && gf.lng ? `Saved shop location: ${Number(gf.lat).toFixed(5)}, ${Number(gf.lng).toFixed(5)}` : "";

    const r = state.shop?.rates || {};
    document.getElementById("rateBwSingle").value = r.bw_single ?? 2;
    document.getElementById("rateBwDouble").value = r.bw_double ?? 2;
    document.getElementById("rateColorSingle").value = r.color_single ?? 5;
    document.getElementById("rateColorDouble").value = r.color_double ?? 5;
    document.getElementById("rateA3Mult").value = r.a3_multiplier ?? 2;
    document.getElementById("rateBinding").value = r.binding ?? 30;
    document.getElementById("rateStapling").value = r.stapling ?? 5;

    els.settingsModal.classList.remove("hidden");
  }

  async function init() {
    const appState = await api.getState();
    state.settings = appState.settings;
    state.shop = appState.shop;
    state.capabilities = appState.capabilities || {};
    state.downloadedPaths = appState.downloadedPaths || {};
    const verEl = document.getElementById("appVersionLabel");
    if (verEl && appState.appVersion) verEl.textContent = `v${appState.appVersion}`;

    if (!state.settings.paired) {
      els.pairView.classList.remove("hidden");
      els.mainView.classList.add("hidden");
      return;
    }

    els.pairView.classList.add("hidden");
    els.mainView.classList.remove("hidden");
    els.shopTitle.textContent = state.shop?.name || state.settings.shopName || "PrintShop";
    els.shopIdTag.textContent = `(${state.settings.shopId})`;
    els.shopOpenToggle.checked = state.shop ? Boolean(state.shop.is_open) : true;
    els.shopOpenText.textContent = els.shopOpenToggle.checked ? "Open" : "Closed";

    await loadJobs();
  }

  els.pairForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    els.pairError.classList.add("hidden");
    try {
      await api.pairShop({
        apiBase: document.getElementById("pairApiBase").value.trim(),
        shopId: document.getElementById("pairShopId").value.trim(),
        pairingCode: document.getElementById("pairCode").value.trim(),
      });
      await init();
    } catch (err) {
      els.pairError.textContent = err.message || "Pairing failed";
      els.pairError.classList.remove("hidden");
    }
  });

  els.shopOpenToggle.addEventListener("change", async (e) => {
    const isOpen = e.target.checked;
    els.shopOpenText.textContent = isOpen ? "Open" : "Closed";
    await api.toggleShopOpen(isOpen).catch((err) => showAlert(err.message));
  });

  els.refreshBtn.addEventListener("click", loadJobs);
  els.settingsBtn.addEventListener("click", openSettings);
  els.closePreviewBtn.addEventListener("click", () => els.previewModal.classList.add("hidden"));
  els.closeSettingsBtn.addEventListener("click", () => els.settingsModal.classList.add("hidden"));
  els.closeEditJobBtn.addEventListener("click", () => els.editJobModal.classList.add("hidden"));
  els.closeRejectBtn.addEventListener("click", () => els.rejectModal.classList.add("hidden"));
  els.closeClearBtn.addEventListener("click", () => els.clearDataModal.classList.add("hidden"));
  els.closeAnalyticsBtn.addEventListener("click", () => els.analyticsModal.classList.add("hidden"));

  async function runClear(scope) {
    els.clearDataModal.classList.add("hidden");
    await api.clearQueue(scope);
    if (scope === "all") {
      state.jobs = [];
      state.downloadedPaths = {};
      renderJobs();
    }
    await loadJobs();
  }

  els.clearFinishedBtn.addEventListener("click", () => runClear("finished"));
  els.clearEverythingBtn.addEventListener("click", () => runClear("all"));

  function renderAnalyticsModal(s) {
    const b = s.breakdown || {};
    const rev = s.revenue_by_mode || {};
    const tr = s.transfers || {};
    const errs = s.recent_errors || [];

    const errHtml = errs.length
      ? errs
          .map(
            (e) =>
              `<div style="padding:6px 0;border-bottom:1px solid #e5e7eb;font-size:0.85rem;">
                <strong>#${e.token_number}</strong> (${escapeHtml(e.customer_name)}) —
                <span style="color:#dc2626;font-weight:600;">${escapeHtml(e.status.toUpperCase())}</span>:
                ${escapeHtml(e.reason)}
              </div>`
          )
          .join("")
      : `<div class="muted">No failed or rejected jobs today.</div>`;

    els.analyticsBody.innerHTML = `
      <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:14px;">
        <div class="card" style="padding:12px;">
          <div class="muted">Total / Success</div>
          <strong style="font-size:1.2rem;color:#059669;">${s.jobs_done} / ${s.total_jobs}</strong>
        </div>
        <div class="card" style="padding:12px;">
          <div class="muted">Failed / Rejected</div>
          <strong style="font-size:1.2rem;color:#dc2626;">${s.failed_jobs} / ${s.rejected_jobs}</strong>
        </div>
        <div class="card" style="padding:12px;">
          <div class="muted">QR Scans / Returned</div>
          <strong style="font-size:1.2rem;color:#d97706;">${s.total_visits || 0} / ${s.bounced_visits || 0}</strong>
          <div class="muted">Returned without order</div>
        </div>
        <div class="card" style="padding:12px;">
          <div class="muted">Collected (Pending)</div>
          <strong style="font-size:1.2rem;color:#2563eb;">₹${Number(s.total_collected).toFixed(2)}</strong>
          <div class="muted">Pending: ₹${Number(s.pending_amount || 0).toFixed(2)}</div>
        </div>
      </div>

      <h3 style="margin:10px 0 6px;">Print Breakdown</h3>
      <table style="width:100%;border-collapse:collapse;font-size:0.88rem;margin-bottom:14px;">
        <tr style="border-bottom:1px solid #e5e7eb;"><td style="padding:6px 0;">B/W Pages</td><td style="text-align:right;font-weight:700;">${b.bw_pages || 0}</td></tr>
        <tr style="border-bottom:1px solid #e5e7eb;"><td style="padding:6px 0;">B/W with Binding</td><td style="text-align:right;font-weight:700;">${b.bw_binding_files || 0} files (${b.bw_binding_pages || 0}p)</td></tr>
        <tr style="border-bottom:1px solid #e5e7eb;"><td style="padding:6px 0;">B/W with Stapling</td><td style="text-align:right;font-weight:700;">${b.bw_stapling_files || 0} files</td></tr>
        <tr style="border-bottom:1px solid #e5e7eb;"><td style="padding:6px 0;">Colour Pages</td><td style="text-align:right;font-weight:700;">${b.color_pages || 0}</td></tr>
        <tr style="border-bottom:1px solid #e5e7eb;"><td style="padding:6px 0;">Colour with Binding</td><td style="text-align:right;font-weight:700;">${b.color_binding_files || 0} files (${b.color_binding_pages || 0}p)</td></tr>
        <tr style="border-bottom:1px solid #e5e7eb;"><td style="padding:6px 0;">Colour with Stapling</td><td style="text-align:right;font-weight:700;">${b.color_stapling_files || 0} files</td></tr>
        <tr style="border-bottom:1px solid #e5e7eb;"><td style="padding:6px 0;">Double-Sided / Single-Sided</td><td style="text-align:right;font-weight:700;">${b.double_sided_pages || 0}p / ${b.single_sided_pages || 0}p</td></tr>
        <tr style="border-bottom:1px solid #e5e7eb;"><td style="padding:6px 0;">A3 Pages</td><td style="text-align:right;font-weight:700;">${b.a3_pages || 0}</td></tr>
      </table>

      <h3 style="margin:10px 0 6px;">Payments &amp; Transfers</h3>
      <div class="muted" style="margin-bottom:14px;">
        UPI: ₹${Number(rev.upi || 0).toFixed(2)} • Counter: ₹${Number(rev.counter || 0).toFixed(2)} • Razorpay: ₹${Number(rev.razorpay || 0).toFixed(2)}<br/>
        P2P Files: ${tr.p2p_files || 0} • Cloud Files: ${tr.cloud_files || 0}
      </div>

      <h3 style="margin:10px 0 6px;">Errors &amp; Rejections Today</h3>
      ${errHtml}
    `;
  }

  async function openAnalyticsPeriod(period) {
    document.querySelectorAll("[data-period]").forEach((btn) => {
      const active = btn.dataset.period === period;
      btn.className = active ? "btn btn-primary btn-sm" : "btn btn-secondary btn-sm";
    });
    const s = await api.getSummary(period).catch(() => null);
    if (!s) return showAlert("Could not load analytics.");
    lastSummary = s;
    renderAnalyticsModal(s);
    els.analyticsModal.classList.remove("hidden");
  }

  els.analyticsBtn.addEventListener("click", () => {
    els.settingsModal.classList.add("hidden");
    openAnalyticsPeriod("today");
  });

  document.querySelectorAll("[data-period]").forEach((btn) => {
    btn.addEventListener("click", () => openAnalyticsPeriod(btn.dataset.period));
  });

  els.clearDataBtn.addEventListener("click", () => {
    els.settingsModal.classList.add("hidden");
    els.clearDataModal.classList.remove("hidden");
  });

  els.exportCsvBtn.addEventListener("click", async () => {
    const s = lastSummary;
    if (!s) return;
    const b = s.breakdown || {};
    const rev = s.revenue_by_mode || {};
    const rows = [
      ["Metric", "Value"],
      ["Total Jobs", s.total_jobs],
      ["Success Jobs", s.jobs_done],
      ["Failed Jobs", s.failed_jobs],
      ["Rejected Jobs", s.rejected_jobs],
      ["Total Pages Printed", s.pages_printed],
      ["B/W Pages", b.bw_pages || 0],
      ["B/W + Binding Files", b.bw_binding_files || 0],
      ["Colour Pages", b.color_pages || 0],
      ["Colour + Binding Files", b.color_binding_files || 0],
      ["A3 Pages", b.a3_pages || 0],
      ["Total Collected (INR)", s.total_collected],
      ["UPI Revenue", rev.upi || 0],
      ["Counter Revenue", rev.counter || 0],
      ["Razorpay Revenue", rev.razorpay || 0],
    ];
    const csv = rows.map((r) => r.join(",")).join("\n");
    await api.exportAnalyticsCsv(csv);
  });

  els.checkUpdatesBtn.addEventListener("click", async () => {
    els.updateStatusText.textContent = "Checking...";
    const res = await api.checkForUpdates().catch((err) => ({ message: err.message }));
    if (res && res.message) {
      els.updateStatusText.textContent = res.message;
    }
  });

  let updatePhase = "idle"; // "available" | "downloading" | "ready"

  els.updateInstallBtn.addEventListener("click", () => {
    if (updatePhase === "available") {
      updatePhase = "downloading";
      els.updateInstallBtn.disabled = true;
      els.updateInstallBtn.textContent = "Downloading...";
      api.downloadUpdate();
    } else if (updatePhase === "ready") {
      api.installUpdate();
    }
  });

  api.onUpdateStatus(({ state: st, version, percent, message }) => {
    els.updateStatusText.textContent = message || "";
    if (st === "available") {
      updatePhase = "available";
      els.updateInstallBtn.disabled = false;
      els.updateInstallBtn.textContent = version ? `Update to v${version}` : "Update App";
      els.updateInstallBtn.classList.remove("hidden");
    } else if (st === "downloading") {
      updatePhase = "downloading";
      els.updateInstallBtn.disabled = true;
      els.updateInstallBtn.textContent = `Downloading ${percent || 0}%...`;
      els.updateInstallBtn.classList.remove("hidden");
    } else if (st === "ready") {
      updatePhase = "ready";
      els.updateInstallBtn.disabled = false;
      els.updateInstallBtn.textContent = "Restart & Update";
      els.updateInstallBtn.classList.remove("hidden");
    }
  });

  function openRejectModal(job) {
    rejectingJob = job;
    els.rejectModalTitle.textContent = `Reject Job #${job.token_number}`;
    els.rejectReasonInput.value = "Cannot print file";
    els.rejectModal.classList.remove("hidden");
    els.rejectReasonInput.focus();
  }

  els.rejectModal.querySelectorAll("[data-reject-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      els.rejectReasonInput.value = btn.dataset.rejectPreset;
    });
  });

  els.rejectForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!rejectingJob) return;
    const reason = els.rejectReasonInput.value.trim() || "Cannot print file";
    await api.updateJob(rejectingJob.job_id, { status: "rejected", reject_reason: reason });
    els.rejectModal.classList.add("hidden");
    rejectingJob = null;
    await loadJobs();
  });

  function openEditJobModal(job) {
    editingJob = job;
    els.editJobTitle.textContent = `Edit Job #${job.token_number}`;
    els.editTotalPrice.value = "";
    els.editJobFiles.innerHTML = (job.files || [])
      .map(
        (f, idx) => `
        <div style="margin-top:8px;padding:8px;border:1px solid #e5e7eb;border-radius:6px;">
          <div><strong>${escapeHtml(f.original_name)}</strong></div>
          <label>Pages</label>
          <input type="number" min="1" value="${f.page_count}" data-edit-pages="${idx}" />
          <label>Copies</label>
          <input type="number" min="1" value="${f.options?.copies || 1}" data-edit-copies="${idx}" />
        </div>
      `
      )
      .join("");
    els.editJobModal.classList.remove("hidden");
  }

  els.editJobForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!editingJob) return;
    const updatedFiles = editingJob.files.map((f, idx) => {
      const pagesEl = els.editJobFiles.querySelector(`[data-edit-pages="${idx}"]`);
      const copiesEl = els.editJobFiles.querySelector(`[data-edit-copies="${idx}"]`);
      return {
        ...f,
        page_count: Math.max(1, parseInt(pagesEl.value, 10) || f.page_count),
        page_count_source: "exact",
        options: {
          ...f.options,
          copies: Math.max(1, parseInt(copiesEl.value, 10) || 1),
        },
      };
    });

    const patch = { files: updatedFiles };
    const override = els.editTotalPrice.value.trim();
    if (override !== "") {
      patch.total_price = Number(override);
    }

    await api.updateJob(editingJob.job_id, patch);
    els.editJobModal.classList.add("hidden");
    editingJob = null;
    await loadJobs();
  });

  document.getElementById("pickSumatraBtn").addEventListener("click", async () => {
    const p = await api.pickFile();
    if (p) document.getElementById("setSumatra").value = p;
  });

  document.getElementById("pickFolderBtn").addEventListener("click", async () => {
    const p = await api.pickFolder();
    if (p) document.getElementById("setDownloadDir").value = p;
  });

  els.settingsForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    state.settings = await api.saveSettings({
      defaultPrinter: document.getElementById("setPrinter").value,
      sumatraPath: document.getElementById("setSumatra").value.trim(),
      downloadDir: document.getElementById("setDownloadDir").value.trim(),
      soundEnabled: document.getElementById("setSound").checked,
      realtimeTransport: document.getElementById("setTransport").value,
      relayUrl: document.getElementById("setRelayUrl").value.trim(),
    });

    const rates = {
      bw_single: Number(document.getElementById("rateBwSingle").value),
      bw_double: Number(document.getElementById("rateBwDouble").value),
      color_single: Number(document.getElementById("rateColorSingle").value),
      color_double: Number(document.getElementById("rateColorDouble").value),
      a3_multiplier: Number(document.getElementById("rateA3Mult").value),
      binding: Number(document.getElementById("rateBinding").value),
      stapling: Number(document.getElementById("rateStapling").value),
    };
    const geoEnabled = document.getElementById("setGeoEnabled").checked;
    const mapLink = document.getElementById("setGeoMapLink").value.trim();
    let geoLat = state.shop?.geofence?.lat || 0;
    let geoLng = state.shop?.geofence?.lng || 0;

    if (mapLink) {
      const resolved = await api.resolveMapLink(mapLink);
      if (!resolved.ok) {
        showAlert(resolved.error || "Invalid Google Maps link.");
        return;
      }
      geoLat = resolved.lat;
      geoLng = resolved.lng;
      document.getElementById("setGeoStatus").textContent = `Detected: ${geoLat.toFixed(5)}, ${geoLng.toFixed(5)}`;
    } else if (geoEnabled && (!geoLat || !geoLng)) {
      showAlert("Please paste your shop's Google Maps link to enable the location limit.");
      return;
    }

    const res = await api.updateRates({
      name: document.getElementById("setShopName").value.trim(),
      area: document.getElementById("setShopArea").value.trim(),
      address: document.getElementById("setShopAddress").value.trim(),
      upi_id: document.getElementById("setUpiId").value.trim(),
      razorpay_enabled: document.getElementById("setRazorpay").checked,
      geofence: {
        enabled: geoEnabled,
        lat: geoLat,
        lng: geoLng,
        radius_meters: Math.max(20, Number(document.getElementById("setGeoRadius").value) || 150),
        map_link: mapLink,
      },
      rates,
    }).catch(() => null);
    if (res?.shop) {
      state.shop = res.shop;
      els.shopTitle.textContent = res.shop.name || "PrintShop";
      await api.saveSettings({ shopName: res.shop.name });
    }
    els.settingsModal.classList.add("hidden");
  });

  api.onConnection(({ online }) => {
    els.offlineBanner.classList.toggle("hidden", online);
  });

  api.onEvent((ev) => {
    if (ev.type === "new_job") playChime();
    loadJobs();
  });

  api.onDownloadMap(({ jobId, files }) => {
    state.downloadedPaths[jobId] = files;
    renderJobs();
  });

  init();
})();
