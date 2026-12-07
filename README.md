# qr-proctor

صفحة اختبار بسيطة (Static) للتأكد من نجاح النشر على **Tencent EdgeOne Pages**.

## المحتوى

- `index.html` — الصفحة الرئيسية، بدون أي build step.
- الصفحة تعرض `EDGEONE_DEPLOY_TEST_OK` واسم الـ Host والوقت الحالي للتأكد أن الملفات تُخدم من السيرفر.

## النشر على EdgeOne Pages

### الطريقة 1: من GitHub (موصى بها)

1. ارفع المشروع إلى GitHub:
   ```bash
   git init
   git add .
   git commit -m "add edgeone test page"
   git branch -M main
   git remote add origin https://github.com/momen-mobile/qr-proctor.git
   git push -u origin main
   ```
2. من لوحة EdgeOne Pages اختر **Import Git Repository** واختر الريبو.
3. الإعدادات:
   - **Framework preset:** Other / Static
   - **Build command:** اتركه فارغًا
   - **Output directory:** `/` أو اتركه فارغًا
4. اضغط **Deploy** وانتظر الرابط.

### الطريقة 2: رفع مباشر (Drag & Drop)

من لوحة EdgeOne Pages اختر **Upload** ثم اسحب ملف `index.html` (أو مجلد المشروع كاملًا) واضغط Deploy.

## اختبار محلي

افتح `index.html` مباشرة في المتصفح، أو شغّل سيرفر بسيط:

```bash
python -m http.server 8080
```

ثم افتح <http://localhost:8080>.
