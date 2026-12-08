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

  function statusInfo(status) {
    if (status === "PRESENT_APPROVED" || status === "MANUALLY_ADDED_APPROVED") {
      return { label: "حاضر ✓", cls: "ok", group: "APPROVED" };
    }
    if (status === "PENDING_APPROVAL") {
      return { label: "بانتظار الموافقة", cls: "warn", group: "PENDING_APPROVAL" };
    }
    if (status === "ABSENT") {
      return { label: "غائب", cls: "bad", group: "NOT_CHECKED_IN" };
    }
    if (status === "REJECTED") {
      return { label: "مرفوض", cls: "bad", group: "NOT_CHECKED_IN" };
    }
    return { label: "لم يسجل بعد", cls: "muted", group: "NOT_CHECKED_IN" };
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
        alert(data.error || "تعذر حفظ الحضور");
        return;
      }
      await loadBoard(state.sessionId);
    } catch {
      alert("تعذر الاتصال بالخادم");
    }
  }

  function categoryLabel(cat) {
    if (cat === "CONTROL_ROOM") return { label: "غرفة كنترول", cls: "warn" };
    if (cat === "ASSN_ROOM") return { label: "ASSN", cls: "info" };
    return { label: "قاعة امتحان", cls: "" };
  }

  function showError(msg) {
    $("seniorError").textContent = msg;
    $("seniorError").hidden = false;
    $("seniorContent").hidden = true;
    $("seniorBuildings").textContent = "تعذر التحميل";
  }

  async function loadBoard(sessionId = null) {
    if (!shortCode && !token) {
      showError("الرابط لا يحتوي على رمز دخول. اطلب رابطًا جديدًا من الإدارة.");
      return;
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
            ? "انتهت صلاحية هذا الرابط. اطلب رابطًا جديدًا من الإدارة."
            : "الرابط غير صالح أو تم إلغاؤه. اطلب رابطًا جديدًا من الإدارة.";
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
      showError("حدث خطأ في الاتصال بالخادم. حاول مرة أخرى.");
    }
  }

  function renderHeaderAndSessions() {
    const d = state.data;
    const p = d.person || {};
    $("seniorTitle").textContent = p.full_name || "لوحة المسؤول";
    $("personHeading").textContent = `أهلاً ${p.full_name || ""}`;
    $("seniorRoleBadge").textContent = p.role_label || (p.is_head ? "هيد مبنى" : "سينيور");
    const bNames = (d.buildings || []).map((b) => b.name).join(" • ");
    $("seniorBuildings").textContent = bNames || "لا توجد مبانٍ مسندة في هذه الجلسة";

    const sel = $("seniorSessionSelect");
    sel.innerHTML = (d.sessions || [])
      .map((s) => `<option value="${s.id}" ${s.id === d.selected_session_id ? "selected" : ""}>${esc(s.session_name)} (${esc(s.exam_date)})</option>`)
      .join("");

    const sum = d.summary || {};
    $("seniorSummary").innerHTML = `
      <div class="stat"><div class="value">${sum.total_rooms || 0}</div><div class="label">إجمالي القاعات</div></div>
      <div class="stat"><div class="value">${sum.total_people || 0}</div><div class="label">إجمالي المسؤول عنهم</div></div>
      <div class="stat ok"><div class="value">${sum.approved || 0}</div><div class="label">تم الاعتماد</div></div>
      <div class="stat warn"><div class="value">${(sum.pending || 0) + (sum.not_checked_in || 0)}</div><div class="label">بانتظار / لم يسجل</div></div>
    `;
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
        $("sheetFilterText").textContent = `عرض الدور الممسوح فقط: ${state.sheetFilter}`;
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

    // Update summary KPIs for the currently scoped floor/rooms
    let sPeople = 0, sApproved = 0, sPending = 0, sMissing = 0;
    for (const rm of baseRooms) {
      for (const p of rm.people || []) {
        sPeople++;
        const st = statusInfo(p.attendance_status);
        if (st.group === "APPROVED") sApproved++;
        else if (st.group === "PENDING_APPROVAL") sPending++;
        else sMissing++;
      }
    }
    $("seniorSummary").innerHTML = `
      <div class="stat"><div class="value">${baseRooms.length}</div><div class="label">إجمالي القاعات</div></div>
      <div class="stat"><div class="value">${sPeople}</div><div class="label">إجمالي المسؤول عنهم</div></div>
      <div class="stat ok"><div class="value">${sApproved}</div><div class="label">تم الاعتماد</div></div>
      <div class="stat warn"><div class="value">${sPending + sMissing}</div><div class="label">بانتظار / لم يسجل</div></div>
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
      container.innerHTML = `<div class="card"><div class="empty">لا توجد قاعات أو أشخاص مطابقين للبحث الحالي</div></div>`;
      return;
    }

    container.innerHTML = filteredRooms
      .map((rm) => {
        const cat = categoryLabel(rm.room_category);
        const qrBtn = rm.qr_token
          ? `<a class="btn small ghost" href="/qr.html?token=${encodeURIComponent(rm.qr_token)}" target="_blank" rel="noopener">QR القاعة</a>`
          : "";
        const allProctorIds = rm.people.map((p) => p.proctor_id).filter(Boolean);
        const markAllBtn = allProctorIds.length
          ? `<button class="btn small teal" type="button" data-mark-all="${rm.room_id}" data-proctors="${esc(JSON.stringify(allProctorIds))}">تحضير الكل ✓</button>`
          : "";
        const peopleRows = rm.people.length
          ? rm.people
              .map((person) => {
                const st = statusInfo(person.attendance_status);
                const phone = formatPhone(person.mobile_normalized);
                const wa = waUrl(person.mobile_normalized);
                const isPresent = st.group === "APPROVED";
                const isAbsent = person.attendance_status === "ABSENT";
                return `
                  <div class="senior-person-row">
                    <div class="senior-person-info">
                      <div class="senior-person-name">
                        <strong>${esc(person.full_name)}</strong>
                        <span class="chip">${esc(person.role_in_room || "Proctor")}</span>
                        ${person.affiliation_type ? `<span class="chip">${esc(person.affiliation_type)}</span>` : ""}
                      </div>
                      <div class="senior-person-meta">
                        ${phone ? `<span class="mono" dir="ltr">${esc(phone)}</span>` : `<span class="notice">لا يوجد رقم</span>`}
                      </div>
                    </div>
                    <div class="senior-person-actions">
                      <span class="badge ${st.cls}">${st.label}</span>
                      <button class="btn small ${isPresent ? "secondary" : "teal"}" type="button" data-mark-room="${rm.room_id}" data-mark-proctor="${person.proctor_id}" data-mark-action="${isPresent ? "RESET" : "PRESENT"}">${isPresent ? "إلغاء" : "حضور ✓"}</button>
                      <button class="btn small ${isAbsent ? "secondary" : "danger"}" type="button" data-mark-room="${rm.room_id}" data-mark-proctor="${person.proctor_id}" data-mark-action="${isAbsent ? "RESET" : "ABSENT"}">${isAbsent ? "تراجع" : "غائب"}</button>
                      ${phone ? `<a class="btn small ghost" href="tel:${esc(phone)}">اتصال</a>` : ""}
                      ${wa ? `<a class="btn small secondary" href="${esc(wa)}" target="_blank" rel="noopener">واتساب</a>` : ""}
                    </div>
                  </div>
                `;
              })
              .join("")
          : `<div class="empty">لا يوجد مراقبون مسجلون في هذه القاعة</div>`;

        return `
          <div class="card senior-room-card">
            <div class="senior-room-head">
              <div>
                <div class="senior-room-title">
                  <h3>${esc(rm.room_number)}</h3>
                  <span class="badge ${cat.cls}">${cat.label}</span>
                  <span class="badge">${rm.people.length} أفراد</span>
                </div>
                <div class="notice">
                  ${esc(rm.building_name)} • ${esc(rm.floor_label || "—")}
                  ${rm.senior_name ? ` • السينيور: <strong>${esc(rm.senior_name)}</strong>` : ""}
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

  loadBoard(initialSessionId);
})();
