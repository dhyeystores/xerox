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
  };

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
      const card = document.createElement("div");
      card.className = `job-card status-${job.status}`;
      const fileMap = state.downloadedPaths[job.job_id] || {};

      const filesHtml = (job.files || [])
        .map((f) => {
          const dl = fileMap[f.file_id];
          const dlStatus = !dl
            ? "Downloading..."
            : dl.ok
            ? "Downloaded"
            : `Error: ${dl.error}`;
          const o = f.options || {};
          const optsText = `${o.copies}x • ${o.color === "color" ? "Color" : "B/W"} • ${
            o.sides === "double" ? "Double" : "Single"
          } • ${o.paper}${o.binding ? " • Binding" : ""}${o.stapling ? " • Staple" : ""}`;
          const isPreviewable = ["pdf", "jpg", "jpeg", "png"].includes((f.ext || "").toLowerCase());

          return `
            <div class="file-row">
              <div><strong>${escapeHtml(f.original_name)}</strong></div>
              <div class="muted">${f.page_count}p (${f.page_count_source}) • ${escapeHtml(optsText)}</div>
              <div class="muted">${escapeHtml(dlStatus)}</div>
              ${
                dl && dl.ok
                  ? `<div class="file-row-actions">
                      ${
                        isPreviewable
                          ? `<button class="btn btn-secondary btn-sm" data-preview="${job.job_id}:${f.file_id}">Preview</button>`
                          : ""
                      }
                      <button class="btn btn-secondary btn-sm" data-open="${job.job_id}:${f.file_id}">Open file</button>
                    </div>`
                  : ""
              }
            </div>
          `;
        })
        .join("");

      card.innerHTML = `
        <div class="job-head">
          <div>
            <div class="token-badge">#${job.token_number}</div>
            <div><strong>${escapeHtml(job.customer_name)}</strong> (${escapeHtml(job.customer_phone)})</div>
            <div class="muted">${timeAgo(job.created_at)} • ₹${Number(job.total_price).toFixed(2)} ${
        job.price_is_estimate ? "(est.)" : ""
      } • ${job.payment?.mode || "counter"} (${job.payment?.status || "pending"})</div>
          </div>
          <span class="status-pill">${escapeHtml(job.status)}</span>
        </div>
        ${job.notes ? `<div class="muted" style="margin-bottom:6px;">Note: ${escapeHtml(job.notes)}</div>` : ""}
        ${filesHtml}
        <div class="job-actions">
          <button class="btn btn-primary btn-sm" data-action="print" data-id="${job.job_id}">Print</button>
          <button class="btn btn-success btn-sm" data-action="ready" data-id="${job.job_id}">Mark Ready</button>
          <button class="btn btn-secondary btn-sm" data-action="collected" data-id="${job.job_id}">Collected</button>
          <button class="btn btn-danger btn-sm" data-action="reject" data-id="${job.job_id}">Reject</button>
        </div>
      `;

      card.querySelectorAll("[data-preview]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const [jid, fid] = btn.dataset.preview.split(":");
          openPreview(jid, fid);
        });
      });

      card.querySelectorAll("[data-open]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const [jid, fid] = btn.dataset.open.split(":");
          const entry = (state.downloadedPaths[jid] || {})[fid];
          if (entry?.localPath) await api.openFile(entry.localPath);
        });
      });

      card.querySelectorAll("[data-action]").forEach((btn) => {
        btn.addEventListener("click", () => handleJobAction(btn.dataset.action, job));
      });

      els.jobsGrid.appendChild(card);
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

  async function handleJobAction(action, job) {
    clearAlert();
    try {
      if (action === "print") {
        if (job.status === "printing") {
          const ok = window.confirm(
            `Job #${job.token_number} is already marked as "printing". Re-print anyway?`
          );
          if (!ok) return;
        }
        await api.printJob(job);
      } else if (action === "ready") {
        await api.updateJob(job.job_id, { status: "ready" });
      } else if (action === "collected") {
        await api.markCollected(job.job_id);
      } else if (action === "reject") {
        const reason = window.prompt("Reason for rejecting this job:", "Cannot print file");
        if (reason === null) return;
        await api.updateJob(job.job_id, { status: "rejected", reject_reason: reason });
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
    } catch (err) {
      showAlert(err.message || "Failed to load jobs");
    }
  }

  async function openSettings() {
    const printers = await api.listPrinters();
    const sel = document.getElementById("setPrinter");
    sel.innerHTML = `<option value="">-- Select Printer --</option>` +
      printers.map((p) => `<option value="${escapeHtml(p)}">${escapeHtml(p)}</option>`).join("");
    sel.value = state.settings.defaultPrinter || "";

    document.getElementById("setSumatra").value = state.settings.sumatraPath || "";
    document.getElementById("sumatraStatus").textContent = state.capabilities.sumatraAvailable
      ? "(Found)"
      : "(Not found)";
    document.getElementById("setDownloadDir").value = state.settings.downloadDir || "";
    document.getElementById("setSound").checked = state.settings.soundEnabled !== false;

    const r = state.shop?.rates || {};
    document.getElementById("rateBwSingle").value = r.bw_single ?? 2;
    document.getElementById("rateBwDouble").value = r.bw_double ?? 1.5;
    document.getElementById("rateColorSingle").value = r.color_single ?? 10;
    document.getElementById("rateColorDouble").value = r.color_double ?? 10;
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
    const res = await api.updateRates(rates).catch(() => null);
    if (res?.shop) state.shop = res.shop;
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
