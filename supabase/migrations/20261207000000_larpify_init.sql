-- ════════════════════════════════════════════════════════════════════════
-- Larpify — initial schema
-- Stores ONLY user data + track identifiers and minimal display metadata.
-- No audio files are stored. Every table is protected by Row Level Security.
-- ════════════════════════════════════════════════════════════════════════

create extension if not exists "pgcrypto";

-- ── Profiles ────────────────────────────────────────────────────────────
create table public.profiles (
  id           uuid primary key references auth.users(id) on delete cascade,
  display_name text check (char_length(display_name) <= 80),
  avatar_url   text check (char_length(avatar_url) <= 1000),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- Auto-create a profile + settings row for every new auth user.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, split_part(new.email, '@', 1))
  on conflict (id) do nothing;
  insert into public.user_settings (user_id) values (new.id) on conflict (user_id) do nothing;
  return new;
end $$;

-- ── Settings & musical preferences ─────────────────────────────────────
create table public.user_settings (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  theme       text not null default 'dark'   check (theme in ('dark','light','system')),
  language    text not null default 'pl'     check (language in ('pl','en')),
  provider    text not null default 'ytmusic' check (provider in ('ytmusic','youtube-data')),
  region      text not null default 'PL'     check (char_length(region) = 2),
  autoplay    boolean not null default true,
  visualizer  boolean not null default true,
  updated_at  timestamptz not null default now()
);

create table public.music_preferences (
  user_id          uuid primary key references auth.users(id) on delete cascade,
  favorite_genres  text[] not null default '{}',
  blocked_artists  text[] not null default '{}',
  explicit_allowed boolean not null default true,
  updated_at       timestamptz not null default now()
);

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ── Track identifiers + allowed metadata (shared catalogue cache) ──────
-- id = '<provider>:<external id>', e.g. 'ytmusic:4D7u5KF7SP8'
create table public.tracks (
  id           text primary key check (char_length(id) <= 120),
  provider     text not null check (provider in ('ytmusic','youtube-data')),
  external_id  text not null check (char_length(external_id) <= 64),
  title        text not null check (char_length(title) <= 500),
  artists      jsonb not null default '[]'::jsonb check (jsonb_typeof(artists) = 'array'),
  album        jsonb,
  duration_sec integer check (duration_sec between 0 and 86400),
  artwork_url  text check (char_length(artwork_url) <= 1000),
  updated_at   timestamptz not null default now()
);

-- ── Playlists ───────────────────────────────────────────────────────────
create table public.playlists (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  name          text not null check (char_length(name) between 1 and 200),
  description   text check (char_length(description) <= 2000),
  cover_url     text check (char_length(cover_url) <= 1000),
  imported_from text check (imported_from in ('spotify','csv','text')),
  is_public     boolean not null default false,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz            -- tombstone for cross-device sync
);
create index playlists_user_idx on public.playlists (user_id, updated_at desc);

create table public.playlist_tracks (
  id          bigint generated always as identity primary key,
  playlist_id uuid not null references public.playlists(id) on delete cascade,
  track_id    text not null references public.tracks(id),
  position    integer not null check (position >= 0),
  added_at    timestamptz not null default now()
);
create index playlist_tracks_playlist_idx on public.playlist_tracks (playlist_id, position);

-- ── Favourites ─────────────────────────────────────────────────────────
create table public.liked_tracks (
  user_id  uuid not null references auth.users(id) on delete cascade,
  track_id text not null references public.tracks(id),
  liked_at timestamptz not null default now(),
  primary key (user_id, track_id)
);

create table public.saved_albums (
  user_id     uuid not null references auth.users(id) on delete cascade,
  album_id    text not null check (char_length(album_id) <= 120),
  provider    text not null,
  title       text not null check (char_length(title) <= 500),
  artists     jsonb not null default '[]'::jsonb,
  artwork_url text check (char_length(artwork_url) <= 1000),
  year        text check (char_length(year) <= 8),
  saved_at    timestamptz not null default now(),
  primary key (user_id, album_id)
);

