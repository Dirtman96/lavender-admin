# Lavender Admin — v1 build spec (for Claude Code)

Build a polished, mobile-first static web app in THIS folder (/workspace/lavender-app). No build step: plain
`index.html`, `styles.css`, `app.js` (ES module, vanilla JS), `config.js`, plus `manifest.webmanifest`, `icon.svg`
and a simple `sw.js` (cache app shell only, network-first; never cache Supabase API calls). Must work when
served from a sub-path (e.g. https://user.github.io/lavender-admin/) — use relative URLs everywhere.
Load supabase-js v2 from the jsDelivr ESM CDN (`https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm`).
Hash-based routing (#/approvals, #/requests, #/quotes, #/calendar, #/clients). No paid services, no analytics.

## Who / what
Catherine runs "Lavender Condo Support", admin support for Ontario condo/property managers. This app is her
daily cockpit. Home = Approvals: things done or drafted for her (later by AI agents) that she approves.
All seed data is fictional demo data (Maple Grove Condominiums, Cedar Ridge Towers, Heron Terrace).

## Backend (already created — do NOT change the schema; read supabase/001_schema.sql and 002_*.sql)
config.js exports SUPABASE_URL = 'https://yqfaxwmcmpzxqlophxoq.supabase.co' and SUPABASE_ANON_KEY =
'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlxZmF4d21jbXB6eHFsb3BoeG9xIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzMTI2MzYsImV4cCI6MjExMTg4ODYzNn0.1IzbNHrIPoByBncxoR30cJ2ZTxDAmAteQ-m5uTJMk3I'
(public anon key; RLS protects data). Tables: workspaces, workspace_members(workspace_id,user_id,display_name),
clients, requests, quotes, approvals, maintenance_tasks, activity_log. Every insert must include workspace_id
= the signed-in user's workspace (select from workspace_members where user_id = session user; take the first).
A new user automatically gets a workspace seeded with demo data by a DB trigger.

## Screens
1. **Login**: email + password (supabase.auth.signInWithPassword), "Forgot password?" (resetPasswordForEmail
   with redirectTo = current page URL; handle the PASSWORD_RECOVERY event with a "set new password" form).
   NO sign-up form. Lavender branding, soft gradient background. Session persists.
2. **Approvals (home)**: top bar "Good morning/afternoon/evening, {display_name}." + "N items to review, N urgent".
   Pending approvals; urgent first, styled red (red left border, red "Urgent" pill); then grouped by client
   (client colour dot + name headers). Each card: kind icon/label, title, client, "What was done", "Why",
   the draft in a readable box (preserve newlines), source badge ("Manual"/"Demo"/agent names), age ("2h ago").
   Buttons: Approve (primary), Edit (opens draft inline textarea, Save keeps it pending), Reject (asks
   optional reason → decision_note). Approve/Reject set status, decided_at, decided_by, write an activity_log
   row (action 'approved'/'rejected', summary = title), animate the card out, toast with Undo (revert to
   pending). Empty state: "You're all caught up ✨" + "Done for today" recap = today's activity_log items
   (approved/rejected/created counts + list). A "+ New approval" button opens a form (client, linked request
   optional, kind, title, what was done, why, draft, urgent) — source 'manual'. Filter chips: All / Urgent / per client.
3. **Requests board**: kanban columns New / In progress / Waiting / Done (horizontal scroll-snap on phone).
   Cards show title, client, category chip, urgency (urgent = red), due date (overdue red), quote count.
   Create/edit request in a modal/bottom sheet (client, title, description, category, urgency, status, unit,
   due date). Move cards by drag-and-drop on desktop AND a "Move to…" control that works on touch. Filter by
   client and category. Categories: maintenance, quotes, records, filings, notices, owner_comms, insurance,
   general (show friendly labels).
4. **Quotes**: pick a request (list of requests, those in 'quotes' category first). Add/edit/delete up to 3
   quotes per request (contractor, contact, amount, includes HST, timeline, warranty, scope, notes); block a
   4th with a friendly message. Side-by-side compare table/cards (stack on phone) highlighting lowest price
   and allowing "Recommend" (one per request). "Send for approval" creates an approvals row (kind 'quote',
   urgent false unless request urgent, title "Approve {contractor} for {request}", what_done = "Collected N
   quotes", why = short auto summary, draft = board-ready email listing all quotes with HST note, recommended
   first) and navigates to Approvals.
5. **Maintenance calendar**: per client (client selector + "All clients"), a 12-month grid (Jan–Dec) with task
   chips coloured by status (scheduled/booked/done/skipped); current month highlighted; tap a task to edit
   status/vendor/notes; add task (client, title, category, month, vendor). Phone: months stack vertically.
6. **Clients**: list of client cards (name, units, address, contact, counts of open requests / pending
   approvals); add/edit client (name, corp number, address, units, contact name/email/phone, colour, notes).
   Tapping a client shows its details with its open requests and pending approvals.
7. **Settings** (small, in menu): edit display name (workspace_members.display_name), sign out.

## Layout & design
- Side menu on desktop (Approvals with pending-count badge, Requests, Quotes, Calendar, Clients, Settings);
  on phone a bottom tab bar (or hamburger drawer) — thumb-friendly, 44px+ tap targets, safe-area insets.
- Palette: lavender/purple (#7c3aed, #8b5cf6, #a78bfa, #ede9fe, ink #1e1b4b), white cards, soft shadows,
  rounded 14–18px, Inter/system font. Urgent red #dc2626. Subtle animations (card enter, hover lift,
  approve swipe-out, skeleton loaders), respect prefers-reduced-motion. Looks great at 390px and 1440px.
- Toasts for success/errors; every Supabase error surfaces as a readable toast (never fail silently).
- Escape all user text (no innerHTML with raw data). Keep code tidy and commented by section.
- Phase-2 ready: keep a small data layer (functions like listApprovals, createApproval, decideApproval…) in
  app.js so agents later just insert approvals rows with source 'quote_agent' etc. Show those sources nicely.

## Done when
- `python3 -m http.server` in this folder serves a working app; no console errors.
- Also add README.md: what it is, how to run locally, how to deploy to GitHub Pages (static, no build),
  how to add a user in Supabase (Dashboard → Authentication → Users → Add user, auto-confirm), and that the
  repo must never contain personal/financial data.
- Do NOT create users, do NOT modify the database, do NOT read .test-login, do not git push anything.
