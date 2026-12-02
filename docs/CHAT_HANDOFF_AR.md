# Groups Vote — Handoff for a new ChatGPT conversation

## Project
- Repository: https://github.com/hamou2/group-vote
- Working branch: `migration/base44-to-cloudflare-supabase`
- Production branch: `main` (do not merge into or overwrite it until the migration is verified)
- Migration target: Cloudflare Pages + Supabase; GitHub is the source repository.
- Original platform: Base44.

## User's goal
Migrate the **entire website**, not only reservations, while preserving existing admins, participants, bookings/reservations, votes/polls, and shifts/rosters. Avoid losing or overwriting production data. The user prefers direct execution, large batches of work, concise updates, and only being asked to perform actions when genuinely necessary.

## Important architecture / intended services
- Hosting: Cloudflare Pages
- Database and backend: Supabase
- User authentication: Supabase Auth (plus any legacy participant/admin auth compatibility that the codebase requires)
- Live updates: Supabase Realtime
- Source control: GitHub
- Initial target budget discussed: $0/month within free-tier limits; verify current provider limits before launch.

## Work described in the prior conversation
The working branch has been used for migration work and security/CI changes. Previously reported commits include:
- `e5739b2` — reported participant auth rate limiting / migration and CI changes.
- Earlier reported commits: `db104ab`, `eb06679`, `d25c8cf`, `8b92a5a`, `9742a9e`, `a51d7b4`.
These abbreviated SHAs are historical conversation references, not proof that every change is still present at the branch tip. Verify the actual branch head and GitHub Actions before relying on them.

Previously discussed SQL migrations include:
- `0007_participant_recover_rpc.sql`
- `0008_atomic_admin_login_lockout.sql`
Additional migrations for recovery rotation / participant auth rate limiting were discussed; verify exact filenames and contents in the repository before applying anything.

## Outstanding work — verify from the actual code before editing
1. **Admin authorization / group isolation**
   - Ensure every admin API action scopes reads and writes to the authenticated admin's group.
   - Pay special attention to legacy rows with a null/missing group. Do not expose them to every group admin and do not delete them automatically.
   - Verify destructive operations (delete, restore, purge, reset, approve) are owner/group scoped.
2. **Reservations**
   - Prevent over-capacity and duplicate reservations under concurrent requests using database transactions/constraints/RPCs, not client-only checks.
   - Verify cancellation, edits, reopening, and capacity changes.
3. **Participants, polls/voting, and shifts/rosters**
   - Verify all create/read/update/delete/approval/generation flows and live updates.
   - Preserve existing semantics and legacy data.
4. **Data migration**
   - Inventory all Base44 entities and fields; map them to Supabase tables, relationships, IDs, timestamps, and ownership.
   - Include admins, participants, linked accounts, reservations, polls/votes, shifts/rosters, and related settings/history.
   - Build a repeatable, idempotent import with validation and row counts; never run destructive cleanup against production data.
5. **Supabase**
   - Review every migration in order, RLS policies, grants, indexes, constraints, RPC security (SECURITY DEFINER search_path), and rollback/backup plan.
   - Do not claim the live Supabase integration is tested until migrations are applied to a real project and end-to-end tests pass.
6. **Cloudflare Pages**
   - Verify build command/output directory, Pages Functions routes, environment variable names, preview deployment, and production deployment configuration.
   - Keep secrets out of Git and client bundles.
7. **CI / tests**
   - Run build, lint/type checks if configured, unit/integration tests, SQL migration checks, and GitHub Actions.
   - Report exact pass/fail status; do not describe queued/running jobs as successful.

## Critical safety rules
- Do not merge into `main`, switch DNS, or cut over from Base44 until a full preview has passed.
- Do not apply unreviewed SQL to production.
- Do not ask the user to paste secrets into chat. Ask them to add secrets through provider dashboards.
- Before import/cutover, take and verify a backup/export from Base44 and Supabase.
- Distinguish code/CI validation from live Supabase and Cloudflare validation.

## Start here in the new conversation
1. Open the repository and inspect the **current** branch head:
   https://github.com/hamou2/group-vote/tree/migration/base44-to-cloudflare-supabase
2. Check open PRs and the latest GitHub Actions runs.
3. Inspect the actual API handlers, Supabase migrations/RLS, and migration scripts. Do not assume file names or old commit claims are accurate.
4. Continue with the admin group-isolation audit, reservations concurrency, then full data-migration inventory and validation.
5. Give the user one concise next action only when a real external setup step is required.

## آخر مراجعة فعلية — 2026-12-02
- آخر commit للكود/CI قبل تحديثات التوثيق: `bf70d8d18a3ed0f0bca078a1ffbae966a0db42ba`؛ أُضيفت بعده تحديثات توثيق فقط، لذا افحص رأس الفرع الحالي قبل الاعتماد على أي SHA.
- إصلاح منع ترقية الأدمن غير المرتبط بمجموعة تلقائيًا إلى 3B في `functions/api/admin-auth.js` و`functions/api/admin-polls.js` و`functions/api/poll-state.js`.
- إصلاح تصفية حجوزات المشاركين في تفاصيل التصويت ولوحة الحالة حسب مجموعة التصويت/الأدمن، مع إبقاء مقاعد الأدمن، والسماح بالسجلات القديمة غير المرتبطة بمجموعة في نطاق 3B فقط.
- أضيفت تأكيدات CI لهذه الحدود الأمنية، وتم نقل خطوة `npm audit` إلى نهاية الـworkflow حتى لا تمنع اختبارات المصادقة والبناء من التنفيذ.
- آخر تشغيل GitHub Actions تمت مراجعته فشل عند `npm audit --omit=dev --audit-level=high` بسبب إصدار Zod أقل من 4.6.6؛ كما أظهر تحذير Quill 2.0.3. لا يوجد حتى الآن تشغيل أخضر مؤكد على آخر تعديلات الفرع.
- آخر محاولة Cloudflare Preview شوهدت على commit `6a75f0f` كانت Failed / Not deployed؛ لا يوجد Preview ناجح مؤكد على آخر commit.
- لا يوجد تصدير Base44 فعلي أو import أو reconciliation مكتمل داخل المستودع. جداول الهدف 15 جدولًا؛ ملف `supabase/verification/001_data_reconciliation.sql` للقراءة فقط. لا تلمس بيانات الإنتاج.

## Suggested first message in the new chat
"نكمل مشروع Groups Vote من ملف التسليم ده. افحص آخر حالة فعلية للمستودع والفرع والاختبارات أولًا، وبعدها كمل إصلاح صلاحيات الأدمن وعزل المجموعات والحجوزات ونقل كل بيانات Base44 إلى Supabase، ثم Cloudflare Pages. لا تفترض أن أي تعديل سابق نجح قبل التحقق، ولا تلمس main أو بيانات الإنتاج قبل اختبارات كاملة."
