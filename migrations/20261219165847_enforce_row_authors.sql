-- enforce row authors
-- 04 review MD-03. created_by on tasks and decisions is set by the server from the caller and never
-- changes afterwards, so "decided by" can't be forged. Clients write only the synced columns
-- (D-1 whitelist); created_by, updated_by, created_at and updated_at are the server's. A decision
-- can be changed only by the member who recorded it (it comes from their own note).

-- Same settings as before (search_path = ''), plus the author rule. Runs as the caller.
create or replace function private.touch_row() returns trigger
  language plpgsql set search_path = ''
  as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce((select auth.uid()), new.created_by);
  else
    new.created_by := old.created_by;
  end if;
  new.updated_at := now();
  new.updated_by := coalesce((select auth.uid()), new.updated_by);
  return new;
end
$$;

-- Column grants replace the table-level insert/update. team_id and the key column are in the update
-- grant only because an upsert's ON CONFLICT DO UPDATE sets every column it sends; RLS still pins
-- both the old and the new row to the caller's teams.
revoke all on public.tasks, public.decisions from anon, authenticated;

grant select on public.tasks to authenticated;
grant insert (team_id, id, title, status, assignee, due, priority, position, blocked_by, source_note_title, deleted_at),
      update (team_id, id, title, status, assignee, due, priority, position, blocked_by, source_note_title, deleted_at)
  on public.tasks to authenticated;

grant select on public.decisions to authenticated;
grant insert (team_id, local_key, text, decided_on, note_title, deleted_at),
      update (team_id, local_key, text, decided_on, note_title, deleted_at)
  on public.decisions to authenticated;

drop policy "decisions_update_member" on public.decisions;
create policy "decisions_update_author" on public.decisions for update to authenticated
  using (team_id in (select private.my_team_ids()) and created_by = (select auth.uid()))
  with check (team_id in (select private.my_team_ids()) and created_by = (select auth.uid()));
