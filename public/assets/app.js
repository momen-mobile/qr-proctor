const REPORT_TYPES = {
  FULL_EXAM: "Full Attendance Report",
  BUILDING: "Report by Building",
  ROOM: "Report by Room",
  SENIOR: "Report by Senior",
  MISSING: "Missing / Absent Proctors",
  PENDING: "Pending Requests",
  REJECTED: "Rejected Requests",
  REPLACEMENTS: "Replacements Log",
  MANUAL: "Manual Entries",
  AUDIT: "Audit Log",
};

const STATUS = {
  NOT_REQUESTED: ["Not Checked In", ""],
  PENDING_APPROVAL: ["Pending Approval", "warn"],
  PRESENT_APPROVED: ["Present", "ok"],
  MANUALLY_ADDED_APPROVED: ["Manual Entry", "blue"],
  REJECTED: ["Rejected", "bad"],
  ABSENT: ["Absent", "bad"],
};

const state = {
  csrf: null,
  user: null,
  lookups: null,
  dashboard: null,
  board: null,
  shareRoom: null,
  boardQuery: "",
  boardBuildingId: "",
  currentQr: null,
  qrTimer: null,
  refreshInFlight: false,
  reportRows: [],
  accounts: null,
  activeExamId: null,
};

const $ = (id) => document.getElementById(id);

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function toast(message, type = "") {
  const el = $("toast");
  el.textContent = message;
  el.className = `toast show ${type}`;
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => {
    el.className = "toast";
  }, 3600);
}

function openAppDialog({
  icon = "ℹ️",
  tone = "",
  title = "Confirm",
  subtitle = "",
  fields = [],
  confirmText = "Confirm",
  confirmTone = "teal",
} = {}) {
  return new Promise((resolve) => {
    const modal = $("appDialogModal");
    if (!modal) return resolve(null);
    $("appDialogIcon").textContent = icon;
    $("appDialogIcon").className = `app-dialog-icon ${tone}`.trim();
    $("appDialogTitle").textContent = t(title);
    $("appDialogSub").textContent = subtitle ? t(subtitle) : "";
    $("appDialogSub").hidden = !subtitle;
    $("appDialogCancelBtn").textContent = t("Cancel");
    const confirmBtn = $("appDialogConfirmBtn");
    confirmBtn.textContent = t(confirmText);
    confirmBtn.className = `btn ${confirmTone}`.trim();

    const fieldsEl = $("appDialogFields");
    fieldsEl.innerHTML = fields
      .map(
        (f) => `<div class="field">
          <label for="dlg-${escapeHtml(f.name)}">${escapeHtml(t(f.label))}</label>
          <input id="dlg-${escapeHtml(f.name)}" name="${escapeHtml(f.name)}" type="${escapeHtml(f.type || "text")}"
                 value="${escapeHtml(f.value || "")}" placeholder="${escapeHtml(t(f.placeholder || ""))}"
                 ${f.required ? "required" : ""} ${f.minlength ? `minlength="${f.minlength}"` : ""}>
        </div>`,
      )
      .join("");

    const cleanup = (result) => {
      modal.hidden = true;
      $("appDialogForm").onsubmit = null;
      $("appDialogCancelBtn").onclick = null;
      modal.onclick = null;
      document.removeEventListener("keydown", onKey);
      resolve(result);
    };

    const onKey = (e) => {
      if (e.key === "Escape") cleanup(null);
    };
    document.addEventListener("keydown", onKey);
    $("appDialogCancelBtn").onclick = () => cleanup(null);
    modal.onclick = (e) => {
      if (e.target === modal) cleanup(null);
    };
    $("appDialogForm").onsubmit = (e) => {
      e.preventDefault();
      const out = {};
      for (const f of fields) {
        const inp = document.getElementById(`dlg-${f.name}`);
        out[f.name] = inp ? inp.value : "";
      }
      cleanup(out);
    };

    modal.hidden = false;
    const firstInput = fieldsEl.querySelector("input");
    setTimeout(() => {
      if (firstInput) firstInput.focus();
      else confirmBtn.focus();
    }, 30);
  });
}

function statusBadge(status) {
  const [label, tone] = STATUS[status] || [status || "—", ""];
  return `<span class="badge ${tone}">${escapeHtml(t(label))}</span>`;
}

async function api(path, options = {}) {
  const method = (options.method || "GET").toUpperCase();
  const headers = { ...(options.headers || {}) };
  let body = options.body;
  const isForm = body instanceof FormData;
  if (body !== undefined && !isForm && typeof body !== "string") {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(body);
  }
  if (method !== "GET" && method !== "HEAD" && state.csrf) {
    headers["X-CSRF-Token"] = state.csrf;
  }

  const res = await fetch(path, {
    method,
    credentials: "same-origin",
    headers,
    body,
  });

  const contentType = res.headers.get("Content-Type") || "";
  const data = contentType.includes("application/json")
    ? await res.json()
    : await res.text();

  if (!res.ok) {
    const error = new Error((data && data.error) || `Request failed (${res.status})`);
    error.status = res.status;
    error.code = data && data.code;
    if (res.status === 401) showLogin();
    throw error;
  }
  return data;
}

function showLogin() {
  stopQrTimer();
  $("appView").hidden = true;
  $("loginView").hidden = false;
  $("loginView").style.display = "";
}

function showApp() {
  $("loginView").hidden = true;
  $("loginView").style.display = "none";
  $("appView").hidden = false;
}

function renderSelectOptions(el, options, preferredValue = "") {
  const current = preferredValue || el.value;
  el.innerHTML = "";
  for (const item of options) {
    const opt = document.createElement("option");
    opt.value = item.value;
    opt.textContent = item.label;
    el.appendChild(opt);
  }
  if (current && options.some((o) => o.value === current)) {
    el.value = current;
  } else if (options.length > 0) {
    el.selectedIndex = 0;
  }
}

const SEARCHABLE_SELECT_IDS = new Set([
  "roomSelect",
  "reassignProctor",
  "reassignRoom",
  "replacementRoom",
  "replacementProctor",
  "reportBuilding",
  "reportRoom",
  "reportSenior",
  "accountsBuilding",
]);

function syncSearchSelect(el) {
  if (!el || !el._sselect) return;
  const { trigger, renderMenu } = el._sselect;
  const selected = el.options[el.selectedIndex];
  trigger.querySelector(".sselect-label").textContent = selected ? selected.textContent : "Select...";
  if (!el._sselect.menu.hidden) renderMenu();
}

function attachSelectSearch(el) {
  if (!el || !SEARCHABLE_SELECT_IDS.has(el.id) || el.dataset.searchAttached === "1") return;
  el.dataset.searchAttached = "1";

  const wrap = document.createElement("div");
  wrap.className = "sselect";
  el.parentNode.insertBefore(wrap, el);
  el.classList.add("sselect-native");
  el.tabIndex = -1;
  wrap.appendChild(el);

  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className = "sselect-trigger";
  trigger.innerHTML = `<span class="sselect-label">—</span><span class="sselect-arrow">▾</span>`;
  wrap.appendChild(trigger);

  const menu = document.createElement("div");
  menu.className = "sselect-menu";
  menu.hidden = true;

  const searchInput = document.createElement("input");
  searchInput.type = "search";
  searchInput.className = "sselect-search";
  searchInput.placeholder = t("Search list...");
  searchInput.setAttribute("aria-label", "Search");
  menu.appendChild(searchInput);

  const list = document.createElement("div");
  list.className = "sselect-list";
  menu.appendChild(list);
  wrap.appendChild(menu);

  function renderMenu() {
    const q = searchInput.value.trim().toLowerCase();
    const all = el._allOptions || [];
    const filtered = q ? all.filter((o) => o.value === "" || o.label.toLowerCase().includes(q)) : all;
    const cur = el.value;
    if (!filtered.length) {
      list.innerHTML = `<div class="sselect-empty">${escapeHtml(t("No data available"))}</div>`;
      return;
    }
    list.innerHTML = filtered
      .map(
        (o) =>
          `<button type="button" class="sselect-opt${o.value === cur ? " active" : ""}" data-val="${escapeHtml(o.value)}">${escapeHtml(o.label)}</button>`,
      )
      .join("");
  }

  function closeMenu() {
    menu.hidden = true;
    wrap.classList.remove("open");
  }

  trigger.addEventListener("click", (e) => {
    e.stopPropagation();
    const willOpen = menu.hidden;
    document.querySelectorAll(".sselect.open").forEach((other) => {
      if (other !== wrap) {
        other.classList.remove("open");
        const m = other.querySelector(".sselect-menu");
        if (m) m.hidden = true;
      }
    });
    if (willOpen) {
      searchInput.value = "";
      searchInput.placeholder = t("Search list...");
      renderMenu();
      menu.hidden = false;
      wrap.classList.add("open");
      setTimeout(() => searchInput.focus(), 10);
    } else {
      closeMenu();
    }
  });

  searchInput.addEventListener("input", renderMenu);
  searchInput.addEventListener("click", (e) => e.stopPropagation());

  list.addEventListener("click", (e) => {
    const optBtn = e.target.closest(".sselect-opt");
    if (!optBtn) return;
    const val = optBtn.dataset.val ?? "";
    const changed = el.value !== val;
    el.value = val;
    closeMenu();
    syncSearchSelect(el);
    if (changed) el.dispatchEvent(new Event("change", { bubbles: true }));
  });

  el.addEventListener("change", () => syncSearchSelect(el));
  document.addEventListener("click", (e) => {
    if (!wrap.contains(e.target)) closeMenu();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !menu.hidden) closeMenu();
  });

  el._sselect = { wrap, trigger, menu, searchInput, list, renderMenu };
}

function fillSelect(el, items, valueFn, labelFn, placeholder = null) {
  if (!el) return;
  attachSelectSearch(el);
  const current = el.value;
  const options = [];
  if (placeholder !== null) {
    options.push({ value: "", label: placeholder });
  }
  for (const item of items || []) {
    options.push({ value: String(valueFn(item)), label: String(labelFn(item)) });
  }
  el._allOptions = options;
  renderSelectOptions(el, options, current);
  syncSearchSelect(el);
}

function optionHtml(items, valueFn, labelFn) {
  return (items || [])
    .map((item) => `<option value="${escapeHtml(valueFn(item))}">${escapeHtml(labelFn(item))}</option>`)
    .join("");
}

function fmtTime(value) {
  if (!value || value === "-") return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString("en-GB", { hour12: false });
}

async function init() {
  bindEvents();
  try {
    const me = await api("/api/auth/me");
    state.csrf = me.csrf_token;
    state.user = me.user;
    await enterApp();
  } catch {
    showLogin();
  }
}

function t(s) {
  return window.EST_I18N ? window.EST_I18N.t(s) : s;
}

function loaderHtml(text = "Loading...") {
  return `<div class="loader-box"><div class="spinner"></div><span>${escapeHtml(t(text))}</span></div>`;
}

async function enterApp() {
  showApp();
  $("userName").textContent = state.user.full_name || state.user.username;
  $("userRole").textContent = state.user.role === "ADMIN" ? "Admin" : "Senior";
  const isAdmin = state.user.role === "ADMIN";
  document.querySelectorAll("[data-admin]").forEach((el) => {
    el.hidden = !isAdmin;
  });
  $("boardGrid").innerHTML = loaderHtml("Loading rooms board...");
  await loadLookups();
  await loadBoard();
  if (!window._boardAutoPoll) {
    const syncActivePanel = () => {
      if (document.hidden || !state.user) return;
      if (document.getElementById("panel-board")?.classList.contains("active")) {
        loadBoard({ silent: true }).catch(() => {});
      } else if (document.getElementById("panel-room")?.classList.contains("active") && $("sessionSelect")?.value && $("roomSelect")?.value) {
        loadRoom().catch(() => {});
      } else if (document.getElementById("panel-print-sheets")?.classList.contains("active") && state.printSheets && !state.psReorderInFlight) {
        loadPrintSheets(null, { silent: true }).catch(() => {});
      }
    };
    window._boardAutoPoll = setInterval(syncActivePanel, 15000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) syncActivePanel(); });
    window.addEventListener("focus", syncActivePanel);
  }
  // Heavy tabs (accounts, print-sheets, replacements, import batches) lazy-load on first visit for fast startup.
}

