-- Gem Drive: initial schema for Supabase (Postgres + PostGIS).
-- Mirrors src/lib/data/types.ts. Apply with `supabase db push` once a
-- Supabase project exists.

create extension if not exists postgis;

-- ---------------------------------------------------------------------------
-- Profiles (one per auth user)
-- ---------------------------------------------------------------------------
create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  handle      text not null unique check (handle ~ '^[a-z0-9_]{3,24}$'),
  name        text not null check (char_length(name) between 1 and 60),
  bio         text not null default '' check (char_length(bio) <= 280),
  color       text not null default '#35d6ff',
  is_admin    boolean not null default false,
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Gems (places) and drives (video posts that end at a gem)
-- ---------------------------------------------------------------------------
create type public.category as enum ('food', 'coffee', 'views', 'nature', 'shops', 'art', 'night');
create type public.content_status as enum ('processing', 'live', 'removed');

create table public.gems (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 2 and 80),
  category    public.category not null,
  description text not null default '' check (char_length(description) <= 2000),
  tags        text[] not null default '{}',
  location    geography(point, 4326) not null,
  address     text not null default '',
  created_by  uuid not null references public.profiles (id),
  created_at  timestamptz not null default now(),
  status      public.content_status not null default 'live'
);
create index gems_location_idx on public.gems using gist (location);
create index gems_search_idx on public.gems using gin (to_tsvector('simple', name || ' ' || description || ' ' || address));

create table public.drives (
  id            uuid primary key default gen_random_uuid(),
  gem_id        uuid not null references public.gems (id) on delete cascade,
  user_id       uuid not null references public.profiles (id) on delete cascade,
  title         text not null check (char_length(title) between 4 and 120),
  description   text not null default '' check (char_length(description) <= 2000),
  -- Raw uploads stay private; the worker writes the published (cropped,
  -- blurred) track and video and fills these in.
  raw_video_path text,                -- storage: raw-uploads (private)
  raw_track_path text,                -- storage: raw-uploads (private)
  track_path    text,                 -- storage: tracks (public), cropped GPS track JSON
  video_asset_id text,                -- Mux / Cloudflare Stream id of the processed video
  thumbnail_url text,
  duration_s    real,
  distance_m    real,
  hidden_start_m integer not null default 300 check (hidden_start_m between 0 and 2000),
  created_at    timestamptz not null default now(),
  status        public.content_status not null default 'processing'
);
create index drives_gem_idx on public.drives (gem_id, created_at desc);
create index drives_user_idx on public.drives (user_id, created_at desc);
create index drives_recent_idx on public.drives (created_at desc) where status = 'live';

-- ---------------------------------------------------------------------------
-- Talking about places
-- ---------------------------------------------------------------------------
create type public.verdict as enum ('worth', 'okay', 'skip');

