-- Naava Phase 6 cloud library schema for Supabase (PostgreSQL).
-- Apply this file in the Supabase SQL editor or with `supabase db reset`.
-- It is safe to re-run: tables, policies, functions, and triggers are replaced idempotently.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 80),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.likes (
  user_id uuid not null references auth.users(id) on delete cascade,
  video_id text not null check (video_id ~ '^[A-Za-z0-9_-]{11}$'),
  title text not null default '',
  channel text not null default '' check (char_length(channel) <= 200),
  channel_id text check (channel_id is null or channel_id ~ '^UC[A-Za-z0-9_-]{22}$'),
  thumbnail text not null default '' check (char_length(thumbnail) <= 1000),
  published_at timestamptz,
  duration_seconds integer check (duration_seconds is null or duration_seconds > 0),
  liked_at timestamptz not null default now(),
  deleted_at timestamptz,
  primary key (user_id, video_id),
  constraint likes_active_title check (deleted_at is not null or char_length(btrim(title)) > 0)
);

create table if not exists public.playlists (
  user_id uuid not null references auth.users(id) on delete cascade,
  id text not null check (id ~ '^[A-Za-z0-9_-]{1,80}$'),
  name text not null default '' check (char_length(name) <= 80),
  description text not null default '' check (char_length(description) <= 500),
  cover_video_id text check (cover_video_id is null or cover_video_id ~ '^[A-Za-z0-9_-]{11}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  primary key (user_id, id),
  constraint playlists_active_name check (deleted_at is not null or char_length(btrim(name)) > 0),
  constraint playlists_timestamp_order check (updated_at >= created_at)
);

create table if not exists public.playlist_songs (
  user_id uuid not null references auth.users(id) on delete cascade,
  playlist_id text not null,
  video_id text not null check (video_id ~ '^[A-Za-z0-9_-]{11}$'),
  position integer not null check (position >= 0),
  title text not null check (char_length(btrim(title)) > 0),
  channel text not null default '' check (char_length(channel) <= 200),
  channel_id text check (channel_id is null or channel_id ~ '^UC[A-Za-z0-9_-]{22}$'),
  thumbnail text not null default '' check (char_length(thumbnail) <= 1000),
  published_at timestamptz,
  duration_seconds integer check (duration_seconds is null or duration_seconds > 0),
  added_at timestamptz not null default now(),
  primary key (user_id, playlist_id, video_id),
  constraint playlist_songs_playlist_fk foreign key (user_id, playlist_id)
    references public.playlists(user_id, id) on delete cascade,
  constraint playlist_songs_position_unique unique (user_id, playlist_id, position)
);

create table if not exists public.recent_plays (
  user_id uuid not null references auth.users(id) on delete cascade,
  video_id text not null check (video_id ~ '^[A-Za-z0-9_-]{11}$'),
  title text not null check (char_length(btrim(title)) > 0),
  channel text not null default '' check (char_length(channel) <= 200),
  channel_id text check (channel_id is null or channel_id ~ '^UC[A-Za-z0-9_-]{22}$'),
  thumbnail text not null default '' check (char_length(thumbnail) <= 1000),
  published_at timestamptz,
  duration_seconds integer check (duration_seconds is null or duration_seconds > 0),
  played_at timestamptz not null default now(),
  primary key (user_id, video_id)
);

create table if not exists public.user_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  volume integer not null default 100 check (volume between 0 and 100),
  recent_cleared_at timestamptz,
  updated_at timestamptz not null default now()
);

create index if not exists likes_user_active_idx
  on public.likes (user_id) where deleted_at is null;
create index if not exists playlists_user_active_idx
  on public.playlists (user_id) where deleted_at is null;
create index if not exists playlist_songs_user_playlist_idx
  on public.playlist_songs (user_id, playlist_id, position);
create index if not exists recent_plays_user_played_idx
  on public.recent_plays (user_id, played_at desc);

