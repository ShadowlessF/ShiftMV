# ShiftMV company workspaces

This upgrade adds a navy, purple and pink interface, owner/company admin/staff views, company settings, invitations, a weekly roster, leave applications and approvals. The original cost and roster-optimisation demo is preserved at legacy-dashboard.html. Existing browser demo data is not overwritten or automatically uploaded.

## Preview before cloud setup

Open dashboard.html?demo=admin or dashboard.html?demo=staff through a web server. Use the Demo role selector to test both sides of a leave approval. Demo records are stored only in the current browser under shiftmv-workspaces-demo-v1; no credentials are accepted in this mode. Three sample companies have independent settings.

## Connect a new Supabase project

1. Create a Supabase project in your own account at https://supabase.com/dashboard. Choose the region appropriate to your organisation. Review the provider's current plan before creating resources. Keep the database password private.
2. Open the project's SQL Editor. Run the missing core files in supabase/migrations in order (001_workspaces.sql, 002_auto_roster.sql, 003_readiness.sql, 004_attendance.sql). Only run each migration once. Migration 003 enables a public yes/no check for the six protected tables and auto-roster function. The sign-in page waits for this check to pass before accepting credentials.
3. In Authentication settings, enable email/password sign-in and require email confirmation. Add your deployed URL as the Site URL and allow the exact dashboard redirect URL, e.g. https://shadowlessf.github.io/ShiftMV/dashboard.html. Configure your email delivery provider for real staff usage.
4. Copy the project URL and public publishable key from the project API settings. Put them in config.js:
   window.SHIFTMV_CONFIG = {
     supabaseUrl: "https://YOUR_PROJECT.supabase.co",
     supabasePublishableKey: "YOUR_PUBLIC_PUBLISHABLE_KEY"
   };
   Never use a service-role key or a secret key here. The file is publicly served.
5. Deploy the static files, then open dashboard.html. Create your own account, confirm its email, sign in and create a company.
6. As owner, open Team members → Invite member. Enter the person's exact email, name, department and role. Share the dashboard link with that person yourself. No invitation email is sent by the application. They create and verify their account with that address, then sign in or choose Check invitations. Invitations expire after seven days; preparing the same invitation renews it.
7. Invite a second admin to review owner/admin leave. Nobody can approve their own requests.
8. Verify with two real test companies and separate staff accounts before entering operational data. Confirm staff cannot read another company and that suspension removes access. Test password reset and email delivery using your configured provider.

## What is enforced

- The database determines company membership and owner/admin/staff access. A UI role selection does not grant cloud access.
- Staff read only their own membership, shifts and leave requests. Admins see their company's records. Owners may create multiple companies and appoint admins.
- Direct browser writes to tables are denied. Mutations run through scoped functions with a fixed search path.
- Only verified email addresses may claim matching company invitations. Invitations cannot reactivate a suspended member or change an existing role.
- Owners/admins cannot edit their own role or an owner's role here. Company admins cannot promote staff to admin.
- Leave dates must start today or later, stay within one calendar year and not overlap pending or approved requests. Annual notice periods apply. Pending requests reserve annual/sick allowance.
- Approvals and roster edits serialize by employee. Approved leave removes overlapping shifts, including a preceding overnight shift, and prevents new conflicting assignments.
- Shift and settings versions detect stale edits. Failed saves are shown as errors. Cloud records are refreshed every 30 seconds when the workspace is visible and no form is being edited.

## Policy and scope

Leave uses calendar-year, calendar-day allowances; no automatic employment-year accrual, carried balances, half-days, attachments, statutory entitlement certification or historical data migration is included. Defaults are editable company settings, not legal advice. Record prior usage in an appropriate migration before real rollout. Approved leave cannot be withdrawn through this initial interface.

Roster hours count scheduled duration including breaks. The weekly-hours target highlights warnings and is not a statutory validation or payroll computation. Company notes are visible guidance and are not automatically enforced. Pay rates and complete payroll stay in the original separate demo; this upgrade does not claim cloud payroll support.

Company invitations are prepared in the database but are not emailed. Password recovery/confirmation email is provided by Supabase Auth and requires correct email and redirect settings. Cloud saving requires network access. Do not present demo local storage as cloud storage.

