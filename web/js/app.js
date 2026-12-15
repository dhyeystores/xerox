(function () {
  const cfg = window.APP_CONFIG;
  const params = new URLSearchParams(window.location.search);
  const shopId = params.get("shop");

  function getVisitId() {
    let vid = window.sessionStorage.getItem("PRINTSHOP_VISIT_ID");
    if (!vid) {
      vid = crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(36).slice(2);
      window.sessionStorage.setItem("PRINTSHOP_VISIT_ID", vid);
    }
    return vid;
  }

  const state = {
    shop: null,
    files: [], // { id, file, ext, size, status, progress, error, mediaUrl, pageCount, source, pagesKnown, options }
    activeStep: 0,
    customerLoc: null,
    visitId: getVisitId(),
    regLoc: null,
    idempotencyKey: (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random()),
  };

  const els = {
    shopName: document.getElementById("shopName"),
    shopSubtitle: document.getElementById("shopSubtitle"),
    shopBadge: document.getElementById("shopBadge"),
    globalAlert: document.getElementById("globalAlert"),
    closedBanner: document.getElementById("closedBanner"),
    directoryView: document.getElementById("directoryView"),
    checkoutSteps: document.getElementById("checkoutSteps"),
    mainFlow: document.getElementById("mainFlow"),
    maxMbLabel: document.getElementById("maxMbLabel"),
    dropzone: document.getElementById("dropzone"),
    fileInput: document.getElementById("fileInput"),
    fileList: document.getElementById("fileList"),
    optionsSection: document.getElementById("optionsSection"),
    optionsList: document.getElementById("optionsList"),
    applyAllBtn: document.getElementById("applyAllBtn"),
    priceSection: document.getElementById("priceSection"),
    priceBreakdown: document.getElementById("priceBreakdown"),
    totalPrice: document.getElementById("totalPrice"),
    estimateNote: document.getElementById("estimateNote"),
    detailsSection: document.getElementById("detailsSection"),
    jobForm: document.getElementById("jobForm"),
    submitBtn: document.getElementById("submitBtn"),
    doneSection: document.getElementById("doneSection"),
    doneToken: document.getElementById("doneToken"),
    qrcode: document.getElementById("qrcode"),
    statusLink: document.getElementById("statusLink"),
  };

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function showError(msg) {
    els.globalAlert.textContent = msg;
    els.globalAlert.classList.remove("hidden");
  }

  function clearError() {
    els.globalAlert.classList.add("hidden");
    els.globalAlert.textContent = "";
  }

  function defaultOptions() {
    return {
      copies: 1,
      color: "bw",
      sides: "single",
      paper: "A4",
      page_range: "all",
      pages_per_sheet: 1,
      binding: false,
      stapling: false,
    };
  }

  async function loadDirectory(area = "", lat = null, lng = null) {
    const listEl = document.getElementById("shopsDirectoryList");
    listEl.innerHTML = `<div class="file-meta">Loading nearby shops...</div>`;
    try {
      const q = new URLSearchParams();
      if (area) q.set("area", area);
      if (lat !== null && lng !== null) {
        q.set("lat", String(lat));
        q.set("lng", String(lng));
      }
      const res = await fetch(`${cfg.API_BASE}/api/shops/discover?${q.toString()}`);
      const data = await res.json();
      const shops = data.shops || [];
      if (shops.length === 0) {
        listEl.innerHTML = `<div class="file-meta">No shops found for this area yet.</div>`;
        return;
      }
      listEl.innerHTML = shops
        .map((s) => {
          const distText =
            s.distance_meters !== null && s.distance_meters !== undefined
              ? ` • ${s.distance_meters < 1000 ? s.distance_meters + "m" : (s.distance_meters / 1000).toFixed(1) + "km"} away`
              : "";
          return `
            <div class="file-item" style="display:flex;justify-content:space-between;align-items:center;gap:10px;">
              <div>
                <div class="file-name">${escapeHtml(s.name)}</div>
                <div class="file-meta">${escapeHtml(s.area || s.address || s.shop_id)}${escapeHtml(distText)}</div>
              </div>
              <div style="display:flex;align-items:center;gap:8px;flex-shrink:0;">
                <span class="badge ${s.is_open ? "badge-open" : "badge-closed"}">${s.is_open ? "Open" : "Closed"}</span>
                <a href="/?shop=${encodeURIComponent(s.shop_id)}" class="btn btn-primary btn-sm" style="text-decoration:none;">Select</a>
              </div>
            </div>
          `;
        })
        .join("");
    } catch {
      listEl.innerHTML = `<div class="file-meta">Could not load shops.</div>`;
    }
  }

  function initDirectory() {
    els.shopName.textContent = "PrintShop Finder";
    els.shopSubtitle.textContent = "Choose a nearby stationary or register yours";
    els.shopBadge.textContent = "Directory";
    els.shopBadge.className = "badge badge-open";
    els.directoryView.classList.remove("hidden");
    loadDirectory();

    document.getElementById("areaSearchBtn").addEventListener("click", () => {
      loadDirectory(document.getElementById("areaSearchInput").value.trim());
    });

    document.getElementById("useGpsBtn").addEventListener("click", async () => {
      try {
        clearError();
        const loc = await requestBrowserLocation();
        loadDirectory(
          document.getElementById("areaSearchInput").value.trim(),
          loc.lat,
          loc.lng
        );
      } catch (err) {
        showError(err.message);
      }
    });

    const regForm = document.getElementById("registerShopForm");
    document.getElementById("toggleRegisterBtn").addEventListener("click", () => {
      regForm.classList.toggle("hidden");
    });

    document.getElementById("regGpsBtn").addEventListener("click", async () => {
      try {
        clearError();
        state.regLoc = await requestBrowserLocation();
        document.getElementById("regGpsStatus").textContent = "GPS attached ✓";
      } catch (err) {
        document.getElementById("regGpsStatus").textContent = "Permission needed";
        showError(err.message);
      }
    });

    regForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      clearError();
      const btn = document.getElementById("regSubmitBtn");
      btn.disabled = true;
      btn.textContent = "Creating...";
      try {
        const res = await fetch(`${cfg.API_BASE}/api/shops/register`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: document.getElementById("regShopName").value.trim(),
            area: document.getElementById("regShopArea").value.trim(),
            address: document.getElementById("regShopAddress").value.trim(),
            owner_phone: document.getElementById("regShopPhone").value.trim(),
            upi_id: document.getElementById("regShopUpi").value.trim(),
            lat: state.regLoc ? state.regLoc.lat : null,
            lng: state.regLoc ? state.regLoc.lng : null,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.detail || "Registration failed");
        regForm.classList.add("hidden");
        document.getElementById("registerSuccessBox").classList.remove("hidden");
        document.getElementById("regOutShopId").textContent = data.shop_id;
        document.getElementById("regOutPairCode").textContent = data.pairing_code;
        const fullUrl = `${window.location.origin}${data.qr_path}`;
        document.getElementById("regOpenShopLink").href = data.qr_path;
        const qrEl = document.getElementById("regOutQr");
        qrEl.innerHTML = "";
        if (window.QRCode) {
          new window.QRCode(qrEl, { text: fullUrl, width: 140, height: 140 });
        }
      } catch (err) {
        showError(err.message || "Could not register shop");
      } finally {
        btn.disabled = false;
        btn.textContent = "Create My Shop";
      }
    });
  }

  async function initShop() {
    if (!shopId) {
      initDirectory();
      return;
    }

    try {
      const res = await fetch(`${cfg.API_BASE}/api/shop/${encodeURIComponent(shopId)}`);
      if (!res.ok) throw new Error("Shop not found");
      const shop = await res.json();
      state.shop = shop;
      cfg.MAX_FILE_MB = shop.max_file_mb || cfg.MAX_FILE_MB;
      els.maxMbLabel.textContent = cfg.MAX_FILE_MB;

      els.shopName.textContent = shop.name;
      els.shopSubtitle.textContent = `Shop ID: ${shop.shop_id}`;

      // Record QR/shop visit for bounce analytics
      fetch(`${cfg.API_BASE}/api/shop/${encodeURIComponent(shop.shop_id)}/visit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ visit_id: state.visitId }),
      }).catch(() => {});

      if (shop.is_open) {
        els.shopBadge.textContent = "Open";
        els.shopBadge.className = "badge badge-open";
        els.checkoutSteps.classList.remove("hidden");
        els.mainFlow.classList.remove("hidden");

        const paySel = document.getElementById("paymentMode");
        if (shop.razorpay_enabled && !paySel.querySelector('option[value="razorpay"]')) {
          const rzpOpt = document.createElement("option");
          rzpOpt.value = "razorpay";
          rzpOpt.textContent = "Pay Online (Razorpay)";
          paySel.prepend(rzpOpt);
          paySel.value = "razorpay";
        }
        if (shop.upi_id && !paySel.querySelector('option[value="upi"]')) {
          const opt = document.createElement("option");
          opt.value = "upi";
          opt.textContent = "Pay by UPI";
          paySel.prepend(opt);
          if (!shop.razorpay_enabled) paySel.value = "upi";
        }
      } else {
        els.shopBadge.textContent = "Closed";
        els.shopBadge.className = "badge badge-closed";
        els.closedBanner.classList.remove("hidden");
      }
    } catch (err) {
      els.shopName.textContent = "Shop Unavailable";
      els.shopBadge.textContent = "Error";
      els.shopBadge.className = "badge badge-closed";
      showError(err.message || "Could not load shop details.");
    }
  }

  async function handleFiles(fileList) {
    clearError();
    const maxBytes = cfg.MAX_FILE_MB * 1024 * 1024;

    for (const file of Array.from(fileList)) {
      const ext = (file.name.split(".").pop() || "").toLowerCase();
      if (!cfg.ALLOWED_EXTS.includes(ext)) {
        showError(`Unsupported file type ".${ext}" (${file.name}).`);
        continue;
      }
      if (file.size === 0) {
        showError(`File "${file.name}" is empty.`);
        continue;
      }

      const item = {
        id: String(Date.now()) + Math.random().toString(36).slice(2, 7),
        themeIdx: state.files.length % 6,
        file,
        ext,
        size: file.size,
        status: "counting",
        progress: 0,
        error: null,
        mediaUrl: null,
        pageCount: 1,
        source: "exact",
        pagesKnown: true,
        options: defaultOptions(),
      };
      state.files.push(item);
      renderAll();
      processFile(item);
    }
  }

  async function requestBrowserLocation() {
    if (!navigator.geolocation) {
      throw new Error("GPS is not supported by your browser.");
    }
    if (navigator.permissions && navigator.permissions.query) {
      try {
        const perm = await navigator.permissions.query({ name: "geolocation" });
        if (perm.state === "denied") {
          throw new Error(
            "Location permission is blocked in your browser. Tap the lock/settings icon next to the address bar, set Location to Allow, and try again."
          );
        }
      } catch (e) {
        if (e.message && e.message.includes("Location permission is blocked")) throw e;
      }
    }
    return new Promise((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(
        (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
        (err) => {
          if (err && err.code === 1) {
            reject(
              new Error(
                "Location access was denied. Tap the lock/settings icon in the address bar, set Location to Allow, and try again."
              )
            );
          } else {
            reject(new Error("Could not detect your GPS location. Please turn on device location and try again."));
          }
        },
        { enableHighAccuracy: true, timeout: 10000 }
      );
    });
  }

  async function getCustomerLocation() {
    if (state.customerLoc) return state.customerLoc;
    state.customerLoc = await requestBrowserLocation();
    return state.customerLoc;
  }

  async function processFile(item) {
    try {
      if (state.shop?.geofence?.enabled) {
        await getCustomerLocation();
      }
      const countRes = await window.PageCounter.countPages(item.file, item.ext);
      item.pageCount = countRes.pageCount;
      item.source = countRes.source;
      item.pagesKnown = countRes.pagesKnown;
      item.status = "uploading";
      item.transport = "p2p";
      renderAll();

      let uploadRes = null;
      if (window.P2PClient) {
        try {
          uploadRes = await window.P2PClient.sendFile(
            cfg.API_BASE,
            state.shop.shop_id,
            item.file,
            item.ext,
            (pct) => {
              item.progress = pct;
              const bar = document.getElementById(`prog-${item.id}`);
              if (bar) bar.style.width = `${pct}%`;
            }
          );
        } catch {
          uploadRes = null; // Fall back to Cloud upload automatically
        }
      }

      if (!uploadRes) {
        const maxBytes = cfg.MAX_FILE_MB * 1024 * 1024;
        if (item.file.size > maxBytes) {
          throw new Error(
            `File is over ${cfg.MAX_FILE_MB} MB cloud limit and P2P could not connect. Please compress or split it, or try again at the shop.`
          );
        }
        item.transport = "cloud";
        item.progress = 0;
        const ticketRes = await fetch(`${cfg.API_BASE}/api/upload-ticket`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            shop_id: state.shop.shop_id,
            customer_lat: state.customerLoc ? state.customerLoc.lat : null,
            customer_lng: state.customerLoc ? state.customerLoc.lng : null,
          }),
        });
        if (!ticketRes.ok) {
          const errData = await ticketRes.json().catch(() => ({}));
          throw new Error(errData.detail || "Failed to get upload ticket");
        }
        const { ticket, upload_url } = await ticketRes.json();
        const targetUploadUrl = upload_url.startsWith("/") ? `${cfg.API_BASE}${upload_url}` : upload_url;

        uploadRes = await window.MediaClient.uploadFile(
          targetUploadUrl,
          ticket,
          item.file,
          (pct) => {
            item.progress = pct;
            const bar = document.getElementById(`prog-${item.id}`);
            if (bar) bar.style.width = `${pct}%`;
          }
        );
      }

      item.mediaUrl = uploadRes.url;
      item.progress = 100;
      item.status = "ready";
    } catch (err) {
      item.status = "error";
      item.error = err.message || "Failed to process file";
    }
    renderAll();
  }

  function removeFile(id) {
    state.files = state.files.filter((f) => f.id !== id);
    renderAll();
  }

  function renderFileList() {
    els.fileList.innerHTML = "";
    state.files.forEach((item, idx) => {
      const tIdx = item.themeIdx !== undefined ? item.themeIdx : idx % 6;
      const div = document.createElement("div");
      div.className = `file-item file-theme-${tIdx}`;
      const sizeKb = (item.size / 1024).toFixed(1);
      const statusText =
        item.status === "counting"
          ? "Reading pages..."
          : item.status === "uploading"
          ? `Sending (${item.transport === "p2p" ? "P2P" : "Cloud"} ${item.progress}%)...`
          : item.status === "ready"
          ? `${item.pageCount} page(s) (${item.source}) • ${item.transport === "p2p" ? "P2P" : "Cloud"}`
          : `Error: ${item.error}`;

      div.innerHTML = `
        <div class="file-header">
          <div>
            <div class="file-name"><span class="file-tag file-tag-${tIdx}">File ${idx + 1}</span>${escapeHtml(item.file.name)}</div>
            <div class="file-meta">${sizeKb} KB • ${escapeHtml(statusText)}</div>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" data-remove="${item.id}">Remove</button>
        </div>
        ${
          item.status === "uploading"
            ? `<div class="progress-bar"><div class="progress-fill" id="prog-${item.id}" style="width:${item.progress}%"></div></div>`
            : ""
        }
      `;
      div.querySelector("[data-remove]").addEventListener("click", () => removeFile(item.id));
      els.fileList.appendChild(div);
    });
  }

  function renderOptions() {
    const readyFiles = state.files.filter((f) => f.status === "ready");
    if (readyFiles.length === 0) {
      els.optionsSection.classList.add("hidden");
      els.priceSection.classList.add("hidden");
      els.detailsSection.classList.add("hidden");
      return;
    }

    els.optionsSection.classList.remove("hidden");
    els.priceSection.classList.remove("hidden");
    els.detailsSection.classList.remove("hidden");
    els.applyAllBtn.classList.toggle("hidden", readyFiles.length < 2);

    els.optionsList.innerHTML = "";
    readyFiles.forEach((item, idx) => {
      const tIdx = item.themeIdx !== undefined ? item.themeIdx : idx % 6;
      const card = document.createElement("div");
      card.className = `file-item file-theme-${tIdx}`;
      const o = item.options;
      card.innerHTML = `
        <div class="file-name"><span class="file-tag file-tag-${tIdx}">File ${idx + 1}</span>${escapeHtml(item.file.name)}</div>
        <div class="options-grid">
          ${
            item.source !== "exact"
              ? `<div>
                  <label>Pages (est.)</label>
                  <input type="number" min="1" max="5000" value="${item.pageCount}" data-field="pageCount" />
                </div>`
              : `<div>
                  <label>Pages</label>
                  <input type="text" value="${item.pageCount} (exact)" disabled />
                </div>`
          }
          <div>
            <label>Copies</label>
            <div class="qty-stepper">
              <button type="button" class="qty-btn" data-step-minus aria-label="Decrease copies">−</button>
              <input type="number" min="1" max="500" value="${o.copies}" data-opt="copies" />
              <button type="button" class="qty-btn" data-step-plus aria-label="Increase copies">+</button>
            </div>
          </div>
          <div>
            <label>Color</label>
            <select data-opt="color">
              <option value="bw" ${o.color === "bw" ? "selected" : ""}>B/W</option>
              <option value="color" ${o.color === "color" ? "selected" : ""}>Color</option>
            </select>
          </div>
          <div>
            <label>Sides</label>
            <select data-opt="sides">
              <option value="single" ${o.sides === "single" ? "selected" : ""}>Single-sided</option>
              <option value="double" ${o.sides === "double" ? "selected" : ""}>Double-sided</option>
            </select>
          </div>
          <div>
            <label>Paper Size</label>
            <select data-opt="paper">
              <option value="A4" ${o.paper === "A4" ? "selected" : ""}>A4</option>
              <option value="A3" ${o.paper === "A3" ? "selected" : ""}>A3</option>
              <option value="Legal" ${o.paper === "Legal" ? "selected" : ""}>Legal</option>
            </select>
          </div>
          <div>
            <label>Pages / Sheet</label>
            <select data-opt="pages_per_sheet">
              <option value="1" ${o.pages_per_sheet === 1 ? "selected" : ""}>1</option>
              <option value="2" ${o.pages_per_sheet === 2 ? "selected" : ""}>2</option>
              <option value="4" ${o.pages_per_sheet === 4 ? "selected" : ""}>4</option>
            </select>
          </div>
          <div style="grid-column: 1 / -1;">
            <label>Page Range</label>
            <input type="text" value="${escapeHtml(o.page_range)}" data-opt="page_range" placeholder="all or e.g. 1-3,5" />
          </div>
          <div class="checkbox-row">
            <label><input type="checkbox" ${o.binding ? "checked" : ""} data-opt="binding" /> Binding</label>
            <label><input type="checkbox" ${o.stapling ? "checked" : ""} data-opt="stapling" /> Stapling</label>
          </div>
        </div>
      `;

      const pageInput = card.querySelector('[data-field="pageCount"]');
      if (pageInput) {
        pageInput.addEventListener("input", (e) => {
          item.pageCount = Math.max(1, parseInt(e.target.value, 10) || 1);
          renderPrice();
        });
      }

      const copiesInput = card.querySelector('[data-opt="copies"]');
      card.querySelector("[data-step-minus]")?.addEventListener("click", () => {
        const next = Math.max(1, (Number(item.options.copies) || 1) - 1);
        item.options.copies = next;
        copiesInput.value = next;
        renderPrice();
      });
      card.querySelector("[data-step-plus]")?.addEventListener("click", () => {
        const next = Math.min(500, (Number(item.options.copies) || 1) + 1);
        item.options.copies = next;
        copiesInput.value = next;
        renderPrice();
      });

      card.querySelectorAll("[data-opt]").forEach((el) => {
        const evt = el.type === "checkbox" || el.tagName === "SELECT" ? "change" : "input";
        el.addEventListener(evt, (e) => {
          const key = e.target.dataset.opt;
          if (e.target.type === "checkbox") {
            item.options[key] = e.target.checked;
          } else if (key === "copies" || key === "pages_per_sheet") {
            item.options[key] = Math.max(1, parseInt(e.target.value, 10) || 1);
          } else {
            item.options[key] = e.target.value;
          }
          renderPrice();
        });
      });

      els.optionsList.appendChild(card);
    });

    renderPrice();
  }

  function renderPrice() {
    const readyFiles = state.files.filter((f) => f.status === "ready");
    const rates = state.shop ? state.shop.rates : {};
    let total = 0;
    let isEstimate = false;

    els.priceBreakdown.innerHTML = "";
    readyFiles.forEach((item, idx) => {
      const tIdx = item.themeIdx !== undefined ? item.themeIdx : idx % 6;
      const price = window.Pricing.calculateFilePrice(item, rates);
      total += price;
      if (item.source !== "exact") isEstimate = true;

      const row = document.createElement("div");
      row.className = "price-row";
      row.innerHTML = `
        <span><span class="file-tag file-tag-${tIdx}">File ${idx + 1}</span>${escapeHtml(item.file.name)} (${item.pageCount}p × ${item.options.copies})</span>
        <strong>₹${price.toFixed(2)}</strong>
      `;
      els.priceBreakdown.appendChild(row);
    });

    els.totalPrice.textContent = `₹${total.toFixed(2)}`;
    els.estimateNote.classList.toggle("hidden", !isEstimate);
  }

  function setActiveStep(stepIndex) {
    state.activeStep = stepIndex;
    document.querySelectorAll("#checkoutSteps .step-item").forEach((li, idx) => {
      const indicator = li.querySelector(".step-indicator");
      li.classList.toggle("is-done", idx < stepIndex);
      if (idx === stepIndex) {
        li.setAttribute("aria-current", "step");
        indicator.textContent = String(idx + 1);
      } else {
        li.removeAttribute("aria-current");
        indicator.textContent = idx < stepIndex ? "✓" : String(idx + 1);
      }
    });
  }

  function renderAll() {
    renderFileList();
    renderOptions();
    const readyCount = state.files.filter((f) => f.status === "ready").length;
    if (readyCount === 0) {
      setActiveStep(0);
    } else if (state.activeStep < 1) {
      setActiveStep(1);
    }
  }

  els.dropzone.addEventListener("click", () => els.fileInput.click());
  els.fileInput.addEventListener("change", (e) => {
    handleFiles(e.target.files);
    e.target.value = "";
  });
  els.dropzone.addEventListener("dragover", (e) => {
    e.preventDefault();
    els.dropzone.classList.add("dragover");
  });
  els.dropzone.addEventListener("dragleave", () => {
    els.dropzone.classList.remove("dragover");
  });
  els.dropzone.addEventListener("drop", (e) => {
    e.preventDefault();
    els.dropzone.classList.remove("dragover");
    handleFiles(e.dataTransfer.files);
  });

  els.applyAllBtn.addEventListener("click", () => {
    const readyFiles = state.files.filter((f) => f.status === "ready");
    if (readyFiles.length < 2) return;
    const template = readyFiles[0].options;
    for (let i = 1; i < readyFiles.length; i++) {
      readyFiles[i].options = { ...template };
    }
    renderOptions();
  });

  els.detailsSection.addEventListener("focusin", () => {
    if (state.activeStep < 2) setActiveStep(2);
  });

  els.jobForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearError();
    const readyFiles = state.files.filter((f) => f.status === "ready");
    if (readyFiles.length === 0) {
      showError("Please upload at least one file first.");
      return;
    }

    els.submitBtn.disabled = true;
    els.submitBtn.textContent = "Submitting...";

    try {
      const payload = {
        shop_id: state.shop.shop_id,
        idempotency_key: state.idempotencyKey,
        customer_name: document.getElementById("customerName").value.trim(),
        customer_phone: document.getElementById("customerPhone").value.trim(),
        notes: document.getElementById("customerNotes").value.trim(),
        payment_mode: document.getElementById("paymentMode").value,
        customer_lat: state.customerLoc ? state.customerLoc.lat : null,
        customer_lng: state.customerLoc ? state.customerLoc.lng : null,
        visit_id: state.visitId,
        files: readyFiles.map((f) => ({
          original_name: f.file.name,
          ext: f.ext,
          mime: f.file.type || "application/octet-stream",
          size: f.size,
          media_url: f.mediaUrl,
          pages_known: f.pagesKnown,
          page_count: f.pageCount,
          page_count_source: f.source,
          options: f.options,
        })),
      };

      const res = await fetch(`${cfg.API_BASE}/api/jobs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Failed to create job");

      els.mainFlow.classList.add("hidden");
      els.doneSection.classList.remove("hidden");
      setActiveStep(3);
      els.doneToken.textContent = `#${data.token_number}`;

      const statusUrl = `${window.location.origin}/status.html?job=${encodeURIComponent(data.job_id)}`;
      els.statusLink.href = `status.html?job=${encodeURIComponent(data.job_id)}`;
      const printAnother = document.getElementById("printAnotherLink");
      if (printAnother) {
        printAnother.href = `/?shop=${encodeURIComponent(state.shop.shop_id)}`;
      }
      els.qrcode.innerHTML = "";
      if (window.QRCode) {
        new window.QRCode(els.qrcode, { text: statusUrl, width: 160, height: 160 });
      }

      const upiPayBox = document.getElementById("upiPayBox");
      if (payload.payment_mode === "upi" && data.upi_id) {
        const amt = Number(data.total_price).toFixed(2);
        const upiUri = `https://upi.dhyey.cc/upi_pay?upi=${encodeURIComponent(data.upi_id)}-${amt}`;
        document.getElementById("upiAmountLabel").textContent = `₹${amt}`;
        const upiLink = document.getElementById("upiDeepLink");
        upiLink.href = upiUri;
        upiLink.target = "_blank";
        upiLink.rel = "noopener";
        const upiQrEl = document.getElementById("upiQr");
        upiQrEl.innerHTML = "";
        if (window.QRCode) {
          new window.QRCode(upiQrEl, { text: upiUri, width: 160, height: 160 });
        }
        upiPayBox.classList.remove("hidden");

        const proofInput = document.getElementById("doneProofInput");
        const proofStatus = document.getElementById("doneProofStatus");
        if (proofInput) {
          proofInput.onchange = async (evt) => {
            const file = evt.target.files?.[0];
            if (!file) return;
            proofStatus.textContent = "Uploading screenshot...";
            try {
              const tRes = await fetch(`${cfg.API_BASE}/api/upload-ticket`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  shop_id: state.shop.shop_id,
                  customer_lat: state.customerLoc ? state.customerLoc.lat : null,
                  customer_lng: state.customerLoc ? state.customerLoc.lng : null,
                }),
              });
              if (!tRes.ok) throw new Error("Could not get upload ticket");
              const { ticket, upload_url } = await tRes.json();
              const targetUrl = upload_url.startsWith("/") ? `${cfg.API_BASE}${upload_url}` : upload_url;
              const up = await window.MediaClient.uploadFile(targetUrl, ticket, file);
              const pRes = await fetch(`${cfg.API_BASE}/api/jobs/${encodeURIComponent(data.job_id)}/payment-proof`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ screenshot_url: up.url }),
              });
              if (!pRes.ok) throw new Error("Failed to attach screenshot");
              proofStatus.textContent = "Payment screenshot sent to shop ✓";
              proofStatus.style.color = "#059669";
            } catch (err) {
              proofStatus.textContent = err.message || "Failed to upload screenshot";
              proofStatus.style.color = "#dc2626";
            }
          };
        }
      } else {
        upiPayBox.classList.add("hidden");
      }

      if (payload.payment_mode === "razorpay" && window.Razorpay) {
        try {
          const orderRes = await fetch(`${cfg.API_BASE}/api/payments/razorpay/order`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ job_id: data.job_id }),
          });
          if (orderRes.ok) {
            const ord = await orderRes.json();
            const rzp = new window.Razorpay({
              key: ord.key_id,
              amount: ord.amount_paise,
              currency: ord.currency,
              name: data.shop_name || "PrintShop",
              description: `Print Job #${data.token_number}`,
              order_id: ord.order_id,
              handler: () => {
                window.location.href = `status.html?job=${encodeURIComponent(data.job_id)}`;
              },
            });
            rzp.open();
          }
        } catch {
          // Customer can still check status or pay at counter
        }
      }
    } catch (err) {
      showError(err.message || "Could not submit job.");
      els.submitBtn.disabled = false;
      els.submitBtn.textContent = "Submit Print Job";
    }
  });

  initShop();
})();
