-- create tasks
-- Shared team tasks: structured fields only, no free-text task notes (D-1).

-- Stamps updated_at and updated_by on every write. Runs as the caller.
create function private.touch_row() returns trigger
  language plpgsql set search_path = ''
  as $$
begin
  new.updated_at := now();
  new.updated_by := coalesce((select auth.uid()), new.updated_by);
  return new;
end
$$;

create table public.tasks (
  team_id           uuid not null references public.teams(id) on delete cascade,
  id                text not null check (char_length(id) between 1 and 100),
  title             text not null check (char_length(title) between 1 and 200),
  status            text not null default 'todo' check (status in ('todo', 'doing', 'done')),
  assignee          text check (assignee is null or char_length(assignee) <= 40),
  due               date,
  priority          text not null default 'medium' check (priority in ('low', 'medium', 'high')),
  position          double precision not null default 0,
  blocked_by        text[] not null default '{}' check (cardinality(blocked_by) <= 20),
  source_note_title text check (source_note_title is null or char_length(source_note_title) <= 200),
  created_by        text not null default auth.uid(),
  updated_by        text default auth.uid(),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  -- team in the key: a write can't probe another team's task ids
  primary key (team_id, id)
);
create index tasks_team_updated_idx on public.tasks (team_id, updated_at);

create trigger tasks_touch before insert or update on public.tasks
  for each row execute function private.touch_row();

alter table public.tasks enable row level security;

create policy "tasks_select_member" on public.tasks for select to authenticated
  using (team_id in (select private.my_team_ids()));
create policy "tasks_insert_member" on public.tasks for insert to authenticated
  with check (team_id in (select private.my_team_ids()));
create policy "tasks_update_member" on public.tasks for update to authenticated
  using (team_id in (select private.my_team_ids()))
  with check (team_id in (select private.my_team_ids()));
-- No delete policy or grant: a delete is a tombstone (deleted_at).

grant select, insert, update on public.tasks to authenticated;