function bindEvents() {
  $("loginForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const errorEl = $("loginError");
    errorEl.hidden = true;
    const btn = $("loginBtn");
    btn.disabled = true;
    btn.textContent = "Signing in...";
    try {
      const res = await api("/api/auth/login", {
        method: "POST",
        body: {
          username: $("username").value.trim(),
          password: $("password").value,
        },
      });
      state.csrf = res.csrf_token;
      state.user = res.user;
      await enterApp();
      toast("Signed in successfully", "ok");
    } catch (err) {
      errorEl.textContent = err.message;
      errorEl.hidden = false;
    } finally {
      btn.disabled = false;
      btn.textContent = "Sign In";
    }
  });

  $("logoutBtn").addEventListener("click", async () => {
    try {
      await api("/api/auth/logout", { method: "POST" });
    } catch {
      // Session may already be gone.
    }
    state.csrf = null;
    state.user = null;
    state.lookups = null;
    state.dashboard = null;
    $("password").value = "";
    showLogin();
    toast("Signed out");
  });

  document.querySelectorAll(".tab").forEach((tab) => {
    tab.addEventListener("click", () => activateTab(tab.dataset.tab));
  });

  $("globalRoundSelect")?.addEventListener("change", (e) => {
    switchGlobalRound(Number(e.target.value || 0) || null).catch((err) => toast(err.message, "error"));
  });

  $("loadRoomBtn").addEventListener("click", () => loadRoom().catch((err) => toast(err.message, "error")));
  $("changeRoomBtn")?.addEventListener("click", () => {
    const card = $("roomPickerCard");
    if (card) card.hidden = !card.hidden;
  });
  $("downloadTemplateBtn")?.addEventListener("click", () => downloadExcelTemplate().catch((err) => toast(err.message, "error")));
  $("boardRefreshBtn").addEventListener("click", () => loadBoard());
  $("boardPrintBtn").addEventListener("click", () => printBoardQr());
  $("boardSession").addEventListener("change", () => {
    $("sessionSelect").value = $("boardSession").value;
    fillRoomSelect($("roomSelect"), $("sessionSelect").value);
    loadBoard();
  });
  $("boardSearch").addEventListener("input", () => {
    state.boardQuery = $("boardSearch").value || "";
    renderBoard();
  });
  $("boardBuilding").addEventListener("change", () => {
    state.boardBuildingId = $("boardBuilding").value || "";
    renderBoard();
  });
  $("boardSummary").addEventListener("click", (e) => {
    const chip = e.target.closest("[data-board-filter]");
    if (!chip) return;
    const key = chip.dataset.boardFilter || "ALL";
    state.boardFilter = state.boardFilter === key && key !== "ALL" ? "ALL" : key;
    renderBoard();
  });
  $("boardGrid").addEventListener("click", (event) => {
    if (event.target.closest("[data-retry]")) {
      loadBoard();
      return;
    }
    const shareBtn = event.target.closest("[data-share]");
    if (shareBtn) {
      event.stopPropagation();
      openShare(Number(shareBtn.dataset.share));
      return;
    }
    const target = event.target.closest("[data-room]");
    if (!target) return;
    openBoardRoom(Number(target.dataset.room)).catch((err) => toast(err.message, "error"));
  });
  $("boardGrid").addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    const target = event.target.closest("[data-room]");
    if (!target || event.target.closest("[data-share]")) return;
    event.preventDefault();
    openBoardRoom(Number(target.dataset.room)).catch((err) => toast(err.message, "error"));
  });
  $("shareCloseBtn").addEventListener("click", closeShare);
  $("shareModal").addEventListener("click", (event) => {
    if (event.target.id === "shareModal") closeShare();
  });
  $("shareTargets").addEventListener("click", (event) => {
    const btn = event.target.closest("[data-target]");
    if (!btn || btn.disabled) return;
    const room = state.shareRoom;
    if (!room) return;
    const target = shareTargetsFor(room)[Number(btn.dataset.target)];
    if (!target || !target.phone) return;
    const url = `https://wa.me/${target.phone}?text=${encodeURIComponent(shareTextFor(room))}`;
    window.open(url, "_blank", "noopener");
    closeShare();
  });
  $("shareDownloadBtn").addEventListener("click", () => downloadRoomQr());
  $("sessionSelect").addEventListener("change", () => {
    state.dashboard = null;
    $("roomPanel").hidden = true;
    fillRoomSelect($("roomSelect"), $("sessionSelect").value);
  });
  $("roomSelect").addEventListener("change", () => {
    state.dashboard = null;
    $("roomPanel").hidden = true;
  });
  $("replacementSession").addEventListener("change", () => {
    if (state.user?.role === "SENIOR") {
      fillRoomSelect($("replacementRoom"), $("replacementSession").value);
    }
  });

  $("startBtn").addEventListener("click", () => startAttendance().catch((err) => toast(err.message, "error")));
  $("refreshQrBtn").addEventListener("click", () => refreshQr(false).catch((err) => toast(err.message, "error")));
  $("closeBtn").addEventListener("click", () => closeAttendance().catch((err) => toast(err.message, "error")));
  $("copyLinkBtn").addEventListener("click", async () => {
    const link = $("checkinLink").value;
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      toast("Link copied", "ok");
    } catch {
      $("checkinLink").select();
      toast("Press Ctrl+C to copy link");
    }
  });
  $("printQrBtn").addEventListener("click", () => printRoomQr());

  $("rosterBody").addEventListener("click", (event) => {
    const button = event.target.closest("button[data-action]");
    if (!button) return;
    const action = button.dataset.action;
    const id = Number(button.dataset.id);
    const proctorId = Number(button.dataset.proctor);
    if (action === "approve") reviewAttendance(id, "APPROVE").catch((err) => toast(err.message, "error"));
    if (action === "reject") reviewAttendance(id, "REJECT").catch((err) => toast(err.message, "error"));
    if (action === "manual") manualAttendance(proctorId).catch((err) => toast(err.message, "error"));
    if (action === "replacement") requestReplacementFor(proctorId).catch((err) => toast(err.message, "error"));
    if (action === "excuse") openExcuse(Number(button.dataset.assignment));
    if (action === "depart") markRoomDeparture(proctorId, "DEPART").catch((err) => toast(err.message, "error"));
    if (action === "undo-depart") markRoomDeparture(proctorId, "RESET_DEPART").catch((err) => toast(err.message, "error"));
  });

  $("reassignForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      await api("/api/assignments/reassign", {
        method: "POST",
        body: {
          session_id: Number($("reassignSession").value),
          proctor_id: Number($("reassignProctor").value),
          new_room_id: Number($("reassignRoom").value),
          role_in_room: $("reassignRole").value.trim() || "Proctor",
          reason: $("reassignReason").value.trim() || "Dynamic adjustment",
        },
      });
      toast("Reassignment completed", "ok");
      if (state.dashboard) await loadRoom();
    } catch (err) {
      toast(err.message, "error");
    }
  });

  $("replacementForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      await api("/api/replacements", {
        method: "POST",
        body: {
          session_id: Number($("replacementSession").value),
          room_id: Number($("replacementRoom").value),
          missing_proctor_id: Number($("replacementProctor").value),
          reason: $("replacementReason").value.trim(),
        },
      });
      toast("Replacement request submitted", "ok");
      $("replacementReason").value = "";
      await loadReplacements();
    } catch (err) {
      toast(err.message, "error");
    }
  });

  $("reloadReplacementsBtn").addEventListener("click", () => loadReplacements().catch((err) => toast(err.message, "error")));
  $("replacementsList").addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-approve]");
    if (!button) return;
    const id = Number(button.dataset.approve);
    const select = document.querySelector(`[data-replacement-for="${id}"]`);
    const notes = document.querySelector(`[data-notes-for="${id}"]`);
    if (!select || !select.value) return toast("Select a replacement proctor first", "error");
    try {
      await api("/api/replacements/approve", {
        method: "POST",
        body: {
          replacement_request_id: id,
          replacement_proctor_id: Number(select.value),
          resolution_notes: notes ? notes.value.trim() : "",
        },
      });
      toast("Replacement approved", "ok");
      await loadReplacements();
    } catch (err) {
      toast(err.message, "error");
    }
  });

  $("reportForm").addEventListener("submit", (event) => {
    event.preventDefault();
    loadReport().catch((err) => toast(err.message, "error"));
  });
  $("downloadReportBtn").addEventListener("click", () => downloadReport().catch((err) => toast(err.message, "error")));
  $("reportBuilding").addEventListener("change", () => populateReportRooms());
  $("reloadBatchesBtn").addEventListener("click", () => loadBatches().catch((err) => toast(err.message, "error")));
  if ($("cloneCenterForm")) {
    $("cloneCenterForm").addEventListener("submit", async (event) => {
      event.preventDefault();
      const srcId = Number($("cloneSourceRound").value);
      const tgtId = Number($("cloneTargetRound").value);
      const bId = Number($("cloneBuilding").value);
      if (!srcId || !tgtId || !bId) return toast("Select source round, center, and target round", "error");
      if (srcId === tgtId) return toast("Source and target rounds must be different", "error");
      const btn = $("cloneCenterBtn");
      btn.disabled = true;
      try {
        const res = await api("/api/rounds/clone-center", {
          method: "POST",
          body: {
            source_examination_id: srcId,
            target_examination_id: tgtId,
            building_id: bId,
            exam_date: $("cloneExamDate").value || "",
            clear_names_and_phones: $("cloneClearPeople").checked,
            keep_head_and_seniors: $("cloneKeepHeads").checked,
          },
        });
        state.printSheets = null;
        await loadLookups();
        $("cloneCenterResult").innerHTML =
          `✅ <strong>${escapeHtml(res.building_name)}</strong> → <strong>${escapeHtml(res.target_round_name)}</strong> (${res.cloned_rows} slots, ${res.sessions_created} sessions)`;
        toast(`Cloned ${res.building_name} (${res.cloned_rows} slots)`, "ok");
      } catch (err) {
        toast(err.message, "error");
      } finally {
        btn.disabled = false;
      }
    });
  }
  $("reloadAccountsBtn").addEventListener("click", () => loadAccounts().catch((err) => toast(err.message, "error")));
  $("printAccountsBtn").addEventListener("click", () => printAccounts());
  $("accountsBuilding").addEventListener("change", () => renderAccounts());
  $("accountsSession").addEventListener("change", () => renderAccounts());
  $("accountsSearch").addEventListener("input", () => renderAccounts());

  if ($("printSheetsReloadBtn")) {
    $("printSheetsReloadBtn").addEventListener("click", () => loadPrintSheets(ensurePsState().roundId).catch((err) => toast(err.message, "error")));
    if ($("psRoundSelect")) {
      $("psRoundSelect").addEventListener("change", (e) => {
        const rid = Number(e.target.value || 0) || null;
        ensurePsState().sheetKey = "ALL";
        switchGlobalRound(rid, { fromPrintSheets: true }).catch((err) => toast(err.message, "error"));
      });
    }
    if ($("psAddRoundBtn")) {
      $("psAddRoundBtn").addEventListener("click", () => createNewRound().catch((err) => toast(err.message, "error")));
    }
    if ($("psRenameRoundBtn")) {
      $("psRenameRoundBtn").addEventListener("click", () => renameCurrentRound().catch((err) => toast(err.message, "error")));
    }
    $("psSearch").addEventListener("input", () => {
      ensurePsState().highlightAssignmentId = null;
      renderPrintSidebar();
      renderPrintWorkspace();
    });
    $("psFilterPills").addEventListener("click", (e) => {
      const pill = e.target.closest("[data-ps-filter]");
      if (!pill) return;
      document.querySelectorAll("#psFilterPills .ps-filter-pill").forEach((p) => p.classList.remove("active"));
      pill.classList.add("active");
      state.ps.filter = pill.dataset.psFilter || "ALL";
      renderPrintSidebar();
    });
    $("psCentersList").addEventListener("click", (e) => {
      const personItem = e.target.closest("[data-ps-jump]");
      if (personItem) {
        const ps = ensurePsState();
        ps.buildingId = Number(personItem.dataset.psBuilding);
        ps.cat = personItem.dataset.psCat || "EST1";
        ps.sheetKey = personItem.dataset.psJump || "ALL";
        ps.highlightAssignmentId = Number(personItem.dataset.psAssignment || 0) || null;
        renderPrintSidebar();
        renderPrintWorkspace();
        return;
      }
      const item = e.target.closest("[data-ps-center]");
      if (!item) return;
      selectPrintCenter(Number(item.dataset.psCenter));
    });
    $("psCatTabs").addEventListener("click", (e) => {
      const tab = e.target.closest("[data-ps-cat]");
      if (!tab) return;
      state.ps.cat = tab.dataset.psCat;
      state.ps.sheetKey = "ALL";
      renderPrintWorkspace();
    });
    $("psSheetTabs").addEventListener("click", (e) => {
      const tab = e.target.closest("[data-ps-sheet]");
      if (!tab) return;
      state.ps.sheetKey = tab.dataset.psSheet;
      renderPrintWorkspace();
    });
    if ($("psIncludeQrToggle")) {
      const savedQr = localStorage.getItem("est_print_include_qr");
      const initialQr = savedQr === null ? true : savedQr === "1";
      $("psIncludeQrToggle").checked = initialQr;
      $("printSheetsWrapper")?.classList.toggle("ps-no-qr", !initialQr);
      $("psIncludeQrToggle").addEventListener("change", (e) => {
        const show = Boolean(e.target.checked);
        try { localStorage.setItem("est_print_include_qr", show ? "1" : "0"); } catch {}
        $("printSheetsWrapper")?.classList.toggle("ps-no-qr", !show);
      });
    }
    $("printCurrentSheetBtn").addEventListener("click", () => triggerPaperPrint("SHEET"));
    $("printCenterSheetsBtn").addEventListener("click", () => triggerPaperPrint("CENTER"));
    if ($("printSheetsAddBtn")) {
      $("printSheetsAddBtn").addEventListener("click", () => openPsRowModal(null));
    }
    $("printSheetsWrapper").addEventListener("keydown", (e) => {
      if (e.key === "Enter" && (e.target.matches("[data-ps-inline]") || e.target.matches("[data-ps-meta]"))) {
        e.preventDefault();
        e.target.blur();
      }
    });
    $("printSheetsWrapper").addEventListener("focusout", (e) => {
      const cell = e.target.closest("[data-ps-inline]");
      if (cell) {
        saveInlineRowCell(cell);
        return;
      }
      const metaEl = e.target.closest("[data-ps-meta]");
      if (metaEl) {
        saveInlineMetaField(metaEl);
      }
    });
    $("printSheetsWrapper").addEventListener("click", (e) => {
      const insBtn = e.target.closest("[data-ps-insert]");
      if (insBtn) {
        const payload = JSON.parse(decodeURIComponent(insBtn.dataset.psInsert || "{}"));
        openPsRowModal(payload);
        return;
      }
      const editBtn = e.target.closest("[data-ps-edit]");
      if (editBtn) {
        const payload = JSON.parse(decodeURIComponent(editBtn.dataset.psEdit || "{}"));
        openPsRowModal(payload);
        return;
      }
      const delBtn = e.target.closest("[data-ps-del]");
      if (delBtn) {
        const assignmentId = Number(delBtn.dataset.psDel);
        const name = delBtn.dataset.psName || "";
        deletePsRow(assignmentId, name);
        return;
      }
      const goImportBtn = e.target.closest("[data-open-import-round]");
      if (goImportBtn) {
        const code = goImportBtn.dataset.openImportRound;
        if (code && $("importExamCode")) $("importExamCode").value = code;
        activateTab("import");
      }
    });

    // Drag & Drop row reordering inside Print Paper Sheets
    let dragState = null;
    $("printSheetsWrapper").addEventListener("dragstart", (e) => {
      const active = document.activeElement;
      if (active && active.isContentEditable) {
        e.preventDefault();
        return;
      }
      const tr = e.target.closest("tr[data-assignment-id][data-sheet-key]");
      if (!tr) return;
      dragState = {
        assignmentId: Number(tr.dataset.assignmentId),
        sheetKey: tr.dataset.sheetKey,
      };
      tr.classList.add("dragging-row");
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", String(dragState.assignmentId));
      }
    });
    $("printSheetsWrapper").addEventListener("dragover", (e) => {
      if (!dragState) return;
      const tr = e.target.closest("tr[data-assignment-id][data-sheet-key]");
      if (!tr || tr.dataset.sheetKey !== dragState.sheetKey) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
      $("printSheetsWrapper").querySelectorAll("tr.drag-over-top, tr.drag-over-bottom").forEach((el) => {
        el.classList.remove("drag-over-top", "drag-over-bottom");
      });
      const rect = tr.getBoundingClientRect();
      const before = e.clientY < rect.top + rect.height / 2;
      tr.classList.add(before ? "drag-over-top" : "drag-over-bottom");
    });
    $("printSheetsWrapper").addEventListener("dragleave", (e) => {
      const tr = e.target.closest("tr[data-assignment-id]");
      if (tr) tr.classList.remove("drag-over-top", "drag-over-bottom");
    });
    $("printSheetsWrapper").addEventListener("dragend", () => {
      dragState = null;
      $("printSheetsWrapper").querySelectorAll("tr.dragging-row, tr.drag-over-top, tr.drag-over-bottom").forEach((el) => {
        el.classList.remove("dragging-row", "drag-over-top", "drag-over-bottom");
      });
    });
    $("printSheetsWrapper").addEventListener("drop", async (e) => {
      if (!dragState) return;
      const tr = e.target.closest("tr[data-assignment-id][data-sheet-key]");
      const { assignmentId, sheetKey } = dragState;
      dragState = null;
      if (!tr || tr.dataset.sheetKey !== sheetKey) return;
      e.preventDefault();
      const targetId = Number(tr.dataset.assignmentId);
      if (!targetId || targetId === assignmentId) return;
      const rect = tr.getBoundingClientRect();
      const insertBefore = e.clientY < rect.top + rect.height / 2;

      const sheet = (state.printSheets?.sheets || []).find((s) => s.key === sheetKey);
      if (!sheet || !Array.isArray(sheet.rows)) return;
      const fromIdx = sheet.rows.findIndex((r) => Number(r.assignment_id) === assignmentId);
      if (fromIdx < 0) return;
      const [moved] = sheet.rows.splice(fromIdx, 1);
      let toIdx = sheet.rows.findIndex((r) => Number(r.assignment_id) === targetId);
      if (toIdx < 0) return;
      if (!insertBefore) toIdx += 1;
      sheet.rows.splice(toIdx, 0, moved);
      sheet.rows.forEach((r, idx) => { r.row_order = idx + 1; });

      renderPrintWorkspace();
      state.psReorderInFlight = true;
      try {
        await api("/api/print-sheets", {
          method: "PATCH",
          body: {
            building_id: sheet.building_id,
            session_id: sheet.session_id,
            sheet_name: sheet.sheet_name,
            reorder_assignment_ids: sheet.rows.map((r) => r.assignment_id),
          },
        });
        toast("Row order saved", "ok");
      } catch (err) {
        toast(err.message, "error");
        await loadPrintSheets(ensurePsState().roundId);
      } finally {
        state.psReorderInFlight = false;
      }
    });
  }
  if ($("psRowModal")) {
    $("psRowCloseBtn").addEventListener("click", () => { $("psRowModal").hidden = true; });
    $("psRowModal").addEventListener("click", (e) => { if (e.target.id === "psRowModal") $("psRowModal").hidden = true; });
    $("psRowForm").addEventListener("submit", savePsRowForm);
  }

  const accountsContent = $("accountsContent");
  if (accountsContent) {
    accountsContent.addEventListener("click", async (event) => {
      const qrBtn = event.target.closest("[data-senior-qr]");
      if (qrBtn) {
        try {
          const payload = JSON.parse(decodeURIComponent(qrBtn.dataset.seniorQr || ""));
          openSeniorQrModal(payload);
        } catch {
          toast("Unable to open QR", "error");
        }
        return;
      }
      const copyLinkBtn = event.target.closest("[data-copy-link]");
      if (copyLinkBtn) {
        try {
          const url = decodeURIComponent(copyLinkBtn.dataset.copyLink || "");
          await navigator.clipboard.writeText(url);
          toast("Direct link copied", "ok");
        } catch {
          toast("Unable to copy link", "error");
        }
        return;
      }
      const btn = event.target.closest("[data-copy]");
      if (!btn) return;
      try {
        const payload = JSON.parse(decodeURIComponent(btn.dataset.copy || ""));
        const lines = [`Hello ${payload.name}`];
        if (payload.board_link) {
          lines.push(`Direct passwordless link: ${payload.board_link}`);
        }
        lines.push(`Username: ${payload.username}`, `Password: ${payload.password}`, `Login URL: ${payload.link}`);
        await navigator.clipboard.writeText(lines.join("\n"));
        toast("Link & credentials copied", "ok");
      } catch {
        toast("Unable to copy", "error");
      }
    });
  }

  if ($("seniorQrModal")) {
    $("seniorQrCloseBtn").addEventListener("click", () => { $("seniorQrModal").hidden = true; });
    $("seniorQrModal").addEventListener("click", (e) => { if (e.target.id === "seniorQrModal") $("seniorQrModal").hidden = true; });
    $("seniorQrCopyBtn").addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText($("seniorQrLinkInput").value);
        toast("Direct link copied", "ok");
      } catch {
        toast("Unable to copy link", "error");
      }
    });
    $("seniorQrDownloadBtn").addEventListener("click", () => {
      const box = $("seniorQrBox");
      const img = box.querySelector("img") || box.querySelector("canvas");
      if (!img) return;
      const href = img.tagName === "IMG" ? img.src : img.toDataURL("image/png");
      const a = document.createElement("a");
      a.href = href;
      a.download = `${($("seniorQrTitle").textContent || "senior-qr").replace(/\s+/g, "-")}.png`;
      a.click();
    });
  }

  $("importForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const file = $("importFile").files[0];
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      toast("File size exceeds 8 MB", "error");
      return;
    }
    const button = event.target.querySelector("button[type=submit]");
    button.disabled = true;
    try {
      if (typeof XLSX === "undefined") {
        await new Promise((resolve, reject) => {
          const s = document.createElement("script");
          s.src = "/assets/xlsx.mini.min.js";
          s.onload = resolve;
          s.onerror = () => reject(new Error("Unable to load Excel parser library"));
          document.head.appendChild(s);
        });
      }
      const buffer = await file.arrayBuffer();
      const wb = XLSX.read(buffer, { type: "array" });
      const sheets = wb.SheetNames.map((name) => {
        const ws = wb.Sheets[name];
        return {
          name,
          rows: XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" }),
          merges: ws["!merges"] || [],
        };
      });
      const preview = await api("/api/import/preview", {
        method: "POST",
        body: {
          filename: file.name,
          exam_code: $("importExamCode").value.trim() || "EST-DEC-2026",
          exam_name: "EST December 2026 Examination",
          sheets,
        },
      });
      $("importPreview").textContent =
        `Previewed: ${preview.summary.total_rows} rows, valid ${preview.summary.valid_rows}, ` +
        `warnings ${preview.summary.warning_rows}, errors ${preview.summary.error_rows}.`;
      $("importActions").innerHTML =
        `<button class="btn teal" type="button" id="commitImportBtn" data-batch="${preview.batch_id}">Confirm Import (${preview.total_preview_records} records)</button>`;
      $("commitImportBtn").addEventListener("click", () => commitImport(preview.batch_id));
      await loadBatches();
    } catch (err) {
      toast(err.message, "error");
      $("importPreview").textContent = "";
      $("importActions").innerHTML = "";
    } finally {
      button.disabled = false;
    }
  });
}

