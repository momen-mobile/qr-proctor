const ERROR_MESSAGES = {
  MISSING_QR_TOKEN: "Check-in link does not contain a QR token.",
  INVALID_QR_SIGNATURE: "Invalid QR code.",
  EXPIRED_QR_TOKEN: "QR code expired. Please scan the refreshed QR code from the screen.",
  UNKNOWN_QR_TOKEN: "Unknown QR code.",
  REVOKED_QR_TOKEN: "QR code has been revoked. Please scan the refreshed QR code from the screen.",
  ATTENDANCE_SESSION_CLOSED: "Attendance is closed for this room.",
  TOKEN_CONTEXT_MISMATCH: "This QR code does not belong to this room.",
  QR_TOKEN_REPLAY_DETECTED: "This QR code has already been used to record your check-in.",
  QR_VALIDATION_FAILED: "Unable to verify QR code.",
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
      return showError(ERROR_MESSAGES[data.error_code] || "Unable to verify QR code.");
    }
    context = data;
    renderContext(data);
  } catch {
    showError("Unable to reach server. Please try again.");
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
    list.innerHTML = `<div class="empty">No proctors assigned to this room.</div>`;
  } else {
    list.innerHTML = pros
      .map((p) => {
        const status = p.attendance_status || "NOT_REQUESTED";
        const done = !["NOT_REQUESTED", "ABSENT"].includes(status);
        const label =
          status === "PENDING_APPROVAL"
            ? "Pending Approval"
            : status === "PRESENT_APPROVED" || status === "MANUALLY_ADDED_APPROVED"
              ? "Approved"
              : status === "REJECTED"
                ? "Rejected"
                : "";
        return `
          <label class="proctor-option ${done ? "done" : ""}">
            <input type="radio" name="proctor" value="${p.proctor_id}" ${done ? "disabled" : ""} required>
            <span style="flex:1">
              <strong>${escapeHtml(p.full_name)}</strong>
              <span class="notice"> ${escapeHtml(p.role_in_room || "")}</span>
            </span>
            ${label ? `<span class="badge ${label === "Approved" ? "ok" : label === "Rejected" ? "bad" : "warn"}">${label}</span>` : ""}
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
    if (hint) hint.textContent = "All proctors in this room have already checked in. Ask your Senior if your name is missing.";
    return;
  }
  btn.disabled = !selected;
  if (hint) hint.textContent = selected ? "" : "Select your name from the list first";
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
  btn.textContent = "Submitting...";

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
      throw new Error(ERROR_MESSAGES[data.code] || data.error || "Unable to submit check-in.");
    }

    const proctor = (context.assigned_proctors || []).find((p) => p.proctor_id === Number(selected.value));
    $("contextBox").hidden = true;
    $("successBox").hidden = false;
    $("successText").textContent = data.already_pending
      ? `Check-in request for ${proctor?.full_name || ""} is already recorded and awaiting Senior approval.`
      : `Check-in request sent for ${proctor?.full_name || ""} — awaiting Senior approval.`;
  } catch (err) {
    $("errorBox").textContent = err.message;
    $("errorBox").hidden = false;
  } finally {
    btn.textContent = "Confirm Check-in";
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
