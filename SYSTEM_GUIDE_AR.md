# الدليل الشامل لنظام EST Smart Proctor Attendance

نظام إلكتروني متكامل لإدارة ومتابعة حضور المراقبين في اختبارات **EST** باستخدام رمز **QR ديناميكي**، مبني للعمل على **Tencent Cloud EdgeOne Pages** مع قاعدة بيانات **Neon PostgreSQL**.

---

## 1. فكرة عمل النظام باختصار

1. **تسجيل الدخول:** يدخل **الأدمن (ADMIN)** أو **السينيور (SENIOR)** عبر الصفحة الرئيسية `index.html`.
2. **بدء حضور القاعة:** يختار السينيور (أو الأدمن) الجلسة والقاعة ويضغط **بدء الحضور**، فيصدر النظام رمز **QR** موقّعاً رقمياً بـ `HMAC-SHA256` وصالحاً لمدة قصيرة (30–60 ثانية مع إمكانية التدوير التلقائي).
3. **تسجيل حضور المراقب:** يمسح المراقب رمز الـ QR بهاتفه ليفتح صفحة `checkin.html?token=...`، ثم يختار اسمه من قائمة مراقبي القاعة ويضغط **تأكيد الحضور**.
4. **الاعتماد والمراجعة:** يظهر الطلب فوراً في لوحة السينيور بحالة **بانتظار الموافقة (PENDING)** ليقوم السينيور بـ **اعتماده** أو **رفضه**، أو تسجيل حضور يدوي بسبب إلزامي.
5. **إدارة العمليات والتقارير (للأدمن):** يستطيع الأدمن إعادة توزيع المراقبين بين القاعات، واعتماد طلبات البدلاء، واستيراد ملفات Excel، واستخراج 7 أنواع من التقارير بصيغتي JSON و Excel.

---

## 2. بيانات تسجيل الدخول (اليوزرات والباسوردات)

### أ. حساب الإدارة الرئيسي (`ADMIN`)
| البيان | القيمة |
| --- | --- |
| **رابط الدخول** | الصفحة الرئيسية `/` |
| **اسم المستخدم (`username`)** | `admin` |
| **كلمة المرور الافتراضية** | `Admin@EST2026!` (أو قيمة `EST_DEFAULT_ADMIN_PASS` في `.env`) |
| **الدور (`role`)** | `ADMIN` |
| **الصلاحيات** | إدارة كل الجلسات والقاعات، بدء/إغلاق الحضور، اعتماد/رفض الحضور، إعادة توزيع المراقبين، اعتماد البدلاء، استيراد Excel، واستخراج جميع التقارير. |

> **ملاحظة:** يتم إنشاء حساب `admin` تلقائياً عند أول محاولة تسجيل دخول إذا لم يكن موجوداً، كما يتم إنشاؤه عند تشغيل `npm run db:seed`. يُنصح بتغيير كلمة المرور الافتراضية في بيئة الإنتاج.

### ب. حسابات السينيور (`SENIOR`)
يتم إنشاء حسابات السينيور عند تشغيل `npm run db:seed`، وجميعها تشترك في كلمة مرور موحدة (ما لم تُغيَّر):

- **كلمة المرور الافتراضية لجميع حسابات السينيور:** `Senior@2026` (أو قيمة `EST_DEFAULT_SENIOR_PASS` في `.env`).
- **الدور (`role`):** `SENIOR`
- **الصلاحيات:** عرض وإدارة القاعات المخصصة له فقط، بدء/تحديث/إغلاق الـ QR، اعتماد/رفض طلبات الحضور، التسجيل اليدوي، وتقديم طلبات البدلاء.

#### قائمة أسماء المستخدمين للسينيور (86 حساباً من بيانات الـ Seed)