-- ---------------------------------------------------------------------------
-- New-user bootstrap
-- ---------------------------------------------------------------------------

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (user_id, display_name)
  values (new.id, left(btrim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), 80))
  on conflict (user_id) do nothing;

  insert into public.user_preferences (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

revoke all on function public.handle_new_user() from public;

-- Backfill profiles and preferences for accounts that existed before this migration.
insert into public.profiles (user_id, display_name)
select id, left(btrim(coalesce(raw_user_meta_data ->> 'full_name', '')), 80)
from auth.users
on conflict (user_id) do nothing;

insert into public.user_preferences (user_id)
select id from auth.users
on conflict (user_id) do nothing;

-- ---------------------------------------------------------------------------
-- Row Level Security: every row is owned by auth.uid()
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.likes enable row level security;
alter table public.playlists enable row level security;
alter table public.playlist_songs enable row level security;
alter table public.recent_plays enable row level security;
alter table public.user_preferences enable row level security;

drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "likes_owner_all" on public.likes;
create policy "likes_owner_all" on public.likes
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "playlists_owner_all" on public.playlists;
create policy "playlists_owner_all" on public.playlists
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "playlist_songs_owner_all" on public.playlist_songs;
create policy "playlist_songs_owner_all" on public.playlist_songs
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "recent_plays_owner_all" on public.recent_plays;
create policy "recent_plays_owner_all" on public.recent_plays
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "user_preferences_owner_all" on public.user_preferences;
create policy "user_preferences_owner_all" on public.user_preferences
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

grant usage on schema public to authenticated;

grant select, insert, update, delete on table
  public.likes,
  public.playlists,
  public.playlist_songs,
  public.recent_plays,
  public.user_preferences
to authenticated;

grant select, update on table public.profiles to authenticated;

-- ---------------------------------------------------------------------------
-- Parsing helpers (defensive validation for RPC input)
-- ---------------------------------------------------------------------------

create or replace function public.naava_parse_ts(p_value jsonb)
returns timestamptz
language plpgsql
immutable
set search_path = pg_catalog
as $$
declare
  raw_text text;
begin
  if p_value is null or jsonb_typeof(p_value) <> 'string' then
    return null;
  end if;
  raw_text := left(p_value #>> '{}', 64);
  if raw_text = '' then
    return null;
  end if;
  return raw_text::timestamptz;
exception
  when others then
    return null;
end;
$$;

create or replace function public.naava_parse_positive_int(p_value jsonb)
returns integer
language plpgsql
immutable
set search_path = pg_catalog
as $$
declare
  numeric_value numeric;
begin
  if p_value is null or jsonb_typeof(p_value) <> 'number' then
    return null;
  end if;
  numeric_value := (p_value #>> '{}')::numeric;
  if numeric_value <= 0 or numeric_value > 86400 then
    return null;
  end if;
  return round(numeric_value)::integer;
exception
  when others then
    return null;
end;
$$;

create or replace function public.naava_parse_volume(p_value jsonb)
returns integer
language plpgsql
immutable
set search_path = pg_catalog
as $$
declare
  numeric_value numeric;
begin
  if p_value is null or jsonb_typeof(p_value) <> 'number' then
    return null;
  end if;
  numeric_value := (p_value #>> '{}')::numeric;
  if numeric_value < 0 or numeric_value > 100 then
    return null;
  end if;
  return round(numeric_value)::integer;
exception
  when others then
    return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- Read RPC: returns the caller's library as the same shape as local storage
-- ---------------------------------------------------------------------------

create or replace function public.get_library()
returns jsonb
language sql
stable
security invoker
set search_path = public, pg_temp
as $$
  with me as (
    select auth.uid() as uid
  ),
  liked as (
    select coalesce(
      jsonb_object_agg(
        l.video_id,
        jsonb_build_object(
          'videoId', l.video_id,
          'title', l.title,
          'channel', l.channel,
          'channelId', l.channel_id,
          'thumbnail', l.thumbnail,
          'publishedAt', l.published_at,
          'durationSeconds', l.duration_seconds,
          'likedAt', l.liked_at
        )
      ),
      '{}'::jsonb
    ) as data
    from public.likes l
    cross join me
    where l.user_id = me.uid and l.deleted_at is null
  ),
  liked_deleted as (
    select coalesce(jsonb_object_agg(l.video_id, l.deleted_at), '{}'::jsonb) as data
    from public.likes l
    cross join me
    where l.user_id = me.uid and l.deleted_at is not null
  ),
  playlists as (
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'id', p.id,
          'name', p.name,
          'description', p.description,
          'coverVideoId', p.cover_video_id,
          'songs', coalesce(
            (
              select jsonb_agg(
                jsonb_build_object(
                  'videoId', ps.video_id,
                  'title', ps.title,
                  'channel', ps.channel,
                  'channelId', ps.channel_id,
                  'thumbnail', ps.thumbnail,
                  'publishedAt', ps.published_at,
                  'durationSeconds', ps.duration_seconds
                )
                order by ps.position asc
              )
              from public.playlist_songs ps
              where ps.user_id = p.user_id and ps.playlist_id = p.id
            ),
            '[]'::jsonb
          ),
          'createdAt', p.created_at,
          'updatedAt', p.updated_at
        )
        order by p.created_at asc, p.id asc
      ),
      '[]'::jsonb
    ) as data
    from public.playlists p
    cross join me
    where p.user_id = me.uid and p.deleted_at is null
  ),
  playlists_deleted as (
    select coalesce(jsonb_object_agg(p.id, p.deleted_at), '{}'::jsonb) as data
    from public.playlists p
    cross join me
    where p.user_id = me.uid and p.deleted_at is not null
  ),
  recent as (
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'videoId', r.video_id,
          'title', r.title,
          'channel', r.channel,
          'channelId', r.channel_id,
          'thumbnail', r.thumbnail,
          'publishedAt', r.published_at,
          'durationSeconds', r.duration_seconds,
          'playedAt', r.played_at
        )
        order by r.played_at desc, r.video_id asc
      ),
      '[]'::jsonb
    ) as data
    from (
      select rp.*
      from public.recent_plays rp
      cross join me
      where rp.user_id = me.uid
      order by rp.played_at desc, rp.video_id asc
      limit 50
    ) r
  ),
  prefs as (
    select
      coalesce(
        (select up.volume from public.user_preferences up, me where up.user_id = me.uid),
        100
      ) as volume,
      (select up.recent_cleared_at from public.user_preferences up, me where up.user_id = me.uid) as recent_cleared_at
  )
  select jsonb_build_object(
    'version', 1,
    'likedSongs', (select data from liked),
    'playlists', (select data from playlists),
    'recentlyPlayed', (select data from recent),
    'preferences', jsonb_build_object('volume', (select volume from prefs)),
    'tombstones', jsonb_build_object(
      'liked', (select data from liked_deleted),
      'playlists', (select data from playlists_deleted),
      'recent', (select recent_cleared_at from prefs)
    ),
    'updatedAt', coalesce(
      nullif(
        greatest(
          coalesce(
            (
              select max(greatest(l.liked_at, coalesce(l.deleted_at, l.liked_at)))
              from public.likes l
              cross join me
              where l.user_id = me.uid
            ),
            'epoch'::timestamptz
          ),
          coalesce(
            (
              select max(greatest(p.updated_at, coalesce(p.deleted_at, p.updated_at)))
              from public.playlists p
              cross join me
              where p.user_id = me.uid
            ),
            'epoch'::timestamptz
          ),
          coalesce(
            (
              select max(r.played_at)
              from public.recent_plays r
              cross join me
              where r.user_id = me.uid
            ),
            'epoch'::timestamptz
          ),
          coalesce(
            (
              select greatest(up.updated_at, coalesce(up.recent_cleared_at, up.updated_at))
              from public.user_preferences up
              cross join me
              where up.user_id = me.uid
            ),
            'epoch'::timestamptz
          )
        ),
        'epoch'::timestamptz
      ),
      now()
    )
  );