function activateTab(name) {
  document.querySelectorAll(".tab").forEach((tab) => tab.classList.toggle("active", tab.dataset.tab === name));
  document.querySelectorAll(".panel").forEach((panel) => panel.classList.toggle("active", panel.id === `panel-${name}`));
  if (name === "board") loadBoard();
  if (name === "room" && $("sessionSelect")?.value && $("roomSelect")?.value) {
    loadRoom().catch(() => {});
  }
  if (name === "replacements") loadReplacements().catch((err) => toast(err.message, "error"));
  if (name === "import") loadBatches().catch((err) => toast(err.message, "error"));
  if (name === "accounts" && !state.accounts) loadAccounts().catch((err) => toast(err.message, "error"));
  if (name === "print-sheets") {
    if (!state.printSheets) loadPrintSheets().catch((err) => toast(err.message, "error"));
    else loadPrintSheets(null, { silent: true }).catch(() => {});
  }
}

function formatSessionLabel(s) {
  if (!s) return "—";
  if (window.EST_I18N?.formatSessionHuman) {
    return window.EST_I18N.formatSessionHuman(s);
  }
  const clean = String(s.session_name || s.session_code || "")
    .replace(/\s*\(\d{4}-\d{2}-\d{2}\)\s*$/, "")
    .trim();
  const hasRealDate = s.exam_date && s.exam_date !== "1900-01-01";
  return hasRealDate ? `${s.exam_date} — ${clean}` : clean;
}

async function switchGlobalRound(examId, { fromPrintSheets = false } = {}) {
  state.activeExamId = Number(examId) || null;
  state.dashboard = null;
  state.board = null;
  state.accounts = null;
  state.reportRows = [];
  if ($("roomPanel")) $("roomPanel").hidden = true;
  if ($("reportTable")) $("reportTable").innerHTML = "";
  if ($("reportSummary")) $("reportSummary").textContent = "";
  if ($("globalRoundSelect") && state.activeExamId) {
    $("globalRoundSelect").value = String(state.activeExamId);
  }
  if (state.printSheets) {
    ensurePsState().roundId = state.activeExamId;
    ensurePsState().sheetKey = "ALL";
  }

  await loadLookups(state.activeExamId);

  const activePanel = document.querySelector(".panel.active")?.id || "panel-board";
  if (activePanel === "panel-board") {
    await loadBoard();
  } else if (activePanel === "panel-replacements") {
    await loadReplacements();
  } else if (activePanel === "panel-accounts") {
    await loadAccounts();
  } else if (activePanel === "panel-print-sheets" || fromPrintSheets) {
    await loadPrintSheets(state.activeExamId);
  }
}

async function loadLookups(examId = state.activeExamId) {
  let targetExamId = Number(examId) || null;
  let data;
  if (!targetExamId) {
    data = await api("/api/lookups");
    const exams = data.examinations || [];
    const defExam =
      exams.find((ex) => ex.status === "ACTIVE") ||
      exams.find((ex) => ex.code === "EST-DEC-2026") ||
      exams[0];
    if (defExam) {
      targetExamId = defExam.id;
      state.activeExamId = targetExamId;
      data = await api(`/api/lookups?examination_id=${encodeURIComponent(targetExamId)}`);
    }
  } else {
    data = await api(`/api/lookups?examination_id=${encodeURIComponent(targetExamId)}`);
  }
  state.lookups = data;

  if ($("globalRoundSelect") && data.examinations?.length) {
    $("globalRoundSelect").innerHTML = data.examinations
      .map((ex) => `<option value="${ex.id}">${escapeHtml(ex.round_label || ex.name)}</option>`)
      .join("");
    if (state.activeExamId) $("globalRoundSelect").value = String(state.activeExamId);
  }

  fillSelect($("sessionSelect"), data.sessions, (s) => s.id, formatSessionLabel);
  fillSelect($("boardSession"), data.sessions, (s) => s.id, formatSessionLabel);
  fillSelect($("roomSelect"), data.rooms, (r) => r.id, (r) => `${r.building_name} — ${r.room_number} (${r.floor_label || "—"})`);
  fillSelect($("reassignSession"), data.sessions, (s) => s.id, formatSessionLabel);
  fillSelect($("reassignProctor"), data.proctors, (p) => p.id, (p) => `${p.full_name}${p.employee_id ? ` (${p.employee_id})` : ""}`);
  fillSelect($("reassignRoom"), data.rooms, (r) => r.id, (r) => `${r.building_name} — ${r.room_number}`);
  fillSelect($("replacementSession"), data.sessions, (s) => s.id, formatSessionLabel);
  fillSelect($("replacementRoom"), data.rooms, (r) => r.id, (r) => `${r.building_name} — ${r.room_number}`);
  fillSelect($("replacementProctor"), data.proctors, (p) => p.id, (p) => `${p.full_name}${p.mobile_normalized ? ` — ${p.mobile_normalized}` : ""}`);
  fillSelect($("reportSession"), data.sessions, (s) => s.id, formatSessionLabel, "All Sessions");
  fillSelect($("reportBuilding"), data.buildings, (b) => b.id, (b) => b.name, "All Buildings");
  fillSelect($("reportSenior"), data.seniors, (s) => s.id, (s) => s.full_name, "All Seniors");
  fillSelect($("accountsBuilding"), data.buildings, (b) => b.id, (b) => `${b.name}${b.head_of_building_name ? ` — ${b.head_of_building_name}` : ""}`, "All Buildings & Heads");
  fillSelect($("accountsSession"), data.sessions, (s) => s.id, formatSessionLabel, "All Sessions");
  if ($("importExamCode") && data.examinations?.length) {
    const activeEx = data.examinations.find((ex) => ex.id === state.activeExamId) || data.examinations[0];
    fillSelect($("importExamCode"), data.examinations, (ex) => ex.code, (ex) => `${ex.name} (${ex.code})`);
    if (activeEx) $("importExamCode").value = activeEx.code;
  }
  if ($("cloneSourceRound") && data.examinations?.length) {
    const prevSrc = $("cloneSourceRound").value;
    const prevTgt = $("cloneTargetRound").value;
    fillSelect($("cloneSourceRound"), data.examinations, (ex) => ex.id, (ex) => `${ex.name}`);
    fillSelect($("cloneTargetRound"), data.examinations, (ex) => ex.id, (ex) => `${ex.name}`);
    if (prevSrc) $("cloneSourceRound").value = prevSrc;
    if (prevTgt) {
      $("cloneTargetRound").value = prevTgt;
    } else if (data.examinations.length > 1) {
      $("cloneTargetRound").value = String(data.examinations[1].id);
    }
    fillSelect($("cloneBuilding"), data.buildings, (b) => b.id, (b) => b.name);
  }

  $("reportType").innerHTML = Object.entries(REPORT_TYPES)
    .map(([value, label]) => `<option value="${value}">${escapeHtml(t(label))}</option>`)
    .join("");
  populateReportRooms();
  syncSeniorRoomOptions();
}

function allowedRoomsForSession(sessionId) {
  const rooms = state.lookups?.rooms || [];
  const id = Number(sessionId);
  // The board already knows every room this user owns (a head's whole building,
  // a senior's rooms plus the rooms of the proctors who report to him), so the
  // room picker must offer the same set. Otherwise the board opens a room the
  // dropdown cannot even list.
  const board = state.board;
  if (state.user?.role === "SENIOR" && board && Number(board.session?.id) === id && board.rooms?.length) {
    const byId = new Map(rooms.map((room) => [room.id, room]));
    return board.rooms.map(
      (room) =>
        byId.get(room.room_id) || {
          id: room.room_id,
          building_id: room.building_id,
          building_name: room.building_name,
          room_number: room.room_number,
          floor_label: room.floor_label,
        },
    );
  }
  if (state.user?.role === "SENIOR") {
    const roomIds = new Set(
      (state.lookups?.senior_assignments || [])
        .filter((assignment) => assignment.session_id === id)
        .map((assignment) => assignment.room_id),
    );
    return rooms.filter((room) => roomIds.has(room.id));
  }
  const sessionRooms = state.lookups?.session_rooms || [];
  if (sessionRooms.length > 0 && id) {
    const roomIds = new Set(
      sessionRooms.filter((sr) => sr.session_id === id).map((sr) => sr.room_id),
    );
    const filtered = rooms.filter((room) => roomIds.has(room.id));
    if (filtered.length > 0) return filtered;
  }
  return rooms;
}

function fillRoomSelect(el, sessionId) {
  const list = allowedRoomsForSession(sessionId);
  const nameCounts = new Map();
  for (const r of list) {
    const key = `${r.building_id}|${r.room_number}`;
    nameCounts.set(key, (nameCounts.get(key) || 0) + 1);
  }
  fillSelect(
    el,
    list,
    (r) => r.id,
    (r) => {
      const dup = (nameCounts.get(`${r.building_id}|${r.room_number}`) || 0) > 1;
      const catTag = r.room_category === "CONTROL_ROOM" ? ` (${t("Control Room")})` : r.room_category === "ASSN_ROOM" ? " (ASSN)" : "";
      const dupTag = dup && r.floor_label ? ` — ${r.floor_label.replace(/^[A-Za-z.\s]+-/, "")}` : "";
      return `${r.building_name} — ${r.room_number}${catTag}${dupTag}`;
    },
  );
}

function syncSeniorRoomOptions() {
  fillRoomSelect($("roomSelect"), $("sessionSelect").value);
  if (state.user?.role === "SENIOR") {
    fillRoomSelect($("replacementRoom"), $("replacementSession").value);
  }
}

function populateReportRooms() {
  const buildingId = Number($("reportBuilding").value);
  const rooms = (state.lookups?.rooms || []).filter((r) => !buildingId || r.building_id === buildingId);
  fillSelect($("reportRoom"), rooms, (r) => r.id, (r) => `${r.building_name} — ${r.room_number}`, "All Rooms");
}

async function loadRoom() {
  const sessionId = Number($("sessionSelect").value);
  const roomId = Number($("roomSelect").value);
  if (!sessionId || !roomId) return toast("Select session and room first", "error");
  let data = await api(`/api/dashboard?session_id=${sessionId}&room_id=${roomId}`);
  // Automatically open attendance if not started yet so QR & roster are ready immediately
  if (!data.attendance_session && data.can_manage !== false) {
    try {
      await api("/api/attendance/start", {
        method: "POST",
        body: { session_id: sessionId, room_id: roomId },
      });
      data = await api(`/api/dashboard?session_id=${sessionId}&room_id=${roomId}`);
    } catch {
      // Keep loaded view even if user cannot start attendance
    }
  }
  state.dashboard = data;
  renderDashboard();
  if ($("roomPickerCard")) $("roomPickerCard").hidden = true;
}

function stopQrTimer() {
  if (state.qrTimer) {
    clearInterval(state.qrTimer);
    state.qrTimer = null;
  }
}

function renderDashboard() {
  const d = state.dashboard;
  if (!d) return;
  $("roomPanel").hidden = false;

  const meta = d.meta || {};
  $("roomTitle").textContent = `${meta.building_name || "—"} — ${t("Room")} ${meta.room_number || "—"}`;
  const sessionHuman = window.EST_I18N?.formatSessionHuman?.({
    exam_date: meta.exam_date,
    session_name: meta.session_name,
    session_code: meta.session_code,
    est_type: meta.est_type,
  }) || `${meta.exam_date || "—"} · ${meta.session_name || "—"}`;
  $("roomMeta").textContent = sessionHuman;

  const att = d.attendance_session;
  const badge = $("attendanceBadge");
  if (!att) {
    badge.textContent = t("Not Started");
    badge.className = "badge";
  } else if (att.status === "OPEN") {
    badge.textContent = t("Open");
    badge.className = "badge ok";
  } else {
    badge.textContent = t("Closed");
    badge.className = "badge bad";
  }

  const isOpen = att && att.status === "OPEN";
  $("startBtn").hidden = Boolean(isOpen);
  $("startBtn").disabled = Boolean(att && att.status === "CLOSED");
  $("refreshQrBtn").disabled = !isOpen;
  $("closeBtn").disabled = !isOpen;

  const stats = d.stats || {};
  $("statTotal").textContent = stats.total_assigned ?? 0;
  $("statApproved").textContent = stats.approved ?? 0;
  if ($("statDeparted")) $("statDeparted").textContent = stats.departed ?? 0;
  $("statPending").textContent = stats.pending_approval ?? 0;
  $("statMissing").textContent = stats.missing ?? 0;

  $("seniorInfo").textContent = d.senior
    ? `${t("Assigned Senior:")} ${d.senior.full_name}${d.senior.mobile_normalized ? ` — ${formatPhoneDisplay(d.senior.mobile_normalized)}` : ""}`
    : t("No Senior assigned to this room.");

  $("rosterNotice").textContent = d.roster?.length ? `${d.roster.length} ${t("Proctors")}` : t("No proctors");
  renderRoster(d.roster || []);
  renderQr(d.active_qr, isOpen);
}

function renderRoster(roster) {
  const tbody = $("rosterBody");
  if (!roster.length) {
    tbody.innerHTML = `<tr><td colspan="7"><div class="empty">${escapeHtml(t("No proctors in this room"))}</div></td></tr>`;
    return;
  }
  const isOpen = state.dashboard?.attendance_session?.status === "OPEN";
  const isAdmin = state.user?.role === "ADMIN";
  tbody.innerHTML = roster
    .map((p) => {
      const isExcused = p.assignment_status === "REPLACED";
      const canReview = !isExcused && p.attendance_status === "PENDING_APPROVAL";
      const canManual = !isExcused && isOpen && ["NOT_REQUESTED", "ABSENT"].includes(p.attendance_status);
      const canReplace = !isExcused && isOpen && ["NOT_REQUESTED", "ABSENT"].includes(p.attendance_status);
      const canExcuse = !isExcused && isOpen && isAdmin;
      const isDeparted = p.departure_status === "DEPARTED";
      const canDepart = !isExcused && (isAdmin || isOpen);
      const stateCell = isExcused
        ? `<span class="badge warn">${escapeHtml(t("Excused"))}</span>${p.replaced_by_name ? `<div class="notice">${escapeHtml(t("Replaced by:"))} ${escapeHtml(p.replaced_by_name)}</div>` : ""}`
        : statusBadge(p.attendance_status);
      const departCell = isDeparted
        ? `<span class="badge info">✓ ${escapeHtml(t("Departed"))}</span>${p.departure_timestamp ? `<div class="notice">${escapeHtml(fmtTime(p.departure_timestamp))}</div>` : ""}`
        : `<span class="notice">—</span>`;
      return `
        <tr class="${isExcused ? "row-excused" : ""}">
          <td data-label="${escapeHtml(t("Name"))}"><strong>${escapeHtml(p.full_name)}</strong>${p.employee_id ? `<div class="notice">${escapeHtml(p.employee_id)}</div>` : ""}</td>
          <td data-label="${escapeHtml(t("Role"))}">${escapeHtml(p.role_in_room || "—")}</td>
          <td class="mono" dir="ltr" data-label="${escapeHtml(t("Mobile"))}">${escapeHtml(formatPhoneDisplay(p.mobile_normalized) || "—")}</td>
          <td data-label="${escapeHtml(t("Status"))}">${stateCell}${p.rejection_reason ? `<div class="notice">${escapeHtml(p.rejection_reason)}</div>` : ""}</td>
          <td data-label="${escapeHtml(t("Arrival Time"))}">${escapeHtml(fmtTime(p.approval_timestamp || p.request_timestamp))}</td>
          <td data-label="${escapeHtml(t("Departure"))}">${departCell}</td>
          <td data-label="${escapeHtml(t("Actions"))}">
            <div class="actions">
              ${canReview ? `<button class="btn small teal" data-action="approve" data-id="${p.record_id}">${escapeHtml(t("Approve"))}</button>
                <button class="btn small danger" data-action="reject" data-id="${p.record_id}">${escapeHtml(t("Reject"))}</button>` : ""}
              ${canManual ? `<button class="btn small secondary" data-action="manual" data-proctor="${p.proctor_id}">${escapeHtml(t("Manual Entry"))}</button>` : ""}
              ${canDepart ? `<button class="btn small ${isDeparted ? "secondary" : "teal"}" data-action="${isDeparted ? "undo-depart" : "depart"}" data-proctor="${p.proctor_id}">${escapeHtml(t(isDeparted ? "Undo Depart" : "Depart ✓"))}</button>` : ""}
              ${canReplace ? `<button class="btn small ghost" data-action="replacement" data-proctor="${p.proctor_id}">${escapeHtml(t("Request Replacement"))}</button>` : ""}
              ${canExcuse ? `<button class="btn small ghost danger-outline" data-action="excuse" data-assignment="${p.assignment_id}">${escapeHtml(t("Excuse & Replace"))}</button>` : ""}
            </div>
          </td>
        </tr>`;
    })
    .join("");
}