create table public.reviews (
  id         uuid primary key default gen_random_uuid(),
  gem_id     uuid not null references public.gems (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  verdict    public.verdict not null,
  text       text not null check (char_length(text) between 1 and 1000),
  created_at timestamptz not null default now(),
  unique (gem_id, user_id)              -- one review per person per gem
);

create table public.comments (
  id         uuid primary key default gen_random_uuid(),
  drive_id   uuid not null references public.drives (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  text       text not null check (char_length(text) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index comments_drive_idx on public.comments (drive_id, created_at);

create table public.moments (            -- comments pinned to a time in a drive
  id         uuid primary key default gen_random_uuid(),
  drive_id   uuid not null references public.drives (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  t          real not null check (t >= 0),
  text       text not null check (char_length(text) between 1 and 280),
  created_at timestamptz not null default now()
);
create index moments_drive_idx on public.moments (drive_id, t);

create table public.likes (
  user_id    uuid not null references public.profiles (id) on delete cascade,
  drive_id   uuid not null references public.drives (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, drive_id)
);
create index likes_drive_idx on public.likes (drive_id);

create table public.saves (
  user_id    uuid not null references public.profiles (id) on delete cascade,
  gem_id     uuid not null references public.gems (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, gem_id)
);

create table public.follows (
  follower_id uuid not null references public.profiles (id) on delete cascade,
  followee_id uuid not null references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (follower_id, followee_id),
  check (follower_id <> followee_id)
);
create index follows_followee_idx on public.follows (followee_id);

create table public.collections (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 80),
  description text not null default '',
  is_public   boolean not null default true,
  created_at  timestamptz not null default now()
);

create table public.collection_gems (
  collection_id uuid not null references public.collections (id) on delete cascade,
  gem_id        uuid not null references public.gems (id) on delete cascade,
  position      integer not null default 0,
  primary key (collection_id, gem_id)
);

create type public.report_target as enum ('drive', 'gem', 'comment', 'review');
create type public.report_status as enum ('open', 'dismissed', 'removed');

create table public.reports (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  target_type public.report_target not null,
  target_id   uuid not null,
  reason      text not null check (char_length(reason) between 1 and 200),
  created_at  timestamptz not null default now(),
  status      public.report_status not null default 'open'
);
create index reports_open_idx on public.reports (created_at desc) where status = 'open';

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from public.profiles where id = auth.uid()), false);
$$;

-- "Near me": live gems within a radius, closest first.
create function public.gems_near(lat double precision, lon double precision, radius_m double precision default 5000)
returns table (id uuid, name text, category public.category, distance_m double precision)
language sql stable as $$
  select g.id, g.name, g.category,
         st_distance(g.location, st_makepoint(lon, lat)::geography) as distance_m
  from public.gems g
  where g.status = 'live'
    and st_dwithin(g.location, st_makepoint(lon, lat)::geography, radius_m)
  order by distance_m;
$$;

-- Trending: likes and comments, decayed with a ~4 day half-life.
create view public.drive_scores with (security_invoker = true) as
select d.id,
       (count(distinct l.user_id) + 5 * count(distinct c.id))
         * power(0.5, extract(epoch from now() - d.created_at) / 86400 / 4) as score,
       count(distinct l.user_id) as like_count
from public.drives d
left join public.likes l on l.drive_id = d.id
left join public.comments c on c.drive_id = d.id
where d.status = 'live'
group by d.id;

-- ---------------------------------------------------------------------------
-- Row level security: anyone can read live content; people change only
-- their own rows; moderators can change status.
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.gems enable row level security;
alter table public.drives enable row level security;
alter table public.reviews enable row level security;
alter table public.comments enable row level security;
alter table public.moments enable row level security;
alter table public.likes enable row level security;
alter table public.saves enable row level security;
alter table public.follows enable row level security;
alter table public.collections enable row level security;
alter table public.collection_gems enable row level security;
alter table public.reports enable row level security;

create policy "profiles readable" on public.profiles for select using (true);
create policy "own profile insert" on public.profiles for insert with check (id = auth.uid() and is_admin = false);
create policy "own profile update" on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());

create policy "live gems readable" on public.gems for select using (status = 'live' or created_by = auth.uid() or public.is_admin());
create policy "create gems" on public.gems for insert with check (created_by = auth.uid() and status = 'live');
create policy "edit own gems" on public.gems for update using (created_by = auth.uid() or public.is_admin())
  with check (created_by = auth.uid() or public.is_admin());

create policy "live drives readable" on public.drives for select using (status = 'live' or user_id = auth.uid() or public.is_admin());
-- New drives always start as 'processing'; only the worker (service role) makes them live.
create policy "create drives" on public.drives for insert with check (user_id = auth.uid() and status = 'processing');
create policy "edit own drives" on public.drives for update using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());
create policy "delete own drives" on public.drives for delete using (user_id = auth.uid());

