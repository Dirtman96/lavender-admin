-- Lavender Admin v1 schema. Every table is scoped to a workspace; RLS = members only.
create extension if not exists pgcrypto;

create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'Lavender',
  created_at timestamptz not null default now()
);
create table public.workspace_members (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'owner',
  display_name text,
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
create table public.clients (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null,
  corp_number text,
  address text,
  units int,
  contact_name text,
  contact_email text,
  contact_phone text,
  color text default '#8b5cf6',
  notes text,
  created_at timestamptz not null default now()
);
create table public.requests (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  client_id uuid references public.clients(id) on delete set null,
  title text not null,
  description text,
  category text not null default 'general'
    check (category in ('maintenance','quotes','records','filings','notices','owner_comms','insurance','general')),
  urgency text not null default 'normal' check (urgency in ('low','normal','high','urgent')),
  status text not null default 'new' check (status in ('new','in_progress','waiting','done')),
  unit text,
  due_date date,
  position double precision not null default 0,
  source text not null default 'manual',
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.quotes (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  request_id uuid not null references public.requests(id) on delete cascade,
  contractor text not null,
  contact text,
  amount numeric(12,2),
  includes_hst boolean not null default false,
  timeline text,
  warranty text,
  scope text,
  notes text,
  recommended boolean not null default false,
  source text not null default 'manual',
  created_at timestamptz not null default now()
);
create table public.approvals (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  client_id uuid references public.clients(id) on delete set null,
  request_id uuid references public.requests(id) on delete set null,
  kind text not null default 'other'
    check (kind in ('quote','notice','email','maintenance','filing','records','other')),
  title text not null,
  what_done text,
  why text,
  draft text,
  urgent boolean not null default false,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  decision_note text,
  decided_at timestamptz,
  decided_by uuid,
  -- Phase 2 hooks: which agent produced this item and its structured output.
  source text not null default 'manual'
    check (source in ('manual','quote_agent','inbox_agent','maintenance_agent','demo')),
  agent_run_id text,
  agent_payload jsonb not null default '{}'::jsonb,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create table public.maintenance_tasks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  client_id uuid not null references public.clients(id) on delete cascade,
  title text not null,
  category text default 'maintenance',
  month int not null check (month between 1 and 12),
  due_date date,
  recurrence text not null default 'annual' check (recurrence in ('annual','one_time')),
  status text not null default 'scheduled' check (status in ('scheduled','booked','done','skipped')),
  vendor text,
  notes text,
  source text not null default 'manual',
  created_at timestamptz not null default now()
);
create table public.activity_log (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  actor uuid default auth.uid(),
  action text not null,
  entity text,
  entity_id uuid,
  summary text,
  created_at timestamptz not null default now()
);

create index on public.clients(workspace_id);
create index on public.requests(workspace_id, status);
create index on public.quotes(request_id);
create index on public.approvals(workspace_id, status);
create index on public.maintenance_tasks(workspace_id, month);
create index on public.activity_log(workspace_id, created_at desc);

-- membership helper (security definer avoids RLS recursion)
create or replace function public.is_member(ws uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.workspace_members m where m.workspace_id = ws and m.user_id = auth.uid());
$$;
revoke all on function public.is_member(uuid) from public, anon;
grant execute on function public.is_member(uuid) to authenticated;

alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
create policy ws_select on public.workspaces for select to authenticated using (public.is_member(id));
create policy ws_update on public.workspaces for update to authenticated using (public.is_member(id));
create policy wm_select on public.workspace_members for select to authenticated using (public.is_member(workspace_id));
create policy wm_update_self on public.workspace_members for update to authenticated using (user_id = auth.uid());

do $$
declare t text;
begin
  foreach t in array array['clients','requests','quotes','approvals','maintenance_tasks','activity_log'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.is_member(workspace_id))', t||'_sel', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (public.is_member(workspace_id))', t||'_ins', t);
    execute format('create policy %I on public.%I for update to authenticated using (public.is_member(workspace_id)) with check (public.is_member(workspace_id))', t||'_upd', t);
    execute format('create policy %I on public.%I for delete to authenticated using (public.is_member(workspace_id))', t||'_del', t);
  end loop;
end $$;

create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
create trigger requests_touch before update on public.requests for each row execute function public.touch_updated_at();
