-- =====================================================================
-- 打卡（一餐）、盲评、食物类别、口味偏好、圈子榜（2026-11-30）
-- 设计说明见 docs/SCORING.md
--
-- 运行方式：Supabase Dashboard → SQL Editor 粘贴整份运行（只需运行一次）。
-- 前提：已运行 20261128000000_init_schema.sql 和 20261129000000_grant_table_privileges.sql
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. 食物类别（比菜系更细：面、牛肉、海鲜……用来区分"爱吃肉 / 爱吃面"）
-- ---------------------------------------------------------------------
create table public.food_categories (
  id          smallint generated always as identity primary key,
  slug        text not null unique,
  name_zh     text not null,
  name_en     text not null,
  emoji       text,
  sort_order  smallint not null default 0
);

insert into public.food_categories (slug, name_zh, name_en, emoji, sort_order) values
  ('noodles',      '面',         'Noodles',            '🍜', 10),
  ('rice',         '米饭',       'Rice dishes',        '🍚', 20),
  ('dumplings',    '饺子包子',   'Dumplings & buns',   '🥟', 30),
  ('beef',         '牛肉',       'Beef',               '🥩', 40),
  ('pork',         '猪肉',       'Pork',               '🐖', 50),
  ('lamb',         '羊肉',       'Lamb',               '🐑', 60),
  ('chicken',      '鸡肉',       'Chicken',            '🍗', 70),
  ('duck',         '鸭鹅',       'Duck & goose',       '🦆', 80),
  ('seafood',      '海鲜',       'Seafood',            '🦐', 90),
  ('raw_fish',     '刺身生食',   'Raw fish & sushi',   '🍣', 100),
  ('bbq',          '烧烤',       'BBQ & grill',        '🍢', 110),
  ('hotpot',       '火锅',       'Hot pot',            '🍲', 120),
  ('soup',         '汤',         'Soups',              '🥣', 130),
  ('vegetables',   '蔬菜素食',   'Veggie',             '🥬', 140),
  ('street_snack', '小吃',       'Street snacks',      '🍡', 150),
  ('burgers',      '汉堡三明治', 'Burgers & sandwiches','🍔', 160),
  ('pizza_pasta',  '披萨意面',   'Pizza & pasta',      '🍕', 170),
  ('bakery',       '面包烘焙',   'Bakery',             '🥐', 180),
  ('dessert',      '甜品',       'Desserts',           '🍰', 190),
  ('drinks',       '饮品',       'Drinks',             '🧋', 200);

-- 菜 → 类别（谁都可以给菜打类别标签，只能删自己打的）
create table public.dish_food_categories (
  dish_id      uuid not null references public.dishes(id) on delete cascade,
  category_id  smallint not null references public.food_categories(id) on delete cascade,
  tagged_by    uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now(),
  primary key (dish_id, category_id)
);
create index dish_food_categories_category_idx on public.dish_food_categories(category_id);

-- 店 → 类别（一家店可以有多个，例如 "面 + 牛肉"）
create table public.restaurant_food_categories (
  restaurant_id  uuid not null references public.restaurants(id) on delete cascade,
  category_id    smallint not null references public.food_categories(id) on delete cascade,
  tagged_by      uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at     timestamptz not null default now(),
  primary key (restaurant_id, category_id)
);
create index restaurant_food_categories_category_idx on public.restaurant_food_categories(category_id);

