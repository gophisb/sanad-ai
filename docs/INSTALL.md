# INSTALL — التثبيت والتشغيل

> الإصدار 1.2 · يعمل على Linux / macOS / Windows (WSL) / VPS، وعلى Android عبر Termux.

## 0. المتطلبات

| المكوّن | الإصدار |
| --- | --- |
| Node.js | 22.12+ أو 24 (مع npm 10+) |
| PostgreSQL | 14+ (يُفضّل 15+) |
| المساحة | ≈ 1 GB (بسبب `node_modules`) |

## 1. Linux / macOS / WSL / VPS

```bash
unzip commander-ai-v1.2.0-source.zip && cd commander-ai
cp .env.example .env               # عدّل DATABASE_URL
npm ci
npx drizzle-kit push               # إنشاء الجداول (بصلاحية مالك القاعدة)
npx vitest run                     # اختياري: 142 اختباراً على قاعدة commander_test المؤقتة
npm run build
npx next start -H 127.0.0.1 -p 3000
```

> **مهم:** `drizzle.config.ts` يقرأ `DATABASE_URL` من ملف `.env` عبر dotenv. تأكد أن العنوان يشير إلى قاعدة التطبيق المقصودة وخذ نسخة احتياطية قبل `drizzle-kit push`. إعداد الاختبارات `drizzle.test.config.ts` منفصل ويستخدم قاعدة `commander_test`.

**أول فتح:** افتح `http://localhost:3000` — تظهر صفحة المنتج — اضغط «تشغيل الوكيل» (`/console`) ثم أنشئ عبارة مرور المالك (10 أحرف على الأقل).

## 2. Android (Termux) — المسار الموصى به

**لماذا proot-distro؟** Next.js 16 لا ينشر مترجماً أصلياً لـ Android (الحزمة
`@next/swc-android-arm64` غير موجودة)، بينما ينشر `linux-arm64`. داخل Ubuntu عبر
proot-distro يُعرَّف النظام كـ linux-arm64 فتعمل الحزم الأصلية. PostgreSQL يعمل أصلياً في Termux،
و`localhost` مشترك بين Termux وUbuntu.

> **حد أمني مهم:** `proot-distro` حل توافق وتشغيل، وليس حاجز عزل أمني موثوقاً ضد عملية
> تعمل بصلاحيات مستخدم Termux نفسه. لا تعتبر Ubuntu داخل proot صندوقاً آمناً لتشغيل وكيل
> غير موثوق. أي عملية داخل هذه البيئة قد تتمكن من الوصول إلى ملفات المنزل/المسارات المشتركة
> التي يتيحها Termux. لا تمنح الوكيل تنفيذ shell أو صلاحية الوصول إلى تخزين الهاتف على أساس
> أن proot سيمنعه من ذلك.

### 2.1 تجهيز Termux (ثبّت Termux من F-Droid أو GitHub، لا من Play Store)

```bash
pkg update && pkg upgrade
pkg install proot-distro postgresql
termux-setup-storage               # للوصول إلى مجلد التنزيلات
```

### 2.2 PostgreSQL أصلياً داخل Termux

```bash
initdb $PREFIX/var/lib/postgresql
pg_ctl -D $PREFIX/var/lib/postgresql -l $PREFIX/var/lib/postgresql/server.log start
createuser -s postgres
psql -d postgres -c "ALTER USER postgres PASSWORD 'postgres';"
createdb -O postgres app_db
```

### 2.3 Ubuntu داخل proot لتشغيل التطبيق

```bash
proot-distro install ubuntu
proot-distro login ubuntu --termux-home
# — داخل Ubuntu (المجلد الحالي = منزل Termux) —
apt update && apt install -y curl ca-certificates unzip
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt install -y nodejs
unzip ~/storage/downloads/commander-ai-v1.2.0-source.zip -d ~
cd ~/commander-ai
cp .env.example .env               # DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/app_db
npm ci
npx drizzle-kit push
npm run build                      # إن فشل Turbopack: npx next build --webpack
COMMANDER_ROOT=$PWD npx next start -H 127.0.0.1 -p 3000
```

### 2.4 التشغيل اليومي

```bash
pg_ctl -D $PREFIX/var/lib/postgresql start
proot-distro login ubuntu --termux-home -- bash -lc 'cd ~/commander-ai && COMMANDER_ROOT=$PWD npx next start -H 127.0.0.1 -p 3000'
```

ثم افتح `http://localhost:3000` في Chrome ← القائمة ← «تثبيت التطبيق» لإضافة أيقونة COMMANDER
إلى الشاشة الرئيسية (PWA). عامل الخدمة لا يخزّن أي مهام أو سجلات — فقط صفحة «غير متصل».

## 3. أمان التشغيل

- على الهاتف اربط الخادم بـ `127.0.0.1` فقط (`-H 127.0.0.1`).
- عند التشغيل على شبكة: اضبط `COMMANDER_SETUP_TOKEN` **قبل** أول فتح، و`COMMANDER_SESSION_SECRET`،
  واستخدم HTTPS عبر وكيل عكسي.
- **الدور منخفض الصلاحيات (موصى به):** التطبيق يكتب ويقرأ، لكنه لا يستطيع تعديل سجل التدقيق أو تعطيل حمايته:

```bash
export OWNER_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/app_db
APP_ROLE=commander_app APP_PASSWORD='كلمة-مرور-طويلة-عشوائية-16+' node scripts/db/least-privilege.mjs
# طبّق تغييرات المخطط بدور المالك:
DATABASE_URL="$OWNER_DATABASE_URL" npx drizzle-kit push
# ثم في .env اترك اتصال التطبيق منخفض الصلاحيات:
# DATABASE_URL=postgresql://commander_app:...@127.0.0.1:5432/app_db
unset OWNER_DATABASE_URL
```

لا تشغّل تحديث المخطط بدور التطبيق؛ اترك `DATABASE_URL` في `.env` على دور التطبيق عند تشغيل الخادم.

## 4. التحقق من الحزمة وسجل التدقيق

```bash
sha256sum -c SHA256SUMS.txt
unzip -p commander-ai-v1.2.0-source.zip commander-ai/RELEASE_MANIFEST.json | head -20
node scripts/verify-audit-export.mjs commander-audit-XXXX.jsonl
node scripts/verify-audit-export.mjs older.jsonl --against newer.jsonl
```

## 5. استكشاف الأخطاء

| العرض | الحل |
| --- | --- |
| `Failed to load SWC binary for android/arm64` | شغّل التطبيق داخل proot-distro Ubuntu (القسم 2.3) |
| `turbo.createProject is not supported by the wasm bindings` | `npx next build --webpack` |
| `DATABASE_URL is required` | `cp .env.example .env` ثم عدّل العنوان |
| `ECONNREFUSED 127.0.0.1:5432` | شغّل PostgreSQL: `pg_ctl -D $PREFIX/var/lib/postgresql start` |
| صفحة الإعداد تظهر مجدداً | قاعدة بيانات جديدة أو فارغة: أنشئ المالك مرة أخرى |
| نسيت عبارة المرور | `psql -d app_db -c "delete from settings where key='owner_credential'"` ثم أعد الإعداد |
| `429` عند إرسال الطلبات | حد المعدل: 20 مهمة/دقيقة — انتظر المدة المذكورة |
