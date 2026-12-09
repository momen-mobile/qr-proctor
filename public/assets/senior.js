(function () {
  const params = new URLSearchParams(location.search);
  const shortCode = params.get("c") || "";
  const token = params.get("token") || "";
  const initialSessionId = Number(params.get("session_id") || 0) || null;
  const initialSheet = params.get("sheet") || "";
  const $ = (id) => document.getElementById(id);

  const state = {
    data: null,
    sessionId: initialSessionId,
    sheetFilter: initialSheet,
    sheetFilterCleared: false,
    search: "",
    statusFilter: "ALL",
  };

  function esc(v) {
    return String(v ?? "").replace(/[&<>"']/g, (c) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    }[c]));
  }

  function formatPhone(raw) {
    const d = String(raw || "").replace(/\D/g, "");
    if (!d) return "";
    if (/^01[0125]\d{8}$/.test(d)) return d;
    if (/^1[0125]\d{8}$/.test(d)) return "0" + d;
    return String(raw || "").trim();
  }

  function waUrl(phone) {
    const p = formatPhone(phone);
    if (!p) return null;
    const intl = p.startsWith("0") ? `20${p.slice(1)}` : p;
    return `https://wa.me/${intl}`;
  }

  function fmtShortTime(iso) {
    if (!iso) return "";
    try {
      return new Date(iso).toLocaleTimeString("en-US", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
        timeZone: "Africa/Cairo",
      });
    } catch {
      return "";
    }
  }

  function statusInfo(status) {
    if (status === "PRESENT_APPROVED" || status === "MANUALLY_ADDED_APPROVED") {
      return { label: "Present ✓", cls: "ok", group: "APPROVED" };
    }
    if (status === "PENDING_APPROVAL") {
      return { label: "Pending Approval", cls: "warn", group: "PENDING_APPROVAL" };
    }
    if (status === "ABSENT") {
      return { label: "Absent", cls: "bad", group: "NOT_CHECKED_IN" };
    }
    if (status === "REJECTED") {
      return { label: "Rejected", cls: "bad", group: "NOT_CHECKED_IN" };
    }
    return { label: "Not Checked In", cls: "muted", group: "NOT_CHECKED_IN" };
  }

  function showSeniorToast(msg, tone = "error") {
    const existing = document.getElementById("seniorToastMsg");
    if (existing) existing.remove();
    const el = document.createElement("div");
    el.id = "seniorToastMsg";
    el.className = `senior-toast ${tone}`;
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(() => { el.remove(); }, 3400);
  }

  async function markAttendance(roomId, proctorIds, action) {
    try {
      const res = await fetch("/api/public/senior-board", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          c: shortCode || undefined,
          token: token || undefined,
          session_id: state.sessionId,
          room_id: roomId,
          proctor_ids: proctorIds,
          action,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        showSeniorToast(data.error || "Unable to save attendance", "error");
        return;
      }
      await loadBoard(state.sessionId);
    } catch {
      showSeniorToast("Unable to connect to server", "error");
    }
  }

  function categoryLabel(cat) {
    if (cat === "CONTROL_ROOM") return { label: "Control Room", cls: "warn" };
    if (cat === "ASSN_ROOM") return { label: "ASSN", cls: "info" };
    return { label: "Exam Room", cls: "" };
  }

  function showError(msg) {
    $("seniorError").textContent = msg;
    $("seniorError").hidden = false;
    $("seniorContent").hidden = true;
    $("seniorBuildings").textContent = "Unable to load";
  }

  async function loadBoard(sessionId = null) {
    if (!shortCode && !token) {
      showError("This link does not contain an access code. Please request a new link from Operations.");
      return;
    }
    const roomsEl = $("seniorRoomsList");
    if (roomsEl && !state.data) {
      roomsEl.innerHTML = `<div class="card"><div class="loader-box"><div class="spinner"></div><span>Loading assigned rooms &amp; staff...</span></div></div>`;
    }
    try {
      const qs = new URLSearchParams();
      if (shortCode) qs.set("c", shortCode);
      else qs.set("token", token);
      if (sessionId) qs.set("session_id", String(sessionId));
      const res = await fetch(`/api/public/senior-board?${qs.toString()}`, { credentials: "same-origin" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.valid) {
        const msg =
          data.error_code === "EXPIRED_BOARD_TOKEN"
            ? "This link has expired. Please request a new link from Operations."
            : "This link is invalid or revoked. Please request a new link from Operations.";
        showError(msg);
        return;
      }

      state.data = data;
      state.sessionId = data.selected_session_id;
      if (!state.sheetFilterCleared && !state.sheetFilter && data.sheet_filter) {
        state.sheetFilter = data.sheet_filter;
      }
      $("seniorError").hidden = true;
      $("seniorContent").hidden = false;
      renderHeaderAndSessions();
      renderRooms();
    } catch {
      showError("Server connection error. Please try again.");
    }
  }

  function renderHeaderAndSessions() {
    const d = state.data;
    const p = d.person || {};
    $("seniorTitle").textContent = p.full_name || "Supervisor Board";
    $("personHeading").textContent = `Welcome, ${p.full_name || ""}`;
    $("seniorRoleBadge").textContent = p.role_label || (p.is_head ? "Head of Building" : "Senior");
    const bNames = (d.buildings || []).map((b) => b.name).join(" • ");
    $("seniorBuildings").textContent = bNames || "No buildings assigned in this session";

    const sel = $("seniorSessionSelect");
    sel.innerHTML = (d.sessions || [])
      .map((s) => {
        const clean = String(s.session_name || s.session_code || "").replace(/\s*\(\d{4}-\d{2}-\d{2}\)\s*$/, "").trim();
        const label = s.exam_date ? `${s.exam_date} — ${clean}` : clean;
        return `<option value="${s.id}" ${s.id === d.selected_session_id ? "selected" : ""}>${esc(label)}</option>`;
      })
      .join("");
  }

  function renderRooms() {
    const d = state.data;
    if (!d) return;
    const q = state.search.trim().toLowerCase();
    const filter = state.statusFilter;
    const sf = (state.sheetFilter || "").trim().toLowerCase();

    const banner = $("sheetFilterBanner");
    const showAllBtn = $("showAllSheetsBtn");
    if (banner) {
      if (sf) {
        $("sheetFilterText").textContent = `Showing scanned floor only: ${state.sheetFilter}`;
        banner.hidden = false;
        if (showAllBtn) showAllBtn.hidden = !Boolean(d.person?.is_head);
      } else {
        banner.hidden = true;
      }
    }

    let baseRooms = d.rooms || [];
    if (sf) {
      const exact = baseRooms.filter((rm) => String(rm.floor_label || "").trim().toLowerCase() === sf);
      baseRooms = exact.length ? exact : baseRooms.filter((rm) => String(rm.floor_label || "").trim().toLowerCase().includes(sf));
    }

    let sPeople = 0, sApproved = 0, sDeparted = 0, sPending = 0, sMissing = 0;
    for (const rm of baseRooms) {
      for (const p of rm.people || []) {
        sPeople++;
        const st = statusInfo(p.attendance_status);
        if (st.group === "APPROVED") sApproved++;
        else if (st.group === "PENDING_APPROVAL") sPending++;
        else sMissing++;
        if (p.departure_status === "DEPARTED") sDeparted++;
      }
    }
    $("seniorSummary").innerHTML = `
      <div class="stat"><div class="value">${baseRooms.length}</div><div class="label">Total Rooms</div></div>
      <div class="stat"><div class="value">${sPeople}</div><div class="label">Total Assigned</div></div>
      <div class="stat ok"><div class="value">${sApproved}</div><div class="label">Present</div></div>
      <div class="stat"><div class="value">${sDeparted}</div><div class="label">Departed</div></div>
      <div class="stat warn"><div class="value">${sPending + sMissing}</div><div class="label">Not Checked In</div></div>
    `;

    const filteredRooms = baseRooms
      .map((rm) => {
        const roomMatches =
          !q ||
          String(rm.room_number || "").toLowerCase().includes(q) ||
          String(rm.floor_label || "").toLowerCase().includes(q) ||
          String(rm.building_name || "").toLowerCase().includes(q) ||
          String(rm.senior_name || "").toLowerCase().includes(q);

        const people = (rm.people || []).filter((person) => {
          const st = statusInfo(person.attendance_status);
          if (filter !== "ALL" && st.group !== filter) return false;
          if (!q || roomMatches) return true;
          return (
            String(person.full_name || "").toLowerCase().includes(q) ||
            String(person.role_in_room || "").toLowerCase().includes(q) ||
            String(person.mobile_normalized || "").toLowerCase().includes(q)
          );
        });

        if (!roomMatches && people.length === 0) return null;
        if (filter !== "ALL" && people.length === 0) return null;
        return { ...rm, people };
      })
      .filter(Boolean);

    const container = $("seniorRoomsList");
    if (!filteredRooms.length) {
      container.innerHTML = `<div class="card"><div class="empty">No matching rooms or staff found</div></div>`;
      return;
    }

    container.innerHTML = filteredRooms
      .map((rm) => {
        const cat = categoryLabel(rm.room_category);
        const qrBtn = rm.qr_token
          ? `<a class="btn small ghost" href="/qr.html?token=${encodeURIComponent(rm.qr_token)}" target="_blank" rel="noopener">Room QR</a>`
          : "";
        const allProctorIds = rm.people.map((p) => p.proctor_id).filter(Boolean);
        const markAllBtn = allProctorIds.length
          ? `<button class="btn small teal" type="button" data-mark-all="${rm.room_id}" data-proctors="${esc(JSON.stringify(allProctorIds))}">Mark All Present ✓</button>
             <button class="btn small secondary" type="button" data-depart-all="${rm.room_id}" data-proctors="${esc(JSON.stringify(allProctorIds))}">Mark All Departed ✓</button>`
          : "";
        const peopleRows = rm.people.length
          ? rm.people
              .map((person) => {
                const st = statusInfo(person.attendance_status);
                const phone = formatPhone(person.mobile_normalized);
                const wa = waUrl(person.mobile_normalized);
                const isPresent = st.group === "APPROVED";
                const isAbsent = person.attendance_status === "ABSENT";
                const isDeparted = person.departure_status === "DEPARTED";
                return `
                  <div class="senior-person-row">
                    <div class="senior-person-info">
                      <div class="senior-person-name">
                        <strong>${esc(person.full_name)}</strong>
                        <span class="chip">${esc(person.role_in_room || "Proctor")}</span>
                        ${person.affiliation_type ? `<span class="chip">${esc(person.affiliation_type)}</span>` : ""}
                      </div>
                      <div class="senior-person-meta">
                        ${phone ? `<span class="mono" dir="ltr">${esc(phone)}</span>` : `<span class="notice">No phone</span>`}
                      </div>
                    </div>
                    <div class="senior-person-actions">
                      <span class="badge ${st.cls}">${st.label}${person.attendance_time ? ` · ${esc(fmtShortTime(person.attendance_time))}` : ""}</span>
                      ${isDeparted ? `<span class="badge info">Departed ✓${person.departure_time ? ` · ${esc(fmtShortTime(person.departure_time))}` : ""}</span>` : ""}
                      <button class="btn small ${isPresent ? "secondary" : "teal"}" type="button" data-mark-room="${rm.room_id}" data-mark-proctor="${person.proctor_id}" data-mark-action="${isPresent ? "RESET" : "PRESENT"}">${isPresent ? "Undo" : "Present ✓"}</button>
                      <button class="btn small ${isAbsent ? "secondary" : "danger"}" type="button" data-mark-room="${rm.room_id}" data-mark-proctor="${person.proctor_id}" data-mark-action="${isAbsent ? "RESET" : "ABSENT"}">${isAbsent ? "Undo" : "Absent"}</button>
                      <button class="btn small ${isDeparted ? "secondary" : "ghost"}" type="button" data-mark-room="${rm.room_id}" data-mark-proctor="${person.proctor_id}" data-mark-action="${isDeparted ? "RESET_DEPART" : "DEPART"}">${isDeparted ? "Undo Depart" : "Depart ✓"}</button>
                      ${phone ? `<a class="btn small ghost" href="tel:${esc(phone)}">Call</a>` : ""}
                      ${wa ? `<a class="btn small secondary" href="${esc(wa)}" target="_blank" rel="noopener">WhatsApp</a>` : ""}
                    </div>
                  </div>
                `;
              })
              .join("")
          : `<div class="empty">No proctors assigned to this room</div>`;

        return `
          <div class="card senior-room-card">
            <div class="senior-room-head">
              <div>
                <div class="senior-room-title">
                  <h3>${esc(rm.room_number)}</h3>
                  <span class="badge ${cat.cls}">${cat.label}</span>
                  <span class="badge">${rm.people.length} Staff</span>
                </div>
                <div class="notice">
                  ${esc(rm.building_name)} • ${esc(rm.floor_label || "—")}
                  ${rm.senior_name ? ` • Senior: <strong>${esc(rm.senior_name)}</strong>` : ""}
                </div>
              </div>
              <div class="btn-row">${markAllBtn}${qrBtn}</div>
            </div>
            <div class="senior-people-list">${peopleRows}</div>
          </div>
        `;
      })
      .join("");
  }

  $("seniorSessionSelect").addEventListener("change", (e) => {
    const id = Number(e.target.value);
    if (id) loadBoard(id);
  });

  $("refreshBoardBtn").addEventListener("click", () => {
    loadBoard(state.sessionId);
  });

  $("seniorSearch").addEventListener("input", (e) => {
    state.search = e.target.value || "";
    renderRooms();
  });

  $("statusFilterPills").addEventListener("click", (e) => {
    const btn = e.target.closest(".pill-btn");
    if (!btn) return;
    document.querySelectorAll("#statusFilterPills .pill-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    state.statusFilter = btn.dataset.filter || "ALL";
    renderRooms();
  });

  $("seniorRoomsList").addEventListener("click", (e) => {
    const allBtn = e.target.closest("[data-mark-all]");
    if (allBtn) {
      const roomId = Number(allBtn.dataset.markAll);
      const ids = JSON.parse(allBtn.dataset.proctors || "[]");
      allBtn.disabled = true;
      markAttendance(roomId, ids, "PRESENT").finally(() => { allBtn.disabled = false; });
      return;
    }
    const departAllBtn = e.target.closest("[data-depart-all]");
    if (departAllBtn) {
      const roomId = Number(departAllBtn.dataset.departAll);
      const ids = JSON.parse(departAllBtn.dataset.proctors || "[]");
      departAllBtn.disabled = true;
      markAttendance(roomId, ids, "DEPART").finally(() => { departAllBtn.disabled = false; });
      return;
    }
    const btn = e.target.closest("[data-mark-room]");
    if (btn) {
      const roomId = Number(btn.dataset.markRoom);
      const proctorId = Number(btn.dataset.markProctor);
      const action = btn.dataset.markAction || "PRESENT";
      btn.disabled = true;
      markAttendance(roomId, [proctorId], action).finally(() => { btn.disabled = false; });
    }
  });

  if ($("showAllSheetsBtn")) {
    $("showAllSheetsBtn").addEventListener("click", () => {
      state.sheetFilter = "";
      state.sheetFilterCleared = true;
      renderRooms();
    });
  }

  window.addEventListener("est:langchange", () => {
    if (state.data) {
      renderHeaderAndSessions();
      renderRooms();
    }
  });

  loadBoard(initialSessionId);
})();
