begin;

create table if not exists public.information_board_memos (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  revision integer not null default 1 check (revision > 0),
  notes jsonb not null default '[]'::jsonb check (jsonb_typeof(notes) = 'array')
);

alter table public.information_board_memos enable row level security;
revoke all on table public.information_board_memos from public, anon, authenticated;
grant select, insert, update on table public.information_board_memos to authenticated;

drop policy if exists "Owners access their own memos" on public.information_board_memos;
create policy "Owners access their own memos"
  on public.information_board_memos
  for all to authenticated
  using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);

-- Each account has one row. Deleting a memo updates that row.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'information_board_memos'
  ) then
    alter publication supabase_realtime add table public.information_board_memos;
  end if;
end
$$;

commit;
