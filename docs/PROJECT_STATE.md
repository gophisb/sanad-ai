# PROJECT_STATE — حالة المشروع

_الإصدار 1.2.0 — بعد الدفعة الثانية (انظر `BATCH2_EXECUTION_REPORT.md` و`BATCH1_EXECUTION_REPORT.md`)_

## 1. ما يعمل ومُثبت بالأدلة

| المجال | الحالة | الدليل |
| --- | --- | --- |
| مصادقة المالك | ✅ | scrypt + جلسة HMAC httpOnly + CSRF + قفل محاولات + خروج يُبطل كل الجلسات |
| السياسة والبوابة | ✅ | متعددة الأقسام «الأشد يغلب»، فشل آمن، إصدارات مُدقَّقة |
| تقييد المسارات وتثبيت الجذر | ✅ | traversal، مطلق، null byte، روابط رمزية، `COMMANDER_ROOT` |
| سجل التدقيق | ✅ | إضافي فقط بـ triggers + **تصدير بسلسلة SHA-256** + أداة تحقق مستقلة |
| الدور منخفض الصلاحيات | ✅ | سكربت مختبر: لا تعديل للسجل ولا تعطيل للحماية |
| محرك المهام | ✅ | قفل، ترتيب صارم، مطالبة ذرية، استرداد الانقطاع، موافقة لمرة واحدة |
| حدود المعدل | ✅ | مهام وإجراءات ودخول + حد طول الطلب |
| المخطط المحلي العربي | ✅ | 10 نيات + طلب توضيح + 30 طلباً مختبراً |
| الأدوات (13) | ✅ | منها في 1.2: `file.search`، `data.compare`، `task.list` |
| PWA | ✅ | قابل للتثبيت على الهاتف، بلا تخزين لبيانات موثّقة |
| الحزم والتنزيلات | ✅ | `scripts/package_release.py` + صفحة «التنزيلات» للمالك |
| CI | ✅ | `.github/workflows/ci.yml` |
| المزوّد الخارجي | ⚠️ | جاهز؛ غير مختبر بمفتاح حقيقي |
| مسار Android/Termux | ⚠️ | موثّق في `INSTALL.md`؛ غير مختبر على جهاز فعلي |

## 2. الاختبارات (157)

آخر دليل CI مثبت: [run #305](https://github.com/gophisb/sanad-ai/actions/runs/50246243101) على commit `48f350342f5d5c712f75ff549fba98893ae28070` — نجحت الملفات العشرة وجميع الاختبارات الـ157.

| الملف | عدد الاختبارات |
| --- | ---: |
| `tests/security-core.test.ts` | 40 |
| `tests/engine.test.ts` | 19 |
| `tests/batch2.test.ts` | 40 |
| `tests/tools.test.ts` | 13 |
| `tests/auth-session.test.ts` | 8 |
| `tests/planner.test.ts` | 11 |
| `tests/external-approval-scope.test.ts` | 7 |
| `tests/task-state-machine.test.ts` | 5 |
| `tests/tool-verification.test.ts` | 3 |
| `tests/approval.test.ts` | 11 |
| **المجموع** | **157** |

التشغيل: `npx vitest run` (قاعدة `commander_test` تُعاد بناؤها كل مرة + جذر مؤقت لكل ملف).
## 3. غير موجود (مقصود أو مؤجّل)

تنفيذ أوامر النظام، تكامل Gmail/التقويم الحقيقي، تعدد المستخدمين، APK أصلي، اختبارات متصفح E2E.

## 4. متغيرات البيئة

انظر `.env.example` و`docs/INSTALL.md`: `DATABASE_URL` (إلزامي)، `COMMANDER_ROOT`، `COMMANDER_SETUP_TOKEN`،
`COMMANDER_SESSION_SECRET`، `TEST_DATABASE_URL`، ومفاتيح المزوّدات الاختيارية.

## 5. البوابات

G1 ✅ · G2 ✅ محلي / ⚠️ خارجي · G3 ✅ · G4 ✅ · G5 ✅ · G6 ✅ · G7 ⏳ (PWA) · G8 ⬜