// Numbers are stored as 01xxxxxxxxx and dialled as 20xxxxxxxxxx, but a person
// reads them as +20 122 526 7658. Show the readable form everywhere on screen.
function formatPhoneDisplay(raw) {
  const digits = String(raw || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.length === 12 && digits.startsWith("20")) return `0${digits.slice(2)}`;
  if (digits.length === 10 && digits.startsWith("1")) return `0${digits}`;
  return digits.length === 11 && digits.startsWith("0") ? digits : String(raw).trim();
}

function waNumber(raw) {
  let digits = String(raw || "").replace(/\D/g, "");
  if (!digits) return null;
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.startsWith("20") && digits.length >= 12) return digits;
  if (digits.startsWith("0")) digits = digits.slice(1);
  if (digits.length === 10 && digits.startsWith("1")) return `20${digits}`;
  if (digits.length >= 11 && digits.length <= 13) return digits;
  return null;
}

function waLink(phone, text) {
  const n = waNumber(phone);
  if (!n) return null;
  return `https://wa.me/${n}?text=${encodeURIComponent(text)}`;
}

function roomQrLink(room) {
  const token = room?.qr_token || room?.qrToken;
  return token ? `${location.origin}/qr.html?token=${encodeURIComponent(token)}` : "";
}
function roomCheckinLink(room) {
  const token = room?.qr_token || room?.qrToken;
  return token ? `${location.origin}/checkin.html?token=${encodeURIComponent(token)}` : "";
}

function shareTargetsFor(room) {
  const targets = [];
  if (room.senior_name) {
    targets.push({ role: "Room Senior", name: room.senior_name, phone: waNumber(room.senior_mobile) });
  }
  if (room.head_name && (!room.senior_name || room.head_name !== room.senior_name)) {
    targets.push({ role: "Head of Building", name: room.head_name, phone: waNumber(room.head_mobile) });
  }
  return targets;
}

function shareTextFor(room) {
  const origin = location.origin;
  const token = encodeURIComponent(room.qr_token);
  const session = state.board?.session || {};
  const when = [session.session_name, session.exam_date].filter(Boolean).join(" — ");
  return [
    `Room ${room.room_number} Attendance QR — ${room.building_name}`,
    when,
    "",
    "Open this link to display the full-screen QR code for proctors:",
    `${origin}/qr.html?token=${token}`,
    "",
    "Or share the direct check-in link with a proctor:",
    `${origin}/checkin.html?token=${token}`,
  ]
    .filter((line) => line !== undefined)
    .join("\n");
}

function openExcuse(assignmentId) {
  const row = (state.dashboard?.roster || []).find((item) => item.assignment_id === assignmentId);
  if (!row) return;
  state.excuse = { assignmentId, name: row.full_name, candidate: null, results: [] };
  const meta = state.dashboard?.meta || {};
  $("excuseTitle").textContent = `Replace ${row.full_name}`;
  $("excuseSub").textContent = `${meta.room_number || ""} — ${meta.building_name || ""}`;
  $("excuseSearch").value = "";
  $("excuseReason").value = "";
  $("excuseResults").innerHTML = '<div class="empty">Type a name or number to search</div>';
  $("excuseConfirmBtn").disabled = true;
  $("excuseNote").textContent = "The excused proctor remains in the log, and the replacement takes their place in this room.";
  $("excuseModal").hidden = false;
  $("excuseSearch").focus();
}

function closeExcuse() {
  $("excuseModal").hidden = true;
  state.excuse = null;
}

async function searchExcuse() {
  const dash = state.dashboard;
  if (!dash || !state.excuse) return;
  const query = $("excuseSearch").value.trim();
  if (query.length < 2) {
    $("excuseResults").innerHTML = '<div class="empty">Type at least 2 characters</div>';
    return;
  }
  const result = await api(
    `/api/assignments/candidates?session_id=${dash.meta.session_id}&room_id=${dash.meta.room_id}&q=${encodeURIComponent(query)}`,
  );
  const list = result.candidates || [];
  state.excuse.results = list;
  $("excuseResults").innerHTML = list.length
    ? list
        .map(
          (c, index) => `<button class="share-target" type="button" data-candidate="${index}">
            <strong>${escapeHtml(c.full_name)}</strong>
            <span dir="ltr">${escapeHtml(formatPhoneDisplay(c.mobile_normalized) || "No phone")}</span>
            <span>${c.current_room ? `Currently in room <span dir="ltr">${escapeHtml(c.current_room)}</span>` : "Not assigned to a room in this session"}</span>
          </button>`,
        )
        .join("")
    : '<div class="empty">No matching proctor found</div>';
}

async function confirmExcuse() {
  const excuse = state.excuse;
  if (!excuse?.candidate) return;
  $("excuseConfirmBtn").disabled = true;
  try {
    await api("/api/assignments/excuse", {
      method: "POST",
      body: {
        assignment_id: excuse.assignmentId,
        replacement_proctor_id: excuse.candidate.proctor_id,
        reason: $("excuseReason").value.trim(),
      },
    });
    closeExcuse();
    toast("Replacement completed", "ok");
    await loadRoom();
  } catch (err) {
    $("excuseConfirmBtn").disabled = false;
    toast(err.message, "error");
  }
}

let excuseSearchTimer = null;
$("excuseSearch").addEventListener("input", () => {
  clearTimeout(excuseSearchTimer);
  excuseSearchTimer = setTimeout(() => searchExcuse().catch((err) => toast(err.message, "error")), 250);
});
$("excuseResults").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-candidate]");
  if (!button || !state.excuse) return;
  const candidate = state.excuse.results[Number(button.dataset.candidate)];
  if (!candidate) return;
  state.excuse.candidate = candidate;
  for (const item of $("excuseResults").querySelectorAll("button")) item.classList.remove("selected");
  button.classList.add("selected");
  $("excuseConfirmBtn").disabled = false;
  $("excuseNote").textContent = candidate.current_room
    ? `${candidate.full_name} will be moved from ${candidate.current_room} to replace ${state.excuse.name}.`
    : `${candidate.full_name} will replace ${state.excuse.name}.`;
});
$("excuseConfirmBtn").addEventListener("click", () => confirmExcuse());
$("excuseCloseBtn").addEventListener("click", closeExcuse);

function openShare(roomId) {
  const room = (state.board?.rooms || []).find((item) => item.room_id === roomId);
  if (!room) return;
  if (!room.qr_token) {
    toast("Attendance has not started yet. Start attendance first.", "error");
    return;
  }
  state.shareRoom = room;
  $("shareTitle").textContent = `Send QR for Room ${room.room_number}`;
  $("shareSub").textContent = `${room.building_name} — Choose recipient`;
  const targets = shareTargetsFor(room);
  $("shareTargets").innerHTML = targets.length
    ? targets
        .map(
          (target, index) => `<button class="share-target" type="button" data-target="${index}" ${target.phone ? "" : "disabled"}>
            <strong>${escapeHtml(target.name)}</strong>
            <span>${escapeHtml(target.role)}${target.phone ? ` — <span dir="ltr">${escapeHtml(formatPhoneDisplay(target.phone))}</span>` : ""}</span>
            ${target.phone ? "" : '<span class="why">Phone number not registered. Ask Operations to add it first.</span>'}
          </button>`,
        )
        .join("")
    : '<div class="empty">No Senior or Head registered for this room.</div>';
  $("shareNote").textContent = "WhatsApp will open with the message pre-filled.";
  $("shareModal").hidden = false;
}

function closeShare() {
  $("shareModal").hidden = true;
  state.shareRoom = null;
}

function downloadRoomQr() {
  const room = state.shareRoom;
  if (!room?.qr_token) return;
  const holder = document.createElement("div");
  holder.style.cssText = "position:fixed;left:-9999px;top:0";
  document.body.appendChild(holder);
  const link = `${location.origin}/checkin.html?token=${encodeURIComponent(room.qr_token)}`;
  new QRCode(holder, { text: link, width: 720, height: 720, correctLevel: QRCode.CorrectLevel.M });
  const img = holder.querySelector("img") || holder.querySelector("canvas");
  const href = img ? (img.tagName === "IMG" ? img.src : img.toDataURL("image/png")) : "";
  holder.remove();
  if (!href) {
    toast("Unable to prepare QR image", "error");
    return;
  }
  const a = document.createElement("a");
  a.href = href;
  a.download = `qr-${room.building_name}-${room.room_number}.png`.replace(/\s+/g, "-");
  a.click();
}

async function loadBoard(options = {}) {
  const sessionId = Number($("boardSession").value || 0);
  if (!sessionId) {
    state.board = null;
    if ($("boardScope")) $("boardScope").textContent = "—";
    if ($("boardSummary")) $("boardSummary").innerHTML = "";
    if ($("boardEmpty")) $("boardEmpty").hidden = true;
    if ($("boardBuilding")) $("boardBuilding").innerHTML = '<option value="">All Buildings</option>';
    $("boardGrid").innerHTML = '<div class="empty">No sessions in this exam round yet</div>';
    return;
  }
  if (!options.silent) {
    $("boardGrid").innerHTML = loaderHtml("Loading rooms board...");
  }
  try {
    const data = await api(`/api/my-board?session_id=${sessionId}`);
    state.board = data;
    fillBoardBuildings();
    renderBoard();
    syncSeniorRoomOptions();
  } catch (err) {
    state.board = null;
    $("boardScope").textContent = "—";
    $("boardSummary").innerHTML = "";
    $("boardGrid").innerHTML = `<div class="board-error">
      <p>${escapeHtml(err.message || "Unable to load rooms board")}</p>
      <button class="btn secondary" type="button" data-retry="1">Retry</button>
    </div>`;
  }
}

function boardChip(label, value, tone = "", filterKey = "ALL") {
  const active = (state.boardFilter || "ALL") === filterKey ? "active" : "";
  return `<button type="button" class="stat-chip ${tone} ${active}" data-board-filter="${filterKey}">${escapeHtml(t(label))}<strong>${Number(value) || 0}</strong></button>`;
}

function fillBoardBuildings() {
  const select = $("boardBuilding");
  if (!select) return;
  const seen = new Map();
  for (const room of state.board?.rooms || []) {
    if (!seen.has(room.building_id)) seen.set(room.building_id, room.building_name);
  }
  const current = state.boardBuildingId;
  select.innerHTML = `<option value="">${escapeHtml(t("All Buildings"))}</option>` +
    [...seen.entries()]
      .sort((a, b) => String(a[1]).localeCompare(String(b[1])))
      .map(([id, name]) => `<option value="${id}">${escapeHtml(name)}</option>`)
      .join("");
  select.value = seen.has(Number(current)) || current === "" ? String(current) : "";
  state.boardBuildingId = select.value;
}

function renderBoard() {
  const d = state.board;
  if (!d) return;
  const scope = d.scope || {};
  const totals = d.totals || {};
  const scopeName = scope.label || "";
  $("boardScope").textContent = scopeName
    ? `${scopeName} — ${scope.room_count} ${t("Rooms")}${scope.building_count ? ` (${scope.building_count})` : ""}`
    : "—";
  if (scopeName) $("userRole").textContent = scopeName;
  $("boardSummary").innerHTML = [
    boardChip("Rooms", totals.rooms, "", "ALL"),
    boardChip("Open", totals.open, "ok", "OPEN"),
    boardChip("Not Started", totals.not_started, "warn", "NOT_STARTED"),
    boardChip("Assigned", totals.assigned, "", "ASSIGNED"),
    boardChip("Present", totals.approved, "ok", "PRESENT"),
    boardChip("Departed", totals.departed || 0, "info", "DEPARTED"),
    boardChip("Absent", totals.absent || 0, "bad", "ABSENT"),
  ].join("");

  const allRooms = d.rooms || [];
  if (!allRooms.length) {
    $("boardGrid").innerHTML = `<div class="empty">${escapeHtml(t("No rooms in your scope for this session"))}</div>`;
    return;
  }
  const query = state.boardQuery.trim().toLowerCase();
  const buildingId = state.boardBuildingId;
  const bf = state.boardFilter || "ALL";
  const rooms = allRooms.filter((room) => {
    if (buildingId && String(room.building_id) !== String(buildingId)) return false;
    if (bf === "OPEN" && room.attendance_status !== "OPEN") return false;
    if (bf === "NOT_STARTED" && (room.attendance_status === "OPEN" || room.attendance_status === "CLOSED")) return false;
    if (bf === "ASSIGNED" && !(Number(room.assigned) > 0)) return false;
    if (bf === "PRESENT" && !(Number(room.approved) > 0)) return false;
    if (bf === "DEPARTED" && !(Number(room.departed) > 0)) return false;
    if (bf === "ABSENT" && !(Number(room.absent) > 0)) return false;
    if (bf === "PENDING" && !(Number(room.pending) > 0)) return false;
    if (bf === "REJECTED" && !(Number(room.rejected) > 0)) return false;
    if (!query) return true;
    return [room.room_number, room.floor_label, room.senior_name, room.building_name]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase().includes(query));
  });
  if (!rooms.length) {
    $("boardGrid").innerHTML = `<div class="empty">${escapeHtml(t("No matching rooms found"))}</div>`;
    return;
  }

  const groups = new Map();
  for (const room of rooms) {
    const key = String(room.building_id);
    if (!groups.has(key)) groups.set(key, { building_id: room.building_id, building_name: room.building_name, rooms: [] });
    groups.get(key).rooms.push(room);
  }

  $("boardGrid").innerHTML = [...groups.values()]
    .map((g) => {
      const gTotals = {
        assigned: g.rooms.reduce((s, r) => s + (Number(r.assigned) || 0), 0),
        approved: g.rooms.reduce((s, r) => s + (Number(r.approved) || 0), 0),
        pending: g.rooms.reduce((s, r) => s + (Number(r.pending) || 0), 0),
        open: g.rooms.filter((r) => r.attendance_status === "OPEN").length,
      };
      const cards = g.rooms
        .map((room) => {
          const tone = room.attendance_status === "OPEN" ? "ok" : room.attendance_status === "CLOSED" ? "bad" : "warn";
          const label = t(room.attendance_status === "OPEN" ? "Open" : room.attendance_status === "CLOSED" ? "Closed" : "Not Started");
          const isControl = room.room_category === "CONTROL_ROOM";
          const isAssn = room.room_category === "ASSN_ROOM";
          const action = t(room.qr_open ? "Show QR" : room.can_manage ? "Start Attendance" : "View Room");
          const roomTag = isControl ? t("Control Room") : isAssn ? "ASSN" : t("Exam Room");
          return `<article class="room-card${isControl ? " control" : ""}" data-room="${room.room_id}" tabindex="0" role="button" aria-label="${escapeHtml(t("Room"))} ${escapeHtml(room.room_number)}">
            <header>
              <div class="room-name">${escapeHtml(room.room_number)}</div>
              <span class="badge ${tone}">${label}</span>
            </header>
            <div class="room-sub">${escapeHtml(roomTag)}</div>
            <div class="room-sub">${room.senior_name ? `${escapeHtml(t("Senior"))}: ${escapeHtml(room.senior_name)}` : escapeHtml(t("No Senior assigned"))}</div>
            <div class="room-stats">
              <span>${Number(room.assigned) || 0} ${escapeHtml(t("Assigned"))}</span>
              <span class="ok">${Number(room.approved) || 0} ${escapeHtml(t("Present"))}</span>
              ${Number(room.departed) > 0 ? `<span class="info">${Number(room.departed)} ${escapeHtml(t("Departed"))}</span>` : ""}
              ${Number(room.absent) > 0 ? `<span class="bad">${Number(room.absent)} ${escapeHtml(t("Absent"))}</span>` : ""}
            </div>
            <div class="room-actions">
              <button class="btn small secondary" type="button" data-room="${room.room_id}">${action}</button>
              ${room.qr_open ? `<button class="btn small ghost" type="button" data-share="${room.room_id}">${escapeHtml(t("Send QR"))}</button>` : ""}
            </div>
          </article>`;
        })
        .join("");
      return `
        <section class="building-group">
          <div class="building-group-head">
            <div>
              <h3 class="building-group-title">${escapeHtml(g.building_name)}</h3>
              <div class="notice">${g.rooms.length} ${escapeHtml(t("Rooms"))} — ${gTotals.open} ${escapeHtml(t("Open"))} — ${gTotals.approved}/${gTotals.assigned} ${escapeHtml(t("Present"))}</div>
            </div>
            <span class="badge blue">${g.rooms.length} ${escapeHtml(t("Rooms"))}</span>
          </div>
          <div class="board-cards">${cards}</div>
        </section>`;
    })
    .join("");
}

