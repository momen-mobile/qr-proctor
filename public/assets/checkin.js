const ERROR_MESSAGES = {
  MISSING_QR_TOKEN: "رابط تسجيل الحضور لا يحتوي على رمز QR.",
  INVALID_QR_SIGNATURE: "رمز QR غير صالح.",
  EXPIRED_QR_TOKEN: "انتهت صلاحية رمز QR. امسح الرمز المحدث من شاشة القاعة.",
  UNKNOWN_QR_TOKEN: "رمز QR غير معروف.",
  REVOKED_QR_TOKEN: "تم إلغاء رمز QR. امسح الرمز المحدث من شاشة القاعة.",
  ATTENDANCE_SESSION_CLOSED: "تم إغلاق الحضور لهذه القاعة.",
  TOKEN_CONTEXT_MISMATCH: "رمز QR لا يخص هذه القاعة.",
  QR_TOKEN_REPLAY_DETECTED: "تم استخدام هذا الرمز بالفعل لتسجيل حضورك.",
  QR_VALIDATION_FAILED: "تعذر التحقق من رمز QR.",
};

const token = new URLSearchParams(location.search).get("token") || "";
const $ = (id) => document.getElementById(id);
let context = null;

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function showError(message) {
  $("loading").hidden = true;
  $("contextBox").hidden = true;
  $("successBox").hidden = true;
  $("errorBox").textContent = message;
  $("errorBox").hidden = false;
}

async function loadContext() {
  $("errorBox").hidden = true;
  $("successBox").hidden = true;
  $("loading").hidden = false;
  $("contextBox").hidden = true;

  if (!token) return showError(ERROR_MESSAGES.MISSING_QR_TOKEN);

  try {
    const res = await fetch(`/api/public/checkin?token=${encodeURIComponent(token)}`, {
      credentials: "same-origin",
    });
    const data = await res.json();
    if (!res.ok || !data.valid) {
      return showError(ERROR_MESSAGES[data.error_code] || "تعذر التحقق من رمز QR.");
    }
    context = data;
    renderContext(data);
  } catch {
    showError("تعذر الاتصال بالسيرفر. حاول مرة أخرى.");
  }
}

function renderContext(data) {
  const c = data.context || {};
  $("ctxExam").textContent = c.examination_name || "—";
  $("ctxSession").textContent = c.session_name || "—";
  $("ctxDate").textContent = c.exam_date || "—";
  $("ctxBuilding").textContent = c.building_name || "—";
  $("ctxRoom").textContent = c.room_number || "—";
  $("ctxSenior").textContent = c.senior_name || "—";

  const list = $("proctorList");
  const pros = data.assigned_proctors || [];
  if (!pros.length) {
    list.innerHTML = `<div class="empty">لا يوجد مراقبون مسجلون في هذه القاعة.</div>`;
  } else {
    list.innerHTML = pros
      .map((p) => {
        const status = p.attendance_status || "NOT_REQUESTED";
        const done = !["NOT_REQUESTED", "ABSENT"].includes(status);
        const label =
          status === "PENDING_APPROVAL"
            ? "بانتظار الموافقة"
            : status === "PRESENT_APPROVED" || status === "MANUALLY_ADDED_APPROVED"
              ? "تم الاعتماد"
              : status === "REJECTED"
                ? "مرفوض"
                : "";
        return `
          <label class="proctor-option ${done ? "done" : ""}">
            <input type="radio" name="proctor" value="${p.proctor_id}" ${done ? "disabled" : ""} required>
            <span style="flex:1">
              <strong>${escapeHtml(p.full_name)}</strong>
              <span class="notice"> ${escapeHtml(p.role_in_room || "")}</span>
            </span>
            ${label ? `<span class="badge ${label === "تم الاعتماد" ? "ok" : label === "مرفوض" ? "bad" : "warn"}">${label}</span>` : ""}
          </label>`;
      })
      .join("");
  }

  $("loading").hidden = true;
  $("contextBox").hidden = false;
  syncSubmitState();
}

function syncSubmitState() {
  const selected = document.querySelector('input[name="proctor"]:checked');
  const btn = $("submitBtn");
  const hint = $("checkinHint");
  const anyLeft = Boolean(document.querySelector('input[name="proctor"]:not(:disabled)'));
  if (!anyLeft) {
    btn.disabled = true;
    if (hint) hint.textContent = "كل المراقبين في هذه القاعة سجلوا بالفعل. لو اسمك غير موجود اطلب من السينيور إضافتك.";
    return;
  }
  btn.disabled = !selected;
  if (hint) hint.textContent = selected ? "" : "اختر اسمك من القائمة أولًا";
  document.querySelectorAll("#proctorList .proctor-option").forEach((el) => {
    const input = el.querySelector("input");
    el.classList.toggle("selected", Boolean(input && input.checked));
  });
}

async function submitCheckin(event) {
  event.preventDefault();
  const selected = document.querySelector('input[name="proctor"]:checked');
  if (!selected) return;

  const btn = $("submitBtn");
  btn.disabled = true;
  btn.textContent = "جاري الإرسال...";

  const idempotencyKey =
    typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : `chk-${Date.now()}-${Math.random().toString(16).slice(2)}`;

  try {
    const res = await fetch("/api/public/checkin", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        token,
        proctor_id: Number(selected.value),
        idempotency_key: idempotencyKey,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(ERROR_MESSAGES[data.code] || data.error || "تعذر تسجيل الحضور.");
    }

    const proctor = (context.assigned_proctors || []).find((p) => p.proctor_id === Number(selected.value));
    $("contextBox").hidden = true;
    $("successBox").hidden = false;
    $("successText").textContent = data.already_pending
      ? `طلب حضور ${proctor?.full_name || ""} مسجل بالفعل وبانتظار اعتماد السينيور.`
      : `تم إرسال طلب حضور ${proctor?.full_name || ""} وبانتظار اعتماد السينيور.`;
  } catch (err) {
    $("errorBox").textContent = err.message;
    $("errorBox").hidden = false;
  } finally {
    btn.textContent = "تأكيد الحضور";
    syncSubmitState();
  }
}

$("checkinForm").addEventListener("submit", submitCheckin);
$("againBtn").addEventListener("click", () => loadContext());
$("proctorList").addEventListener("change", syncSubmitState);
$("proctorSearch").addEventListener("input", () => {
  const q = $("proctorSearch").value.trim().toLowerCase();
  document.querySelectorAll("#proctorList .proctor-option").forEach((el) => {
    const text = el.textContent.toLowerCase();
    el.hidden = Boolean(q && !text.includes(q));
  });
});

document.addEventListener("DOMContentLoaded", loadContext);
