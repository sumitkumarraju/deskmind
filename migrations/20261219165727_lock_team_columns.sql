-- lock team columns
-- 04 review MD-02. Checked on the local stack (information_schema.role_table_grants, pg_default_acl):
-- the platform gives anon/authenticated no default privileges, so the column grants in
-- create_teams already limit writes to teams.name and team_members.display_name. This migration
-- states that explicitly (revoke everything, then grant only what the policies cover), so a
-- platform default can never widen it, and adds triggers that refuse a change to the columns that
-- carry ownership even if a grant is widened later.

revoke all on public.teams, public.team_members from anon, authenticated;

grant select, delete on public.teams to authenticated;
grant insert (name), update (name) on public.teams to authenticated;

grant select, delete on public.team_members to authenticated;
grant insert (team_id, display_name, role), update (display_name) on public.team_members to authenticated;

-- A team's id, creator and join code never change through an update. Runs as the caller.
create function private.teams_guard() returns trigger
  language plpgsql set search_path = ''
  as $$
begin
  if new.id is distinct from old.id
     or new.created_by is distinct from old.created_by
     or new.join_code is distinct from old.join_code
     or new.created_at is distinct from old.created_at then
    raise exception 'team id, creator and join code cannot be changed' using errcode = '42501';
  end if;
  return new;
end
$$;

create trigger teams_guard before update on public.teams
  for each row execute function private.teams_guard();

-- A membership's team, user and role never change through an update (joining is join_team's job).
create function private.team_members_guard() returns trigger
  language plpgsql set search_path = ''
  as $$
begin
  if new.team_id is distinct from old.team_id
     or new.user_id is distinct from old.user_id
     or new.role is distinct from old.role
     or new.joined_at is distinct from old.joined_at then
    raise exception 'only the display name of a membership can be changed' using errcode = '42501';
  end if;
  return new;
end
$$;

create trigger team_members_guard before update on public.team_members
  for each row execute function private.team_members_guard();