async function openBoardRoom(roomId) {
  const sessionId = Number($("boardSession").value || 0);
  if (!sessionId || !roomId) return;
  $("sessionSelect").value = String(sessionId);
  fillRoomSelect($("roomSelect"), sessionId);
  const select = $("roomSelect");
  if (!select.querySelector(`option[value="${roomId}"]`)) {
    const room = (state.board?.rooms || []).find((item) => item.room_id === roomId);
    if (room) {
      const opt = document.createElement("option");
      opt.value = String(roomId);
      opt.textContent = `${room.building_name} — ${room.room_number}`;
      select.appendChild(opt);
    }
  }
  select.value = String(roomId);
  syncSearchSelect(select);
  activateTab("attendance");
  await loadRoom();
}

function printBoardQr() {
  const rooms = (state.board?.rooms || []).filter((room) => room.qr_token);
  if (!rooms.length) {
    toast("No open QR codes to print", "error");
    return;
  }
  const holder = document.createElement("div");
  holder.style.cssText = "position:fixed;left:-9999px;top:0";
  document.body.appendChild(holder);
  const cells = rooms.map((room) => {
    const box = document.createElement("div");
    holder.appendChild(box);
    const link = `${location.origin}/checkin.html?token=${encodeURIComponent(room.qr_token)}`;
    let src = "";
    if (typeof QRCode !== "undefined") {
      new QRCode(box, { text: link, width: 220, height: 220, correctLevel: QRCode.CorrectLevel.M });
      const img = box.querySelector("img") || box.querySelector("canvas");
      if (img) src = img.tagName === "IMG" ? img.src : img.toDataURL("image/png");
    }
    return `<div class="cell"><h2>${escapeHtml(room.building_name)} — ${escapeHtml(room.room_number)}</h2>
      <p>${escapeHtml(state.board?.session?.session_name || "")}</p>
      ${src ? `<img src="${src}" alt="QR">` : ""}</div>`;
  });
  holder.remove();
  const w = window.open("", "_blank", "width=900,height=1000");
  if (!w) {
    toast("Please allow popups for printing", "error");
    return;
  }
  w.document.write(`<!doctype html><html lang="en" dir="ltr"><head><meta charset="utf-8"><title>Room QR Codes</title>
    <style>body{font-family:system-ui,Arial,sans-serif;padding:16px;display:grid;grid-template-columns:1fr 1fr;gap:12px}
    .cell{border:2px solid #111;border-radius:12px;padding:12px;text-align:center;page-break-inside:avoid}
    h2{font-size:16px;margin:0 0 4px}p{margin:0 0 8px;color:#333;font-size:12px}img{width:200px;height:200px}</style></head>
    <body>${cells.join("")}</body></html>`);
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 300);
}

async function startAttendance() {
  const d = state.dashboard;
  if (!d) return;
  const res = await api("/api/attendance/start", {
    method: "POST",
    body: { session_id: d.meta.session_id, room_id: d.meta.room_id, rotation_seconds: 31536000 },
  });
  toast("Attendance started", "ok");
  await loadRoom();
  if (res.qr) renderQr(res.qr, true);
}

function printRoomQr() {
  const d = state.dashboard;
  const img = $("qrBox").querySelector("img") || $("qrBox").querySelector("canvas");
  if (!d || !img) {
    toast("Start attendance first to show QR", "error");
    return;
  }
  const src = img.tagName === "IMG" ? img.src : img.toDataURL("image/png");
  const w = window.open("", "_blank", "width=520,height=680");
  if (!w) return toast("Please allow popups for printing", "error");
  const m = d.meta || {};
  w.document.write(`<!doctype html><html lang="en" dir="ltr"><head><meta charset="utf-8"><title>Room QR</title>
    <style>body{font-family:system-ui,Arial,sans-serif;text-align:center;padding:32px}
    .box{border:2px solid #111;border-radius:16px;padding:24px;max-width:400px;margin:auto}
    h1{font-size:22px;margin:0 0 8px}p{margin:6px 0;color:#333;font-size:15px}
    img{margin:18px auto;display:block;width:260px;height:260px}</style></head><body>
    <div class="box">
      <h1>${escapeHtml(m.building_name || "")} — Room ${escapeHtml(m.room_number || "")}</h1>
      <p>${escapeHtml(m.session_name || "")} (${escapeHtml(m.exam_date || "")})</p>
      <p>${d.senior ? `Senior: ${escapeHtml(d.senior.full_name)}` : ""}</p>
      <img src="${src}" alt="QR Code">
      <p>Scan QR code to record proctor attendance</p>
    </div></body></html>`);
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 250);
}

async function refreshQr(silent = false) {
  if (state.refreshInFlight) return;
  const att = state.dashboard?.attendance_session;
  if (!att || att.status !== "OPEN") return;
  state.refreshInFlight = true;
  try {
    const res = await api("/api/attendance/refresh", {
      method: "POST",
      body: { attendance_session_id: att.id },
    });
    renderQr(res.qr, true);
    if (!silent) toast("QR refreshed", "ok");
  } catch (err) {
    if (!silent) toast(err.message, "error");
  } finally {
    state.refreshInFlight = false;
  }
}

function renderQr(qr, isOpen) {
  stopQrTimer();
  const box = $("qrBox");
  const linkInput = $("checkinLink");
  state.currentQr = qr || null;
  const qrToken = qr?.token || qr?.token_text || "";

  if (!qrToken) {
    box.innerHTML = `<div class="qr-empty">${escapeHtml(
      isOpen ? t("Click Refresh QR to issue a new code") : t("Attendance not started yet"),
    )}</div>`;
    linkInput.value = "";
    $("qrCountdown").textContent = "—";
    $("qrIssued").textContent = "—";
    return;
  }

  const link = `${location.origin}/checkin.html?token=${encodeURIComponent(qrToken)}`;
  linkInput.value = link;
  box.innerHTML = "";
  if (typeof QRCode !== "undefined") {
    new QRCode(box, {
      text: link,
      width: 240,
      height: 240,
      correctLevel: QRCode.CorrectLevel.M,
    });
  } else {
    box.innerHTML = `<div class="qr-empty">Unable to load QR generator</div>`;
  }
  $("qrIssued").textContent = `${t("Issued:")} ${fmtTime(qr.issued_at)}`;

  const expires = new Date(qr.expires_at).getTime();
  if (expires - Date.now() > 86400 * 1000) {
    $("qrCountdown").textContent = t("Open (until closed or refreshed)");
    return;
  }
  const tick = () => {
    const remaining = Math.max(0, Math.ceil((expires - Date.now()) / 1000));
    $("qrCountdown").textContent = `${remaining}s`;
    if (remaining <= 0) {
      stopQrTimer();
      if ($("autoRefresh").checked && state.dashboard?.attendance_session?.status === "OPEN") {
        refreshQr(true);
      }
    }
  };
  tick();
  state.qrTimer = setInterval(tick, 1000);
}

async function reviewAttendance(recordId, decision) {
  if (!recordId) return;
  let reason = "";
  if (decision === "REJECT") {
    const res = await openAppDialog({
      icon: "⚠️",
      tone: "warn",
      title: "Reject Request",
      fields: [{ name: "reason", label: "Rejection reason (optional)", placeholder: "..." }],
      confirmText: "Reject",
      confirmTone: "danger",
    });
    if (!res) return;
    reason = (res.reason || "").trim();
  }
  await api("/api/attendance/review", {
    method: "POST",
    body: { record_id: recordId, decision, reason },
  });
  toast(decision === "APPROVE" ? "Attendance approved" : "Request rejected", "ok");
  await loadRoom();
}

async function manualAttendance(proctorId) {
  const d = state.dashboard;
  if (!d) return;
  const res = await openAppDialog({
    icon: "✍️",
    tone: "ok",
    title: "Record Manual Attendance",
    fields: [{ name: "reason", label: "Manual entry reason", required: true, minlength: 3, placeholder: "..." }],
    confirmText: "Save",
    confirmTone: "teal",
  });
  if (!res || res.reason.trim().length < 3) return;
  await api("/api/attendance/manual", {
    method: "POST",
    body: {
      session_id: d.meta.session_id,
      room_id: d.meta.room_id,
      proctor_id: proctorId,
      reason: res.reason.trim(),
    },
  });
  toast(t("Manual attendance recorded"), "ok");
  await loadRoom();
}

async function markRoomDeparture(proctorId, action = "DEPART") {
  const d = state.dashboard;
  if (!d) return;
  const res = await api("/api/attendance/departure", {
    method: "POST",
    body: {
      session_id: d.meta.session_id,
      room_id: d.meta.room_id,
      proctor_id: proctorId,
      action,
    },
  });
  if (res.dashboard) {
    state.dashboard = res.dashboard;
    renderDashboard();
  } else {
    await loadRoom();
  }
  toast(t(action === "DEPART" ? "Departure recorded" : "Departure undone"), "ok");
}

async function requestReplacementFor(proctorId) {
  const d = state.dashboard;
  if (!d) return;
  const res = await openAppDialog({
    icon: "🔄",
    tone: "warn",
    title: "Request Replacement",
    fields: [{ name: "reason", label: "Replacement reason", value: "Did not arrive by session start", required: true, minlength: 3 }],
    confirmText: "Submit Request",
    confirmTone: "teal",
  });
  if (!res || res.reason.trim().length < 3) return;
  await api("/api/replacements", {
    method: "POST",
    body: {
      session_id: d.meta.session_id,
      room_id: d.meta.room_id,
      missing_proctor_id: proctorId,
      reason: res.reason.trim(),
    },
  });
  toast("Replacement request submitted", "ok");
  await loadReplacements();
}

async function closeAttendance() {
  const att = state.dashboard?.attendance_session;
  if (!att || att.status !== "OPEN") return;
  const res = await openAppDialog({
    icon: "🔒",
    tone: "danger",
    title: "Close Attendance",
    subtitle: "Close attendance and mark remaining proctors as absent?",
    fields: [{ name: "notes", label: "Closing notes (optional)", placeholder: "..." }],
    confirmText: "Close Attendance",
    confirmTone: "danger",
  });
  if (!res) return;
  await api("/api/attendance/close", {
    method: "POST",
    body: { attendance_session_id: att.id, closing_notes: (res.notes || "").trim() },
  });
  toast(t("Attendance closed"), "ok");
  await loadRoom();
}

async function loadReplacements() {
  if (!$("replacementsList")) return;
  const qs = state.activeExamId ? `?examination_id=${encodeURIComponent(state.activeExamId)}` : "";
  const data = await api(`/api/replacements${qs}`);
  const requests = data.requests || [];
  const container = $("replacementsList");
  if (!requests.length) {
    container.innerHTML = `<div class="empty">No requests</div>`;
    return;
  }
  const isAdmin = state.user?.role === "ADMIN";
  const proctorOptions = optionHtml(
    state.lookups?.proctors || [],
    (p) => p.id,
    (p) => `${p.full_name}${p.employee_id ? ` (${p.employee_id})` : ""}`,
  );
  container.innerHTML = requests
    .map((r) => {
      const tone = r.status === "PENDING" ? "warn" : r.status === "APPROVED_ASSIGNED" ? "ok" : "bad";
      const statusLabel = r.status === "PENDING"
        ? (window.EST_I18N?.getLang?.() === "ar" ? "بانتظار الاعتماد" : "Pending")
        : r.status === "APPROVED_ASSIGNED"
          ? (window.EST_I18N?.getLang?.() === "ar" ? "تم التعيين" : "Assigned")
          : t(r.status);
      return `
        <div class="list-item">
          <div>
            <div class="title">${escapeHtml(r.missing_proctor_name)} → ${escapeHtml(r.replacement_proctor_name || t("Awaiting Replacement"))}</div>
            <div class="sub">${escapeHtml(r.exam_date)} · ${escapeHtml(r.session_name || "")} · ${escapeHtml(r.building_name)} — ${escapeHtml(r.room_number)}</div>
            <div class="sub">${escapeHtml(t("Reason"))}: ${escapeHtml(r.reason)} · ${escapeHtml(fmtTime(r.created_at))}</div>
          </div>
          <div class="actions">
            <span class="badge ${tone}">${escapeHtml(statusLabel)}</span>
            ${
              isAdmin && r.status === "PENDING"
                ? `<select data-replacement-for="${r.id}" style="max-width:240px">
                     <option value="">Select Replacement</option>${proctorOptions}
                   </select>
                   <input data-notes-for="${r.id}" placeholder="Notes" style="max-width:180px">
                   <button class="btn small teal" type="button" data-approve="${r.id}">Approve</button>`
                : ""
            }
          </div>
        </div>`;
    })
    .join("");
}

async function loadReport() {
  const params = new URLSearchParams();
  params.set("type", $("reportType").value);
  if (state.activeExamId) params.set("examination_id", state.activeExamId);
  if ($("reportSession").value) params.set("session_id", $("reportSession").value);
  if ($("reportBuilding").value) params.set("building_id", $("reportBuilding").value);
  if ($("reportRoom").value) params.set("room_id", $("reportRoom").value);
  if ($("reportSenior").value) params.set("senior_id", $("reportSenior").value);

  const data = await api(`/api/reports?${params.toString()}`);
  state.reportRows = data.rows || [];
  const countUnit = window.EST_I18N?.getLang?.() === "ar" ? "سجل" : "records";
  $("reportSummary").textContent = `${t(data.title)} — ${data.row_count} ${countUnit}`;
  renderReportTable(state.reportRows.slice(0, 100));
}

const REPORT_COL_AR = {
  "Examination": "الدورة",
  "Date": "التاريخ",
  "Session": "الجلسة",
  "Building": "المبنى",
  "Room": "القاعة",
  "Senior Proctor": "السينيور",
  "Proctor Name": "اسم المراقب",
  "Employee ID": "الكود الوظيفي",
  "Attendance Status": "حالة الحضور",
  "Request Timestamp": "وقت الطلب",
  "Approval Timestamp": "وقت الحضور",
  "Departure Status": "حالة الانصراف",
  "Departure Timestamp": "وقت الانصراف",
  "Approval Method": "طريقة التسجيل",
  "Notes": "ملاحظات",
  "Missing Proctor": "المراقب الغائب",
  "Replacement Proctor": "البديل",
  "Reason": "السبب",
  "Status": "الحالة",
  "Requested At": "وقت الطلب",
  "Resolved At": "وقت الاعتماد",
  "Resolution Notes": "ملاحظات الاعتماد",
  "Timestamp": "التوقيت",
  "Actor Role": "الدور",
  "Actor": "المستخدم",
  "Action": "الإجراء",
  "Entity": "العنصر",
  "Entity ID": "المعرّف",
  "IP Address": "IP",
  "Details": "التفاصيل",
};

const REPORT_VAL_AR = {
  NOT_REQUESTED: "لم يسجل",
  PENDING_APPROVAL: "بانتظار الموافقة",
  PRESENT_APPROVED: "حاضر",
  MANUALLY_ADDED_APPROVED: "إدخال يدوي",
  REJECTED: "مرفوض",
  ABSENT: "غائب",
  NOT_DEPARTED: "لم ينصرف",
  DEPARTED: "انصرف",
  MANUAL_SENIOR_ENTRY: "إدخال يدوي",
  QR_SELF_CHECKIN: "مسح QR",
  SENIOR_BOARD: "لوحة السينيور",
  APPROVED_ASSIGNED: "تم التعيين",
  PENDING: "معلّق",
};

function formatReportCell(col, val) {
  if (val === null || val === undefined || val === "" || val === "-") return "—";
  const isAr = window.EST_I18N?.getLang?.() === "ar";
  if (col.includes("Timestamp") || col === "Timestamp" || col.endsWith(" At")) {
    return fmtTime(val);
  }
  if (isAr && REPORT_VAL_AR[val]) return REPORT_VAL_AR[val];
  return String(val);
}

