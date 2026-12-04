# Lavender Admin

A mobile-first static web app — the daily cockpit for Lavender Condo Support. Home is **Approvals**: items done or
drafted for Catherine (later by AI agents) that she approves, edits or rejects. Also: Requests kanban, Quotes
comparison, Maintenance calendar, Clients and Settings. Plain HTML/CSS/JS, no build step, backed by Supabase
(auth + Postgres with row-level security).

## Run locally

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

The Supabase URL and public anon key live in `config.js` (the anon key is public by design; RLS protects the data).
The database schema is in `supabase/` and has already been applied.

## Deploy to GitHub Pages

1. Push this folder to a GitHub repo (e.g. `lavender-admin`).
2. Repo → **Settings → Pages** → Source: *Deploy from a branch*, branch `main`, folder `/ (root)`.
3. Visit `https://<user>.github.io/lavender-admin/`. All URLs are relative, so sub-path hosting works.
4. In Supabase → **Authentication → URL Configuration**, add the Pages URL to *Redirect URLs* so password-reset emails return to the app.

## Add a user

Supabase Dashboard → **Authentication → Users → Add user**, enter email + password and tick *Auto Confirm User*.
A database trigger creates a workspace seeded with fictional demo data for each new user. There is no sign-up form.

## Phase 2 (agents)

Agents only need to insert rows into `approvals` with `workspace_id` and a `source` of `quote_agent`, `inbox_agent`
or `maintenance_agent` (optionally `agent_run_id` / `agent_payload`); they appear in the Approvals screen with a
source badge. See the data layer section of `app.js`.

## Important

**This repository must never contain personal or financial data.** Seed data is fictional demo data only. Keep real
client information in Supabase, never in the repo.
