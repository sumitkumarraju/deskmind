-- stamp rows at write time
-- 04 review LO-03. updated_at is the sync cursor. now() is the transaction's start time, so a write
-- whose transaction commits later than the 5 s cursor overlap could be missed by clients that already
-- read past it. clock_timestamp() is the time of the write itself. Otherwise the same function as
-- enforce_row_authors (search_path = '', created_by rules).
create or replace function private.touch_row() returns trigger
  language plpgsql set search_path = ''
  as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce((select auth.uid()), new.created_by);
  else
    new.created_by := old.created_by;
  end if;
  new.updated_at := clock_timestamp();
  new.updated_by := coalesce((select auth.uid()), new.updated_by);
  return new;
end
$$;
