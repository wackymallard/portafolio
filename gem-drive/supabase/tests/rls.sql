-- Security checks for 0001_init.sql. Run against a local Postgres + PostGIS
-- after tests/local_stubs.sql and the migration (see README). Every line
-- printed should start with "ok".
\set ON_ERROR_STOP 1
\set QUIET 1
grant all on all tables in schema public to authenticated, service_role;
grant all on storage.objects to authenticated;
grant execute on all functions in schema public to authenticated, service_role;

create function pg_temp.expect_fail(q text) returns text language plpgsql as $$
begin
  execute q;
  return 'FAIL (was allowed): ' || q;
exception when others then
  return 'ok   blocked: ' || left(sqlerrm, 70);
end $$;
create function pg_temp.check(label text, cond boolean) returns text language sql as $$
  select case when cond then 'ok   ' else 'FAIL ' end || label $$;

insert into auth.users values ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b'), ('00000000-0000-0000-0000-00000000000c');
insert into public.profiles (id, handle, name, is_admin) values
  ('00000000-0000-0000-0000-00000000000a', 'alice', 'Alice', false),
  ('00000000-0000-0000-0000-00000000000b', 'bob', 'Bob', false),
  ('00000000-0000-0000-0000-00000000000c', 'mod', 'Mod', true);

-- ---------- Alice ----------
set role authenticated;
set test.uid = '00000000-0000-0000-0000-00000000000a';
insert into public.gems (id, name, category, location, created_by) values
  ('10000000-0000-0000-0000-000000000001', 'Taco Window', 'food', st_makepoint(-123.05, 44.95)::geography, auth.uid());
select pg_temp.expect_fail($q$insert into public.drives (gem_id, user_id, title, status) values ('10000000-0000-0000-0000-000000000001', auth.uid(), 'Skip processing', 'live')$q$);
insert into public.drives (id, gem_id, user_id, title) values ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', auth.uid(), 'My taco drive');
select pg_temp.expect_fail($q$update public.drives set status = 'live' where id = '20000000-0000-0000-0000-000000000001'$q$);
update public.drives set title = 'My taco drive (edited)' where id = '20000000-0000-0000-0000-000000000001';
select pg_temp.check('owner can edit their title', (select title from public.drives where id = '20000000-0000-0000-0000-000000000001') like '%edited%');
select pg_temp.expect_fail($q$update public.profiles set is_admin = true where id = auth.uid()$q$);
select pg_temp.expect_fail($q$insert into public.drives (gem_id, user_id, title) values ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'Posting as Bob')$q$);
select pg_temp.expect_fail($q$insert into storage.objects (bucket_id, name) values ('raw-uploads', '00000000-0000-0000-0000-00000000000b/video.mp4')$q$);
insert into storage.objects (bucket_id, name) values ('raw-uploads', '00000000-0000-0000-0000-00000000000a/video.mp4');

-- ---------- Bob ----------
set test.uid = '00000000-0000-0000-0000-00000000000b';
select pg_temp.check('others cannot see a drive still processing', (select count(*) from public.drives) = 0);
select pg_temp.check('others cannot read someone''s raw upload', (select count(*) from storage.objects) = 0);
select pg_temp.check('gems are public', (select count(*) from public.gems) = 1);
with x as (update public.drives set title = 'hacked' returning 1) select pg_temp.check('cannot edit someone else''s drive', (select count(*) from x) = 0);

-- ---------- Processing worker publishes ----------
reset role;
set test.role = 'service_role';
update public.drives set status = 'live', track_path = 'tracks/x.json' where id = '20000000-0000-0000-0000-000000000001';
reset test.role;
set role authenticated;

-- ---------- Bob again ----------
select pg_temp.check('live drive visible to others', (select count(*) from public.drives) = 1);
insert into public.likes (user_id, drive_id) values (auth.uid(), '20000000-0000-0000-0000-000000000001');
insert into public.comments (id, drive_id, user_id, text) values ('30000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', auth.uid(), 'spam spam');
insert into public.reviews (gem_id, user_id, verdict, text) values ('10000000-0000-0000-0000-000000000001', auth.uid(), 'worth', 'Great');
select pg_temp.expect_fail($q$insert into public.reviews (gem_id, user_id, verdict, text) values ('10000000-0000-0000-0000-000000000001', auth.uid(), 'skip', 'Second review')$q$);
select pg_temp.expect_fail($q$insert into public.follows (follower_id, followee_id) values (auth.uid(), auth.uid())$q$);

select pg_temp.expect_fail($q$insert into public.reports (user_id, target_type, target_id, reason) values ('00000000-0000-0000-0000-00000000000a', 'comment', '30000000-0000-0000-0000-000000000001', 'Report as Alice')$q$);
insert into public.reports (user_id, target_type, target_id, reason) values (auth.uid(), 'comment', '30000000-0000-0000-0000-000000000001', 'Spam');
with x as (update public.drives set status = 'removed' returning 1) select pg_temp.check('non-owner cannot take down a drive', (select count(*) from x) = 0);

-- ---------- Alice ----------
set test.uid = '00000000-0000-0000-0000-00000000000a';
with x as (delete from public.comments where id = '30000000-0000-0000-0000-000000000001' returning 1) select pg_temp.check('cannot delete someone else''s comment', (select count(*) from x) = 0);
select pg_temp.check('saves are private', (select count(*) from public.saves) = 0);
select pg_temp.check('reports by others are hidden', (select count(*) from public.reports) = 0);

-- ---------- Moderator ----------
set test.uid = '00000000-0000-0000-0000-00000000000c';
select pg_temp.check('moderator sees open reports', (select count(*) from public.reports where status = 'open') = 1);
with x as (delete from public.comments where id = '30000000-0000-0000-0000-000000000001' returning 1) select pg_temp.check('moderator can remove a comment', (select count(*) from x) = 1);
update public.reports set status = 'removed';
update public.drives set status = 'removed' where id = '20000000-0000-0000-0000-000000000001';
select pg_temp.check('moderator can remove a drive', (select status from public.drives where id = '20000000-0000-0000-0000-000000000001') = 'removed');

-- ---------- Queries ----------
select pg_temp.check('gems_near finds the gem', (select count(*) from public.gems_near(44.951, -123.051, 1000)) = 1);
select pg_temp.check('gems_near respects the radius', (select count(*) from public.gems_near(45.5, -122.6, 1000)) = 0);
reset role;
