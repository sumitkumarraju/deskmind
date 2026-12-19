-- create team atomically
-- 04 review MD-04. A team and its owner's membership are created in one transaction by
-- public.create_team, so a team can't exist without its creator as a member. Teams are visible
-- through membership only: a creator who leaves no longer sees (or syncs with) the team. The direct
-- insert paths into teams and team_members are closed; joining stays public.join_team's job.

create function public.create_team(p_name text, p_display_name text)
  returns table (id uuid, name text, join_code text)
  language plpgsql security definer set search_path = ''
  as $$
#variable_conflict use_column
declare
  v_uid  text := (select auth.uid());
  v_team public.teams%rowtype;
begin
  if v_uid is null then
    raise exception 'sign in to create a team' using errcode = '42501';
  end if;

  insert into public.teams (name, created_by)
  values (left(coalesce(nullif(trim(p_name), ''), 'My team'), 200), v_uid)
  returning * into v_team;

  insert into public.team_members (team_id, user_id, display_name, role)
  values (v_team.id, v_uid, left(coalesce(trim(p_display_name), ''), 80), 'owner');

  return query select v_team.id, v_team.name, v_team.join_code;
end
$$;
revoke execute on function public.create_team(text, text) from public, anon;
grant execute on function public.create_team(text, text) to authenticated;

drop policy "teams_select_member" on public.teams;
create policy "teams_select_member" on public.teams for select to authenticated
  using (id in (select private.my_team_ids()));

drop policy "teams_delete_creator" on public.teams;
create policy "teams_delete_creator" on public.teams for delete to authenticated
  using (created_by = (select auth.uid()) and id in (select private.my_team_ids()));

drop policy "teams_insert_own" on public.teams;
revoke insert (name) on public.teams from authenticated;

drop policy "team_members_insert_creator" on public.team_members;
revoke insert (team_id, display_name, role) on public.team_members from authenticated;
