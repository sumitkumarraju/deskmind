-- create teams
-- Teams, their members and the join-by-code function. Only structured outcomes sync (D-1).

create schema private;
grant usage on schema private to authenticated;

create table public.teams (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(name) between 1 and 200),
  join_code  text not null unique default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)),
  created_by text not null default auth.uid() references auth."user"(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index teams_created_by_idx on public.teams (created_by);

create table public.team_members (
  team_id      uuid not null references public.teams(id) on delete cascade,
  user_id      text not null default auth.uid() references auth."user"(id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 80),
  role         text not null default 'member' check (role in ('owner', 'member')),
  joined_at    timestamptz not null default now(),
  primary key (team_id, user_id)
);
create index team_members_user_id_idx on public.team_members (user_id);

-- The caller's team ids. Reading team_members from its own policy would recurse (42P17), so the
-- helper runs as its owner, lives in a schema the Data API does not serve, and returns only the
-- caller's own memberships (backend-auth-policies.md, "Members who see each other").
create function private.my_team_ids() returns setof uuid
  language sql stable security definer set search_path = ''
  as $$ select team_id from public.team_members where user_id = (select auth.uid()) $$;
revoke execute on function private.my_team_ids() from public;
grant execute on function private.my_team_ids() to authenticated;

-- teams
alter table public.teams enable row level security;

create policy "teams_select_member" on public.teams for select to authenticated
  using (created_by = (select auth.uid()) or id in (select private.my_team_ids()));
create policy "teams_insert_own" on public.teams for insert to authenticated
  with check (created_by = (select auth.uid()));
create policy "teams_update_member" on public.teams for update to authenticated
  using (id in (select private.my_team_ids()))
  with check (id in (select private.my_team_ids()));
create policy "teams_delete_creator" on public.teams for delete to authenticated
  using (created_by = (select auth.uid()));

-- Column grants: a client never chooses its own id, join_code or created_by.
grant select, delete on public.teams to authenticated;
grant insert (name), update (name) on public.teams to authenticated;

-- team_members
alter table public.team_members enable row level security;

create policy "team_members_select_member" on public.team_members for select to authenticated
  using (team_id in (select private.my_team_ids()));
-- Only a team's creator adds themself directly; everyone else joins through public.join_team.
create policy "team_members_insert_creator" on public.team_members for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.teams t where t.id = team_id and t.created_by = (select auth.uid()))
  );
create policy "team_members_update_self" on public.team_members for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "team_members_delete_self" on public.team_members for delete to authenticated
  using (user_id = (select auth.uid()));

grant select, delete on public.team_members to authenticated;
grant insert (team_id, display_name, role), update (display_name) on public.team_members to authenticated;

-- Join a team by its code. Runs as its owner so a non-member can find the team by code; checks
-- the caller, normalizes the code and returns only the joined team's id and name.
create function public.join_team(p_code text, p_display_name text)
  returns table (team_id uuid, team_name text)
  language plpgsql security definer set search_path = ''
  as $$
#variable_conflict use_column
declare
  v_uid  text := (select auth.uid());
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^0-9A-Za-z]', '', 'g'));
  v_team public.teams%rowtype;
begin
  if v_uid is null then
    raise exception 'sign in to join a team' using errcode = '42501';
  end if;

  select * into v_team from public.teams t where t.join_code = v_code;
  if not found then
    raise exception 'invalid join code' using errcode = 'P0002';
  end if;

  insert into public.team_members (team_id, user_id, display_name, role)
  values (v_team.id, v_uid, left(coalesce(trim(p_display_name), ''), 80), 'member')
  on conflict on constraint team_members_pkey
  do update set display_name = excluded.display_name;

  return query select v_team.id, v_team.name;
end
$$;
revoke execute on function public.join_team(text, text) from public, anon;
grant execute on function public.join_team(text, text) to authenticated;
