-- create decisions
-- Decisions on record: text, date and the title of the note they came from (D-1).

create table public.decisions (
  id         uuid primary key default gen_random_uuid(),
  team_id    uuid not null references public.teams(id) on delete cascade,
  local_key  text not null check (char_length(local_key) between 1 and 200),
  text       text not null check (char_length(text) between 1 and 2000),
  decided_on date,
  note_title text check (note_title is null or char_length(note_title) <= 200),
  created_by text not null default auth.uid(),
  updated_by text default auth.uid(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (team_id, local_key)
);
create index decisions_team_updated_idx on public.decisions (team_id, updated_at);

create trigger decisions_touch before insert or update on public.decisions
  for each row execute function private.touch_row();

alter table public.decisions enable row level security;

create policy "decisions_select_member" on public.decisions for select to authenticated
  using (team_id in (select private.my_team_ids()));
create policy "decisions_insert_member" on public.decisions for insert to authenticated
  with check (team_id in (select private.my_team_ids()));
create policy "decisions_update_member" on public.decisions for update to authenticated
  using (team_id in (select private.my_team_ids()))
  with check (team_id in (select private.my_team_ids()));
-- No delete policy or grant: a delete is a tombstone (deleted_at).

grant select, insert, update on public.decisions to authenticated;
