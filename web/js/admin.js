(function () {
  const cfg = window.APP_CONFIG;
  let adminSecret = window.sessionStorage.getItem("PRINTSHOP_ADMIN_SECRET") || "";

  const els = {
    alert: document.getElementById("adminAlert"),
    info: document.getElementById("adminInfo"),
    loginCard: document.getElementById("adminLoginCard"),
    loginForm: document.getElementById("adminLoginForm"),
    dashboard: document.getElementById("adminDashboard"),
    refreshBtn: document.getElementById("adminRefreshBtn"),
    cleanupBtn: document.getElementById("adminCleanupBtn"),
    logoutBtn: document.getElementById("adminLogoutBtn"),
    kpiGrid: document.getElementById("kpiGrid"),
    shopsBody: document.getElementById("shopsTableBody"),
    jobsBody: document.getElementById("jobsTableBody"),
    createShopForm: document.getElementById("createShopForm"),
  };

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function showError(msg) {
    els.alert.textContent = msg;
    els.alert.classList.remove("hidden");
  }

  function showInfo(msg) {
    els.info.textContent = msg;
    els.info.classList.remove("hidden");
  }

  function clearBanners() {
    els.alert.classList.add("hidden");
    els.info.classList.add("hidden");
  }

  async function apiFetch(method, path, body = null) {
    const res = await fetch(`${cfg.API_BASE}${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        "X-Admin-Secret": adminSecret,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.detail || `HTTP ${res.status}`);
    }
    return data;
  }

  async function loadAll() {
    clearBanners();
    try {
      const [overview, shopsRes, jobsRes] = await Promise.all([
        apiFetch("GET", "/api/admin/overview"),
        apiFetch("GET", "/api/admin/shops"),
        apiFetch("GET", "/api/admin/jobs?limit=50"),
      ]);

      els.loginCard.classList.add("hidden");
      els.dashboard.classList.remove("hidden");
      els.refreshBtn.classList.remove("hidden");
      els.cleanupBtn.classList.remove("hidden");
      els.logoutBtn.classList.remove("hidden");

      els.kpiGrid.innerHTML = `
        <div class="kpi-card"><div class="file-meta">Shops (Open)</div><div class="kpi-val">${overview.total_shops} (${overview.open_shops})</div></div>
        <div class="kpi-card"><div class="file-meta">Jobs Today / Total</div><div class="kpi-val">${overview.today_jobs} / ${overview.total_jobs}</div></div>
        <div class="kpi-card"><div class="file-meta">Total Pages Printed</div><div class="kpi-val">${overview.total_pages}</div></div>
        <div class="kpi-card"><div class="file-meta">Total Revenue</div><div class="kpi-val">₹${Number(overview.total_revenue).toFixed(2)}</div></div>
        <div class="kpi-card"><div class="file-meta">Scans / Returned</div><div class="kpi-val">${overview.total_visits} / ${overview.bounced_visits}</div></div>
      `;

      els.shopsBody.innerHTML = (shopsRes.shops || [])
        .map(
          (s) => `
          <tr>
            <td><strong>${escapeHtml(s.name)}</strong><div class="file-meta">${escapeHtml(s.shop_id)}</div></td>
            <td>${escapeHtml(s.area || "-")}<div class="file-meta">${escapeHtml(s.owner_phone)}</div></td>
            <td><span class="badge ${s.is_open ? "badge-open" : "badge-closed"}">${s.is_open ? "Open" : "Closed"}</span></td>
            <td>${s.jobs_count}</td>
            <td><strong>₹${Number(s.revenue || 0).toFixed(2)}</strong></td>
            <td>
              <div class="row-actions">
                <button class="btn btn-secondary btn-sm" data-toggle="${escapeHtml(s.shop_id)}" data-open="${!s.is_open}">${s.is_open ? "Close" : "Open"}</button>
                <button class="btn btn-primary btn-sm" data-pair="${escapeHtml(s.shop_id)}">New Pair Code</button>
                <button class="btn btn-secondary btn-sm" data-revoke="${escapeHtml(s.shop_id)}">Revoke PC</button>
                <button class="btn btn-secondary btn-sm" style="background:#fee2e2;color:#991b1b;" data-del="${escapeHtml(s.shop_id)}">Delete</button>
              </div>
            </td>
          </tr>
        `
        )
        .join("");

      els.jobsBody.innerHTML = (jobsRes.jobs || [])
        .map(
          (j) => `
          <tr>
            <td><strong>#${j.token_number}</strong></td>
            <td>${escapeHtml(j.shop_id)}</td>
            <td>${escapeHtml(j.customer_name)}<div class="file-meta">${escapeHtml(j.customer_phone)}</div></td>
            <td><span class="badge ${j.status === "ready" || j.status === "collected" ? "badge-open" : j.status === "rejected" || j.status === "failed" ? "badge-closed" : "badge-warn"}">${escapeHtml(j.status)}</span></td>
            <td>${escapeHtml(j.payment?.mode || "counter")} (${escapeHtml(j.payment?.status || "pending")})</td>
            <td>₹${Number(j.total_price || 0).toFixed(2)}</td>
            <td>${escapeHtml(j.reject_reason || j.notes || "-")}</td>
          </tr>
        `
        )
        .join("");

      bindShopActions();
    } catch (err) {
      if (String(err.message).includes("401") || err.message === "Unauthorized") {
        window.sessionStorage.removeItem("PRINTSHOP_ADMIN_SECRET");
        adminSecret = "";
        els.loginCard.classList.remove("hidden");
        els.dashboard.classList.add("hidden");
      }
      showError(err.message || "Failed to load admin data");
    }
  }

  function bindShopActions() {
    els.shopsBody.querySelectorAll("[data-toggle]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        await apiFetch("PATCH", `/api/admin/shops/${encodeURIComponent(btn.dataset.toggle)}`, {
          is_open: btn.dataset.open === "true",
        });
        loadAll();
      });
    });

    els.shopsBody.querySelectorAll("[data-pair]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const res = await apiFetch("PATCH", `/api/admin/shops/${encodeURIComponent(btn.dataset.pair)}`, {
          reset_pairing: true,
        });
        showInfo(`New 24h pairing code for ${btn.dataset.pair}: ${res.pairing_code}`);
      });
    });

    els.shopsBody.querySelectorAll("[data-revoke]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        await apiFetch("PATCH", `/api/admin/shops/${encodeURIComponent(btn.dataset.revoke)}`, {
          revoke_device: true,
        });
        showInfo(`Revoked desktop device key for ${btn.dataset.revoke}.`);
      });
    });

    els.shopsBody.querySelectorAll("[data-del]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!window.confirm(`Delete shop "${btn.dataset.del}"?`)) return;
        await apiFetch("DELETE", `/api/admin/shops/${encodeURIComponent(btn.dataset.del)}`);
        loadAll();
      });
    });
  }

  els.loginForm.addEventListener("submit", (e) => {
    e.preventDefault();
    adminSecret = document.getElementById("adminSecretInput").value.trim();
    window.sessionStorage.setItem("PRINTSHOP_ADMIN_SECRET", adminSecret);
    loadAll();
  });

  els.createShopForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearBanners();
    try {
      const res = await apiFetch("POST", "/api/admin/shops", {
        shop_id: document.getElementById("newShopId").value.trim(),
        name: document.getElementById("newShopName").value.trim(),
        area: document.getElementById("newShopArea").value.trim(),
        owner_phone: document.getElementById("newShopPhone").value.trim(),
        upi_id: document.getElementById("newShopUpi").value.trim(),
      });
      showInfo(`Shop "${res.shop_id}" ready! Pairing Code: ${res.pairing_code} | Customer URL: ${window.location.origin}${res.qr_path}`);
      els.createShopForm.reset();
      loadAll();
    } catch (err) {
      showError(err.message);
    }
  });

  els.refreshBtn.addEventListener("click", loadAll);
  els.cleanupBtn.addEventListener("click", async () => {
    const res = await apiFetch("POST", "/api/admin/cleanup-now");
    showInfo(`Cleanup finished: expired ${res.expired_jobs} job(s).`);
    loadAll();
  });
  els.logoutBtn.addEventListener("click", () => {
    window.sessionStorage.removeItem("PRINTSHOP_ADMIN_SECRET");
    adminSecret = "";
    window.location.reload();
  });

  if (adminSecret) loadAll();
})();