$$;

-- ---------------------------------------------------------------------------
-- Write RPC: reconciles an incoming local library into the caller's rows
-- using the same timestamp/tombstone rules as src/lib/library.js mergeLibraries.
-- ---------------------------------------------------------------------------

create or replace function public.sync_library(p_library jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  incoming jsonb;
  liked_in jsonb;
  liked_tomb_in jsonb;
  playlist_tomb_in jsonb;
  rec record;
  song_rec record;
  v_id text;
  v_ts timestamptz;
  v_liked public.likes%rowtype;
  v_playlist public.playlists%rowtype;
  v_pref public.user_preferences%rowtype;
  v_name text;
  v_description text;
  v_updated timestamptz;
  v_created timestamptz;
  v_cover text;
  v_song_id text;
  v_song_title text;
  v_song_channel text;
  v_song_channel_id text;
  v_song_thumbnail text;
  v_song_published timestamptz;
  v_song_duration integer;
  v_songs jsonb;
  v_seen text[];
  v_position integer;
  v_volume integer;
  v_incoming_updated timestamptz;
  v_clear timestamptz;
  v_clear_in timestamptz;
begin
  if uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;

  incoming := case
    when p_library is not null and jsonb_typeof(p_library) = 'object' then p_library
    else '{}'::jsonb
  end;
  liked_in := case when jsonb_typeof(incoming -> 'likedSongs') = 'object' then incoming -> 'likedSongs' else '{}'::jsonb end;
  liked_tomb_in := case
    when jsonb_typeof(incoming -> 'tombstones' -> 'liked') = 'object' then incoming -> 'tombstones' -> 'liked'
    else '{}'::jsonb
  end;
  playlist_tomb_in := case
    when jsonb_typeof(incoming -> 'tombstones' -> 'playlists') = 'object' then incoming -> 'tombstones' -> 'playlists'
    else '{}'::jsonb
  end;

  -- Ensure the preference row exists without overwriting stored values.
  select * into v_pref from public.user_preferences where user_id = uid for update;
  if not found then
    insert into public.user_preferences (user_id, volume, updated_at)
    values (uid, 100, 'epoch'::timestamptz)
    on conflict (user_id) do nothing;
    select * into v_pref from public.user_preferences where user_id = uid for update;
  end if;

  -- -------------------------------------------------------------------------
  -- Likes: incoming active records
  -- -------------------------------------------------------------------------
  for rec in
    select key as video_id, value as payload
    from jsonb_each(case when jsonb_typeof(incoming -> 'likedSongs') = 'object' then incoming -> 'likedSongs' else '{}'::jsonb end)
  loop
    if rec.video_id is null or rec.video_id !~ '^[A-Za-z0-9_-]{11}$' then continue; end if;
    if rec.payload is null or jsonb_typeof(rec.payload) <> 'object' then continue; end if;
    v_name := left(btrim(coalesce(rec.payload ->> 'title', '')), 500);
    if v_name = '' then continue; end if;
    v_ts := coalesce(public.naava_parse_ts(rec.payload -> 'likedAt'), now());

    select * into v_liked from public.likes where user_id = uid and video_id = rec.video_id;
    if not found then
      insert into public.likes (
        user_id, video_id, title, channel, channel_id, thumbnail, published_at, duration_seconds, liked_at
      ) values (
        uid,
        rec.video_id,
        v_name,
        left(coalesce(rec.payload ->> 'channel', ''), 200),
        case when coalesce(rec.payload ->> 'channelId', '') ~ '^UC[A-Za-z0-9_-]{22}$' then rec.payload ->> 'channelId' else null end,
        case when coalesce(rec.payload ->> 'thumbnail', '') ~ '^https?://' then left(rec.payload ->> 'thumbnail', 1000) else '' end,
        public.naava_parse_ts(rec.payload -> 'publishedAt'),
        public.naava_parse_positive_int(rec.payload -> 'durationSeconds'),
        v_ts
      );
    elsif v_liked.deleted_at is null then
      if v_ts > v_liked.liked_at then
        update public.likes
        set
          title = v_name,
          channel = left(coalesce(rec.payload ->> 'channel', ''), 200),
          channel_id = case when coalesce(rec.payload ->> 'channelId', '') ~ '^UC[A-Za-z0-9_-]{22}$' then rec.payload ->> 'channelId' else null end,
          thumbnail = case when coalesce(rec.payload ->> 'thumbnail', '') ~ '^https?://' then left(rec.payload ->> 'thumbnail', 1000) else '' end,
          published_at = public.naava_parse_ts(rec.payload -> 'publishedAt'),
          duration_seconds = public.naava_parse_positive_int(rec.payload -> 'durationSeconds'),
          liked_at = v_ts
        where user_id = uid and video_id = rec.video_id;
      end if;
    elsif v_ts > v_liked.deleted_at then
      update public.likes
      set
        title = v_name,
        channel = left(coalesce(rec.payload ->> 'channel', ''), 200),
        channel_id = case when coalesce(rec.payload ->> 'channelId', '') ~ '^UC[A-Za-z0-9_-]{22}$' then rec.payload ->> 'channelId' else null end,
        thumbnail = case when coalesce(rec.payload ->> 'thumbnail', '') ~ '^https?://' then left(rec.payload ->> 'thumbnail', 1000) else '' end,
        published_at = public.naava_parse_ts(rec.payload -> 'publishedAt'),
        duration_seconds = public.naava_parse_positive_int(rec.payload -> 'durationSeconds'),
        liked_at = v_ts,
        deleted_at = null
      where user_id = uid and video_id = rec.video_id;
    end if;
  end loop;

  -- Likes: incoming tombstones (wins timestamp ties against active records)
  for rec in select key as video_id, value as payload from jsonb_each(liked_tomb_in) loop
    if rec.video_id is null or rec.video_id !~ '^[A-Za-z0-9_-]{11}$' then continue; end if;
    v_ts := public.naava_parse_ts(rec.payload);
    if v_ts is null then continue; end if;

    select * into v_liked from public.likes where user_id = uid and video_id = rec.video_id;
    if not found then
      insert into public.likes (
        user_id, video_id, title, channel, channel_id, thumbnail, liked_at, deleted_at
      ) values (uid, rec.video_id, '', '', null, '', v_ts, v_ts);
    elsif v_liked.deleted_at is null then
      if v_ts >= v_liked.liked_at then
        update public.likes set deleted_at = v_ts where user_id = uid and video_id = rec.video_id;
      end if;
    elsif v_ts > v_liked.deleted_at then
      update public.likes set deleted_at = v_ts where user_id = uid and video_id = rec.video_id;
    end if;
  end loop;

  -- -------------------------------------------------------------------------
  -- Playlists: incoming active playlists with sanitized ordered songs
  -- -------------------------------------------------------------------------
  if jsonb_typeof(incoming -> 'playlists') = 'array' then
    for rec in select value as payload from jsonb_array_elements(incoming -> 'playlists') loop
      if rec.payload is null or jsonb_typeof(rec.payload) <> 'object' then continue; end if;
      v_id := left(btrim(coalesce(rec.payload ->> 'id', '')), 80);
      if v_id !~ '^[A-Za-z0-9_-]{1,80}$' then continue; end if;
      v_name := left(btrim(coalesce(rec.payload ->> 'name', '')), 80);
      if v_name = '' then continue; end if;
      v_description := left(btrim(coalesce(rec.payload ->> 'description', '')), 500);
      v_updated := coalesce(public.naava_parse_ts(rec.payload -> 'updatedAt'), now());
      v_created := coalesce(public.naava_parse_ts(rec.payload -> 'createdAt'), v_updated);
      if v_created > v_updated then
        v_created := v_updated;
      end if;

      select * into v_playlist from public.playlists where user_id = uid and id = v_id;
      if found then
        if v_playlist.deleted_at is not null then
          if v_updated <= v_playlist.deleted_at then continue; end if;
        elsif v_updated <= v_playlist.updated_at then
          continue;
        end if;
      end if;

      v_songs := '[]'::jsonb;
      v_seen := array[]::text[];
      v_position := 0;
      if jsonb_typeof(rec.payload -> 'songs') = 'array' then
        for song_rec in select value as payload from jsonb_array_elements(rec.payload -> 'songs') loop
          if v_position >= 500 then exit; end if;
          if song_rec.payload is null or jsonb_typeof(song_rec.payload) <> 'object' then continue; end if;
          v_song_id := left(btrim(coalesce(song_rec.payload ->> 'videoId', '')), 80);
          if v_song_id !~ '^[A-Za-z0-9_-]{11}$' then continue; end if;
          if v_song_id = any(v_seen) then continue; end if;
          v_song_title := left(btrim(coalesce(song_rec.payload ->> 'title', '')), 500);
          if v_song_title = '' then continue; end if;
          v_song_channel := left(coalesce(song_rec.payload ->> 'channel', ''), 200);
          v_song_channel_id := case
            when coalesce(song_rec.payload ->> 'channelId', '') ~ '^UC[A-Za-z0-9_-]{22}$' then song_rec.payload ->> 'channelId'
            else null
          end;
          v_song_thumbnail := case
            when coalesce(song_rec.payload ->> 'thumbnail', '') ~ '^https?://' then left(song_rec.payload ->> 'thumbnail', 1000)
            else ''
          end;
          v_song_published := public.naava_parse_ts(song_rec.payload -> 'publishedAt');
          v_song_duration := public.naava_parse_positive_int(song_rec.payload -> 'durationSeconds');

          v_seen := array_append(v_seen, v_song_id);
          v_songs := v_songs || jsonb_build_array(
            jsonb_build_object(
              'videoId', v_song_id,
              'title', v_song_title,
              'channel', v_song_channel,
              'channelId', v_song_channel_id,
              'thumbnail', v_song_thumbnail,
              'publishedAt', v_song_published,
              'durationSeconds', v_song_duration
            )
          );
          v_position := v_position + 1;
        end loop;
      end if;

      v_description := left(btrim(coalesce(rec.payload ->> 'description', '')), 500);
      v_cover := coalesce(rec.payload ->> 'coverVideoId', '');
      if not (v_cover = any(v_seen)) then
        v_cover := null;
      end if;

      insert into public.playlists (
        user_id, id, name, description, cover_video_id, created_at, updated_at, deleted_at
      ) values (
        uid, v_id, v_name, v_description, v_cover, v_created, v_updated, null
      )
      on conflict (user_id, id) do update
      set
        name = excluded.name,
        description = excluded.description,
        cover_video_id = excluded.cover_video_id,
        created_at = excluded.created_at,
        updated_at = excluded.updated_at,
        deleted_at = null;

      delete from public.playlist_songs where user_id = uid and playlist_id = v_id;
      insert into public.playlist_songs (
        user_id, playlist_id, video_id, position, title, channel, channel_id, thumbnail, published_at, duration_seconds
      )
      select
        uid,
        v_id,
        song.value ->> 'videoId',
        (song.ordinality - 1)::integer,
        song.value ->> 'title',
        coalesce(song.value ->> 'channel', ''),
        nullif(song.value ->> 'channelId', ''),
        coalesce(song.value ->> 'thumbnail', ''),
        public.naava_parse_ts(song.value -> 'publishedAt'),
        public.naava_parse_positive_int(song.value -> 'durationSeconds')
      from jsonb_array_elements(v_songs) with ordinality as song(value, ordinality);
    end loop;
  end if;

  -- Playlist tombstones
  for rec in select key as playlist_id, value as payload from jsonb_each(playlist_tomb_in) loop
    v_id := rec.playlist_id;
    if v_id is null or v_id !~ '^[A-Za-z0-9_-]{1,80}$' then continue; end if;
    v_ts := public.naava_parse_ts(rec.payload);
    if v_ts is null then continue; end if;

    select * into v_playlist from public.playlists where user_id = uid and id = v_id;
    if not found then
      insert into public.playlists (
        user_id, id, name, description, created_at, updated_at, deleted_at
      ) values (uid, v_id, '', '', v_ts, v_ts, v_ts);
    elsif v_playlist.deleted_at is null then
      if v_ts >= v_playlist.updated_at then
        update public.playlists set deleted_at = v_ts where user_id = uid and id = v_id;
        delete from public.playlist_songs where user_id = uid and playlist_id = v_id;
      end if;
    elsif v_ts > v_playlist.deleted_at then
      update public.playlists set deleted_at = v_ts where user_id = uid and id = v_id;
      delete from public.playlist_songs where user_id = uid and playlist_id = v_id;
    end if;
  end loop;

  -- -------------------------------------------------------------------------
  -- Recently played: newest union, then apply the latest clear tombstone
  -- -------------------------------------------------------------------------
  v_clear := v_pref.recent_cleared_at;
  v_clear_in := public.naava_parse_ts(incoming -> 'tombstones' -> 'recent');
  if v_clear_in is not null and (v_clear is null or v_clear_in > v_clear) then
    v_clear := v_clear_in;
  end if;

  if jsonb_typeof(incoming -> 'recentlyPlayed') = 'array' then
    for rec in select value as payload from jsonb_array_elements(incoming -> 'recentlyPlayed') loop
      if rec.payload is null or jsonb_typeof(rec.payload) <> 'object' then continue; end if;
      v_id := coalesce(rec.payload ->> 'videoId', '');
      if v_id !~ '^[A-Za-z0-9_-]{11}$' then continue; end if;
      v_name := left(btrim(coalesce(rec.payload ->> 'title', '')), 500);
      if v_name = '' then continue; end if;
      v_ts := coalesce(public.naava_parse_ts(rec.payload -> 'playedAt'), now());
      if v_clear is not null and v_ts <= v_clear then continue; end if;

      insert into public.recent_plays (
        user_id, video_id, title, channel, channel_id, thumbnail, published_at, duration_seconds, played_at
      ) values (
        uid,
        v_id,
        v_name,
        left(coalesce(rec.payload ->> 'channel', ''), 200),
        case when coalesce(rec.payload ->> 'channelId', '') ~ '^UC[A-Za-z0-9_-]{22}$' then rec.payload ->> 'channelId' else null end,
        case when coalesce(rec.payload ->> 'thumbnail', '') ~ '^https?://' then left(rec.payload ->> 'thumbnail', 1000) else '' end,
        public.naava_parse_ts(rec.payload -> 'publishedAt'),
        public.naava_parse_positive_int(rec.payload -> 'durationSeconds'),
        v_ts
      )
      on conflict (user_id, video_id) do update
      set
        title = excluded.title,
        channel = excluded.channel,
        channel_id = excluded.channel_id,
        thumbnail = excluded.thumbnail,
        published_at = excluded.published_at,
        duration_seconds = excluded.duration_seconds,
        played_at = excluded.played_at
      where excluded.played_at > public.recent_plays.played_at;
    end loop;
  end if;

  if v_clear is not null then
    delete from public.recent_plays where user_id = uid and played_at <= v_clear;
  end if;

  delete from public.recent_plays
  where user_id = uid
    and video_id in (
      select ranked.video_id
      from (
        select
          rp.video_id,
          row_number() over (order by rp.played_at desc, rp.video_id asc) as rn
        from public.recent_plays rp
        where rp.user_id = uid
      ) ranked
      where ranked.rn > 50
    );

  -- -------------------------------------------------------------------------
  -- Preferences: volume is last-write-wins by top-level library updatedAt
  -- -------------------------------------------------------------------------
  v_volume := public.naava_parse_volume(incoming -> 'preferences' -> 'volume');
  v_incoming_updated := coalesce(public.naava_parse_ts(incoming -> 'updatedAt'), 'epoch'::timestamptz);
  if v_volume is not null and v_incoming_updated > v_pref.updated_at then
    update public.user_preferences
    set volume = v_volume, updated_at = v_incoming_updated
    where user_id = uid;
  end if;

  update public.user_preferences
  set recent_cleared_at = v_clear
  where user_id = uid and recent_cleared_at is distinct from v_clear;

  return public.get_library();
end;
$$;

revoke all on function public.get_library() from public;
revoke all on function public.sync_library(jsonb) from public;
grant execute on function public.get_library() to authenticated;
grant execute on function public.sync_library(jsonb) to authenticated;