| اسم المستخدم (`username`) | الاسم الكامل | ملاحظة |
| --- | --- | --- |
| `hisham.abdelrahman` | Hisham abdelrahman | Head of Building |
| `ayman.moawad` | Ayman Moawad | |
| `aya.saad.moustafa` | Aya Saad Moustafa | |
| `walaa.sabry` | Walaa Sabry | |
| `moustafa.mohamed.badawii` | Moustafa Mohamed Badawii | Head of Building |
| `abdel.rahman.afifi.ibrah` | Abdel Rahman Afifi Ibrahim Shalaby | |
| `rana.shebl.mohamed` | Rana Shebl Mohamed | |
| `mohamed.rizk.mohamad` | Mohamed Rizk Mohamad | |
| `yasser.el.desouky` | Yasser El Desouky | Head of Building |
| `ahmed.khalaf.saleh` | Ahmed Khalaf Saleh | |
| `islam.ahmed` | Islam Ahmed | Head of Building |
| `maged.louise.kamel` | Maged Louise Kamel | |
| `mohamed.ramadan` | Mohamed Ramadan | |
| `ahmed.nour.el.din.salman` | Ahmed Nour El Din Salman Abbas | |
| `hossam.abdul.latif.moham` | Hossam Abdul Latif Mohamad Fayed | |
| `azza.mohamed.abdel.aziz` | Azza Mohamed Abdel Aziz | Head of Building |
| `hala.mohamed.mahmoud.ali` | Hala Mohamed Mahmoud Ali Hassanin | |
| `nayer.samir.karras.boshr` | Nayer Samir Karras Boshra | |
| `eriny.samir` | Eriny Samir | |
| `saleh.othman.saleh` | Saleh Othman Saleh | |
| `hossam.eldin.hussein` | Hossam Eldin Hussein | Head of Building |
| `ayman.abdel.malak` | Ayman Abdel Malak | |
| `loai.abdelsalam.mostafa` | Loai Abdelsalam Mostafa | Head of Building |
| `walaa.maher.mahmoud` | Walaa Maher Mahmoud | |
| `belal.ashraf.galal` | Belal Ashraf Galal | Head of Building |
| `rabab.ahmed.saad` | Rabab Ahmed Saad | |
| `walid.ahmed.abdel.azim` | Walid Ahmed Abdel Azim | Head of Building |
| `hany.abdel.lateef.rmeeh` | Hany Abdel Lateef Rmeeh | Head of Building |
| `youssef.maher.el.zamzamy` | Youssef Maher El Zamzamy | |
| `ahmed.mohamed.ahmed.elho` | Ahmed Mohamed ahmed Elhosary | Head of Building |
| `tamer.abdel.sattar` | Tamer Abdel Sattar | |
| `hassan.hamed.mahmoud` | Hassan Hamed Mahmoud | Head of Building |
| `donia.wageh.galal` | Donia Wageh Galal | |
| `mohamed.khaled` | Mohamed Khaled | Head of Building |
| `abeer.adel.elsayed` | Abeer Adel Elsayed | |
| `ragab.mahmoud.abdel.hafi` | Ragab Mahmoud Abdel Hafiz | |
| `mostafa.yahya.mohamed` | Mostafa Yahya Mohamed | Head of Building |
| `heba.hilal.el.sayed` | Heba Hilal El-Sayed | |
| `john.ramzy` | John Ramzy | |
| `shahinda.shawky.sayed` | Shahinda Shawky Sayed | |
| `hany.abdel.aziz` | Hany Abdel Aziz | Head of Building |
| `mostafa.fahmy.mahmoud.ab` | Mostafa Fahmy Mahmoud Abbas | |
| `abdo.hassan.abdo` | Abdo Hassan Abdo | Head of Building |
| `alaa.abdel.tawab` | Alaa Abdel Tawab | |
| `ragab.gafar.saeed` | Ragab Gafar saeed | |
| `safwat.ahmed` | Safwat Ahmed | |
| `peter.magdy.rezk.ghali` | Peter Magdy rezk Ghali | Head of Building |
| `mohamed.sayed.salem` | Mohamed Sayed Salem | |
| `mohamed.hamed.taha.moham` | Mohamed Hamed Taha Mohamed | |
| `mostafa.mohamed.atteya.m` | Mostafa Mohamed Atteya Mohamed Moghazy | |
| `mohamed.nabil` | Mohamed Nabil | Head of Building |
| `mariam.ramzy.bekheet` | Mariam Ramzy bekheet | |
| `osama.abdel.monsef` | Osama Abdel Monsef | |
| `randa.gouda.ahmed` | Randa Gouda Ahmed | |
| `walid.yani.aness.yani` | Walid Yani Aness Yani | |
| `maged.makram` | Maged Makram | Head of Building |
| `esraa.mohamed.abdelmabod` | Esraa Mohamed Abdelmabod | |
| `sara.mohamed.abdelsalam` | Sara Mohamed Abdelsalam | |
| `ahmed.mohamed.ali.attia` | Ahmed mohamed ali attia | Head of Building |
| `aya.adel.mohamed` | Aya adel Mohamed | |
| `adham.fawzi.mustafa` | Adham Fawzi Mustafa | |
| `sara.elsayed.ahmed.moham` | Sara elsayed ahmed mohamed Hadad | |
| `karim.ezz` | Karim Ezz | Head of Building |
| `saieed.ahmed.ahmed.diab` | Saieed Ahmed Ahmed Diab | Head of Building |
| `ali.fekry.gaber` | Ali fekry gaber | |
| `reda.ibrahim.hamza` | Reda Ibrahim Hamza | Head of Building |
| `hala.salah.hamed.mady` | Hala Salah Hamed Mady | |
| `mohamed.mohamed.ali.elga` | Mohamed Mohamed Ali Elgaly | |
| `moamen.ahmed` | Moamen Ahmed | Head of Building |
| `hany.mohamed.ahmed.abdel` | Hany Mohamed Ahmed Abdel Hameed | |
| `mostafa.mahmoud.otifi` | Mostafa Mahmoud Otifi | |
| `nadine.ahmed.mohamed.are` | Nadine Ahmed Mohamed Aref | Head of Building |
| `fatma.ibrahim.mahmoud` | Fatma Ibrahim Mahmoud | |
| `dina.hasan.mohamed` | Dina Hasan Mohamed | Head of Building |
| `mohamed.zakaria.mohamed` | Mohamed Zakaria Mohamed | |
| `esraa.mousad.ebrahim` | Esraa Mousad Ebrahim | |
| `eman.saad.ali` | Eman Saad Ali | |
| `marwa.ahmed.galaleldeen` | Marwa Ahmed Galaleldeen | |
| `moamen.ahmed.abdo` | Moamen Ahmed Abdo | Head of Building |
| `moamen.abdel.shafy` | Moamen Abdel Shafy | |
| `omar.mohamed` | Omar Mohamed | |
| `saleh.zakaria.abdelrheem` | Saleh Zakaria Abdelrheem | Head of Building |
| `ahmed.abdel.aziz.abozeed` | Ahmed Abdel Aziz Abozeed | |
| `mahmoud.mohamed.mahmoud.` | Mahmoud Mohamed mahmoud Fied | |
| `bishoy.samy.shawky` | Bishoy Samy Shawky | |
| `mohamed.ahmed.ahmed.huss` | Mohamed Ahmed Ahmed Hussein | |