## Validation

The Workspace checks GitHub workflow runs calendar/validation unit tests, a PostgreSQL suite using a test-only auth.uid adapter, and Chromium browser tests at desktop and mobile sizes. It saves screenshots and a browser test report as an artifact.

The PostgreSQL suite checks table access, company boundaries, role escalation, invitation email matching, suspension, leave overlap and allowance, approval effects, overnight shift overlap, and stale shift writes. It does not replace a final integration check against the real Supabase project's authentication and email configuration.

Run locally with Node 22 and Python 3:

    npm install
    npm test
    npx playwright install chromium
    npm run test:ui

For database tests use a disposable PostgreSQL 16 database only. Run tests/database-bootstrap.sql, migrations 001–004, tests/database.sql and tests/attendance.sql. Then follow the subscription test steps in the workspace checks workflow. Never run the test bootstrap or test fixtures against production.

## Documentation

- https://supabase.com/docs/guides/database/postgres/row-level-security
- https://supabase.com/docs/reference/javascript/auth-signup
- https://supabase.com/docs/reference/javascript/auth-signinwithpassword

## Auto-rostering and leave coverage

Open Roster → Opening hours & staffing. Set open days, opening and closing times, minimum simultaneous staffing per day, maximum shift length, rest, weekly days and availability. The weekly hours target caps automatic assignments. Equal opening and closing times represent 24 hours. Untick a day for closures. Staff are included by default. Owners and admins opt in through the availability grid.

Choose a week, open Auto-roster, then review Fill gaps or Rebuild week. The latter lists removals and requires explicit confirmation. Past dates are protected. Opening periods belong to the date they begin. Overnight shifts count toward the week they start in, and the preview only creates shifts starting within the chosen week. The planner evenly divides uncovered periods within shift limits and favours people with fewer hours. It may leave gaps even if a different arrangement could cover them. Check gaps, actual job roles, breaks and rest requirements before applying. Automatic limits guide proposed shifts and do not prevent manual edits.

On a pending request, Check cover compares minimum staffing with the scheduled team before and after removing the applicant's conflicting shifts. It simulates eligible cover while preserving other assignments. Figures include any existing gaps in the affected opening periods. Suggestions are provisional and exclude approved absences. Manually review work outside opening hours, required qualifications and other pending leave. Approval removes conflicting shifts. Use Fill gaps to review assignments after approval.


## Shift attendance

For existing company databases through 003, run only supabase/migrations/004_attendance.sql once in the Supabase SQL Editor. Refresh the dashboard after installation. This adds two nullable timestamps to shifts using the existing read policies. No historical times are inferred.

On Overview or Roster, check in from your scheduled start until the end of your shift (Maldives time). Check out once, including after midnight or after the scheduled end. Close a previous open shift before starting another at that company. The server timestamps both actions and checks active membership, shift ownership and version. Demo mode uses browser time and local storage.

Attendance shows actual times for the selected week by shift start date. Completed hours measure elapsed time without break deductions. Staff see their own shifts and managers see their company. Recorded shifts are locked against edits, deletion and replacement. Leave approval that would remove an attended shift is blocked. There is no automatic check-out or manual correction workflow.


## Platform subscription reporting (optional)

Use dashboard.html?subscriptions=setup with the verified ShiftMV account of the platform operator. Confirm the displayed email, review the generated SQL, and run it once in the project's Supabase SQL Editor. This installs migration 005 and grants a single reader permission by verified account ID. Use Check access to reload. Running the bare migration leaves the reader unassigned. A project administrator can revoke access by removing the reader row in the Table Editor. Company membership and account metadata do not grant access.

Open Subscriptions from Overview or the first-company screen. The report lists registered companies, ID, plan, status and expiry date. It grants no membership or access to company records. The project operator can enter existing subscription records in the Supabase Table Editor under shiftmv_subscriptions. Use the company ID shown in the report, plan name, status (trial, active, past_due, cancelled or expired) and optional expires_on date. Active and trial plans expire after the stated date in Maldives time. No record means Unrecorded. This manual register does not process payments, modify company access or sync with a billing provider.