create table public.followed_artists (
  user_id     uuid not null references auth.users(id) on delete cascade,
  artist_id   text not null check (char_length(artist_id) <= 120),
  provider    text not null,
  name        text not null check (char_length(name) <= 300),
  artwork_url text check (char_length(artwork_url) <= 1000),
  followed_at timestamptz not null default now(),
  primary key (user_id, artist_id)
);

-- ── Listening history ──────────────────────────────────────────────────
create table public.play_history (
  id         uuid primary key,
  user_id    uuid not null references auth.users(id) on delete cascade,
  track_id   text not null references public.tracks(id),
  played_at  timestamptz not null default now(),
  ms_played  integer not null check (ms_played between 0 and 86400000)
);
create index play_history_user_idx on public.play_history (user_id, played_at desc);

-- ── Statistics (computed, RLS applies through security_invoker) ────────
create view public.listening_stats with (security_invoker = true) as
select
  h.user_id,
  count(*)                              as plays,
  count(distinct h.track_id)            as unique_tracks,
  round(sum(h.ms_played) / 60000.0)     as minutes,
  min(h.played_at)                      as first_play,
  max(h.played_at)                      as last_play
from public.play_history h
group by h.user_id;

create view public.top_tracks with (security_invoker = true) as
select h.user_id, h.track_id, t.title, t.artists, t.artwork_url,
       count(*) as plays, round(sum(h.ms_played) / 60000.0) as minutes
from public.play_history h
join public.tracks t on t.id = h.track_id
group by h.user_id, h.track_id, t.title, t.artists, t.artwork_url;

-- ── updated_at maintenance ─────────────────────────────────────────────
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  if new.updated_at is null or new.updated_at = old.updated_at then
    new.updated_at = now();
  end if;
  return new;
end $$;

create trigger profiles_touch before update on public.profiles for each row execute function public.touch_updated_at();
create trigger music_prefs_touch before update on public.music_preferences for each row execute function public.touch_updated_at();

-- ════════════════════════════════════════════════════════════════════════
-- Row Level Security
-- ════════════════════════════════════════════════════════════════════════
alter table public.profiles          enable row level security;
alter table public.user_settings     enable row level security;
alter table public.music_preferences enable row level security;
alter table public.tracks            enable row level security;
alter table public.playlists         enable row level security;
alter table public.playlist_tracks   enable row level security;
alter table public.liked_tracks      enable row level security;
alter table public.saved_albums      enable row level security;
alter table public.followed_artists  enable row level security;
alter table public.play_history      enable row level security;

-- Own-row policies
create policy "profiles: own" on public.profiles
  for all to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
create policy "settings: own" on public.user_settings
  for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "prefs: own" on public.music_preferences
  for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "likes: own" on public.liked_tracks
  for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "albums: own" on public.saved_albums
  for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "artists: own" on public.followed_artists
  for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "history: own" on public.play_history
  for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- Playlists: owner has full access; public playlists are readable by everyone signed in.
create policy "playlists: owner" on public.playlists
  for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "playlists: public read" on public.playlists
  for select to authenticated using (is_public and deleted_at is null);

create policy "playlist_tracks: owner" on public.playlist_tracks
  for all to authenticated
  using (exists (select 1 from public.playlists p where p.id = playlist_id and p.user_id = (select auth.uid())))
  with check (exists (select 1 from public.playlists p where p.id = playlist_id and p.user_id = (select auth.uid())));
create policy "playlist_tracks: public read" on public.playlist_tracks
  for select to authenticated
  using (exists (select 1 from public.playlists p where p.id = playlist_id and p.is_public and p.deleted_at is null));

-- Track metadata cache: any signed-in user may read and upsert (no delete).
create policy "tracks: read" on public.tracks for select to authenticated using (true);
create policy "tracks: insert" on public.tracks for insert to authenticated with check (true);
create policy "tracks: update" on public.tracks for update to authenticated using (true) with check (true);

-- ── Realtime (cross-device sync notifications) ─────────────────────────
alter publication supabase_realtime add table public.liked_tracks, public.playlists, public.saved_albums, public.followed_artists;
