-- GoGoethe: tablas del progreso. Se pega entero en Supabase > SQL Editor y se pulsa Run.
-- Se puede ejecutar más de una vez sin perder datos.

create table if not exists public.profiles (
  user_id     uuid primary key default auth.uid() references auth.users on delete cascade,
  epoch       bigint not null default 0,   -- cambia al borrar todo el progreso
  goals       jsonb not null default '{}', -- meta diaria de cada cola
  settings_at bigint not null default 0
);

create table if not exists public.card_progress (
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  deck       text not null check (deck in ('vocabulary', 'verbs', 'topics')),
  card_id    text not null check (length(card_id) between 1 and 120),
  hits       int not null check (hits >= 0),        -- aciertos seguidos
  space      int not null check (space >= 1),       -- sale primero la de menor space
  seen       int not null check (seen >= 0),
  correct    int not null check (correct >= 0),
  last_at    bigint not null,                       -- último repaso, en ms
  updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, deck, card_id)
);
create index if not exists card_progress_changes on public.card_progress (user_id, updated_at);

create table if not exists public.daily_progress (
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  deck       text not null check (deck in ('vocabulary', 'verbs', 'topics')),
  day        date not null,
  device     text not null check (length(device) between 1 and 60),
  answers    int not null check (answers >= 0),
  fresh      int not null check (fresh >= 0),
  updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, deck, day, device)
);
create index if not exists daily_progress_changes on public.daily_progress (user_id, updated_at);

-- Las tablas creadas antes de Syntax y Theory solo admitían las dos primeras colas.
alter table public.card_progress drop constraint if exists card_progress_deck_check;
alter table public.card_progress add constraint card_progress_deck_check
  check (deck in ('vocabulary', 'verbs', 'topics'));
alter table public.daily_progress drop constraint if exists daily_progress_deck_check;
alter table public.daily_progress add constraint daily_progress_deck_check
  check (deck in ('vocabulary', 'verbs', 'topics'));

-- Cada usuario solo ve y cambia lo suyo; sin entrar no se ve nada.
alter table public.profiles       enable row level security;
alter table public.card_progress  enable row level security;
alter table public.daily_progress enable row level security;

drop policy if exists "solo lo suyo" on public.profiles;
drop policy if exists "solo lo suyo" on public.card_progress;
drop policy if exists "solo lo suyo" on public.daily_progress;
create policy "solo lo suyo" on public.profiles for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "solo lo suyo" on public.card_progress for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "solo lo suyo" on public.daily_progress for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.profiles, public.card_progress, public.daily_progress from anon;
grant select, insert, update, delete
  on public.profiles, public.card_progress, public.daily_progress to authenticated;

-- Sube los cambios de un aparato en una sola operación. De cada tarjeta queda el repaso más reciente.
-- Devuelve la época vigente: si es posterior a la del aparato, no se guarda nada y tiene que descargar.
-- Solo borra con p_wipe, que la app envía cuando el borrado se ha confirmado aparte. Una época mayor sin
-- p_wipe (versión anterior de la app) no cambia nada.
drop function if exists public.push_progress(bigint, jsonb, jsonb, jsonb);
create or replace function public.push_progress(
  p_epoch bigint, p_cards jsonb default '[]', p_days jsonb default '[]', p_settings jsonb default null,
  p_wipe boolean default false
) returns bigint
language plpgsql security invoker set search_path = '' as $$
declare
  uid uuid := auth.uid();
  current_epoch bigint;
begin
  if uid is null then raise exception 'not signed in' using errcode = '42501'; end if;

  insert into public.profiles (user_id, epoch) values (uid, p_epoch) on conflict (user_id) do nothing;
  select epoch into current_epoch from public.profiles where user_id = uid for update;
  if p_epoch < current_epoch then return current_epoch; end if;
  if p_epoch > current_epoch then
    if p_wipe is not true then return current_epoch; end if;
    delete from public.card_progress where user_id = uid;
    delete from public.daily_progress where user_id = uid;
    update public.profiles set epoch = p_epoch where user_id = uid;
  end if;

  insert into public.card_progress as t (user_id, deck, card_id, hits, space, seen, correct, last_at)
  select uid, c.deck, c.card_id, c.hits, c.space, c.seen, c.correct, c.last_at
  from jsonb_to_recordset(p_cards)
    as c(deck text, card_id text, hits int, space int, seen int, correct int, last_at bigint)
  on conflict (user_id, deck, card_id) do update
    set hits = excluded.hits, space = excluded.space, seen = excluded.seen, correct = excluded.correct,
        last_at = excluded.last_at, updated_at = clock_timestamp()
    where excluded.last_at > t.last_at;

  insert into public.daily_progress as t (user_id, deck, day, device, answers, fresh)
  select uid, d.deck, d.day, d.device, d.answers, d.fresh
  from jsonb_to_recordset(p_days) as d(deck text, day date, device text, answers int, fresh int)
  on conflict (user_id, deck, day, device) do update
    set answers = greatest(t.answers, excluded.answers), fresh = greatest(t.fresh, excluded.fresh),
        updated_at = clock_timestamp()
    where excluded.answers > t.answers or excluded.fresh > t.fresh;

  if p_settings is not null then
    update public.profiles
      set goals = coalesce(p_settings->'goals', '{}'), settings_at = (p_settings->>'at')::bigint
      where user_id = uid and (p_settings->>'at')::bigint > settings_at;
  end if;
  return p_epoch;
end $$;

revoke execute on function public.push_progress(bigint, jsonb, jsonb, jsonb, boolean) from public, anon;
grant execute on function public.push_progress(bigint, jsonb, jsonb, jsonb, boolean) to authenticated;