function renderReportTable(rows) {
  const container = $("reportTable");
  if (!rows.length) {
    container.innerHTML = `<div class="empty">${escapeHtml(t("No data available"))}</div>`;
    return;
  }
  const isAr = window.EST_I18N?.getLang?.() === "ar";
  const hiddenCols = new Set(["Examination", "Employee ID", "Request Timestamp"]);
  const columns = Object.keys(rows[0]).filter((c) => !hiddenCols.has(c));
  container.innerHTML = `
    <table>
      <thead><tr>${columns.map((c) => `<th>${escapeHtml(isAr ? (REPORT_COL_AR[c] || c) : c)}</th>`).join("")}</tr></thead>
      <tbody>
        ${rows
          .map((row) => `<tr>${columns.map((c) => `<td>${escapeHtml(formatReportCell(c, row[c]))}</td>`).join("")}</tr>`)
          .join("")}
      </tbody>
    </table>`;
}

async function downloadReport() {
  const params = new URLSearchParams();
  params.set("type", $("reportType").value);
  if (state.activeExamId) params.set("examination_id", state.activeExamId);
  if ($("reportSession").value) params.set("session_id", $("reportSession").value);
  if ($("reportBuilding").value) params.set("building_id", $("reportBuilding").value);
  if ($("reportRoom").value) params.set("room_id", $("reportRoom").value);
  if ($("reportSenior").value) params.set("senior_id", $("reportSenior").value);

  const res = await fetch(`/api/reports/download?${params.toString()}`, { credentials: "same-origin" });
  if (!res.ok) {
    let message = `Report download failed (${res.status})`;
    try {
      const data = await res.json();
      if (data.error) message = data.error;
    } catch {
      // ignore
    }
    throw new Error(message);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${$("reportType").value.toLowerCase()}_report.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

async function commitImport(batchId) {
  const button = $("commitImportBtn");
  if (button) button.disabled = true;
  try {
    const res = await api("/api/import/commit", {
      method: "POST",
      body: { batch_id: Number(batchId) },
    });
    toast(`Imported ${res.imported_count} records`, "ok");
    $("importPreview").textContent = "Import confirmed.";
    $("importActions").innerHTML = "";
    await loadBatches();
  } finally {
    if (button) button.disabled = false;
  }
}

async function loadBatches() {
  if (!$("batchesList")) return;
  const data = await api("/api/import/batches");
  const batches = data.batches || [];
  const container = $("batchesList");
  if (!batches.length) {
    container.innerHTML = `<div class="empty">No batches</div>`;
    return;
  }
  container.innerHTML = batches
    .map(
      (b) => `
      <div class="list-item">
        <div>
          <div class="title">${escapeHtml(b.filename)}</div>
          <div class="sub">${escapeHtml(b.total_rows)} rows · ${escapeHtml(b.status)} · ${escapeHtml(fmtTime(b.created_at))}</div>
        </div>
        <span class="badge ${b.status === "CONFIRMED" ? "ok" : "warn"}">${escapeHtml(b.status)}</span>
      </div>`,
    )
    .join("");
}

async function loadAccounts() {
  if (!$("accountsContent")) return;
  $("accountsContent").innerHTML = `<div class="card">${loaderHtml("Loading Heads & Seniors...")}</div>`;
  const qs = state.activeExamId ? `?examination_id=${encodeURIComponent(state.activeExamId)}` : "";
  const data = await api(`/api/accounts${qs}`);
  state.accounts = data;
  renderAccounts();
}

function getFilteredAccountBuildings() {
  const data = state.accounts;
  if (!data) return [];
  const buildingFilter = Number($("accountsBuilding").value) || 0;
  const sessionFilter = Number($("accountsSession").value) || 0;
  const query = ($("accountsSearch").value || "").trim().toLowerCase();
  const defaultPass = data.default_senior_password || "Senior@2026";

  const controlByBuilding = new Map();
  for (const cr of data.control_rooms || []) {
    if (!controlByBuilding.has(cr.building_id)) controlByBuilding.set(cr.building_id, []);
    const list = controlByBuilding.get(cr.building_id);
    if (!list.some((x) => String(x.room_number || "").trim() === String(cr.room_number || "").trim())) {
      list.push(cr);
    }
  }

  const seniorByNorm = new Map();
  for (const s of data.seniors || []) seniorByNorm.set(s.normalized_name, s);

  const byBuilding = new Map();
  for (const b of data.buildings || []) {
    if (buildingFilter && b.id !== buildingFilter) continue;
    const headNorm = String(b.head_of_building_name || "").replace(/\s+/g, " ").trim().toLowerCase();
    const headSenior = seniorByNorm.get(headNorm) || null;
    byBuilding.set(b.id, {
      building_id: b.id,
      building_name: b.name,
      head_name: b.head_of_building_name || "—",
      head_username: headSenior?.username || "—",
      head_mobile: headSenior?.mobile_normalized || "",
      head_senior_id: headSenior?.senior_id || null,
      head_board_token: headSenior?.board_token || null,
      head_short_code: headSenior?.short_code || null,
      default_password: defaultPass,
      control_rooms: controlByBuilding.get(b.id) || [],
      seniorsMap: new Map(),
    });
  }

  for (const a of data.assignments || []) {
    if (buildingFilter && a.building_id !== buildingFilter) continue;
    if (sessionFilter && a.session_id !== sessionFilter) continue;
    const bGroup = byBuilding.get(a.building_id);
    if (!bGroup) continue;
    if (!bGroup.seniorsMap.has(a.senior_id)) {
      const headNorm = String(bGroup.head_name || "").replace(/\s+/g, " ").trim().toLowerCase();
      const isHead = Boolean(a.is_head_of_building) || a.normalized_name === headNorm;
      bGroup.seniorsMap.set(a.senior_id, {
        senior_id: a.senior_id,
        full_name: a.senior_name,
        username: a.username,
        password: defaultPass,
        mobile: a.mobile_normalized || "",
        board_token: a.board_token || null,
        short_code: a.short_code || null,
        is_head: isHead,
        rooms: [],
      });
    }
    const seniorEntry = bGroup.seniorsMap.get(a.senior_id);
    const sessionLabel = a.session_name || a.session_code || "";
    const roomLabel = `${a.room_number}${a.room_category === "CONTROL_ROOM" ? " (Control)" : ""} — ${sessionLabel}`.trim();
    if (!seniorEntry.rooms.some((r) => r.room_id === a.room_id && r.session_id === a.session_id)) {
      seniorEntry.rooms.push({
        room_id: a.room_id, session_id: a.session_id, label: roomLabel,
        category: a.room_category, room_number: a.room_number,
        qr_token: a.qr_token || null, attendance_status: a.attendance_status || null,
        building_name: a.building_name, session_name: sessionLabel, exam_date: a.exam_date,
      });
    }
  }

  for (const b of byBuilding.values()) {
    if (b.head_senior_id && !b.seniorsMap.has(b.head_senior_id)) {
      const hs = (data.seniors || []).find((s) => s.senior_id === b.head_senior_id);
      if (hs) b.seniorsMap.set(hs.senior_id, { senior_id: hs.senior_id, full_name: hs.full_name, username: hs.username, password: defaultPass, mobile: hs.mobile_normalized || "", board_token: hs.board_token || null, short_code: hs.short_code || null, is_head: true, rooms: [] });
    }
  }

  const result = [];
  for (const b of byBuilding.values()) {
    let seniors = [...b.seniorsMap.values()].sort((x, y) => (y.is_head === x.is_head ? x.full_name.localeCompare(y.full_name, "ar") : y.is_head ? 1 : -1));
    if (query) {
      const bMatches = b.building_name.toLowerCase().includes(query) || b.head_name.toLowerCase().includes(query) || b.head_username.toLowerCase().includes(query);
      if (!bMatches) {
        seniors = seniors.filter((s) => s.full_name.toLowerCase().includes(query) || s.username.toLowerCase().includes(query) || s.rooms.some((r) => r.label.toLowerCase().includes(query)));
      }
      if (!bMatches && seniors.length === 0) continue;
    }
    result.push({ ...b, seniors });
  }
  return result;
}

function seniorBoardLink(boardToken, shortCode = null) {
  if (shortCode) return `${location.origin}/senior.html?c=${encodeURIComponent(shortCode)}`;
  if (!boardToken) return "";
  return `${location.origin}/senior.html?token=${encodeURIComponent(boardToken)}`;
}

function openSeniorQrModal(payload) {
  const modal = $("seniorQrModal");
  if (!modal) return;
  $("seniorQrTitle").textContent = `${payload.name || "Supervisor"} (${payload.is_head ? "Head" : "Senior"})`;
  $("seniorQrSub").textContent = `${payload.building_name || ""} — Opens without username or password`;
  $("seniorQrLinkInput").value = payload.board_link || "";
  $("seniorQrOpenLink").href = payload.board_link || "#";
  const waBtn = $("seniorQrWaLink");
  if (payload.wa_url) {
    waBtn.href = payload.wa_url;
    waBtn.hidden = false;
  } else {
    waBtn.hidden = true;
  }
  const box = $("seniorQrBox");
  box.innerHTML = "";
  if (payload.board_link && typeof window.renderBrandedQr === "function") {
    window.renderBrandedQr(box, payload.board_link, 240);
  } else if (payload.board_link && typeof QRCode !== "undefined") {
    new QRCode(box, {
      text: payload.board_link,
      width: 240,
      height: 240,
      correctLevel: QRCode.CorrectLevel.H,
    });
  } else {
    box.innerHTML = '<div class="empty">Unable to generate QR</div>';
  }
  modal.hidden = false;
}

function accountShareText(person, buildingName, defaultPass) {
  const boardUrl = seniorBoardLink(person.board_token, person.short_code);
  const lines = [
    `Hello ${person.full_name}`,
    `Your EST Supervision Board (${buildingName})`,
  ];
  if (boardUrl) {
    lines.push(
      "",
      `Open this direct passwordless link to view and mark attendance for your assigned staff:`,
      boardUrl,
    );
  }
  lines.push(
    "",
    `Or full login credentials:`,
    `Username: ${person.username}`,
    `Password: ${person.password || defaultPass}`,
    `System URL: ${location.origin}/`,
  );
  const rooms = (person.rooms || []).filter((r) => r.qr_token);
  if (rooms.length) {
    lines.push("", "Assigned room QR links:");
    for (const r of rooms) lines.push(`- ${r.label}: ${roomQrLink(r)}`);
  }
  return lines.join("\n");
}

function renderAccounts() {
  const container = $("accountsContent");
  if (!container) return;
  const groups = getFilteredAccountBuildings();
  if (!groups.length) {
    container.innerHTML = `<div class="card"><div class="empty">No matching accounts found</div></div>`;
    return;
  }
  container.innerHTML = groups
    .map((g) => {
      const ctrlText = g.control_rooms.length
        ? g.control_rooms.map((c) => `${c.room_number} (${c.floor_label || "Control"})`).join(" • ")
        : "No control room registered";
      const headPhone = g.head_mobile || "";
      const headPerson = g.seniors.find((s) => s.is_head) || { full_name: g.head_name, username: g.head_username, password: g.default_password, board_token: g.head_board_token, short_code: g.head_short_code, rooms: [] };
      const headBoardLink = seniorBoardLink(headPerson.board_token || g.head_board_token, headPerson.short_code || g.head_short_code);
      const headWa = headPhone ? waLink(headPhone, accountShareText(headPerson, g.building_name, g.default_password)) : null;
      const headQrPayload = headBoardLink
        ? encodeURIComponent(JSON.stringify({ name: g.head_name, is_head: true, building_name: g.building_name, board_link: headBoardLink, wa_url: headWa }))
        : "";

      const rowsHtml = g.seniors.length
        ? g.seniors
            .map((s) => {
              const boardLink = seniorBoardLink(s.board_token, s.short_code);
              const wa = waLink(s.mobile, accountShareText(s, g.building_name, g.default_password));
              const phone = formatPhoneDisplay(s.mobile);
              const copyPayload = encodeURIComponent(JSON.stringify({ name: s.full_name, username: s.username, password: s.password, link: location.origin + "/", board_link: boardLink }));
              const qrPayload = boardLink
                ? encodeURIComponent(JSON.stringify({ name: s.full_name, is_head: s.is_head, building_name: g.building_name, board_link: boardLink, wa_url: wa }))
                : "";
              return `
            <tr>
              <td>
                <div class="person-cell">
                  <strong>${escapeHtml(s.full_name)}</strong>
                  <div class="person-badges">${s.is_head ? `<span class="badge ok">Head</span>` : `<span class="badge">Senior</span>`}</div>
                </div>
              </td>
              <td class="mono nowrap" dir="ltr">${escapeHtml(s.username)}</td>
              <td class="mono nowrap" dir="ltr"><span class="masked-pass" data-pass="${escapeHtml(s.password)}">••••••••</span> <button type="button" class="btn small ghost" data-reveal-pass="1">${escapeHtml(window.EST_I18N?.getLang?.() === "ar" ? "إظهار" : "Show")}</button></td>
              <td class="mono nowrap phone-cell" dir="ltr">${escapeHtml(phone || "—")}</td>
              <td>
                <div class="btn-row actions-compact">
                  ${qrPayload ? `<button class="btn small" type="button" data-senior-qr="${qrPayload}" title="Show QR & passwordless link">QR &amp; Link</button>` : ""}
                  ${boardLink ? `<button class="btn small ghost" type="button" data-copy-link="${encodeURIComponent(boardLink)}" title="Copy direct link">Copy Link</button>` : ""}
                  ${wa ? `<a class="btn small teal" href="${escapeHtml(wa)}" target="_blank" rel="noopener" title="Send direct link via WhatsApp">WhatsApp</a>` : `<span class="notice">No phone</span>`}
                  <button class="btn small secondary" type="button" data-copy="${copyPayload}" title="Copy all">Copy</button>
                </div>
              </td>
              <td class="rooms-cell">${s.rooms.map((r) => `<span class="chip ${r.category === "CONTROL_ROOM" ? "ctrl" : ""}">${escapeHtml(r.label)}</span>`).join(" ") || '<span class="notice">—</span>'}</td>
            </tr>`;
            })
            .join("")
        : `<tr><td colspan="6"><div class="empty">No seniors in this building for current filter</div></td></tr>`;

      return `
        <div class="card account-card">
          <div class="account-head">
            <div class="account-head-main">
              <div class="account-building-name">${escapeHtml(g.building_name)}</div>
              <div class="account-meta">
                <span class="meta-pill">Head: <strong>${escapeHtml(g.head_name)}</strong></span>
                <span class="meta-pill">User: <span class="mono nowrap" dir="ltr">${escapeHtml(g.head_username)}</span></span>
                <span class="meta-pill">Pass: <span class="mono nowrap masked-pass" dir="ltr" data-pass="${escapeHtml(g.default_password)}">••••••••</span> <button type="button" class="btn small ghost" data-reveal-pass="1">${escapeHtml(window.EST_I18N?.getLang?.() === "ar" ? "إظهار" : "Show")}</button></span>
                ${headPhone ? `<span class="meta-pill">Mobile: <span class="mono nowrap" dir="ltr">${escapeHtml(formatPhoneDisplay(headPhone))}</span></span>` : ""}
              </div>
              <div class="notice" style="margin-top:6px">Control Room: <strong>${escapeHtml(ctrlText)}</strong></div>
            </div>
            <div class="account-head-actions">
              ${headQrPayload ? `<button class="btn small" type="button" data-senior-qr="${headQrPayload}">Head QR &amp; Link</button>` : ""}
              ${headBoardLink ? `<button class="btn small ghost" type="button" data-copy-link="${encodeURIComponent(headBoardLink)}">Copy Link</button>` : ""}
              ${headWa ? `<a class="btn small teal" href="${escapeHtml(headWa)}" target="_blank" rel="noopener">WhatsApp Head</a>` : `<span class="notice">No Head phone</span>`}
              <span class="badge ok">${g.seniors.length} Seniors</span>
            </div>
          </div>
          <div class="table-wrap">
            <table class="accounts-table">
              <thead><tr><th>Name</th><th>Username</th><th>Password</th><th>Mobile</th><th>Quick Share</th><th>Rooms</th></tr></thead>
              <tbody>${rowsHtml}</tbody>
            </table>
          </div>
        </div>`;
    })
    .join("");
}

function printAccounts() {
  const groups = getFilteredAccountBuildings();
  if (!groups.length) return toast("No data to print", "error");
  const w = window.open("", "_blank", "width=900,height=750");
  if (!w) return toast("Please allow popups for printing", "error");
  const sections = groups
    .map((g) => {
      const ctrlText = g.control_rooms.length
        ? g.control_rooms.map((c) => c.room_number).join(", ")
        : "—";
      const rows = g.seniors
        .map(
          (s) => `<tr>
            <td>${escapeHtml(s.full_name)} ${s.is_head ? "(Head)" : ""}</td>
            <td style="font-family:monospace">${escapeHtml(s.username)}</td>
            <td style="font-family:monospace">${escapeHtml(s.password)}</td>
            <td style="font-family:monospace" dir="ltr">${escapeHtml(formatPhoneDisplay(s.mobile))}</td>
            <td>${s.rooms.map((r) => escapeHtml(r.label)).join(" | ")}</td>
          </tr>`,
        )
        .join("");
      return `<div class="section">
        <h2>${escapeHtml(g.building_name)}</h2>
        <p><strong>Head:</strong> ${escapeHtml(g.head_name)} | <strong>Username:</strong> <code>${escapeHtml(g.head_username)}</code> | <strong>Password:</strong> <code>${escapeHtml(g.default_password)}</code></p>
        <p><strong>Control Rooms:</strong> ${escapeHtml(ctrlText)}</p>
        <table>
          <thead><tr><th>Name</th><th>Username</th><th>Password</th><th>Mobile</th><th>Rooms &amp; Control</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>`;
    })
    .join("");
  w.document.write(`<!doctype html><html lang="en" dir="ltr"><head><meta charset="utf-8"><title>Head &amp; Senior Accounts</title>
    <style>body{font-family:system-ui,Arial,sans-serif;padding:24px;color:#111}
    h1{margin:0 0 16px;font-size:20px}h2{margin:0 0 6px;font-size:17px;color:#0f766e}
    p{margin:4px 0 10px;font-size:13px}.section{border:1px solid #cbd5e1;border-radius:10px;padding:16px;margin-bottom:18px;page-break-inside:avoid}
    table{width:100%;border-collapse:collapse;font-size:12px}th,td{border:1px solid #cbd5e1;padding:6px 8px;text-align:left}
    th{background:#f1f5f9}</style></head><body>
    <h1>Head &amp; Senior Accounts &amp; Control Rooms — EST</h1>
    ${sections}</body></html>`);
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 250);
}

function ensurePsState() {
  if (!state.ps) {
    state.ps = { rounds: [], roundId: null, centers: [], buildingId: null, cat: "EST1", sheetKey: null, filter: "ALL" };
  }
  return state.ps;
}

function sheetCategory(sheet) {
  if (sheet.is_assn) return "ASSN";
  if (String(sheet.est_type || "").includes("2")) return "EST2";
  return "EST1";
}

async function createNewRound() {
  const resDlg = await openAppDialog({
    icon: "📅",
    tone: "ok",
    title: "Create New Round",
    fields: [
      { name: "name", label: "Round Name", required: true, minlength: 2, placeholder: "Round 1 — February 2027" },
      { name: "start_date", label: "Start Date", type: "date", value: "2027-02-12", required: true },
    ],
    confirmText: "Save",
    confirmTone: "teal",
  });
  if (!resDlg || !resDlg.name.trim()) return;
  const res = await api("/api/rounds", {
    method: "POST",
    body: { name: resDlg.name.trim(), start_date: (resDlg.start_date || "2027-02-12").trim() },
  });
  toast(`Created round: ${res.round.name}`, "ok");
  await loadLookups();
  await loadPrintSheets(res.round.id);
}

async function renameCurrentRound() {
  const ps = ensurePsState();
  const cur = (ps.rounds || []).find((r) => r.id === ps.roundId);
  if (!cur) return;
  const resDlg = await openAppDialog({
    icon: "✏️",
    tone: "",
    title: "Rename Round",
    fields: [{ name: "name", label: "Round Name", value: cur.name, required: true, minlength: 2 }],
    confirmText: "Save",
    confirmTone: "teal",
  });
  if (!resDlg || !resDlg.name.trim()) return;
  await api("/api/rounds", { method: "PATCH", body: { id: cur.id, name: resDlg.name.trim() } });
  toast("Round renamed", "ok");
  await loadLookups();
  await loadPrintSheets(cur.id);
}

async function loadPrintSheets(examinationId = null, opts = {}) {
  if (!$("printSheetsWrapper")) return;
  if (!opts.silent) {
    $("printSheetsWrapper").innerHTML = loaderHtml("Loading paper register sheets from database...");
  }
  const ps = ensurePsState();
  const targetId = examinationId || state.activeExamId || ps.roundId || "";
  const qs = targetId ? `?examination_id=${encodeURIComponent(targetId)}` : "";
  try {
    const data = await api(`/api/print-sheets${qs}`);
    state.printSheets = data;
  } catch (err) {
    $("printSheetsWrapper").innerHTML = `<div class="card"><div class="alert">${escapeHtml(err.message || "Unable to load paper sheets")}</div><button type="button" class="btn secondary" id="psRetryBtn">${escapeHtml(t("Refresh"))}</button></div>`;
    $("psRetryBtn")?.addEventListener("click", () => loadPrintSheets(examinationId, opts).catch(() => {}));
    return;
  }
  const data = state.printSheets;
  ps.rounds = data.rounds || [];
  ps.roundId = data.selected_round_id || null;
  if (ps.roundId) {
    state.activeExamId = ps.roundId;
    if ($("globalRoundSelect") && [...$("globalRoundSelect").options].some((o) => o.value === String(ps.roundId))) {
      $("globalRoundSelect").value = String(ps.roundId);
    }
  }

  if ($("psRoundSelect")) {
    $("psRoundSelect").innerHTML = ps.rounds
      .map((r) => `<option value="${r.id}" ${r.id === ps.roundId ? "selected" : ""}>${escapeHtml(r.name)} (${r.center_count} Centers)</option>`)
      .join("");
  }
  if ($("psRoundCount")) {
    $("psRoundCount").textContent = `${ps.rounds.length} Rounds`;
  }

  const byBuilding = new Map();
  for (const b of data.buildings || []) {
    byBuilding.set(b.id, {
      building_id: b.id,
      building_name: b.name,
      head_name: b.head_name || "—",
      sheets: [],
      hasEst1: false,
      hasEst2: false,
      hasAssn: false,
    });
  }
  for (const s of data.sheets || []) {
    let c = byBuilding.get(s.building_id);
    if (!c) {
      c = {
        building_id: s.building_id,
        building_name: s.building_name,
        head_name: s.head_name || "—",
        sheets: [],
        hasEst1: false,
        hasEst2: false,
        hasAssn: false,
      };
      byBuilding.set(s.building_id, c);
    }
    const cat = sheetCategory(s);
    const enriched = { ...s, cat };
    c.sheets.push(enriched);
    if (cat === "EST1") c.hasEst1 = true;
    if (cat === "EST2") c.hasEst2 = true;
    if (cat === "ASSN") c.hasAssn = true;
  }

  ps.centers = [...byBuilding.values()].filter((c) => c.sheets.length > 0);
  if (!ps.buildingId || !ps.centers.some((c) => c.building_id === ps.buildingId)) {
    ps.buildingId = ps.centers[0]?.building_id || null;
  }
  renderPrintSidebar();
  renderPrintWorkspace();
}

function getFilteredPrintCenters() {
  const ps = ensurePsState();
  const q = ($("psSearch")?.value || "").trim().toLowerCase();
  const qDigits = q.replace(/\D/g, "").replace(/^0+/, "");
  const f = ps.filter || "ALL";
  return ps.centers.filter((c) => {
    if (f === "EST1_2" && !(c.hasEst1 && c.hasEst2)) return false;
    if (f === "EST1_ONLY" && !(c.hasEst1 && !c.hasEst2 && !c.hasAssn)) return false;
    if (f === "ASSN" && !c.hasAssn) return false;
    if (!q) return true;
    return (
      c.building_name.toLowerCase().includes(q) ||
      c.head_name.toLowerCase().includes(q) ||
      c.sheets.some(
        (s) =>
          s.sheet_name.toLowerCase().includes(q) ||
          (s.senior_name || "").toLowerCase().includes(q) ||
          s.rows.some((r) => {
            if (r.name.toLowerCase().includes(q) || (r.ptype || "").toLowerCase().includes(q) || (r.room || "").toLowerCase().includes(q)) return true;
            if (qDigits.length >= 3 && String(r.mobile || "").replace(/\D/g, "").replace(/^0+/, "").includes(qDigits)) return true;
            return false;
          }),
      )
    );
  });
}

function renderPrintSidebar() {
  const ps = ensurePsState();
  const listEl = $("psCentersList");
  if (!listEl) return;
  const q = ($("psSearch")?.value || "").trim().toLowerCase();
  const qDigits = q.replace(/\D/g, "").replace(/^0+/, "");
  const filtered = getFilteredPrintCenters();
  $("psCenterCount").textContent = `${filtered.length} Centers`;

  if (!filtered.length) {
    listEl.innerHTML = `<div class="empty" style="color:#94a3b8;padding:24px">No matching centers</div>`;
    return;
  }

  let html = filtered
    .map((c, idx) => {
      const active = c.building_id === ps.buildingId ? "active" : "";
      const badges = [
        c.hasEst1 ? `<span class="ps-badge ps-badge-est1">EST1</span>` : "",
        c.hasEst2 ? `<span class="ps-badge ps-badge-est2">EST2</span>` : "",
        c.hasAssn ? `<span class="ps-badge ps-badge-assn">ASSN</span>` : "",
      ].join("");
      return `
        <button type="button" class="ps-center-item ${active}" data-ps-center="${c.building_id}">
          <div class="ps-center-row">
            <span class="ps-center-num">${idx + 1}</span>
            <div class="ps-center-info">
              <div class="ps-center-name">${escapeHtml(c.building_name)}</div>
              <div class="ps-center-sub">Head: ${escapeHtml(c.head_name)}</div>
            </div>
          </div>
          <div class="ps-center-badges">
            ${badges}
            <span class="ps-badge ps-badge-count">${c.sheets.length} sheets</span>
          </div>
        </button>
      `;
    })
    .join("");

  if (q) {
    const matches = [];
    for (const c of filtered) {
      for (const s of c.sheets) {
        for (const r of s.rows) {
          const mobDigits = String(r.mobile || "").replace(/\D/g, "").replace(/^0+/, "");
          const hit =
            r.name.toLowerCase().includes(q) ||
            (r.ptype || "").toLowerCase().includes(q) ||
            (r.room || "").toLowerCase().includes(q) ||
            (qDigits.length >= 3 && mobDigits.includes(qDigits));
          if (hit) {
            matches.push({
              assignment_id: r.assignment_id,
              building_id: c.building_id,
              building_name: c.building_name,
              cat: s.cat,
              sheet_key: s.key,
              sheet_name: s.sheet_name,
              name: r.name,
              ptype: r.ptype,
              room: r.room,
            });
          }
          if (matches.length >= 30) break;
        }
        if (matches.length >= 30) break;
      }
      if (matches.length >= 30) break;
    }
    if (matches.length) {
      html += `<div class="ps-matches-hdr">Matching Staff (${matches.length})</div>`;
      html += matches
        .map(
          (m) => `
          <button type="button" class="ps-person-match" data-ps-jump="${escapeHtml(m.sheet_key)}" data-ps-building="${m.building_id}" data-ps-cat="${m.cat}" data-ps-assignment="${m.assignment_id}">
            <div class="ps-pm-name">${escapeHtml(m.name)}</div>
            <div class="ps-pm-meta">${escapeHtml(m.building_name)} • ${escapeHtml(m.sheet_name)} • ${escapeHtml(m.room)}</div>
          </button>
        `,
        )
        .join("");
    }
  }

  listEl.innerHTML = html;
}

function selectPrintCenter(buildingId) {
  const ps = ensurePsState();
  ps.buildingId = buildingId;
  ps.sheetKey = "ALL";
  renderPrintSidebar();
  renderPrintWorkspace();
}

function renderPrintWorkspace(printAllCenter = false) {
  const ps = ensurePsState();
  const center = ps.centers.find((c) => c.building_id === ps.buildingId) || ps.centers[0];
  const wrapper = $("printSheetsWrapper");
  const activeRound = (ps.rounds || []).find((r) => r.id === ps.roundId);
  if (!center || !wrapper) {
    $("psCenterTitle").textContent = activeRound ? activeRound.name : "—";
    $("psCenterMeta").textContent = "0 Centers • 0 Sheets • 0 Assignments";
    $("psCatTabs").innerHTML = "";
    $("psSheetTabs").innerHTML = "";
    if (wrapper) {
      wrapper.innerHTML = `<div class="card" style="max-width:560px;margin:24px auto;text-align:center">
        <div style="font-size:38px;margin-bottom:8px">📂</div>
        <h3>${escapeHtml(activeRound?.name || "This round")} is currently empty</h3>
        <p class="card-sub">Import Excel workbooks into this round to generate printable sheets and QR codes automatically.</p>
        ${activeRound ? `<button type="button" class="btn teal" data-open-import-round="${escapeHtml(activeRound.code)}">Import Excel into this Round</button>` : ""}
      </div>`;
    }
    return;
  }
  ps.buildingId = center.building_id;

  const totalPeople = center.sheets.reduce((acc, s) => acc + s.rows.length, 0);
  $("psCenterTitle").textContent = center.building_name;
  $("psCenterMeta").textContent = `Head: ${center.head_name} • ${center.sheets.length} Sheets • ${totalPeople} Assignments (Synced from DB)`;

  const cats = [
    { key: "EST1", label: "EST 1", cls: "active-est1" },
    { key: "EST2", label: "EST 2", cls: "active-est2" },
    { key: "ASSN", label: "ASSN", cls: "active-assn" },
  ].map((cat) => ({
    ...cat,
    sheets: center.sheets.filter((s) => s.cat === cat.key),
  })).filter((cat) => cat.sheets.length > 0);

  if (!cats.some((c) => c.key === ps.cat)) {
    ps.cat = cats[0]?.key || "EST1";
  }

  $("psCatTabs").innerHTML = cats
    .map((cat) => {
      const active = cat.key === ps.cat ? cat.cls : "";
      return `<button type="button" class="ps-cat-tab ${active}" data-ps-cat="${cat.key}">${cat.label} (${cat.sheets.length})</button>`;
    })
    .join("");

  const activeCatSheets = cats.find((c) => c.key === ps.cat)?.sheets || [];
  if (ps.sheetKey !== "ALL" && (!ps.sheetKey || !activeCatSheets.some((s) => s.key === ps.sheetKey))) {
    ps.sheetKey = activeCatSheets.length > 1 ? "ALL" : (activeCatSheets[0]?.key || null);
  }

  const allTab = activeCatSheets.length > 1
    ? `<button type="button" class="ps-sheet-tab ${ps.sheetKey === "ALL" ? "active" : ""}" data-ps-sheet="ALL">All Sheets (${activeCatSheets.length})</button>`
    : "";
  $("psSheetTabs").innerHTML = allTab + activeCatSheets
    .map((s) => {
      const active = s.key === ps.sheetKey ? "active" : "";
      return `<button type="button" class="ps-sheet-tab ${active}" data-ps-sheet="${escapeHtml(s.key)}">${escapeHtml(s.sheet_name)} (${s.rows.length})</button>`;
    })
    .join("");

  const sheetsToRender = printAllCenter
    ? center.sheets
    : ps.sheetKey === "ALL"
      ? activeCatSheets
      : activeCatSheets.filter((s) => s.key === ps.sheetKey);

  if (!sheetsToRender.length) {
    wrapper.innerHTML = `<div class="card"><div class="empty">No sheets in this category</div></div>`;
    return;
  }

  const { htmlOut, qrTargets } = buildPaperRegisterPages(sheetsToRender);
  wrapper.innerHTML = `<div class="pages-wrapper">${htmlOut}</div>`;
  for (const t of qrTargets) {
    const el = document.getElementById(t.id);
    if (el && typeof window.renderBrandedQr === "function") {
      window.renderBrandedQr(el, t.url, 86);
    }
  }
  if (ps.highlightAssignmentId) {
    const targetRow = wrapper.querySelector(`tr[data-assignment-id="${ps.highlightAssignmentId}"]`);
    if (targetRow) {
      targetRow.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }
}

function computeRoomSpans(rowsSlice) {
  const spans = new Array(rowsSlice.length).fill(1);
  let i = 0;
  while (i < rowsSlice.length) {
    const rm = (rowsSlice[i].room || "").trim();
    if (!rm) {
      spans[i] = 1;
      i++;
      continue;
    }
    let j = i + 1;
    while (j < rowsSlice.length && (rowsSlice[j].room || "").trim() === rm) j++;
    const count = j - i;
    spans[i] = count;
    for (let k = i + 1; k < j; k++) spans[k] = 0;
    i = j;
  }
  return spans;
}

function buildPaperRegisterPages(sheets) {
  const ROWS_PER_PAGE = 15;
  const qrTargets = [];
  const ps = ensurePsState();
  const q = ($("psSearch")?.value || "").trim().toLowerCase();
  const qDigits = q.replace(/\D/g, "").replace(/^0+/, "");
  let htmlOut = "";

  for (const sheet of sheets) {
    const rows = sheet.rows || [];
    const totalPages = Math.max(1, Math.ceil(rows.length / ROWS_PER_PAGE));
    const boardUrl = sheet.short_code
      ? `${location.origin}/senior.html?c=${encodeURIComponent(sheet.short_code)}`
      : sheet.board_token
        ? `${location.origin}/senior.html?token=${encodeURIComponent(sheet.board_token)}&session_id=${sheet.session_id}&sheet=${encodeURIComponent(sheet.sheet_name)}`
        : "";

    for (let pIdx = 0; pIdx < totalPages; pIdx++) {
      const start = pIdx * ROWS_PER_PAGE;
      const slice = rows.slice(start, start + ROWS_PER_PAGE);
      const spans = computeRoomSpans(slice);
      const pageNum = pIdx + 1;
      const qrId = `ps-qr-${sheet.building_id}-${sheet.session_id}-${pIdx}-${qrTargets.length}`;
      if (boardUrl) qrTargets.push({ id: qrId, url: boardUrl });

      const tbodyHtml = slice
        .map((row, idx) => {
          const absIdx = start + idx + 1;
          const rowCls = idx % 2 === 0 ? "odd-row" : "even-row";
          const mob = formatPhoneDisplay(row.mobile || "");
          const mobDigits = String(row.mobile || "").replace(/\D/g, "").replace(/^0+/, "");
          const isJump = ps.highlightAssignmentId && Number(ps.highlightAssignmentId) === Number(row.assignment_id);
          const isSearchHit = Boolean(q) && (
            row.name.toLowerCase().includes(q) ||
            (row.ptype || "").toLowerCase().includes(q) ||
            (row.room || "").toLowerCase().includes(q) ||
            (qDigits.length >= 3 && mobDigits.includes(qDigits))
          );
          const highlightCls = isJump ? " search-match-row jump-pulse" : isSearchHit ? " search-match-row" : "";
          const rowState = encodeURIComponent(JSON.stringify({
            assignment_id: row.assignment_id,
            name: row.name,
            ptype: row.ptype,
            mobile: mob || row.mobile || "",
            ipep: row.ipep || "",
            room: row.room || "",
          }));
          const span = spans[idx];
          const roomTd = span > 0
            ? `<td class="col-room" rowspan="${span}" contenteditable="true" data-ps-inline="room" data-ps-row="${rowState}" data-orig="${escapeHtml(row.room || "")}">${escapeHtml(row.room || "")}</td>`
            : "";
          const editPayload = rowState;
          const insertAfterPayload = encodeURIComponent(JSON.stringify({
            mode: "ADD",
            building_id: sheet.building_id,
            session_id: sheet.session_id,
            sheet_name: sheet.sheet_name,
            senior_id: sheet.senior_id || null,
            insert_after_assignment_id: row.assignment_id,
            insert_after_order: absIdx,
            after_label: `Row ${absIdx} (${row.name})`,
            room: row.room || "",
          }));
          const insertTopPayload = absIdx === 1
            ? encodeURIComponent(JSON.stringify({
                mode: "ADD",
                building_id: sheet.building_id,
                session_id: sheet.session_id,
                sheet_name: sheet.sheet_name,
                senior_id: sheet.senior_id || null,
                insert_after_assignment_id: 0,
                insert_after_order: 0,
                after_label: "Top of sheet (before Row 1)",
                room: row.room || "",
              }))
            : "";
          return `
            <tr class="${rowCls}${highlightCls}" data-assignment-id="${row.assignment_id}" data-sheet-key="${escapeHtml(sheet.key)}" draggable="true">
              <td class="col-no td-insert-anchor">
                <div class="td-no-wrap">
                  <span class="drag-handle no-print" title="Drag to reorder">⋮⋮</span>
                  <span>${absIdx}</span>
                  ${insertTopPayload ? `<button type="button" class="row-insert-btn row-insert-top no-print" title="Insert row at top" data-ps-insert="${insertTopPayload}">+</button>` : ""}
                  <button type="button" class="row-insert-btn row-insert-bottom no-print" title="Insert row below Row ${absIdx}" data-ps-insert="${insertAfterPayload}">+</button>
                </div>
              </td>
              <td class="col-name" contenteditable="true" data-ps-inline="name" data-ps-row="${rowState}" data-orig="${escapeHtml(row.name)}">${escapeHtml(row.name)}</td>
              <td class="col-type" contenteditable="true" data-ps-inline="ptype" data-ps-row="${rowState}" data-orig="${escapeHtml(row.ptype)}">${escapeHtml(row.ptype)}</td>
              <td class="col-mobile" dir="ltr" contenteditable="true" data-ps-inline="mobile" data-ps-row="${rowState}" data-orig="${escapeHtml(mob)}">${escapeHtml(mob)}</td>
              <td class="col-ipep" contenteditable="true" data-ps-inline="ipep" data-ps-row="${rowState}" data-orig="${escapeHtml(row.ipep || "")}">${escapeHtml(row.ipep || "")}</td>
              ${roomTd}
              <td class="col-sig">${
                row.attendance_status === "PRESENT_APPROVED" || row.attendance_status === "MANUALLY_ADDED_APPROVED"
                  ? `<span class="ps-att-pill present no-print">✓ Present</span>`
                  : row.attendance_status === "ABSENT"
                    ? `<span class="ps-att-pill absent no-print">✗ Absent</span>`
                    : ""
              }<div class="sig-line"></div></td>
              <td class="col-time">${
                row.attendance_time && (row.attendance_status === "PRESENT_APPROVED" || row.attendance_status === "MANUALLY_ADDED_APPROVED" || row.attendance_status === "ABSENT")
                  ? `<span class="ps-time-live ${row.attendance_status === "ABSENT" ? "absent" : "present"} no-print">${escapeHtml(new Date(row.attendance_time).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: true, timeZone: "Africa/Cairo" }))}</span><span class="ps-time-print-only">__ : __</span>`
                  : "__ : __"
              }</td>
              <td class="col-sig">${
                row.departure_status === "DEPARTED"
                  ? `<span class="ps-att-pill departed no-print">✓ Departed</span>`
                  : ""
              }<div class="sig-line"></div></td>
              <td class="col-time td-actions-anchor">
                <div class="td-time-wrap">
                  <span>${
                    row.departure_time && row.departure_status === "DEPARTED"
                      ? `<span class="ps-time-live departed no-print">${escapeHtml(new Date(row.departure_time).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: true, timeZone: "Africa/Cairo" }))}</span><span class="ps-time-print-only">__ : __</span>`
                      : "__ : __"
                  }</span>
                  <div class="row-actions-bar no-print">
                    <button type="button" class="row-act-btn row-edit-btn" title="Edit" data-ps-edit="${editPayload}">✏️</button>
                    <button type="button" class="row-act-btn row-del-btn" title="Delete" data-ps-del="${row.assignment_id}" data-ps-name="${escapeHtml(row.name)}">×</button>
                  </div>
                </div>
              </td>
            </tr>
          `;
        })
        .join("");

      const pageSub = totalPages > 1 ? `<div class="meta-line">(Page ${pageNum} of ${totalPages})</div>` : "";
      const assnBadge = sheet.is_assn ? `<span class="assn-badge">ASSN</span>` : "";
      const metaBase = {
        building_id: sheet.building_id,
        session_id: sheet.session_id,
        sheet_name: sheet.sheet_name,
      };
      const metaCtx = (field, orig) =>
        `contenteditable="true" data-ps-meta="${field}" data-ps-meta-ctx="${encodeURIComponent(JSON.stringify(metaBase))}" data-orig="${escapeHtml(orig)}"`;

      htmlOut += `
        <div class="print-page">
          <div>
            <div class="top-header">
              <div class="logo-box">
                <img src="/assets/est-logo.png" alt="EST Logo" />
              </div>
              <div class="title-box">
                <div class="main-title">PROCTOR ATTENDANCE &amp; ASSIGNMENT REGISTER ${assnBadge}</div>
                <div class="center-subtitle">Center: <strong ${metaCtx("center_subtitle", sheet.center_subtitle || sheet.building_name)}>${escapeHtml(sheet.center_subtitle || sheet.building_name)}</strong></div>
              </div>
              <div class="meta-qr-wrap">
                <div class="meta-box">
                  <div class="meta-line">Date: <strong ${metaCtx("exam_date", sheet.exam_date === "1900-01-01" ? "" : (sheet.exam_date || ""))}>${escapeHtml(sheet.exam_date === "1900-01-01" ? "" : (sheet.exam_date || ""))}</strong></div>
                  <div class="meta-line">EST Type: <strong ${metaCtx("est_type", sheet.est_type)}>${escapeHtml(sheet.est_type)}</strong></div>
                  <div class="meta-line">Sheet: <strong ${metaCtx("sheet_name", sheet.sheet_name)}>${escapeHtml(sheet.sheet_name)}</strong></div>
                  ${pageSub}
                </div>
                ${boardUrl ? `<div class="print-qr-block"><div id="${qrId}" class="print-qr-slot"></div><div class="print-qr-label">Scan Floor</div></div>` : ""}
              </div>
            </div>
            <div class="header-divider"></div>
            <table class="register-table">
              <thead>
                <tr>
                  <th class="col-no">NO.</th>
                  <th class="col-name">NAME</th>
                  <th class="col-type">PROCTOR<br>TYPE</th>
                  <th class="col-mobile">MOBILE</th>
                  <th class="col-ipep">IP/EP</th>
                  <th class="col-room">ROOM</th>
                  <th class="col-sig">ARRIVAL SIGNATURE</th>
                  <th class="col-time">TIME</th>
                  <th class="col-sig">DEPARTURE SIGNATURE</th>
                  <th class="col-time">TIME</th>
                </tr>
              </thead>
              <tbody>${tbodyHtml}</tbody>
            </table>
          </div>
          <div class="bottom-footer">
            <div class="head-building">Head of Building: <strong ${metaCtx("head_name", sheet.head_name || "—")}>${escapeHtml(sheet.head_name || "—")}</strong></div>
            <div class="page-counter">Page: <strong>${pageNum}</strong> of <strong>${totalPages}</strong></div>
          </div>
        </div>
      `;
    }
  }

  return { htmlOut, qrTargets };
}

