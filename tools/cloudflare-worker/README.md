# solv Unified Cloudflare Worker Backend (`/vision` + `/prices`)

سيرفر واحد مجاني وسريع على **Cloudflare Workers** يشغّل:
- **`POST /vision`**: تحليل صور المنتجات والفواتير بتدوير تلقائي بين:
  1. **Gemini API Keys** (لو أضفتها اختيارياً في Cloudflare Secrets)
  2. **Groq Vision** (لو أضفتها اختيارياً في Cloudflare Secrets)
  3. **OpenRouter Free Vision** (لو أضفتها اختيارياً في Cloudflare Secrets)
  4. **Cloudflare Workers AI (`env.AI`)**: مدمج ويعمل مجاناً فوراً (**10,000 Neurons يومياً للأبد**) بدون أي مفاتيح خارجية!
- **`POST /prices` & `GET /prices`**: بحث أسعار المتاجر المصرية (`Amazon.eg`، `Jumia.com.eg`، `Bing Egypt` + قراءة صفحات المتاجر المباشرة) وتعريف الباركود عالمياً (`UPCitemdb`، `OpenBeautyFacts`، `OpenFoodFacts`).
- **حماية `Origin Allowlist`**: يقبل الطلبات فقط من رابط تطبيقك الرسمي (`https://netherdragon99.github.io`) وبيئات التطوير المحلية (`localhost`).

---

## الطريقة السريعة من المتصفح (دقيقتان - بدون CLI)

1. افتح [Cloudflare Dashboard](https://dash.cloudflare.com/) ← **Workers & Pages** ← **Create** ← **Create Worker**.
2. سمّيه مثلاً `solv-ai-worker` واضغط **Deploy**.
3. اضغط **Edit code** ← امسح الكود الموجود والصق كامل محتوى [`worker.js`](./worker.js) ثم اضغط **Deploy**.
4. لتفعيل الذكاء الاصطناعي المدمج المجاني (**مهم جداً**):
   - ادخل على إعدادات الـ Worker: **Settings** ← **Bindings** ← **Add** ← اختر **Workers AI**.
   - اكتب اسم المتغير بالحروف الكبيرة بالضبط: **`AI`** ثم احفظ (**Deploy**).
5. *(اختياري تماماً)* لو حابب تضيف مفاتيح Gemini أو Groq احتياطية كأولوية قبل Workers AI:
   - **Settings** ← **Variables and Secrets** ← أضف Secret باسم `GEMINI_API_KEYS` (مفاتيح مفصولة بفاصلة) أو `GROQ_API_KEYS` أو `OPENROUTER_API_KEYS`.
6. انسخ رابط الـ Worker (مثلاً `https://solv-ai-worker.<your-subdomain>.workers.dev`) وسجّله في **Firebase Realtime Database** تحت:
   - `app_config/worker_url`: `"https://solv-ai-worker.<your-subdomain>.workers.dev"`

> بمجرد حفظ `app_config/worker_url` في Firebase RTDB، التطبيق تلقائياً هيحوّل تحليل الصور والباركود وأسعار المتاجر إلى هذا الرابط بدون أي حمل على موبايل المستخدم!

---

## الطريقة الثانية (عبر Wrangler CLI)

```bash
cd tools/cloudflare-worker
npx wrangler login
npx wrangler deploy
# (اختياري) لإضافة مفاتيح احتياطية:
# npx wrangler secret put GEMINI_API_KEYS
# npx wrangler secret put GROQ_API_KEYS
```