---

## 3. تبويبات الواجهة الرئيسية (`public/index.html`)

1. **حضور القاعة (`attendance`) — متاح للـ ADMIN و SENIOR:**
   - اختيار الجلسة والقاعة وعرض كشف المراقبين.
   - أزرار: **بدء الحضور**، **تحديث QR**، **إغلاق الحضور**.
   - عرض رمز الـ QR، عداد الصلاحية، رابط تسجيل الحضور المباشر، وخيار **تجديد تلقائي**.
   - ملخص إحصائي (إجمالي المراقبين، تم الاعتماد، بانتظار الموافقة، لم يسجل / غائب).
   - اعتماد أو رفض الطلبات، أو إدخال حضور يدوي بسبب إلزامي.
2. **إعادة توزيع (`reassign`) — متاح للـ ADMIN فقط:**
   - نقل مراقب من قاعة إلى أخرى ديناميكياً داخل الجلسة.
3. **البدلاء (`replacements`) — متاح للـ ADMIN و SENIOR:**
   - عرض طلبات البدلاء وإنشاء طلب بديل من السينيور، واعتماد الطلب من الإدارة.
4. **التقارير (`reports`) — متاح للـ ADMIN فقط:**
   - عرض وتصدير تقارير JSON و Excel (`.xlsx`) لحالات: الحضور الكامل، الغائبون، المعلّقون، المرفوضون، البدلاء، الإدخال اليدوي، وسجل التدقيق (`audit`).
5. **استيراد Excel (`import`) — متاح للـ ADMIN فقط:**
   - رفع ملف Excel وعمل معاينة (`preview`) للسجلات قبل تأكيد الحفظ (`commit`).

### صفحة تسجيل الحضور للمراقب (`public/checkin.html`)
- يفتحها المراقب عبر مسح رمز الـ QR (`checkin.html?token=...`).
- تعرض بيانات الاختبار، الجلسة، التاريخ، المبنى، القاعة، واسم السينيور.
- يختار المراقب اسمه ويرسل طلب الحضور، ليصبح قيد انتظار اعتماد السينيور.

---

## 4. الأمان وآلية الحماية

