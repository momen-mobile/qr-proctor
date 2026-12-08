# EST Smart Proctor Attendance System

نظام حضور مراقبين كامل جاهز للنشر على **Tencent Cloud EdgeOne Pages** مع قاعدة بيانات **Neon PostgreSQL**.

## المميزات

- تسجيل دخول آمن (ADMIN / SENIOR) بجلسات HttpOnly + CSRF.
- بدء/إغلاق حضور القاعة وتوليد QR ديناميكي موقّع بـ **HMAC-SHA256**.
- حماية من إعادة استخدام رمز QR لكل مراقب (`qr_token_scans`).
- تسجيل حضور المراقب من الموبايل عبر `public/checkin.html`.
- اعتماد/رفض طلبات الحضور، وإدخال حضور يدوي بسبب إلزامي.
- إعادة توزيع المراقبين ديناميكيًا (إدارة فقط).
- طلب بديل من السينيور واعتماده من الإدارة.
- تقارير JSON و Excel (حضور كامل، غائبون، معلّقون، مرفوضون، بدلاء، إدخال يدوي، سجل تدقيق).
- استيراد ملفات Excel بمعاينة قبل التأكيد.
- بيانات أولية: 2,055 سجل موزعة على المراكز والقاعات والجلسات.

## هيكل المشروع

```
public/            واجهة الموقع (index.html + checkin.html + assets)
functions/api/     EdgeOne Pages Functions (REST API)
lib/               db / security / services / excel importer / seed data
migrations/        SQL schema + hardening migration
scripts/           build / migrate / seed
tests/             node:test system tests
edgeone.json       إعدادات النشر
```

## خطوات النشر

### 1. قاعدة البيانات

أنشئ قاعدة Neon ثم من جهازك (مرة واحدة):

```bash
npm install
export DATABASE_URL="postgresql://..."
export EST_QR_SECRET_KEY="مفتاح-عشوائي-طويل"
npm run db:migrate
npm run db:seed
```

`db:seed` آمن للتشغيل أكثر من مرة؛ يتخطى نفسه إذا كانت الجداول تحتوي بيانات.

### 2. EdgeOne Pages

- اربط مستودع GitHub.
- الإعدادات:
  - **Build Command:** `npm run build`
  - **Output Directory:** `public`
  - **Functions Directory:** `functions`
- أضف متغيرات البيئة:
  - `DATABASE_URL` = رابط Neon
  - `EST_QR_SECRET_KEY` = مفتاح توقيع QR (طويل وعشوائي)
  - `EST_DEFAULT_ADMIN_PASS` (اختياري) = كلمة مرور الأدمن الافتراضية
  - `EST_DEFAULT_SENIOR_PASS` (اختياري) = كلمة مرور السينيور الافتراضية

> لا تضع `DATABASE_URL` داخل أي ملف في `public/` أو في Git. استخدم Environment Variables فقط.

### 3. أول دخول

- **ADMIN:** `admin` / `Admin@EST2026!`
- **SENIOR:** اسم المستخدم مشتق من الاسم (مثال `hisham.abdelrahman`) / `Senior@2026`

غيّر كلمات المرور الافتراضية بعد أول دخول في بيئة الإنتاج.

## أوامر التشغيل

```bash
npm test       # اختبارات النظام
npm run build  # فحص ملفات البناء
npm run dev    # EdgeOne Pages محليًا (يتطلب EdgeOne CLI)
```

## أهم مسارات API

| Method | Route | الوصف |
| --- | --- | --- |
| POST | `/api/auth/login` | تسجيل الدخول |
| GET | `/api/auth/me` | بيانات الجلسة و CSRF |
| POST | `/api/auth/logout` | تسجيل الخروج |
| GET | `/api/lookups` | الجلسات/المباني/القاعات/المراقبون |
| GET | `/api/dashboard?session_id=&room_id=` | حالة القاعة |
| POST | `/api/attendance/start` | بدء الحضور وإصدار QR |
| POST | `/api/attendance/refresh` | تدوير QR |
| POST | `/api/attendance/review` | اعتماد/رفض |
| POST | `/api/attendance/manual` | إدخال يدوي |
| POST | `/api/attendance/close` | إغلاق الحضور |
| POST | `/api/assignments/reassign` | إعادة توزيع (ADMIN) |
| GET/POST | `/api/replacements` | عرض/إنشاء طلب بديل |
| POST | `/api/replacements/approve` | اعتماد البديل (ADMIN) |
| GET | `/api/reports?type=` | تقرير JSON |
| GET | `/api/reports/download?type=` | تقرير Excel |
| POST | `/api/import/preview` | معاينة Excel |
| POST | `/api/import/commit` | تأكيد الاستيراد |
| GET | `/api/public/checkin?token=` | بيانات تسجيل الحضور |
| POST | `/api/public/checkin` | إرسال طلب الحضور |

## الأمان

- توقيع QR بـ HMAC-SHA256 وصلاحية 30–60 ثانية.
- منع replay لكل (رمز QR + مراقب) عبر `qr_token_scans`.
- CSRF مطلوب لكل طلبات التعديل.
- الجلسة HttpOnly + SameSite=Lax + Secure على HTTPS.
- تحقق من صلاحية السينيور على القاعة في كل عملية.
- تقارير الإدارة محمية بدور ADMIN.

## لوحة القاعات (My rooms board)

شاشة جديدة أول التبويبات تعرض كل القاعات التي يملكها المستخدم في الجلسة المختارة، مع حالة الحضور ورمز QR الحالي وعدد المكلفين/الحاضرين/المعلّقين، وزر طباعة كل رموز QR مرة واحدة.

- `GET /api/my-board?session_id=N` يرجع `scope` + `session` + `totals` + `rooms[]`.
- الصلاحيات تُحسب في `lib/scope.mjs`:
  - `ADMIN`: كل القاعات.
  - `HEAD`: كل قاعات المبنى/المباني التي يترأسها (بما فيها غرفة التحكم).
  - `SENIOR` / `CO_SENIOR`: القاعات المعيّن عليها، بالإضافة إلى قاعات المراقبين الذين يتبعونه.
- `attendance_sessions.senior_proctor_id` لم يعد يأخذ "أول سينيور في الجدول" عند عدم وجود تعيين؛ يأخذ سينيور القاعة ثم هيد المبنى ثم يرفض البدء برسالة واضحة.

### Migration 003

`migrations/003_head_and_co_senior.sql` إضافي فقط وقابل للتطبيق على قاعدة بيانات حيّة:
`buildings.head_senior_proctor_id`، `senior_proctors.is_co_senior`، `senior_proctors.reports_to_senior_proctor_id` + فهرسان. لا يعدّل صفًا موجودًا.
