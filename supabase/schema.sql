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
  deck       text not null check (deck in ('vocabulary', 'verbs', 'topics', 'speaking')),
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
  deck       text not null check (deck in ('vocabulary', 'verbs', 'topics', 'speaking')),
  day        date not null,
  device     text not null check (length(device) between 1 and 60),
  answers    int not null check (answers >= 0),
  fresh      int not null check (fresh >= 0),
  updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, deck, day, device)
);
create index if not exists daily_progress_changes on public.daily_progress (user_id, updated_at);

-- Artículos de Articles: su texto, las preguntas y las respuestas.
create table if not exists public.articles (
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  id         text not null check (length(id) between 8 and 60),
  title      text not null check (length(title) <= 500),
  source     text not null check (length(source) <= 200),
  url        text not null check (length(url) <= 2000),
  body       text not null check (length(body) <= 200000),
  rounds     jsonb not null default '[]',   -- preguntas, soluciones y respuestas
  created_at bigint not null,               -- en ms
  changed_at bigint not null,               -- último cambio, en ms
  deleted    boolean not null default false,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);
create index if not exists articles_changes on public.articles (user_id, updated_at);

-- Banco común de Articles: artículos y tests que ven todos los usuarios del proyecto, sin las respuestas de nadie.
-- El id sale del contenido, así que lo mismo compartido dos veces es una sola fila.
create table if not exists public.bank_articles (
  id         text primary key check (length(id) = 32),
  title      text not null check (length(title) <= 500),
  source     text not null check (length(source) <= 200),
  url        text not null check (length(url) <= 2000),
  body       text not null check (length(body) <= 200000),
  shared_by  uuid default auth.uid() references auth.users on delete set null,
  created_at timestamptz not null default clock_timestamp()
);
create table if not exists public.bank_tests (
  id         text primary key check (length(id) = 32),
  article_id text not null references public.bank_articles on delete restrict,
  level      text not null check (level in ('A2', 'B1', 'B2', 'C1')),
  questions  jsonb not null check (length(questions::text) <= 200000),
  shared_by  uuid default auth.uid() references auth.users on delete set null,
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists bank_tests_article on public.bank_tests (article_id);

-- Vídeos de TV: sus tests, dictados y respuestas. El vídeo y el subtítulo no se suben.
create table if not exists public.videos (
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  id         text not null check (length(id) between 8 and 60),
  title      text not null check (length(title) <= 500),
  subs       text not null check (length(subs) <= 32),  -- huella del subtítulo
  data       jsonb not null check (length(data::text) <= 1000000),
  created_at bigint not null,               -- en ms
  changed_at bigint not null,               -- último cambio, en ms
  deleted    boolean not null default false,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);
create index if not exists videos_changes on public.videos (user_id, updated_at);

-- Tests de TV que ven todos los usuarios del proyecto, sin las respuestas de nadie. Los usa quien tenga el mismo subtítulo.
create table if not exists public.bank_video_tests (
  id         text primary key check (length(id) = 32),
  subs       text not null check (length(subs) = 32),
  part       int not null check (part between 0 and 100),
  level      text not null check (level in ('A2', 'B1', 'B2', 'C1')),
  tests      jsonb not null check (length(tests::text) <= 200000),
  shared_by  uuid default auth.uid() references auth.users on delete set null,
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists bank_video_tests_subs on public.bank_video_tests (subs);

-- Las tablas creadas antes de Syntax y Theory o de Speaking no admitían sus colas.
alter table public.card_progress drop constraint if exists card_progress_deck_check;
alter table public.card_progress add constraint card_progress_deck_check
  check (deck in ('vocabulary', 'verbs', 'topics', 'speaking'));
alter table public.daily_progress drop constraint if exists daily_progress_deck_check;
alter table public.daily_progress add constraint daily_progress_deck_check
  check (deck in ('vocabulary', 'verbs', 'topics', 'speaking'));

-- Cada usuario solo ve y cambia lo suyo; sin entrar no se ve nada.
alter table public.profiles       enable row level security;
alter table public.card_progress  enable row level security;
alter table public.daily_progress enable row level security;
alter table public.articles       enable row level security;
alter table public.bank_articles  enable row level security;
alter table public.bank_tests     enable row level security;
alter table public.videos         enable row level security;
alter table public.bank_video_tests enable row level security;

drop policy if exists "solo lo suyo" on public.profiles;
drop policy if exists "solo lo suyo" on public.card_progress;
drop policy if exists "solo lo suyo" on public.daily_progress;
drop policy if exists "solo lo suyo" on public.articles;
drop policy if exists "solo lo suyo" on public.videos;
create policy "solo lo suyo" on public.profiles for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "solo lo suyo" on public.card_progress for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "solo lo suyo" on public.daily_progress for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "solo lo suyo" on public.articles for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "solo lo suyo" on public.videos for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- El banco lo leen todos los usuarios; cada uno solo añade y retira lo suyo, y nadie cambia lo compartido.
do $$ declare t text; begin
  foreach t in array array['bank_articles', 'bank_tests', 'bank_video_tests'] loop
    execute format('drop policy if exists "leer el banco" on public.%I', t);
    execute format('drop policy if exists "compartir" on public.%I', t);
    execute format('drop policy if exists "retirar lo suyo" on public.%I', t);
    execute format('create policy "leer el banco" on public.%I for select to authenticated using (true)', t);
    execute format('create policy "compartir" on public.%I for insert to authenticated with check (shared_by = (select auth.uid()))', t);
    execute format('create policy "retirar lo suyo" on public.%I for delete to authenticated using (shared_by = (select auth.uid()))', t);
  end loop;
end $$;
revoke all on public.bank_articles, public.bank_tests, public.bank_video_tests from anon, authenticated;
grant select, insert, delete on public.bank_articles, public.bank_tests, public.bank_video_tests to authenticated;

revoke all on public.profiles, public.card_progress, public.daily_progress, public.articles, public.videos from anon;
grant select, insert, update, delete
  on public.profiles, public.card_progress, public.daily_progress, public.articles, public.videos to authenticated;

-- Sube los cambios de un aparato en una sola operación. De cada tarjeta queda el repaso más reciente.
-- Devuelve la época vigente: si es posterior a la del aparato, no se guarda nada y tiene que descargar.
create or replace function public.push_progress(
  p_epoch bigint, p_cards jsonb default '[]', p_days jsonb default '[]', p_settings jsonb default null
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
    delete from public.card_progress where user_id = uid;
    delete from public.daily_progress where user_id = uid;
    delete from public.articles where user_id = uid;
    delete from public.videos where user_id = uid;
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

revoke execute on function public.push_progress(bigint, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.push_progress(bigint, jsonb, jsonb, jsonb) to authenticated;

-- Lo mismo para los artículos: de cada uno queda el cambio más reciente. No guarda nada si la época no es la vigente.
create or replace function public.push_articles(p_epoch bigint, p_rows jsonb) returns bigint
language plpgsql security invoker set search_path = '' as $$
declare
  uid uuid := auth.uid();
  current_epoch bigint;
begin
  if uid is null then raise exception 'not signed in' using errcode = '42501'; end if;
  insert into public.profiles (user_id, epoch) values (uid, p_epoch) on conflict (user_id) do nothing;
  select epoch into current_epoch from public.profiles where user_id = uid for update;
  if current_epoch <> p_epoch then return current_epoch; end if;

  insert into public.articles as t (user_id, id, title, source, url, body, rounds, created_at, changed_at, deleted)
  select uid, a.id, a.title, a.source, a.url, a.body, a.rounds, a.created_at, a.changed_at, a.deleted
  from jsonb_to_recordset(p_rows)
    as a(id text, title text, source text, url text, body text, rounds jsonb, created_at bigint, changed_at bigint, deleted boolean)
  on conflict (user_id, id) do update
    set title = excluded.title, source = excluded.source, url = excluded.url, body = excluded.body, rounds = excluded.rounds,
        changed_at = excluded.changed_at, deleted = excluded.deleted, updated_at = clock_timestamp()
    where excluded.changed_at > t.changed_at;
  return p_epoch;
end $$;

revoke execute on function public.push_articles(bigint, jsonb) from public, anon;
grant execute on function public.push_articles(bigint, jsonb) to authenticated;

-- Lo mismo para los vídeos de TV.
create or replace function public.push_videos(p_epoch bigint, p_rows jsonb) returns bigint
language plpgsql security invoker set search_path = '' as $$
declare
  uid uuid := auth.uid();
  current_epoch bigint;
begin
  if uid is null then raise exception 'not signed in' using errcode = '42501'; end if;
  insert into public.profiles (user_id, epoch) values (uid, p_epoch) on conflict (user_id) do nothing;
  select epoch into current_epoch from public.profiles where user_id = uid for update;
  if current_epoch <> p_epoch then return current_epoch; end if;

  insert into public.videos as t (user_id, id, title, subs, data, created_at, changed_at, deleted)
  select uid, v.id, v.title, v.subs, v.data, v.created_at, v.changed_at, v.deleted
  from jsonb_to_recordset(p_rows)
    as v(id text, title text, subs text, data jsonb, created_at bigint, changed_at bigint, deleted boolean)
  on conflict (user_id, id) do update
    set title = excluded.title, subs = excluded.subs, data = excluded.data,
        changed_at = excluded.changed_at, deleted = excluded.deleted, updated_at = clock_timestamp()
    where excluded.changed_at > t.changed_at;
  return p_epoch;
end $$;

revoke execute on function public.push_videos(bigint, jsonb) from public, anon;
grant execute on function public.push_videos(bigint, jsonb) to authenticated;