function triggerPaperPrint(mode) {
  renderPrintWorkspace(mode === "CENTER");
  setTimeout(() => {
    window.print();
    if (mode === "CENTER") {
      setTimeout(() => renderPrintWorkspace(false), 300);
    }
  }, 220);
}

let psEditContext = null;

function openPsRowModal(row) {
  const ps = ensurePsState();
  const center = ps.centers.find((c) => c.building_id === ps.buildingId);
  const sheet = center?.sheets.find((s) => s.key === ps.sheetKey) || center?.sheets[0];

  if (row && row.mode === "EDIT" && row.assignment_id) {
    psEditContext = { mode: "EDIT", assignment_id: row.assignment_id };
    $("psRowModalTitle").textContent = "Edit Row";
    $("psRowName").value = row.name || "";
    $("psRowType").value = row.ptype || "Proctor";
    $("psRowRoom").value = row.room || "";
    $("psRowMobile").value = row.mobile || "";
    $("psRowIpep").value = row.ipep || "";
  } else if (row && row.mode === "ADD") {
    psEditContext = {
      mode: "ADD",
      building_id: row.building_id,
      session_id: row.session_id,
      sheet_name: row.sheet_name,
      senior_id: row.senior_id || null,
      insert_after_assignment_id: row.insert_after_assignment_id,
      insert_after_order: row.insert_after_order,
    };
    $("psRowModalTitle").textContent = `Insert Row (${row.after_label || row.sheet_name})`;
    $("psRowName").value = "";
    $("psRowType").value = "Proctor";
    $("psRowRoom").value = row.room || row.sheet_name || "";
    $("psRowMobile").value = "";
    $("psRowIpep").value = "EP";
  } else {
    if (!sheet) return toast("Select a sheet first", "error");
    psEditContext = {
      mode: "ADD",
      building_id: sheet.building_id,
      session_id: sheet.session_id,
      sheet_name: sheet.sheet_name,
      senior_id: sheet.senior_id || null,
    };
    $("psRowModalTitle").textContent = `Add Row to ${sheet.sheet_name}`;
    $("psRowName").value = "";
    $("psRowType").value = "Proctor";
    $("psRowRoom").value = sheet.rows[0]?.room || sheet.sheet_name;
    $("psRowMobile").value = "";
    $("psRowIpep").value = "EP";
  }
  $("psRowModal").hidden = false;
}

