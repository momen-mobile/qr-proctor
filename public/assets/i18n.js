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
    "Access is available for Admin and Senior accounts. Default credentials are listed in README.": "بيانات الدخول بتوصلك من إدارة الامتحان.",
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
    "Exam Round": "الدورة الاختبارية",
    "➕ Add Proctor": "➕ إضافة فرد",
    "Add Proctor": "إضافة فرد",
    "🔄 Refresh DB": "🔄 تحديث DB",
    "Refresh DB": "تحديث DB",
    "Include QR": "تضمين QR",
    "🖨️ Print Current Sheet": "🖨️ طباعة الشيت الحالي",
    "Print Current Sheet": "طباعة الشيت الحالي",
    "🖨️ Print Whole Center": "🖨️ طباعة المركز بالكامل",
    "Print Whole Center": "طباعة المركز بالكامل",
    "Import Excel into this Round": "استيراد Excel لهذه الدورة",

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
    "Total Rooms": "إجمالي القاعات",
    "Total Assigned": "إجمالي المكلفين",
    "Not Checked In": "لم يسجل",
    "Mark All Present ✓": "تعليم الكل حاضر",
    "Mark All Departed ✓": "تعليم الكل منصرف",
    "Room QR": "كود القاعة",
    "Present ✓": "حاضر ✓",
    "Departed ✓": "انصرف ✓",
    "Undo": "تراجع",
    "Depart ✓": "انصراف",
    "Absent": "غائب",
    "Call": "اتصال",
    "WhatsApp": "واتساب",
    "Staff": "أفراد",
    "Exam Room": "قاعة اختبار",
    "All": "الكل",
    "Show All Floors": "عرض كل الأدوار",
    "Head & Senior Board": "لوحة السينيور والهيد",
    "All rooms and staff assigned under your supervision": "كل القاعات والأفراد تحت إشرافك",
    "Select your name": "اختر اسمك",
    "All proctors in this room have already checked in": "كل المراقبين في هذه القاعة سجلوا حضورهم بالفعل",
    "Select your name from the list first": "اختر اسمك من القائمة أولاً",
    "Reload Data": "إعادة تحميل البيانات",
    "Clone Center to Next Round": "نقل سنتر لدورة قادمة",
    "Download Excel Template": "تنزيل قالب Excel",
  };

  function getLang() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved === "en" ? "en" : "ar";
    } catch {
      return "ar";
    }
  }

  function formatHumanDate(isoDate) {
    if (!isoDate || /^1900-/.test(String(isoDate))) return "";
    const parts = String(isoDate).slice(0, 10).split("-");
    if (parts.length !== 3) return String(isoDate);
    const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    if (Number.isNaN(d.getTime())) return String(isoDate);
    if (getLang() === "ar") {
      return d.toLocaleDateString("ar-EG", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
    }
    return d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
  }

  function formatSessionHuman(s) {
    if (!s) return "—";
    const dateStr = formatHumanDate(s.exam_date);
    const code = String(s.session_code || "").toUpperCase();
    const isAr = getLang() === "ar";
    let typeLabel = s.session_name || s.session_code || "";
    if (isAr) {
      if (code === "EST-1" || s.est_type === "1") typeLabel = "الجلسة الأولى (EST 1)";
      else if (code === "EST-2" || s.est_type === "2") typeLabel = "الجلسة الثانية (EST 2)";
      else if (code.startsWith("ASSN")) typeLabel = `جلسة ${code}`;
    } else {
      typeLabel = String(s.session_name || s.session_code || "").replace(/\s*\(\d{4}-\d{2}-\d{2}\)\s*$/, "").trim();
    }
    const todayIso = new Date().toISOString().slice(0, 10);
    const todayTag = String(s.exam_date || "").slice(0, 10) === todayIso ? (isAr ? " (اليوم)" : " (Today)") : "";
    return dateStr ? `${dateStr}${todayTag} — ${typeLabel}` : `${typeLabel}${todayTag}`;
  }

  function t(enText) {
    if (getLang() !== "ar") return enText;
    return AR[enText] || enText;
  }

  const ICONS = {
    login: '<path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><polyline points="10 17 15 12 10 7"/><line x1="15" y1="12" x2="3" y2="12"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>',
    globe: '<circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
    board: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/>',
    attendance: '<path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>',
    reassign: '<polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/>',
    replacements: '<path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><line x1="20" y1="8" x2="20" y2="14"/><line x1="23" y1="11" x2="17" y2="11"/>',
    reports: '<line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/>',
    accounts: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    print: '<polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>',
    upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
    refresh: '<polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>',
    eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
    play: '<polygon points="5 3 19 12 5 21 5 3"/>',
    lock: '<rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    copy: '<rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
    check: '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>',
    x: '<circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/>',
    edit: '<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>',
    qr: '<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><path d="M14 14h3v3h-3z"/><path d="M17 17h4v4h-4z"/>',
    plus: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/>',
    send: '<line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>',
    undo: '<polyline points="9 14 4 9 9 4"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/>',
    layers: '<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>',
  };

  function resolveIconKey(el) {
    if (el.dataset.icon && ICONS[el.dataset.icon]) return el.dataset.icon;
    const id = el.id || "";
    const tab = el.dataset.tab || "";
    const action = el.dataset.action || "";
    if (tab && ICONS[tab]) return tab;
    if (tab === "print-sheets") return "print";
    if (id === "loginBtn") return "login";
    if (id === "logoutBtn") return "logout";
    if (id === "langToggleBtn") return "globe";
    if (id === "loadRoomBtn") return "eye";
    if (id === "startBtn" || id === "submitBtn") return "check";
    if (id === "closeBtn" || id === "shareCloseBtn" || id === "excuseCancelBtn") return "x";
    if (id === "copyLinkBtn" || el.dataset.copy !== undefined || el.dataset.copyLink !== undefined) return "copy";
    if (id === "downloadReportBtn" || id === "shareDownloadBtn") return "download";
    if (id === "printQrBtn" || id === "boardPrintBtn" || id === "printAccountsBtn" || id === "printCurrentSheetBtn" || id === "printCenterSheetsBtn") return "print";
    if (id === "boardRefreshBtn" || id === "refreshQrBtn" || id === "reloadReplacementsBtn" || id === "reloadAccountsBtn" || id === "reloadBatchesBtn" || id === "printSheetsReloadBtn" || el.dataset.retry) return "refresh";
    if (id === "printSheetsAddBtn" || id === "psAddRoundBtn" || id === "againBtn") return "plus";
    if (id === "psRenameRoundBtn") return "edit";
    if (id === "cloneCenterBtn") return "layers";
    if (id === "excuseConfirmBtn") return "replacements";
    if (action === "approve" || el.dataset.approve) return "check";
    if (action === "reject" || action === "excuse") return "x";
    if (action === "manual") return "edit";
    if (action === "depart") return "logout";
    if (action === "undo-depart") return "undo";
    if (action === "replacement") return "replacements";
    if (el.dataset.share !== undefined) return "send";
    if (el.dataset.seniorQr !== undefined) return "qr";
    if (el.dataset.openImportRound !== undefined) return "upload";
    if (el.dataset.room !== undefined) return "eye";
    const form = el.closest("form");
    if (el.type === "submit" && form) {
      if (form.id === "reassignForm") return "reassign";
      if (form.id === "replacementForm") return "replacements";
      if (form.id === "reportForm") return "eye";
      if (form.id === "importForm") return "upload";
    }
    const txt = (el.dataset.i18nEn || el.textContent || "").toLowerCase();
    if (txt.includes("print") || txt.includes("طباعة")) return "print";
    if (txt.includes("refresh") || txt.includes("reload") || txt.includes("تحديث")) return "refresh";
    if (txt.includes("download") || txt.includes("excel") || txt.includes("تحميل")) return "download";
    if (txt.includes("copy") || txt.includes("نسخ")) return "copy";
    if (txt.includes("save") || txt.includes("حفظ") || txt.includes("confirm") || txt.includes("تأكيد")) return "check";
    if (txt.includes("cancel") || txt.includes("close") || txt.includes("إلغاء") || txt.includes("إغلاق")) return "x";
    if (txt.includes("add") || txt.includes("إضافة")) return "plus";
    if (txt.includes("edit") || txt.includes("تعديل")) return "edit";
    if (txt.includes("qr")) return "qr";
    return null;
  }

  function injectButtonIcons() {
    document.querySelectorAll("button.btn, a.btn, .tab, .round-icon-btn").forEach((el) => {
      if (el.querySelector(".btn-icon")) return;
      const key = resolveIconKey(el);
      if (!key || !ICONS[key]) return;
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("class", "btn-icon");
      svg.setAttribute("viewBox", "0 0 24 24");
      svg.setAttribute("fill", "none");
      svg.setAttribute("stroke", "currentColor");
      svg.setAttribute("stroke-width", "2");
      svg.setAttribute("stroke-linecap", "round");
      svg.setAttribute("stroke-linejoin", "round");
      svg.setAttribute("aria-hidden", "true");
      svg.innerHTML = ICONS[key];
      el.prepend(svg);
    });
  }

  function getElementLabelText(el) {
    let text = "";
    for (const node of el.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) text += node.textContent;
    }
    return text.trim() || el.textContent.trim();
  }

  function setElementLabelText(el, nextText) {
    const textNodes = [...el.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim());
    if (textNodes.length > 0) {
      textNodes[0].textContent = nextText;
      for (let i = 1; i < textNodes.length; i++) textNodes[i].textContent = "";
    } else if (!el.querySelector(".btn-icon")) {
      el.textContent = nextText;
    } else {
      el.appendChild(document.createTextNode(nextText));
    }
  }

  function applyDomTranslations() {
    const lang = getLang();
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";

    document.querySelectorAll("[data-i18n]").forEach((el) => {
      if (!el.dataset.i18nEn) el.dataset.i18nEn = getElementLabelText(el);
      const next = lang === "ar" ? (AR[el.dataset.i18nEn] || el.dataset.i18nEn) : el.dataset.i18nEn;
      setElementLabelText(el, next);
    });

    document.querySelectorAll("input[placeholder], textarea[placeholder]").forEach((el) => {
      if (!el.dataset.i18nPh) el.dataset.i18nPh = el.getAttribute("placeholder") || "";
      const base = el.dataset.i18nPh;
      if (base) el.setAttribute("placeholder", lang === "ar" ? (AR[base] || base) : base);
    });

    // Auto-translate static labels/buttons/headings that don't have dynamic children (or only contain .btn-icon)
    const selectors = ".tab, .card h2, .card h3, .card .card-sub, .field label, .stat .label, th, button.btn, a.btn, .pill-btn, .qr-empty, .auth-card h1, .auth-card .sub, .auth-footer, .checkin-card h1, .checkin-card .sub, .kv .k, .qr-meta .k, .modal-card h2, .modal-card .card-sub, .field-label";
    document.querySelectorAll(selectors).forEach((el) => {
      if (el.closest(".ps-dashboard")) {
        if (!el.matches(".ps-topbar button")) return;
      }
      const nonIconChildren = [...el.children].filter((c) => !c.classList.contains("btn-icon"));
      if (nonIconChildren.length > 0) return;
      if (!el.dataset.i18nEn) el.dataset.i18nEn = getElementLabelText(el);
      const base = el.dataset.i18nEn;
      if (base && AR[base]) {
        setElementLabelText(el, lang === "ar" ? AR[base] : base);
      }
    });

    document.querySelectorAll(".lang-toggle-btn").forEach((toggleBtn) => {
      setElementLabelText(toggleBtn, lang === "ar" ? "EN" : "عربي");
      toggleBtn.title = lang === "ar" ? "Switch to English" : "التبديل للعربية";
    });
    injectButtonIcons();
  }

  function setLang(lang) {
    try {
      localStorage.setItem(STORAGE_KEY, lang === "ar" ? "ar" : "en");
    } catch {}
    applyDomTranslations();
    window.dispatchEvent(new CustomEvent("est:langchange", { detail: { lang: getLang() } }));
  }

  function injectLangToggle() {
    const targets = [
      document.querySelector(".topbar .userbox"),
      document.querySelector(".qr-page .btn-row"),
      document.querySelector(".checkin-card"),
      document.querySelector(".auth-card"),
    ].filter(Boolean);
    for (const container of targets) {
      if (container.querySelector(".lang-toggle-btn")) continue;
      const btn = document.createElement("button");
      if (!document.getElementById("langToggleBtn")) btn.id = "langToggleBtn";
      btn.type = "button";
      btn.className = "btn small ghost lang-toggle-btn";
      btn.addEventListener("click", () => {
        setLang(getLang() === "ar" ? "en" : "ar");
      });
      if (container.classList.contains("checkin-card") || container.classList.contains("auth-card")) {
        btn.style.float = "left";
        container.prepend(btn);
      } else {
        container.prepend(btn);
      }
    }
    applyDomTranslations();
  }

  window.EST_I18N = { getLang, setLang, t, applyDomTranslations, injectButtonIcons, formatHumanDate, formatSessionHuman };
  document.addEventListener("DOMContentLoaded", () => {
    injectLangToggle();
    injectButtonIcons();
    let rafPending = false;
    const obs = new MutationObserver(() => {
      if (rafPending) return;
      rafPending = true;
      requestAnimationFrame(() => {
        rafPending = false;
        injectButtonIcons();
      });
    });
    obs.observe(document.body, { childList: true, subtree: true });
  });
})();
