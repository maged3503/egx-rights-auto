# EGX Rights

لوحة عربية لمتابعة حقوق الاكتتاب في البورصة المصرية، مبنية على ملف الموقع المرفق. تتضمن البيانات الأولية لخمسة حقوق، وتستقبل تحديثات الأسعار والإعلانات عبر GitHub Actions.

## التحديث التلقائي

يفحص GitHub Actions أسعار ملخص السوق من EAC وإعلانات القيد وحقوق الاكتتاب المنشورة عبر 6ix كل 30 دقيقة خلال ساعات التداول، مع تشغيل يومي بعد الإغلاق. يحتفظ المحدث بآخر سعر مؤكد عند تعذر المصدر، ويتحقق من تواريخ الاكتتاب قبل إضافة الحقوق. لا يخترع أسعارًا أو قيمًا غير متاحة.

تُحفظ البيانات المحدثة في `data/rights.json`، وتعيد الصفحة تحميلها كل دقيقة. يمكن بدء تحديث يدوي من **Actions → Refresh EGX Rights Data → Run workflow**.

## إتاحة الموقع على الإنترنت

من **Settings → Pages → Build and deployment** اختر **Source: GitHub Actions**. ينشر سير العمل الموقع على:

`https://maged3503.github.io/egx-rights-auto/`

## تشغيل محلي

```bash
python3 -m http.server 8080
```

افتح `http://localhost:8080`. لتشغيل التحديث يدويًا يلزم Node.js 20 أو أحدث:

```bash
node scripts/self-test.mjs
node scripts/update-data.mjs
node scripts/build-rights-data.mjs
```

البيانات للمتابعة فقط وليست توصية استثمارية، وقد تتأخر أسعار السوق.
