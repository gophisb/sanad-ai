# النشر على GitHub

المستودع جاهز: الكود + الوثائق + `.gitignore` + `LICENSE` (MIT).

## 1. تحقق قبل الرفع

```bash
npx vitest run
npx tsc --noEmit
npm run build
```

## 2. فحص الأسرار (إلزامي)

- لا ترفع `.env` أبداً (مستثنى في `.gitignore`).
- تأكد أن المفاتيح (OpenAI/Gemini/… ) في متغيرات البيئة فقط:

```bash
git status --short
git grep -nE "sk-[A-Za-z0-9]{16,}|API_KEY\s*=" || echo "لا مفاتيح"
```

- خذ نسخة احتياطية من قاعدة البيانات قبل أي نشر إن كانت تحتوي بيانات حقيقية:

```bash
pg_dump "$DATABASE_URL" > backup-$(date +%F).sql
```

## 3. إنشاء المستودع والدفع

```bash
git init -b main
git add .
git commit -m "COMMANDER AI v1.0: local-first agent platform (security gate, durable tasks, tools, memory)"
# عبر GitHub CLI (الأسهل)
gh repo create commander-ai --private --source=. --push
# أو يدوياً
git remote add origin https://github.com/<USER>/commander-ai.git
git push -u origin main
git tag -a v1.0.0 -m "COMMANDER AI 1.0.0" && git push --tags
```

## 4. بعد الرفع

- أضف الأسرار في إعدادات المستودع (لا في الملفات) إن كنت ستشغّل التطبيق على استضافة.
- فعّل حماية الفرع `main` وتشغيل الفحوص في CI:

```yaml
# .github/workflows/ci.yml
name: ci
on: [push, pull_request]
jobs:
  test-and-build:
    runs-on: ubuntu-latest
    services:
      postgres:
        image: postgres:16
        env:
          POSTGRES_USER: postgres
          POSTGRES_PASSWORD: postgres
          POSTGRES_DB: app_db
        ports: ["5432:5432"]
        options: >-
          --health-cmd "pg_isready -U postgres"
          --health-interval 5s --health-timeout 5s --health-retries 10
    env:
      DATABASE_URL: postgresql://postgres:postgres@127.0.0.1:5432/app_db
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: "22", cache: "npm" }
      - run: npm ci
      - run: npx drizzle-kit push --force # disposable app_db service; verifies DATABASE_URL config
      - run: npx tsc --noEmit
      - run: npx vitest run
      - run: npm run build
```

## 5. ملاحظات نشر مهمة

- التطبيق مصمم للعمل محلياً (local-first). النشر العام يحتاج مصادقة أولاً (انظر
  `docs/SECURITY_MODEL.md` → نقاط ضعف معروفة) وقاعدة بيانات منفصلة لكل مستخدم.
- لا ترفع بيانات `workspace/` الحقيقية؛ الموجود حالياً بيانات تجريبية فقط.
- راجع تراخيص الاعتماديات قبل أي توزيع تجاري: `npm ls --all` و`npm audit`.

## 6. ملف CI جاهز

ملف `.github/workflows/ci.yml` موجود في المستودع: كل push وpull request يشغّل PostgreSQL 16
ثم `tsc` و`vitest` و`build`.

## 7. نشر الحزم كإصدار GitHub (بدل إضافتها إلى git)

```bash
python3 scripts/package_release.py --version 1.2.0
gh release create v1.2.0 releases/commander-ai-v1.2.0-source.zip releases/commander-ai-v1.2.0-docs.zip \
  releases/SHA256SUMS.txt --title "COMMANDER AI 1.2.0" --notes-file docs/BATCH2_EXECUTION_REPORT.md
```

مجلد `releases/` مستثنى في `.gitignore`.