async function savePsRowForm(e) {
  e.preventDefault();
  if (!psEditContext) return;
  const btn = $("psRowSaveBtn");
  btn.disabled = true;
  try {
    const payload = {
      ...psEditContext,
      name: $("psRowName").value.trim(),
      ptype: $("psRowType").value.trim(),
      room: $("psRowRoom").value.trim(),
      mobile: $("psRowMobile").value.trim(),
      ipep: $("psRowIpep").value.trim(),
    };
    const method = psEditContext.mode === "EDIT" ? "PATCH" : "POST";
    await api("/api/print-sheets", { method, body: payload });
    $("psRowModal").hidden = true;
    toast(psEditContext.mode === "EDIT" ? "Row updated and saved" : "Row added to sheet", "ok");
    state.accounts = null;
    await Promise.all([loadPrintSheets(), loadLookups(), loadBoard()]);
  } catch (err) {
    toast(err.message, "error");
  } finally {
    btn.disabled = false;
  }
}

async function saveInlineRowCell(cell) {
  const field = cell.dataset.psInline;
  const orig = cell.dataset.orig ?? "";
  const val = cell.textContent.trim();
  if (!field || val === orig) return;
  if ((field === "name" || field === "room") && !val) {
    cell.textContent = orig;
    return toast("Field cannot be empty", "error");
  }
  try {
    const row = JSON.parse(decodeURIComponent(cell.dataset.psRow || "{}"));
    row[field] = val;
    await api("/api/print-sheets", { method: "PATCH", body: row });
    cell.dataset.orig = val;
    toast("Saved to database", "ok");
    if (field === "room" || (field === "name" && String(row.ptype || "").toLowerCase() === "head") || field === "ptype") {
      state.accounts = null;
      await Promise.all([loadPrintSheets(ensurePsState().roundId), loadLookups()]);
    }
  } catch (err) {
    cell.textContent = orig;
    toast(err.message, "error");
  }
}

async function saveInlineMetaField(el) {
  const field = el.dataset.psMeta;
  const orig = el.dataset.orig ?? "";
  const val = el.textContent.trim();
  if (!field || !val || val === orig) {
    if (!val) el.textContent = orig;
    return;
  }
  try {
    const ctx = JSON.parse(decodeURIComponent(el.dataset.psMetaCtx || "{}"));
    await api("/api/print-sheets", {
      method: "PATCH",
      body: { ...ctx, meta_field: field, value: val },
    });
    el.dataset.orig = val;
    toast("Updated in database", "ok");
    state.accounts = null;
    await Promise.all([loadPrintSheets(ensurePsState().roundId), loadLookups()]);
  } catch (err) {
    el.textContent = orig;
    toast(err.message, "error");
  }
}

async function deletePsRow(assignmentId, name) {
  if (!assignmentId) return;
  const ok = await openAppDialog({
    icon: "🗑️",
    tone: "danger",
    title: "Remove from Sheet",
    subtitle: `${name ? `${name} — ` : ""}${t("Remove this person from this sheet?")}`,
    confirmText: "Remove",
    confirmTone: "danger",
  });
  if (!ok) return;
  try {
    await api("/api/print-sheets", { method: "DELETE", body: { assignment_id: assignmentId } });
    toast("Removed from sheet and database", "ok");
    state.accounts = null;
    await Promise.all([loadPrintSheets(), loadLookups(), loadBoard()]);
  } catch (err) {
    toast(err.message, "error");
  }
}

async function downloadExcelTemplate() {
  if (typeof XLSX === "undefined") {
    await new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "/assets/xlsx.mini.min.js";
      s.onload = resolve;
      s.onerror = () => reject(new Error("Unable to load Excel library"));
      document.head.appendChild(s);
    });
  }
  const rows = [
    ["Center: Smart Village Building B", "", "", "", "", ""],
    ["Date: 11-12-2026", "", "", "", "", ""],
    ["EST Type: 1", "", "", "", "", ""],
    ["No.", "Full Name", "Role", "Mobile", "Affiliation", "Room"],
    [1, "Ahmed Mohamed Ali", "Senior", "01001234567", "IP", "1st Floor"],
    [2, "Sara Hassan Mahmoud", "Proctor", "01119876543", "EP", "B104"],
  ];
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, "1st Floor");
  XLSX.writeFile(wb, "EST_Proctors_Import_Template.xlsx");
}

document.addEventListener("click", (e) => {
  const revealBtn = e.target.closest("[data-reveal-pass]");
  if (!revealBtn) return;
  const span = revealBtn.previousElementSibling;
  if (!span || !span.dataset.pass) return;
  const showing = span.dataset.shown === "1";
  span.textContent = showing ? "••••••••" : span.dataset.pass;
  span.dataset.shown = showing ? "0" : "1";
  revealBtn.textContent = showing
    ? (window.EST_I18N?.getLang?.() === "ar" ? "إظهار" : "Show")
    : (window.EST_I18N?.getLang?.() === "ar" ? "إخفاء" : "Hide");
});

window.addEventListener("est:langchange", () => {
  if (state.board) renderBoard();
  if (state.dashboard) renderDashboard();
  if (state.accounts) renderAccounts();
  document.querySelectorAll(".sselect-search").forEach((inp) => {
    inp.placeholder = t("Search list...");
  });
});
window.addEventListener("beforeunload", stopQrTimer);
document.addEventListener("DOMContentLoaded", init);