- **توقيع الـ QR:** يتم توقيع الرموز بـ `HMAC-SHA256` باستخدام `EST_QR_SECRET_KEY` مع `jti` مخزن في قاعدة البيانات ومدة صلاحية قصيرة (30–60 ثانية).
- **منع التكرار (Replay Protection):** يتم تسجيل كل مسح ناجح لكل مراقب مع معرف الرمز في جدول `qr_token_scans` لمنع استخدام نفس الرمز مرتين لنفس المراقب.
- **الجلسات والـ CSRF:** جلسات الدخول تُحفظ في الكوكيز بخاصية `HttpOnly` و `SameSite=Lax` (و `Secure` على HTTPS) لمدة 16 ساعة، مع إلزامية إرسال `CSRF token` في طلبات التعديل.
- **عزل الصلاحيات:** كل مسار يتحقق من دور المستخدم (`ADMIN` أو `SENIOR`)، ويتأكد أن السينيور يملك صلاحية على القاعة المطلوبة فقط.

---

## 5. مسارات الـ API (`functions/api/`)

| Method | المسار | الوظيفة | الصلاحية |
| --- | --- | --- | --- |
| `GET` | `/api/health` | فحص حالة الخدمة وتوفر `EST_QR_SECRET_KEY` | عام |
| `POST` | `/api/auth/login` | تسجيل الدخول وإنشاء الجلسة | عام |
| `GET` | `/api/auth/me` | جلب بيانات المستخدم الحالي و CSRF | مسجّل |
| `POST` | `/api/auth/logout` | تسجيل الخروج | مسجّل |
| `GET` | `/api/lookups` | الجلسات والمباني والقاعات والمراقبون | مسجّل |
| `GET` | `/api/dashboard` | بيانات حضور قاعة محددة (`session_id`, `room_id`) | مسجّل |
| `POST` | `/api/attendance/start` | بدء الحضور وإصدار أول QR | SENIOR / ADMIN |
| `POST` | `/api/attendance/refresh` | تدوير رمز الـ QR | SENIOR / ADMIN |
| `POST` | `/api/attendance/review` | اعتماد أو رفض طلب حضور | SENIOR / ADMIN |
| `POST` | `/api/attendance/manual` | تسجيل حضور يدوي بسبب | SENIOR / ADMIN |
| `POST` | `/api/attendance/close` | إغلاق الحضور في القاعة | SENIOR / ADMIN |
| `POST` | `/api/assignments/reassign` | نقل/إعادة توزيع مراقب | ADMIN |
| `GET` / `POST` | `/api/replacements` | عرض أو إنشاء طلب بديل | SENIOR / ADMIN |
| `POST` | `/api/replacements/approve` | اعتماد طلب البديل | ADMIN |
| `GET` | `/api/reports` | استعراض التقرير بصيغة JSON | ADMIN |
| `GET` | `/api/reports/download` | تحميل التقرير كملف Excel | ADMIN |
| `POST` | `/api/import/preview` | معاينة ملف Excel قبل الاستيراد | ADMIN |
| `POST` | `/api/import/commit` | تأكيد استيراد بيانات Excel | ADMIN |
| `GET` | `/api/public/checkin` | التحقق من رمز QR وجلب قائمة القاعة | عام (بتوكن QR) |
| `POST` | `/api/public/checkin` | إرسال طلب حضور المراقب | عام (بتوكن QR) |

---

## 6. متغيرات البيئة (`.env` و EdgeOne Pages)

| المتغير | الوصف | إلزامي؟ |
| --- | --- | --- |
| `DATABASE_URL` | رابط الاتصال بقاعدة بيانات Neon PostgreSQL | نعم |
| `EST_QR_SECRET_KEY` | مفتاح سري عشوائي طويل لتوقيع رموز الـ QR | نعم |
| `EST_DEFAULT_ADMIN_PASS` | كلمة مرور الأدمن الافتراضية (الافتراضي: `Admin@EST2026!`) | اختياري |
| `EST_DEFAULT_SENIOR_PASS` | كلمة مرور السينيور الافتراضية (الافتراضي: `Senior@2026`) | اختياري |

---

## 7. أوامر التشغيل والصيانة

```bash
npm install        # تثبيت الحزم
npm run db:migrate # تطبيق ملفات SQL على قاعدة البيانات (migrations/)
npm run db:seed    # تعبئة البيانات الأولية (2,055 سجل + حسابات السينيور والأدمن)
npm test           # تشغيل الاختبارات (13 اختبار)
npm run build      # فحص البناء لـ EdgeOne Pages
npm run dev        # التشغيل محلياً عبر EdgeOne CLI
```