-- ---------------------------------------------------------------------
-- 2. 一餐（打卡）、同桌、点了什么
-- ---------------------------------------------------------------------
create table public.visits (
  id                 uuid primary key default gen_random_uuid(),
  restaurant_id      uuid not null references public.restaurants(id) on delete cascade,
  created_by         uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  visited_on         date not null default current_date,
  note               text check (char_length(note) <= 500),
  -- 小票（第二阶段扫描识别）：照片在存储桶 receipts，路径 {visit_id}/{随机id}.webp
  receipt_path       text,
  receipt_total      numeric(10,2) check (receipt_total >= 0),
  receipt_currency   char(3),                 -- 'CAD' / 'USD' / 'AUD' ...
  receipt_parsed     jsonb,                   -- OCR 原始识别结果，留着以后重新解析
  receipt_parsed_at  timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index visits_restaurant_idx on public.visits(restaurant_id);
create index visits_created_by_idx on public.visits(created_by);
create trigger visits_updated_at before update on public.visits
  for each row execute function public.set_updated_at();

-- 同桌的人。被加进来 = 你也"去过"这家店（会触发盲评）
create table public.visit_participants (
  visit_id    uuid not null references public.visits(id) on delete cascade,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  added_by    uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  primary key (visit_id, user_id)
);
create index visit_participants_user_idx on public.visit_participants(user_id);

-- 这一餐点了什么：现在手动添加；以后扫小票自动填（source = 'receipt'）
create table public.visit_items (
  id          bigint generated always as identity primary key,
  visit_id    uuid not null references public.visits(id) on delete cascade,
  dish_id     uuid references public.dishes(id) on delete set null,  -- 匹配到的菜（可为空）
  raw_name    text not null check (char_length(raw_name) between 1 and 120),  -- 小票上的原文
  quantity    smallint not null default 1 check (quantity between 1 and 99),
  unit_price  numeric(10,2) check (unit_price >= 0),
  source      text not null default 'manual' check (source in ('manual', 'receipt')),
  sort_order  smallint not null default 0,
  created_by  uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index visit_items_visit_idx on public.visit_items(visit_id);
create index visit_items_dish_idx  on public.visit_items(dish_id);

-- 评价关联到某一餐（可为空：以前去过、没打卡也能直接评价）
alter table public.reviews
  add column visit_id uuid references public.visits(id) on delete set null;
create index reviews_visit_idx on public.reviews(visit_id);

-- ---------------------------------------------------------------------
-- 3. 口味偏好（自己填的部分；系统算出的偏差放在 user_taste_profiles，第二阶段）
-- ---------------------------------------------------------------------
create table public.user_preferences (
  user_id          uuid primary key default auth.uid() references public.profiles(id) on delete cascade,
  spice_tolerance  smallint check (spice_tolerance between 0 and 4),  -- 0 不吃辣 … 4 越辣越好
  -- 最在意什么：0 不在意 … 5 非常在意
  weight_taste     smallint not null default 5 check (weight_taste    between 0 and 5),
  weight_value     smallint not null default 3 check (weight_value    between 0 and 5),
  weight_ambience  smallint not null default 2 check (weight_ambience between 0 and 5),
  weight_service   smallint not null default 2 check (weight_service  between 0 and 5),
  updated_at       timestamptz not null default now()
);
create trigger user_preferences_updated_at before update on public.user_preferences
  for each row execute function public.set_updated_at();

-- 爱吃 / 不吃什么：-2 不吃，-1 不太爱，1 喜欢，2 最爱（没填 = 一般）
create table public.user_food_preferences (
  user_id      uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  category_id  smallint not null references public.food_categories(id) on delete cascade,
  affinity     smallint not null check (affinity in (-2, -1, 1, 2)),
  primary key (user_id, category_id)
);

-- ---------------------------------------------------------------------
-- 4. 权限辅助函数
-- ---------------------------------------------------------------------

-- 当前用户是不是这一餐的同桌（含创建者）
create or replace function public.is_visit_participant(p_visit uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.visit_participants
    where visit_id = p_visit and user_id = auth.uid()
  );
$$;

-- 同上，参数是文本（存储桶路径里的文件夹名）；不是合法 id 时返回 false
create or replace function public.is_visit_participant_text(p_visit text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.visit_participants
    where visit_id::text = p_visit and user_id = auth.uid()
  );
$$;

-- 盲评：当前用户去过这家店（是某一餐的同桌），但自己还没评价 → true
-- 为 true 时，别人对这家店的评价、分数、照片、榜单名次都对他隐藏。
create or replace function public.is_blind_for(p_restaurant uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null
     and exists (
       select 1
       from public.visit_participants vp
       join public.visits v on v.id = vp.visit_id
       where v.restaurant_id = p_restaurant and vp.user_id = auth.uid()
     )
     and not exists (
       select 1 from public.reviews r
       where r.restaurant_id = p_restaurant and r.user_id = auth.uid()
     );
$$;

-- 评价是否可见：原来的可见范围规则 + 盲评规则（自己的评价永远可见）
create or replace function public.can_view_review(p_review uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.reviews r
    where r.id = p_review
      and (r.user_id = auth.uid()
           or (public.can_view_content(r.user_id, r.visibility)
               and not public.is_blind_for(r.restaurant_id)))
  );
$$;

-- ---------------------------------------------------------------------
-- 5. 触发器
-- ---------------------------------------------------------------------

-- 建一餐时，创建者自动成为同桌
create or replace function private.after_visit_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.visit_participants (visit_id, user_id, added_by)
  values (new.id, new.created_by, new.created_by)
  on conflict do nothing;
  return null;
end $$;
create trigger visits_after_insert after insert on public.visits
  for each row execute function private.after_visit_insert();

-- 评价关联的那一餐必须是同一家店、而且评价人在同桌里
create or replace function private.check_review_visit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.visit_id is not null and not exists (
    select 1
    from public.visits v
    join public.visit_participants vp on vp.visit_id = v.id
    where v.id = new.visit_id
      and v.restaurant_id = new.restaurant_id
      and vp.user_id = new.user_id
  ) then
    raise exception 'invalid_visit';
  end if;
  return new;
end $$;
create trigger reviews_check_visit before insert or update of visit_id, restaurant_id on public.reviews
  for each row execute function private.check_review_visit();

-- ---------------------------------------------------------------------
-- 6. 地图 pin 视图（替换旧版）
--    变化：① 所有成员录入的店都会出现（没人评价也显示，方便别人去打卡评价）
--          ② 加上盲评标记 is_blind；盲评中的店，别人的分数自动不计入（RLS）
-- ---------------------------------------------------------------------
drop view if exists public.restaurant_pins;
create view public.restaurant_pins with (security_invoker = true) as
select
  r.id, r.google_place_id, r.name, r.formatted_address,
  r.lat, r.lng, r.country_code, r.city_name,
  count(rv.id)::int                                                   as review_count,
  round(avg(ur.score_raw), 1)                                         as avg_score,
  count(*) filter (where rv.verdict = 'must_eat')::int                as must_eat_count,
  count(*) filter (where rv.verdict = 'avoid')::int                   as avoid_count,
  round(100.0 * count(*) filter (where rv.would_return = 'definitely')
        / nullif(count(rv.would_return), 0))::int                    as return_pct,
  mode() within group (order by rv.price_tier)                        as typical_price_tier,
  max(rv.created_at)                                                  as last_reviewed_at,
  public.is_blind_for(r.id)                                           as is_blind,
  coalesce(bool_or(rv.user_id = auth.uid()), false)                   as reviewed_by_me
from public.restaurants r
left join public.reviews rv       on rv.restaurant_id = r.id   -- 只会连到"你有权看到"的评价
left join public.user_rankings ur on ur.review_id = rv.id
group by r.id;

-- ---------------------------------------------------------------------
-- 7. 圈子榜（系统排名）
--    统计所有成员的评价（不看可见范围），但只返回汇总分和人数，不返回是谁打的；
--    至少 3 人评价才上榜，避免反推出某个人的分数。
--    贝叶斯平均：圈子分 = (n × 店均分 + 3 × 全站均分) / (n + 3)
--    你盲评中的店：排在最后，分数和名次为空（前端显示 🔒 评价后解锁）。
--
--    调用示例：supabase.rpc('circle_rankings', { p_city: 'Vancouver', p_food_category: 'noodles' })
-- ---------------------------------------------------------------------
create or replace function public.circle_rankings(
  p_country        text default null,   -- 国家码，如 'CA'
  p_city           text default null,   -- 城市名，如 'Vancouver'（不区分大小写）
  p_cuisine        text default null,   -- 菜系 slug，如 'chinese'（含子菜系）
  p_food_category  text default null,   -- 食物类别 slug，如 'noodles'
  p_limit          int  default 50
)
returns table (
  rank            int,
  restaurant_id   uuid,
  name            text,
  city_name       text,
  country_code    char(2),
  lat             double precision,
  lng             double precision,
  reviewer_count  int,
  circle_score    numeric,
  is_blind        boolean,
  reviewed_by_me  boolean
)
language sql stable security definer set search_path = public as $$
  with prior as (
    select coalesce(avg(score_raw), 5.0) as c
    from public.user_rankings
    where score_raw is not null
  ),
  agg as (
    select r.id as rid, r.name as rname, r.city_name as rcity, r.country_code as rcountry,
           r.lat as rlat, r.lng as rlng,
           count(*)::int as n, avg(ur.score_raw) as mean
    from public.restaurants r
    join public.user_rankings ur on ur.restaurant_id = r.id and ur.score_raw is not null
    where public.is_member()
      and (p_country is null or r.country_code = upper(p_country))
      and (p_city is null or lower(r.city_name) = lower(p_city))
      and (p_cuisine is null or exists (
            select 1
            from public.reviews rv
            join public.review_cuisines rc on rc.review_id = rv.id
            join public.cuisines c on c.id = rc.cuisine_id
            left join public.cuisines pc on pc.id = c.parent_id
            where rv.restaurant_id = r.id and (c.slug = p_cuisine or pc.slug = p_cuisine)))
      and (p_food_category is null or exists (
            select 1
            from public.restaurant_food_categories rfc
            join public.food_categories fc on fc.id = rfc.category_id
            where rfc.restaurant_id = r.id and fc.slug = p_food_category))
    group by r.id
    having count(*) >= 3
  ),
  scored as (
    select a.*,
           round(((a.n * a.mean + 3 * p.c) / (a.n + 3))::numeric, 2) as score,
           public.is_blind_for(a.rid) as blind,
           exists (select 1 from public.reviews mr
                    where mr.restaurant_id = a.rid and mr.user_id = auth.uid()) as mine
    from agg a cross join prior p
  )
  select
    case when s.blind then null
         else (rank() over (partition by s.blind order by s.score desc))::int end,
    s.rid, s.rname, s.rcity, s.rcountry, s.rlat, s.rlng, s.n,
    case when s.blind then null else s.score end,
    s.blind, s.mine
  from scored s
  order by s.blind, s.score desc
  limit least(greatest(coalesce(p_limit, 50), 1), 200);
$$;

-- ---------------------------------------------------------------------
-- 8. Row Level Security
-- ---------------------------------------------------------------------
alter table public.food_categories            enable row level security;
alter table public.dish_food_categories       enable row level security;
alter table public.restaurant_food_categories enable row level security;
alter table public.visits                     enable row level security;
alter table public.visit_participants         enable row level security;
alter table public.visit_items                enable row level security;
alter table public.user_preferences           enable row level security;
alter table public.user_food_preferences      enable row level security;

-- 评价：加上盲评规则（替换旧策略）
drop policy "read visible reviews" on public.reviews;
create policy "read visible reviews" on public.reviews for select to authenticated
  using (user_id = auth.uid()
         or (public.can_view_content(user_id, visibility)
             and not public.is_blind_for(restaurant_id)));

-- 食物类别字典：登录即可读
create policy "read food categories" on public.food_categories for select to authenticated
  using (true);

-- 菜 / 店的类别标签：成员可读、可加；只能删自己加的
create policy "members read dish categories" on public.dish_food_categories
  for select to authenticated using (public.is_member());
create policy "members tag dishes" on public.dish_food_categories
  for insert to authenticated with check (public.is_member() and tagged_by = auth.uid());
create policy "untag own dish tags" on public.dish_food_categories
  for delete to authenticated using (tagged_by = auth.uid());

create policy "members read restaurant categories" on public.restaurant_food_categories
  for select to authenticated using (public.is_member());
create policy "members tag restaurants" on public.restaurant_food_categories
  for insert to authenticated with check (public.is_member() and tagged_by = auth.uid());
create policy "untag own restaurant tags" on public.restaurant_food_categories
  for delete to authenticated using (tagged_by = auth.uid());

-- 一餐：只有同桌的人能看；成员可以建；同桌可以改（例如上传小票）；只有创建者能删
create policy "participants read visits" on public.visits for select to authenticated
  using (created_by = auth.uid() or public.is_visit_participant(id));
create policy "members create visits" on public.visits for insert to authenticated
  with check (created_by = auth.uid() and public.is_member());
create policy "participants update visits" on public.visits for update to authenticated
  using (public.is_visit_participant(id)) with check (public.is_visit_participant(id));
create policy "creator deletes visit" on public.visits for delete to authenticated
  using (created_by = auth.uid());
-- 不能改"哪家店""谁建的"
revoke update on public.visits from authenticated;
grant update (visited_on, note, receipt_path, receipt_total, receipt_currency,
              receipt_parsed, receipt_parsed_at)
  on public.visits to authenticated;

-- 同桌：同桌之间互相可见；同桌可以把自己的好友拉进来；可以自己退出，创建者可以移除别人
create policy "participants read participants" on public.visit_participants
  for select to authenticated using (public.is_visit_participant(visit_id));
create policy "participants add friends" on public.visit_participants
  for insert to authenticated
  with check (added_by = auth.uid()
              and public.is_visit_participant(visit_id)
              and public.are_friends(auth.uid(), user_id));
create policy "leave or remove participant" on public.visit_participants
  for delete to authenticated
  using (user_id = auth.uid()
         or exists (select 1 from public.visits v
                     where v.id = visit_id and v.created_by = auth.uid()));

-- 点了什么：同桌的人可读写
create policy "participants manage items" on public.visit_items for all to authenticated
  using (public.is_visit_participant(visit_id))
  with check (public.is_visit_participant(visit_id));

-- 口味偏好：自己可写；好友和好友的好友可以看（个人主页上显示"爱吃面 🍜"）
create policy "read preferences" on public.user_preferences for select to authenticated
  using (public.can_view_content(user_id, 'friends_of_friends'));
create policy "write own preferences" on public.user_preferences for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and public.is_member());

create policy "read food preferences" on public.user_food_preferences for select to authenticated
  using (public.can_view_content(user_id, 'friends_of_friends'));
create policy "write own food preferences" on public.user_food_preferences for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and public.is_member());

-- ---------------------------------------------------------------------
-- 9. 表 / 函数权限（新项目不会自动授权，这里显式写上）
-- ---------------------------------------------------------------------
grant select on public.food_categories to authenticated;
grant select, insert, delete on public.dish_food_categories, public.restaurant_food_categories
  to authenticated;
grant select, insert, delete on public.visits, public.visit_participants to authenticated;
grant select, insert, update, delete on public.visit_items, public.user_preferences,
  public.user_food_preferences to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant select on public.restaurant_pins to authenticated;

grant all on public.food_categories, public.dish_food_categories, public.restaurant_food_categories,
  public.visits, public.visit_participants, public.visit_items, public.user_preferences,
  public.user_food_preferences, public.restaurant_pins to service_role;
grant all on all sequences in schema public to service_role;

revoke execute on function public.circle_rankings(text, text, text, text, int) from public, anon;
grant  execute on function public.circle_rankings(text, text, text, text, int) to authenticated;

-- ---------------------------------------------------------------------
-- 10. 小票照片存储桶（私有，只有同桌能看）
--     路径：{visit_id}/{随机id}.webp
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('receipts', 'receipts', false, 5242880, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;

create policy "participants upload receipts" on storage.objects for insert to authenticated
  with check (bucket_id = 'receipts'
              and public.is_visit_participant_text((storage.foldername(name))[1]));
create policy "participants read receipts" on storage.objects for select to authenticated
  using (bucket_id = 'receipts'
         and public.is_visit_participant_text((storage.foldername(name))[1]));
create policy "participants delete receipts" on storage.objects for delete to authenticated
  using (bucket_id = 'receipts'
         and public.is_visit_participant_text((storage.foldername(name))[1]));