do $$
declare t text;
begin
  foreach t in array array['reviews', 'comments', 'moments'] loop
    execute format('create policy "%1$s readable" on public.%1$s for select using (true)', t);
    execute format('create policy "%1$s insert own" on public.%1$s for insert with check (user_id = auth.uid())', t);
    execute format('create policy "%1$s update own" on public.%1$s for update using (user_id = auth.uid())', t);
    execute format('create policy "%1$s delete own or mod" on public.%1$s for delete using (user_id = auth.uid() or public.is_admin())', t);
  end loop;
end $$;

create policy "likes readable" on public.likes for select using (true);
create policy "like as self" on public.likes for insert with check (user_id = auth.uid());
create policy "unlike as self" on public.likes for delete using (user_id = auth.uid());

create policy "saves private" on public.saves for select using (user_id = auth.uid());
create policy "save as self" on public.saves for insert with check (user_id = auth.uid());
create policy "unsave as self" on public.saves for delete using (user_id = auth.uid());

create policy "follows readable" on public.follows for select using (true);
create policy "follow as self" on public.follows for insert with check (follower_id = auth.uid());
create policy "unfollow as self" on public.follows for delete using (follower_id = auth.uid());

create policy "collections readable" on public.collections for select using (is_public or user_id = auth.uid());
create policy "collections own" on public.collections for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "collection gems readable" on public.collection_gems for select
  using (exists (select 1 from public.collections c where c.id = collection_id and (c.is_public or c.user_id = auth.uid())));
create policy "collection gems own" on public.collection_gems for all
  using (exists (select 1 from public.collections c where c.id = collection_id and c.user_id = auth.uid()))
  with check (exists (select 1 from public.collections c where c.id = collection_id and c.user_id = auth.uid()));

create policy "file reports" on public.reports for insert with check (user_id = auth.uid() and status = 'open');
create policy "see own reports or mod" on public.reports for select using (user_id = auth.uid() or public.is_admin());
create policy "mods resolve reports" on public.reports for update using (public.is_admin());

-- ---------------------------------------------------------------------------
-- Guards that row policies can't express: only moderators or the
-- processing worker (service role) may change a status or make someone an
-- admin. This stops an owner publishing a drive that skipped processing
-- (blurring and trimming), or restoring something a moderator removed.
-- ---------------------------------------------------------------------------
-- (One function per column: PL/pgSQL resolves new.<col> at run time, so a
-- shared function that mentions is_admin would fail on drives and gems.)
create function public.guard_is_admin() returns trigger
language plpgsql as $$
begin
  if new.is_admin is distinct from old.is_admin
     and not (public.is_admin() or auth.role() = 'service_role') then
    raise exception 'Only moderators can change is_admin';
  end if;
  return new;
end $$;

create function public.guard_status() returns trigger
language plpgsql as $$
begin
  if new.status is distinct from old.status
     and not (public.is_admin() or auth.role() = 'service_role') then
    raise exception 'Only moderators or the processing worker can change status';
  end if;
  return new;
end $$;

create trigger profiles_guard before update on public.profiles for each row execute function public.guard_is_admin();
create trigger drives_guard before update on public.drives for each row execute function public.guard_status();
create trigger gems_guard before update on public.gems for each row execute function public.guard_status();

-- ---------------------------------------------------------------------------
-- Storage: raw uploads are private to their owner (they may show the
-- start of the route, i.e. someone's home); published tracks are public.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public) values ('raw-uploads', 'raw-uploads', false) on conflict do nothing;
insert into storage.buckets (id, name, public) values ('tracks', 'tracks', true) on conflict do nothing;

create policy "upload own raw files" on storage.objects for insert
  with check (bucket_id = 'raw-uploads' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "read own raw files" on storage.objects for select
  using (bucket_id = 'raw-uploads' and (storage.foldername(name))[1] = auth.uid()::text);
-- Only the processing worker (service role, which bypasses RLS) writes to 'tracks'.
