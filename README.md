# EGX Rights Auto

لوحة متابعة محدثة لحقوق الاكتتاب والأسهم المصرية، مبنية لتنشر عبر GitHub Pages وتدعم التحديث التلقائي.

## التشغيل المحلي

```bash
python3 -m http.server 8080
```

افتح `http://localhost:8080`.

## التحديث التلقائي

- يعاد تحميل بيانات الصفحة كل دقيقة من `data/feed.json`.
- يعمل GitHub Actions كل 30 دقيقة، ويحدث بيانات Feed عند توفير عنوان مصدر في متغير المستودع `DATA_FEED_URL`.
- يمكن تشغيل التحديث يدويًا من تبويب Actions > Refresh EGX Rights Feed.

صيغة مصدر البيانات المتوافقة:

```json
{
  "rights": [
    {
      "symbol": "COMI",
      "name": "البنك التجاري الدولي",
      "rights_price": 49,
      "subscription_ratio": "1 لكل 3",
      "subscription_start": "2026-01-01",
      "subscription_end": "2026-01-15",
      "source": "EGX",
      "source_url": "https://www.egx.com.eg/"
    }
  ]
}
```
Automatic EGX rights tracking and data refresh from brokerage and market sources