## Activity logs (optional migration 006)

Sign in to dashboard.html?activity=setup as the intended verified platform operator. Check the displayed identity, review the SQL, then run it once in the project's Supabase SQL Editor. Use Check access to reload. This setup binds one platform reader by user ID and is independent of 005. Running 006 by itself enables company reports without a platform reader. Remove the row from shiftmv_activity_reader in Supabase to revoke platform reporting. Limit dashboard access and set a retention period for visit and attempt records appropriate to the business.

On Overview choose Activity logs. Owners and administrators can view their own company. The independent platform reader can filter by company or see all. History includes attributed company actions recorded in activity, attendance times if 004 is installed, first workspace access per signed-in session, and sign-out requests when Supabase has removed the session. Team status uses visible-page updates every 30 seconds and a 90-second online window. Device and browser classes are approximate. These are workspace visits, not a record of every authentication event. Closing a tab, losing connectivity or an expired session does not generate an explicit sign-out. Online status does not mean a staff member is on shift. Only company changes and available attendance records can predate installation. Demo mode uses browser data only.

Failed logins require the optional Supabase Password Verification Attempt hook (Team or Enterprise). In Authentication → Hooks select the Postgres function public.shiftmv_password_attempt if available. Review any existing hook before enabling this one. It records incorrect passwords for known active members and returns continue to preserve Supabase's default decision. Unknown accounts are ignored and ambiguous multi-company attempts appear only at platform level. No password, email, IP address or raw user agent is copied into report tables. Without the hook consult the project's Auth logs in Supabase for authentication failures. See https://supabase.com/docs/guides/auth/auth-hooks/password-verification-hook.

Activity reports are read-only. Current roles and names come from membership records. Results are paged by time and event ID, with search applying to the loaded page. Tables holding activity reader, presence and failure records are inaccessible to ordinary API users. The optional logging code cannot grant company membership or subscription permissions.


## Staff operations (007)

Install supabase/migrations/007_staff_operations.sql once in a new SQL Editor query after 004. Migrations 005 and 006 are independent options. Existing member policies and company roles stay in place. If attendance was installed partway, resolve that before running 007. Refresh the dashboard after installation.

- In Settings → Attendance rules, a manager can enable workplace verification for that company. Enter the workplace coordinates or use the device while at work. The default radius is 150 metres. Location is requested only when setting the workplace or checking in at a location-enabled company. ShiftMV sends staff coordinates and accuracy to the server to check distance but saves only the verification result. The device must provide a fix within the radius and reported accuracy cannot exceed that radius. Device location can be inaccurate or spoofed. A failed fix does not prevent check-out.
- Staff open Shift swaps on Overview or Roster. One offers a future shift, a colleague selects a return shift and the requester confirms. A manager then reviews. A staff member sees only names for selecting peers and the times offered in their own exchanges. Approval rechecks active employees, start times, shift versions, overlapping assignments and approved leave. Managers should check qualifications, rest and weekly hours before deciding. Original shifts remain until approval. In the demo choose Staff · Aisha, Staff · Ibrahim and Owner view to exercise all three roles.
- Notifications are in-app, refreshed with the workspace. The latest 100 messages per company and user cover leave applications and decisions, roster assignments, edits, removals and swaps. Open missed check-outs remain visible to the employee and managers while unresolved. No background push, SMS or email is sent. A hidden page or an open form pauses automatic refresh.
- Live attendance combines shifts starting today, overnight carryover, unresolved check-outs and approved leave. Late includes overdue arrivals. Absent means no check-in by shift end. Actual late and early minutes are whole minutes over a five-minute grace period by default. The grace setting is captured at check-in. The default missed check-out alert delay is 15 minutes. Managers can change both thresholds. No automatic check-out or edits to time records.
- Managers can open Monthly report on Overview for any loaded month from January of the previous year through this month. The Excel workbook includes totals by employee and shift detail in Maldives time. Hours use completed check-in/out intervals before deductions. Overnight shifts use their start month. Approved leave counts days falling within the report month. This is an attendance report, not payroll.
