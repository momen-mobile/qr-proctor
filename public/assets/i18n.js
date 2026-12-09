(function () {
  const STORAGE_KEY = "est_ui_lang";

  const AR = {
    // Login & Header
    "Proctor Attendance System": "نظام حضور المراقبين",
    "EST Smart Proctor Attendance — EdgeOne Pages + Neon PostgreSQL": "نظام حضور المراقبين الذكي — EST",
    "Username": "اسم المستخدم",
    "Password": "كلمة المرور",
    "Sign In": "تسجيل الدخول",
    "Signing in...": "جاري الدخول...",
    "Access is available for Admin and Senior accounts. Default credentials are listed in README.": "الدخول متاح لحسابات الإدارة والسينيور.",
    "Smart Proctor Attendance": "نظام حضور المراقبين الذكي",
    "Sign Out": "خروج",
    "Admin": "إدارة",
    "Senior": "سينيور",
    "Head of Building": "هيد مبنى",

    // Board & Chips
    "Rooms": "القاعات",
    "Open": "مفتوحة",
    "Not Started": "لم تبدأ",
    "Closed": "مغلقة",
    "Assigned": "المكلفون",
    "Rejected": "مرفوض",
    "Show QR": "عرض QR",
    "View Room": "عرض القاعة",
    "Send QR": "إرسال QR",
    "Control Room": "غرفة كنترول",
    "No Senior assigned": "بدون سينيور معيّن",
    "No matching rooms found": "لا توجد قاعات مطابقة للبحث",
    "No rooms in your scope for this session": "لا توجد قاعات ضمن نطاقك في هذه الجلسة",

    // Tabs
    "Rooms Board": "لوحة القاعات",
    "Room Attendance": "حضور القاعة",
    "Reassign": "إعادة توزيع",
    "Replacements": "البدلاء",
    "Reports": "التقارير",
    "Heads & Seniors": "حسابات الهيد والسينيور",
    "Print Paper Sheets": "طباعة الشيتات الورقية",
    "Import Excel": "استيراد Excel",

    // Common buttons & labels
    "Refresh": "تحديث",
    "Print All QRs": "طباعة كل الأكواد",
    "Session": "الجلسة",
    "Room": "القاعة",
    "Building": "المبنى",
    "Load Room": "تحميل القاعة",
    "Select Session & Room": "اختيار الجلسة والقاعة",
    "Choose a session and room to view the proctor roster and manage attendance.": "اختر الجلسة والقاعة لعرض كشف المراقبين وإدارة الحضور.",
    "Start Attendance": "بدء الحضور",
    "Refresh QR": "تحديث QR",
    "Close Attendance": "إغلاق الحضور",
    "Attendance QR": "QR الحضور",
    "Attendance not started yet": "لم يتم بدء الحضور بعد",
    "Click Refresh QR to issue a new code": "اضغط تحديث QR لإصدار رمز جديد",
    "QR Validity": "صلاحية الرمز",
    "Issued:": "صدر في:",
    "Expires in": "ينتهي خلال",
    "Expired — refresh QR": "منتهي الصلاحية — حدّث الكود",
    "Check-in Link": "رابط تسجيل الحضور",
    "Copy Link": "نسخ الرابط",
    "Print QR": "طباعة QR",
    "Auto-refresh": "تجديد تلقائي",
    "Attendance Summary": "ملخص الحضور",
    "Total Proctors": "إجمالي المراقبين",
    "Approved": "تم الاعتماد",
    "Pending Approval": "بانتظار الموافقة",
    "Not Checked In / Absent": "لم يسجل / غائب",
    "Absent": "غائب",
    "Arrival Time": "وقت الحضور",
    "Departure": "الانصراف",
    "Departed": "انصرف",
    "Depart ✓": "انصراف ✓",
    "Undo Depart": "إلغاء الانصراف",
    "Departure recorded": "تم تسجيل الانصراف",
    "Departure undone": "تم إلغاء الانصراف",
    "Manual Entry": "إدخال يدوي",
    "Approve": "اعتماد",
    "Reject": "رفض",
    "Request Replacement": "طلب بديل",
    "Excuse & Replace": "إعفاء واستبدال",
    "Excused": "معتذر",
    "Replaced by:": "البديل:",
    "Assigned Senior:": "السينيور المسؤول:",
    "No Senior assigned to this room.": "لا يوجد سينيور معيّن لهذه القاعة.",
    "Proctors": "مراقبين",
    "No proctors": "لا يوجد مراقبون",
    "No proctors in this room": "لا يوجد مراقبون في هذه القاعة",
    "Search list...": "بحث في القائمة...",
    "Attendance started": "تم بدء الحضور",
    "QR refreshed": "تم تحديث رمز QR",
    "Attendance closed": "تم إغلاق الحضور",
    "Check-in link copied": "تم نسخ رابط الحضور",
    "Manual attendance recorded": "تم تسجيل الحضور يدوياً",
    "Manual entry reason (required, min 3 chars):": "سبب الإدخال اليدوي (مطلوب، 3 أحرف على الأقل):",
    "Confirm": "تأكيد",
    "Remove": "حذف",
    "Save": "حفظ",
    "Reject Request": "رفض الطلب",
    "Rejection reason (optional)": "سبب الرفض (اختياري)",
    "Record Manual Attendance": "تسجيل حضور يدوي",
    "Manual entry reason": "سبب الإدخال اليدوي",
    "Replacement reason": "سبب طلب البديل",
    "Closing notes (optional)": "ملاحظات الإغلاق (اختياري)",
    "Create New Round": "إنشاء دورة جديدة",
    "Round Name": "اسم الدورة",
    "Start Date": "تاريخ البداية",
    "Rename Round": "إعادة تسمية الدورة",
    "Remove from Sheet": "حذف من الشيت",
    "Remove this person from this sheet?": "هل تريد حذف هذا الفرد من الشيت؟",
    "Close attendance and mark remaining proctors as absent?": "هل تريد إغلاق الحضور وتسجيل الباقين غياباً؟",
    "Proctor Roster": "كشف المراقبين",
    "Name": "الاسم",
    "Role": "الدور",
    "Mobile": "الموبايل",
    "Status": "الحالة",
    "Request Time": "وقت الطلب",
    "Actions": "إجراءات",
    "All Buildings": "كل المباني",
    "All Sessions": "كل الجلسات",
    "All Seniors": "كل السينيورز",
    "All Buildings & Heads": "كل المباني والهيد",
    "All Rooms": "كل القاعات",
    "Loading...": "جاري التحميل...",
    "Loading…": "جارٍ التحميل…",
    "Loading rooms board...": "جاري تحميل لوحة القاعات...",
    "Loading Heads & Seniors...": "جاري تحميل حسابات الهيد والسينيور...",
    "Loading paper register sheets from database...": "جاري تحميل الشيتات الورقية من قاعدة البيانات...",

    // Reassign & Replacements & Reports & Import
    "Reassign Proctor": "إعادة توزيع مراقب",
    "Admin only. Blocked once the proctor has already checked in for the session.": "للإدارة فقط، ويُمنع بعد تسجيل حضور المراقب في الجلسة.",
    "Proctor": "المراقب",
    "New Room": "القاعة الجديدة",
    "Role in Room": "الدور داخل القاعة",
    "Reason": "السبب",
    "Execute Reassignment": "تنفيذ إعادة التوزيع",
    "Request Replacement": "طلب بديل",
    "Submitted by a Senior when a proctor is absent, and approved by Admin.": "يقدمه السينيور عند غياب أحد المراقبين وتعتمدُه الإدارة.",
    "Absent Proctor": "المراقب الغائب",
    "Submit Request": "إرسال الطلب",
    "Replacement Requests": "طلبات البدلاء",
    "No requests": "لا توجد طلبات",
    "Export attendance reports to Excel or preview as a table.": "تصدير تقارير الحضور بصيغة Excel أو عرضها كجدول.",
    "Report Type": "نوع التقرير",
    "Session (Optional)": "الجلسة (اختياري)",
    "Building (Optional)": "المبنى (اختياري)",
    "Room (Optional)": "القاعة (اختياري)",
    "Senior (Optional)": "السينيور (اختياري)",
    "View": "عرض",
    "Download Excel": "تنزيل Excel",
    "Head & Senior Accounts & Control Rooms": "حسابات الهيد والسينيور وغرف الكنترول",
    "View usernames, passwords, direct passwordless QR links, and assigned rooms for each Head and Senior.": "عرض الحسابات والروابط المباشرة بدون تسجيل دخول والقاعات لكل هيد وسينيور.",
    "Print Accounts Sheet": "طباعة كشف الحسابات",
    "Building / Head": "المبنى / الهيد",
    "Quick Search (Name / Username / Room)": "بحث سريع (اسم / يوزر / قاعة)",
    "Import Excel File": "استيراد ملف Excel",
    "Upload an Excel workbook to preview, then confirm import. Max size 8 MB.": "رفع ملف Excel للمعاينة ثم تأكيد الاستيراد (الحد الأقصى 8 MB).",
    "Excel File": "ملف Excel",
    "Exam Code": "كود الاختبار",
    "Preview File": "معاينة الملف",
    "Clone Center to Upcoming Round": "نقل سنتر إلى دورة قادمة",
    "Copy a center's rooms and sheet layout into a future round with empty dates and blank proctor slots ready to fill.": "نسخ قاعات وتنسيق شيتات السنتر إلى دورة قادمة بتاريخ فارغ وخانات مراقبين فارغة جاهزة للتعبئة.",
    "Source Round": "الدورة المصدر",
    "Center / Building": "السنتر / المبنى",
    "Target Round": "الدورة المستهدفة",
    "Exam Date (Optional)": "تاريخ الامتحان (اختياري)",
    "Clear proctor names & mobiles (blank template)": "تفريغ أسماء المراقبين وأرقامهم (نموذج فارغ)",
    "Keep Head of Building & Seniors": "الاحتفاظ بهيد المبنى والسينيورز",
    "Clone Center to Target Round": "نقل السنتر للدورة المستهدفة",
    "Recent Import Batches": "آخر عمليات الاستيراد",
    "No import batches": "لا توجد عمليات",

    // Print Paper Sheets toolbar
    "➕ Add Proctor": "➕ إضافة فرد",
    "🔄 Refresh DB": "🔄 تحديث DB",
    "Include QR": "تضمين QR",
    "🖨️ Print Current Sheet": "🖨️ طباعة الشيت الحالي",
    "🖨️ Print Whole Center": "🖨️ طباعة المركز بالكامل",

    // Modals
    "Send QR Code": "إرسال كود QR",
    "Choose who to send the QR code to": "اختر من تريد إرسال الكود له",
    "Download QR Image": "تحميل صورة QR",
    "Cancel": "إلغاء",
    "Replace Excused Proctor": "استبدال مراقب اعتذر",
    "Select the replacement proctor": "اختر المراقب البديل",
    "Search by name or mobile": "ابحث بالاسم أو الموبايل",
    "Reason (Optional)": "السبب (اختياري)",
    "Confirm Replacement": "تأكيد الاستبدال",
    "Supervisor QR & Direct Link": "كود ورابط المسؤول",
    "Opens without username or password and lists all assigned staff": "يفتح بدون اسم مستخدم أو كلمة مرور ويعرض كل المسؤول عنهم",
    "Direct Passwordless Link": "الرابط المباشر (بدون تسجيل دخول)",
    "Open Page": "فتح الصفحة",
    "Send WhatsApp": "إرسال واتساب",
    "Download QR": "تحميل QR",
    "Close": "إغلاق",
    "Edit Row": "تعديل بيانات الفرد",
    "Changes are saved directly to PostgreSQL and reflected on the sheet and QR": "التعديل يُحفظ مباشرة في قاعدة البيانات وينعكس على الشيت والـ QR",
    "Full Name": "الاسم بالكامل",
    "Proctor Type": "الدور (Proctor Type)",
    "Save to Database": "حفظ في قاعدة البيانات",

    // Senior & Checkin & QR pages
    "Head & Senior Board": "لوحة الهيد والسينيور",
    "All rooms and staff assigned under your supervision": "كل القاعات والأفراد المسؤول عنهم",
    "All": "الكل",
    "Not Checked In": "لم يسجل",
    "Pending": "بانتظار",
    "Present": "حاضر",
    "Show All Floors": "عرض كل الأدوار",
    "Loading rooms…": "جاري تحميل القاعات…",
    "Loading assigned rooms & staff...": "جاري تحميل القاعات والأفراد...",
    "Proctor Attendance Check-in": "تسجيل حضور المراقب",
    "Scan the room QR code, select your name, and tap Confirm Check-in.": "امسح كود QR القاعة، اختر اسمك، ثم اضغط تأكيد الحضور.",
    "Verifying QR code...": "جاري التحقق من رمز QR...",
    "Confirm Check-in": "تأكيد الحضور",
    "Select your name from the list first": "اختر اسمك من القائمة أولًا",
    "Check-in Request Sent": "تم إرسال طلب الحضور",
    "Waiting for Senior approval.": "بانتظار اعتماد السينيور.",
    "Check in another proctor": "تسجيل مراقب آخر",
    "Room Attendance QR": "كود حضور القاعة",
    "Display this screen for proctors to scan and check in.": "اعرض هذه الشاشة للمراقبين لمسح الكود وتسجيل الحضور.",

    // Placeholders
    "Search by room, senior, or floor...": "ابحث بالقاعة أو السينيور أو الدور...",
    "Search by Head, Senior, or username...": "ابحث باسم الهيد أو السينيور أو اليوزر...",
    "Search by name, mobile, room, or role...": "ابحث بالاسم أو الموبايل أو القاعة أو الدور...",
    "Search your name...": "ابحث باسمك...",
    "Search center, head, or senior...": "ابحث بالمركز أو الهيد أو السينيور...",
    "e.g. Did not arrive by session start": "مثال: لم يحضر حتى بدء الجلسة",
  };

  function getLang() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved === "ar" ? "ar" : "en";
    } catch {
      return "en";
    }
  }

  function t(enText) {
    if (getLang() !== "ar") return enText;
    return AR[enText] || enText;
  }

  function applyDomTranslations() {
    const lang = getLang();
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";

    document.querySelectorAll("[data-i18n]").forEach((el) => {
      if (!el.dataset.i18nEn) el.dataset.i18nEn = el.textContent.trim();
      el.textContent = lang === "ar" ? (AR[el.dataset.i18nEn] || el.dataset.i18nEn) : el.dataset.i18nEn;
    });

    document.querySelectorAll("input[placeholder], textarea[placeholder]").forEach((el) => {
      if (!el.dataset.i18nPh) el.dataset.i18nPh = el.getAttribute("placeholder") || "";
      const base = el.dataset.i18nPh;
      if (base) el.setAttribute("placeholder", lang === "ar" ? (AR[base] || base) : base);
    });

    // Auto-translate static labels/buttons/headings that don't have dynamic children
    const selectors = ".tab, .card h2, .card h3, .card .card-sub, .field label, .stat .label, th, button.btn, a.btn, .pill-btn, .qr-empty, .auth-card h1, .auth-card .sub, .auth-footer, .checkin-card h1, .checkin-card .sub, .kv .k, .qr-meta .k, .modal-card h2, .modal-card .card-sub, .field-label";
    document.querySelectorAll(selectors).forEach((el) => {
      if (el.closest(".ps-dashboard")) {
        // Keep print register sheet strictly English; only translate toolbar buttons
        if (!el.matches(".ps-topbar button")) return;
      }
      if (el.children.length > 0) return;
      if (!el.dataset.i18nEn) el.dataset.i18nEn = el.textContent.trim();
      const base = el.dataset.i18nEn;
      if (base && AR[base]) {
        el.textContent = lang === "ar" ? AR[base] : base;
      }
    });

    const toggleBtn = document.getElementById("langToggleBtn");
    if (toggleBtn) {
      toggleBtn.textContent = lang === "ar" ? "EN" : "عربي";
      toggleBtn.title = lang === "ar" ? "Switch to English" : "التبديل للعربية";
    }
  }

  function setLang(lang) {
    try {
      localStorage.setItem(STORAGE_KEY, lang === "ar" ? "ar" : "en");
    } catch {}
    applyDomTranslations();
    window.dispatchEvent(new CustomEvent("est:langchange", { detail: { lang: getLang() } }));
  }

  function injectLangToggle() {
    const userbox = document.querySelector(".topbar .userbox") || document.querySelector(".qr-page .btn-row") || document.querySelector(".checkin-card");
    if (!userbox || document.getElementById("langToggleBtn")) return;
    const btn = document.createElement("button");
    btn.id = "langToggleBtn";
    btn.type = "button";
    btn.className = "btn small ghost lang-toggle-btn";
    btn.addEventListener("click", () => {
      setLang(getLang() === "ar" ? "en" : "ar");
    });
    if (userbox.classList.contains("checkin-card")) {
      btn.style.float = "right";
      userbox.prepend(btn);
    } else {
      userbox.prepend(btn);
    }
    applyDomTranslations();
  }

  window.EST_I18N = { getLang, setLang, t, applyDomTranslations };
  document.addEventListener("DOMContentLoaded", injectLangToggle);
})();
