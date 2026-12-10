-- =====================================================================
-- FoodCircle 初始数据库结构
-- 运行方式：Supabase Dashboard → SQL Editor 粘贴运行，
--          或使用 Supabase CLI：supabase db push
--
-- 阅读提示：
--   * 每张表都开启了 Row Level Security（RLS）：默认"谁都看不到"，
--     只有下面写了 policy 的情况才允许读/写。
--   * auth.uid() = 当前登录用户的 id。
--   * security definer 函数以"函数创建者"的权限运行，用来做
--     需要跨越 RLS 的检查（例如判断两人是否是好友）。
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0. 扩展 & 私有 schema
-- ---------------------------------------------------------------------
create extension if not exists vector with schema extensions;  -- 第二阶段口味向量用

-- private schema 不会通过 Supabase API 暴露给前端，放内部辅助对象
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 1. 枚举类型
-- ---------------------------------------------------------------------
create type public.review_visibility as enum ('friends', 'friends_of_friends', 'all_members');
create type public.would_return      as enum ('definitely', 'maybe', 'never');
create type public.review_verdict    as enum ('must_eat', 'avoid');          -- 🔥必吃 / 💣踩雷
create type public.ranking_bucket    as enum ('liked', 'fine', 'disliked');  -- 好吃 / 一般 / 不行
create type public.review_dimension_kind as enum ('taste', 'value', 'ambience', 'service');
create type public.taste_dimension   as enum ('spiciness', 'saltiness', 'sweetness', 'oiliness', 'portion');
create type public.dish_verdict      as enum ('great', 'ok', 'bad');
create type public.friendship_status as enum ('pending', 'accepted', 'blocked');
create type public.comparison_result as enum ('better', 'worse');            -- 新店相对被比较店
create type public.meetup_status     as enum ('pending', 'accepted', 'declined', 'cancelled');

-- 通用：自动更新 updated_at
create or replace function public.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------------
-- 2. 用户资料（需求中的 users 表）
--    auth.users 由 Supabase 管理登录；profiles 存业务资料。
--    只有兑换过邀请码的人才有 profile = 才是"成员"。
-- ---------------------------------------------------------------------
create table public.profiles (
  id                  uuid primary key references auth.users(id) on delete cascade,
  nickname            text not null check (char_length(nickname) between 1 and 30),
  avatar_url          text,
  home_city_name      text,                 -- 显示用，如 "Vancouver"
  home_city_place_id  text,                 -- Google Places 的城市 id，用于精确匹配同城
  home_country_code   char(2),              -- ISO 国家码，如 'CA'
  locale              text not null default 'zh' check (locale in ('zh', 'en')),
  default_review_visibility public.review_visibility not null default 'friends_of_friends',
  invited_by          uuid references public.profiles(id) on delete set null,  -- 谁邀请了我
  invitation_id       uuid,                 -- 用的哪个邀请码（外键见下方）
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create index profiles_invited_by_idx on public.profiles(invited_by);
create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- 3. 邀请码
-- ---------------------------------------------------------------------
create table public.invitations (
  id          uuid primary key default gen_random_uuid(),
  -- 8 位大写码，如 'A1B2C3D4'
  code        text not null unique
              default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
  inviter_id  uuid not null references public.profiles(id) on delete cascade,
  max_uses    int  not null default 1 check (max_uses between 1 and 50),
  used_count  int  not null default 0,
  expires_at  timestamptz default (now() + interval '30 days'),
  revoked_at  timestamptz,
  note        text check (char_length(note) <= 100),  -- 备注，如 "给小王"
  created_at  timestamptz not null default now()
);
create index invitations_inviter_idx on public.invitations(inviter_id);

alter table public.profiles
  add constraint profiles_invitation_fk
  foreign key (invitation_id) references public.invitations(id) on delete set null;

-- ---------------------------------------------------------------------
-- 4. 好友关系
--    每对好友只存一行，且 user_a < user_b（避免 A-B / B-A 重复）。
-- ---------------------------------------------------------------------
create table public.friendships (
  user_a        uuid not null references public.profiles(id) on delete cascade,
  user_b        uuid not null references public.profiles(id) on delete cascade,
  status        public.friendship_status not null default 'pending',
  requested_by  uuid references public.profiles(id) on delete set null,
  source        text not null default 'request' check (source in ('invitation', 'request')),
  created_at    timestamptz not null default now(),
  accepted_at   timestamptz,
  primary key (user_a, user_b),
  check (user_a < user_b)
);
create index friendships_user_b_idx on public.friendships(user_b);

-- 双向展开的好友边（仅内部使用，不暴露给前端）
create view private.friend_edges as
  select user_a as user_id, user_b as friend_id from public.friendships where status = 'accepted'
  union all
  select user_b as user_id, user_a as friend_id from public.friendships where status = 'accepted';

-- ---------------------------------------------------------------------
-- 5. 权限辅助函数（RLS 里会反复用到）
-- ---------------------------------------------------------------------

-- 当前用户是不是成员（有 profile）
create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid());
$$;

-- a 和 b 是否是好友
create or replace function public.are_friends(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.friendships
    where user_a = least(a, b) and user_b = greatest(a, b) and status = 'accepted'
  );
$$;

-- a 和 b 是否是"朋友的朋友"（两跳）
create or replace function public.is_friend_of_friend(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public, private as $$
  select a <> b and exists (
    select 1
    from private.friend_edges e1
    join private.friend_edges e2 on e2.user_id = e1.friend_id
    where e1.user_id = a and e2.friend_id = b
  );
$$;

-- 当前用户能否看到 owner 发布的、可见范围为 vis 的内容
create or replace function public.can_view_content(owner uuid, vis public.review_visibility)
returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when auth.uid() is null          then false
    when owner = auth.uid()          then true
    when not public.is_member()      then false
    when vis = 'all_members'         then true
    when vis = 'friends'             then public.are_friends(auth.uid(), owner)
    when vis = 'friends_of_friends'  then public.are_friends(auth.uid(), owner)
                                       or public.is_friend_of_friend(auth.uid(), owner)
    else false
  end;
$$;

-- 共同好友数（第三阶段"发现朋友的朋友"时显示）
create or replace function public.mutual_friend_count(other uuid) returns int
language sql stable security definer set search_path = public, private as $$
  select count(*)::int
  from private.friend_edges mine
  join private.friend_edges theirs on theirs.friend_id = mine.friend_id
  where mine.user_id = auth.uid() and theirs.user_id = other;
$$;

-- ---------------------------------------------------------------------
-- 6. 餐厅 & 菜系
-- ---------------------------------------------------------------------
create table public.restaurants (
  id                 uuid primary key default gen_random_uuid(),
  google_place_id    text not null unique,      -- 去重的关键
  name               text not null,
  formatted_address  text,
  lat                double precision not null,
  lng                double precision not null,
  country_code       char(2) not null,          -- 'US' / 'CA' / 'AU' ...
  city_name          text,
  city_place_id      text,
  google_price_level smallint check (google_price_level between 0 and 4),
  google_types       text[] not null default '{}',
  place_data_refreshed_at timestamptz not null default now(),  -- Google 条款：定期刷新缓存数据
  created_by         uuid references public.profiles(id) on delete set null,
  created_at         timestamptz not null default now()
);
create index restaurants_country_city_idx on public.restaurants(country_code, city_name);
create index restaurants_lat_lng_idx      on public.restaurants(lat, lng);

create table public.cuisines (
  id         smallint generated always as identity primary key,
  slug       text not null unique,
  name_zh    text not null,
  name_en    text not null,
  parent_id  smallint references public.cuisines(id)
);

-- ---------------------------------------------------------------------
-- 7. 评价（核心）
-- ---------------------------------------------------------------------
create table public.reviews (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  restaurant_id  uuid not null references public.restaurants(id) on delete cascade,
  visibility     public.review_visibility not null default 'friends_of_friends',
  would_return   public.would_return,
  verdict        public.review_verdict,              -- null = 无特别标记
  price_tier     smallint check (price_tier between 1 and 4),   -- $ .. $$$$
  comment        text check (char_length(comment) <= 2000),
  visited_on     date not null default current_date,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (user_id, restaurant_id)                    -- MVP：一人一店一条，再去时编辑
);
create index reviews_restaurant_idx on public.reviews(restaurant_id);
create trigger reviews_updated_at before update on public.reviews
  for each row execute function public.set_updated_at();

-- 个人排序 + 分数。只能通过函数 place_in_ranking() 写入。
create table public.user_rankings (
  review_id      uuid primary key references public.reviews(id) on delete cascade,
  user_id        uuid not null references public.profiles(id) on delete cascade,
  restaurant_id  uuid not null references public.restaurants(id) on delete cascade,
  bucket         public.ranking_bucket not null,
  sort_key       double precision not null,   -- 同档内越大越好
  rank_overall   int,                         -- 1 = 我心中第一
  score_raw      numeric(4,2),                -- 0.00 – 10.00
  score_z        numeric(6,3),                -- 按个人打分习惯标准化；评价数 < 5 时为空
  updated_at     timestamptz not null default now(),
  unique (user_id, restaurant_id)
);
create index user_rankings_user_bucket_idx on public.user_rankings(user_id, bucket, sort_key desc);

-- 每次"更好 / 更差"的比较记录（未来训练推荐模型的成对偏好数据）
create table public.ranking_comparisons (
  id                  bigint generated always as identity primary key,
  user_id             uuid not null references public.profiles(id) on delete cascade,
  review_id           uuid not null references public.reviews(id) on delete cascade,  -- 新评价
  compared_review_id  uuid not null references public.reviews(id) on delete cascade,  -- 被比较的
  result              public.comparison_result not null,
  created_at          timestamptz not null default now()
);
create index ranking_comparisons_user_idx on public.ranking_comparisons(user_id);

-- 分维度打分（可选），1–5
create table public.review_dimensions (
  review_id  uuid not null references public.reviews(id) on delete cascade,
  dimension  public.review_dimension_kind not null,
  score_raw  smallint not null check (score_raw between 1 and 5),
  score_z    numeric(6,3),
  primary key (review_id, dimension)
);

-- 结构化口味标签，统一 0–4（含义见 docs/ARCHITECTURE.md 2.4）
create table public.taste_tags (
  review_id  uuid not null references public.reviews(id) on delete cascade,
  dimension  public.taste_dimension not null,
  value      smallint not null check (value between 0 and 4),
  primary key (review_id, dimension)
);

create table public.review_cuisines (
  review_id   uuid not null references public.reviews(id) on delete cascade,
  cuisine_id  smallint not null references public.cuisines(id) on delete cascade,
  primary key (review_id, cuisine_id)
);
create index review_cuisines_cuisine_idx on public.review_cuisines(cuisine_id);

-- ---------------------------------------------------------------------
-- 8. 菜品
-- ---------------------------------------------------------------------
create table public.dishes (
  id             uuid primary key default gen_random_uuid(),
  restaurant_id  uuid not null references public.restaurants(id) on delete cascade,
  name           text not null check (char_length(name) between 1 and 80),
  -- 去重用：忽略大小写和多余空格（"Mapo Tofu" 与 "mapo  tofu" 视为同一道菜）
  name_key       text generated always as (lower(regexp_replace(trim(name), '\s+', ' ', 'g'))) stored,
  created_by     uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at     timestamptz not null default now(),
  unique (restaurant_id, name_key)
);

create table public.dish_ratings (
  review_id  uuid not null references public.reviews(id) on delete cascade,
  dish_id    uuid not null references public.dishes(id) on delete cascade,
  verdict    public.dish_verdict not null,
  note       text check (char_length(note) <= 200),
  primary key (review_id, dish_id)
);
create index dish_ratings_dish_idx on public.dish_ratings(dish_id);

-- ---------------------------------------------------------------------
-- 9. 照片
--    文件在 Storage 桶 review-photos，路径：{user_id}/{review_id}/{随机id}.webp
-- ---------------------------------------------------------------------
create table public.photos (
  id            uuid primary key default gen_random_uuid(),
  review_id     uuid not null references public.reviews(id) on delete cascade,
  user_id       uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  storage_path  text not null unique,
  dish_id       uuid references public.dishes(id) on delete set null,  -- 可选：这张照片是哪道菜
  width         int,
  height        int,
  sort_order    smallint not null default 0,
  created_at    timestamptz not null default now()
);
create index photos_review_idx on public.photos(review_id);

-- ---------------------------------------------------------------------
-- 10. 想去清单
-- ---------------------------------------------------------------------
create table public.wishlists (
  user_id             uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  restaurant_id       uuid not null references public.restaurants(id) on delete cascade,
  note                text check (char_length(note) <= 200),
  share_for_matching  boolean not null default true,   -- 第三阶段：是否参与"清单重合提醒"
  created_at          timestamptz not null default now(),
  primary key (user_id, restaurant_id)
);
create index wishlists_restaurant_idx on public.wishlists(restaurant_id);

-- ---------------------------------------------------------------------
-- 11. 第二 / 三阶段预留（本次不实现功能，只建表）
-- ---------------------------------------------------------------------
create table public.user_taste_profiles (
  user_id           uuid primary key references public.profiles(id) on delete cascade,
  taste_vector      extensions.vector(64),   -- 口味向量
  cuisine_affinity  jsonb,                   -- {"sichuan": 0.8, "japanese": 0.3, ...}
  review_count      int not null default 0,
  model_version     text,
  computed_at       timestamptz not null default now()
);

create table public.user_similarities (
  user_a               uuid not null references public.profiles(id) on delete cascade,
  user_b               uuid not null references public.profiles(id) on delete cascade,
  similarity           real not null,
  mutual_friend_count  int,
  computed_at          timestamptz not null default now(),
  primary key (user_a, user_b),
  check (user_a < user_b)
);

create table public.meetup_requests (
  id             uuid primary key default gen_random_uuid(),
  from_user      uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  to_user        uuid not null references public.profiles(id) on delete cascade,
  restaurant_id  uuid references public.restaurants(id) on delete set null,
  message        text check (char_length(message) <= 500),
  status         public.meetup_status not null default 'pending',
  created_at     timestamptz not null default now(),
  responded_at   timestamptz,
  check (from_user <> to_user)
);

-- ---------------------------------------------------------------------
-- 12. 评价相关的权限辅助函数
-- ---------------------------------------------------------------------
create or replace function public.can_view_review(p_review uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.reviews r
    where r.id = p_review and public.can_view_content(r.user_id, r.visibility)
  );
$$;

create or replace function public.owns_review(p_review uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.reviews r where r.id = p_review and r.user_id = auth.uid());
$$;

-- ---------------------------------------------------------------------
-- 13. 业务函数（前端通过 supabase.rpc('函数名', {...}) 调用）
-- ---------------------------------------------------------------------

-- 13.1 邀请落地页预览：未登录也能看"谁邀请了你"、码是否有效
create or replace function public.get_invitation_preview(p_code text)
returns table (valid boolean, inviter_nickname text, inviter_avatar_url text)
language sql stable security definer set search_path = public as $$
  select
    (i.revoked_at is null
      and (i.expires_at is null or i.expires_at > now())
      and i.used_count < i.max_uses) as valid,
    p.nickname,
    p.avatar_url
  from public.invitations i
  join public.profiles p on p.id = i.inviter_id
  where i.code = upper(trim(p_code));
$$;

-- 13.2 兑换邀请码 → 创建资料 → 自动和邀请人成为好友
--      数据库中还没有任何成员时（你是第一个用户），不需要邀请码。
create or replace function public.redeem_invitation(
  p_code text, p_nickname text, p_avatar_url text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_uid   uuid := auth.uid();
  v_inv   public.invitations%rowtype;
  v_first boolean;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;

  -- 已经是成员：直接返回（重复调用无副作用）
  if exists (select 1 from public.profiles where id = v_uid) then
    return v_uid;
  end if;

  -- 防止两个人同时成为"第一个用户"
  lock table public.profiles in share row exclusive mode;
  v_first := not exists (select 1 from public.profiles);

  if not v_first then
    select * into v_inv from public.invitations
      where code = upper(trim(coalesce(p_code, '')))
      for update;
    if not found
       or v_inv.revoked_at is not null
       or (v_inv.expires_at is not null and v_inv.expires_at < now())
       or v_inv.used_count >= v_inv.max_uses then
      raise exception 'invalid_invitation';
    end if;
  end if;

  insert into public.profiles (id, nickname, avatar_url, invited_by, invitation_id)
  values (v_uid, p_nickname, p_avatar_url, v_inv.inviter_id, v_inv.id);

  if not v_first then
    update public.invitations set used_count = used_count + 1 where id = v_inv.id;

    insert into public.friendships (user_a, user_b, status, requested_by, source, accepted_at)
    values (least(v_uid, v_inv.inviter_id), greatest(v_uid, v_inv.inviter_id),
            'accepted', v_inv.inviter_id, 'invitation', now())
    on conflict (user_a, user_b) do update set status = 'accepted', accepted_at = now();
  end if;

  return v_uid;
end $$;

-- 13.3 重新计算某用户维度分的 z-score
create or replace function public.recompute_dimension_z(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and p_user <> auth.uid() then
    raise exception 'not_allowed';
  end if;

  with d as (
    select rd.review_id, rd.dimension,
           avg(rd.score_raw)        over (partition by rd.dimension) as mu,
           stddev_pop(rd.score_raw) over (partition by rd.dimension) as sd,
           count(*)                 over (partition by rd.dimension) as n
    from public.review_dimensions rd
    join public.reviews r on r.id = rd.review_id
    where r.user_id = p_user
  )
  update public.review_dimensions rd
     set score_z = case when d.n >= 5 and d.sd > 0
                        then round(((rd.score_raw - d.mu) / d.sd)::numeric, 3) end
    from d
   where rd.review_id = d.review_id and rd.dimension = d.dimension;
end $$;

-- 13.4 重新计算某用户的排名分数（0–10）、总排名和 z-score
--      档位分数区间：好吃 6.5–10，一般 3.5–6.5，不行 0–3.5
--      某档 k 家店中第 i 名的分数 = 下限 + (上限-下限) × (k-i+1)/(k+1)
create or replace function public.recompute_user_scores(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and p_user <> auth.uid() then
    raise exception 'not_allowed';
  end if;

  -- 第 1 步：档内排序 → sort_key 规整为 1..k（k 最好），并算原始分
  with ordered as (
    select review_id, bucket,
           row_number() over (partition by bucket order by sort_key desc) as i,
           count(*)     over (partition by bucket)                        as k
    from public.user_rankings
    where user_id = p_user
  ), ranged as (
    select o.*,
           case o.bucket when 'liked' then 6.5 when 'fine' then 3.5 else 0.0 end as lo,
           case o.bucket when 'liked' then 10.0 when 'fine' then 6.5 else 3.5 end as hi
    from ordered o
  )
  update public.user_rankings ur
     set sort_key  = r.k - r.i + 1,
         score_raw = round((r.lo + (r.hi - r.lo) * (r.k - r.i + 1) / (r.k + 1))::numeric, 2)
    from ranged r
   where ur.review_id = r.review_id;

  -- 第 2 步：总排名 + z-score（至少 5 条才计算）
  with s as (
    select review_id,
           row_number() over (order by score_raw desc) as rnk,
           avg(score_raw)        over () as mu,
           stddev_pop(score_raw) over () as sd,
           count(*)              over () as n
    from public.user_rankings
    where user_id = p_user
  )
  update public.user_rankings ur
     set rank_overall = s.rnk,
         score_z = case when s.n >= 5 and s.sd > 0
                        then round(((ur.score_raw - s.mu) / s.sd)::numeric, 3) end,
         updated_at = now()
    from s
   where ur.review_id = s.review_id;
end $$;

-- 13.5 把一条评价放进个人排行榜
--   前端完成"选档 + 二分比较"后调用：
--   p_above_review_id：比新店好的那家里最接近的（新店排在它下面）；没有则 null
--   p_below_review_id：比新店差的那家里最接近的（新店排在它上面）；没有则 null
--   p_comparisons：本次所有比较，如 [{"compared_review_id":"...","result":"better"}]
--   重新排名时再次调用即可（会先移除旧位置）。
create or replace function public.place_in_ranking(
  p_review_id        uuid,
  p_bucket           public.ranking_bucket,
  p_above_review_id  uuid  default null,
  p_below_review_id  uuid  default null,
  p_comparisons      jsonb default '[]'::jsonb
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_uid  uuid := auth.uid();
  v_rest uuid;
  v_hi   double precision;
  v_lo   double precision;
  v_key  double precision;
begin
  select restaurant_id into v_rest
    from public.reviews where id = p_review_id and user_id = v_uid;
  if v_rest is null then
    raise exception 'review_not_found';
  end if;

  delete from public.user_rankings where review_id = p_review_id;

  select sort_key into v_hi from public.user_rankings
   where review_id = p_above_review_id and user_id = v_uid and bucket = p_bucket;
  select sort_key into v_lo from public.user_rankings
   where review_id = p_below_review_id and user_id = v_uid and bucket = p_bucket;

  v_key := case
    when v_hi is not null and v_lo is not null then (v_hi + v_lo) / 2   -- 夹在两家中间
    when v_hi is not null then v_hi - 0.5                                -- 比所有人都差
    when v_lo is not null then v_lo + 0.5                                -- 比所有人都好
    else coalesce((select avg(sort_key) from public.user_rankings
                    where user_id = v_uid and bucket = p_bucket), 0) + 0.25  -- 没比较：放中间
  end;

  insert into public.user_rankings (review_id, user_id, restaurant_id, bucket, sort_key)
  values (p_review_id, v_uid, v_rest, p_bucket, v_key);

  insert into public.ranking_comparisons (user_id, review_id, compared_review_id, result)
  select v_uid, p_review_id, (c->>'compared_review_id')::uuid, (c->>'result')::public.comparison_result
    from jsonb_array_elements(p_comparisons) c
   where exists (select 1 from public.reviews r
                  where r.id = (c->>'compared_review_id')::uuid and r.user_id = v_uid);

  perform public.recompute_user_scores(v_uid);
end $$;

-- 删除评价（级联删掉排名）后自动重算分数
create or replace function private.after_ranking_delete() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.recompute_user_scores(old.user_id);
  return null;
end $$;
create trigger user_rankings_after_delete after delete on public.user_rankings
  for each row execute function private.after_ranking_delete();

-- 维度分变化后自动重算维度 z-score
create or replace function private.after_dimension_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_user uuid;
begin
  select user_id into v_user from public.reviews
   where id = coalesce(new.review_id, old.review_id);
  if v_user is not null then
    perform public.recompute_dimension_z(v_user);
  end if;
  return null;
end $$;
-- 只在插入、删除或 score_raw 变化时触发（函数本身只改 score_z，不会无限循环）
create trigger review_dimensions_after_change
  after insert or delete or update of score_raw on public.review_dimensions
  for each row execute function private.after_dimension_change();

-- ---------------------------------------------------------------------
-- 14. 地图 pin / 餐厅综合数据视图
--     security_invoker = true：以"当前查看者"的身份查询 → 自动套用 RLS，
--     只统计你有权看到的评价；没有可见评价的餐厅不会出现在地图上。
-- ---------------------------------------------------------------------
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
  max(rv.created_at)                                                  as last_reviewed_at
from public.restaurants r
join public.reviews rv       on rv.restaurant_id = r.id
left join public.user_rankings ur on ur.review_id = rv.id
group by r.id;

-- ---------------------------------------------------------------------
-- 15. Row Level Security 策略
-- ---------------------------------------------------------------------
alter table public.profiles            enable row level security;
alter table public.invitations         enable row level security;
alter table public.friendships         enable row level security;
alter table public.restaurants         enable row level security;
alter table public.cuisines            enable row level security;
alter table public.reviews             enable row level security;
alter table public.user_rankings       enable row level security;
alter table public.ranking_comparisons enable row level security;
alter table public.review_dimensions   enable row level security;
alter table public.taste_tags          enable row level security;
alter table public.review_cuisines     enable row level security;
alter table public.dishes              enable row level security;
alter table public.dish_ratings        enable row level security;
alter table public.photos              enable row level security;
alter table public.wishlists           enable row level security;
alter table public.user_taste_profiles enable row level security;
alter table public.user_similarities   enable row level security;  -- 无策略 = 只有后台服务能读写
alter table public.meetup_requests     enable row level security;

-- profiles：成员互相可见基本资料；只能改自己的，且只能改部分字段
create policy "members read profiles" on public.profiles for select to authenticated
  using (public.is_member() or id = auth.uid());
create policy "update own profile" on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());
revoke update on public.profiles from authenticated;
grant update (nickname, avatar_url, home_city_name, home_city_place_id, home_country_code,
              locale, default_review_visibility)
  on public.profiles to authenticated;
-- （没有 insert 策略：只能通过 redeem_invitation() 创建）

-- invitations：只看/建自己的码；只能修改 revoked_at 和 note（作废邀请）
create policy "read own invitations" on public.invitations for select to authenticated
  using (inviter_id = auth.uid());
create policy "create own invitations" on public.invitations for insert to authenticated
  with check (inviter_id = auth.uid() and public.is_member());
create policy "revoke own invitations" on public.invitations for update to authenticated
  using (inviter_id = auth.uid()) with check (inviter_id = auth.uid());
revoke update on public.invitations from authenticated;
grant update (revoked_at, note) on public.invitations to authenticated;

-- friendships：只能看到自己参与的关系；可以发请求，由对方接受
create policy "read own friendships" on public.friendships for select to authenticated
  using (auth.uid() in (user_a, user_b));
create policy "send friend request" on public.friendships for insert to authenticated
  with check (public.is_member() and requested_by = auth.uid()
              and auth.uid() in (user_a, user_b) and status = 'pending' and source = 'request');
create policy "respond to friend request" on public.friendships for update to authenticated
  using (auth.uid() in (user_a, user_b) and auth.uid() is distinct from requested_by)
  with check (status in ('accepted', 'blocked'));
create policy "remove friendship" on public.friendships for delete to authenticated
  using (auth.uid() in (user_a, user_b));

-- restaurants / cuisines / dishes：所有成员可见；成员可新增
create policy "members read restaurants" on public.restaurants for select to authenticated
  using (public.is_member());
create policy "members add restaurants" on public.restaurants for insert to authenticated
  with check (public.is_member() and created_by = auth.uid());

create policy "read cuisines" on public.cuisines for select to authenticated using (true);

create policy "members read dishes" on public.dishes for select to authenticated
  using (public.is_member());
create policy "members add dishes" on public.dishes for insert to authenticated
  with check (public.is_member() and created_by = auth.uid());

-- reviews：按可见范围读取；只能增删改自己的
create policy "read visible reviews" on public.reviews for select to authenticated
  using (public.can_view_content(user_id, visibility));
create policy "create own review" on public.reviews for insert to authenticated
  with check (user_id = auth.uid() and public.is_member());
create policy "update own review" on public.reviews for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "delete own review" on public.reviews for delete to authenticated
  using (user_id = auth.uid());

-- user_rankings：跟随评价可见范围；不允许直接写（只能通过 place_in_ranking）
create policy "read visible rankings" on public.user_rankings for select to authenticated
  using (public.can_view_review(review_id));

-- ranking_comparisons：只有自己能看
create policy "read own comparisons" on public.ranking_comparisons for select to authenticated
  using (user_id = auth.uid());

-- 评价子表：读跟随父评价；写只能写自己评价下的
create policy "read visible dimensions" on public.review_dimensions for select to authenticated
  using (public.can_view_review(review_id));
create policy "write own dimensions" on public.review_dimensions for all to authenticated
  using (public.owns_review(review_id)) with check (public.owns_review(review_id));

create policy "read visible taste tags" on public.taste_tags for select to authenticated
  using (public.can_view_review(review_id));
create policy "write own taste tags" on public.taste_tags for all to authenticated
  using (public.owns_review(review_id)) with check (public.owns_review(review_id));

create policy "read visible review cuisines" on public.review_cuisines for select to authenticated
  using (public.can_view_review(review_id));
create policy "write own review cuisines" on public.review_cuisines for all to authenticated
  using (public.owns_review(review_id)) with check (public.owns_review(review_id));

create policy "read visible dish ratings" on public.dish_ratings for select to authenticated
  using (public.can_view_review(review_id));
create policy "write own dish ratings" on public.dish_ratings for all to authenticated
  using (public.owns_review(review_id)) with check (public.owns_review(review_id));

create policy "read visible photos" on public.photos for select to authenticated
  using (public.can_view_review(review_id));
create policy "write own photos" on public.photos for all to authenticated
  using (user_id = auth.uid() and public.owns_review(review_id))
  with check (user_id = auth.uid() and public.owns_review(review_id));

-- wishlists：MVP 只有自己可见
create policy "own wishlist" on public.wishlists for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and public.is_member());

-- 预留表
create policy "read own taste profile" on public.user_taste_profiles for select to authenticated
  using (user_id = auth.uid());

create policy "read own meetups" on public.meetup_requests for select to authenticated
  using (auth.uid() in (from_user, to_user));
create policy "send meetup" on public.meetup_requests for insert to authenticated
  with check (from_user = auth.uid() and status = 'pending' and public.is_member());
create policy "respond meetup" on public.meetup_requests for update to authenticated
  using (auth.uid() in (from_user, to_user)) with check (auth.uid() in (from_user, to_user));

-- ---------------------------------------------------------------------
-- 16. 函数执行权限
-- ---------------------------------------------------------------------
revoke execute on function public.redeem_invitation(text, text, text)       from public, anon;
revoke execute on function public.place_in_ranking(uuid, public.ranking_bucket, uuid, uuid, jsonb) from public, anon;
revoke execute on function public.recompute_user_scores(uuid)                from public, anon;
revoke execute on function public.recompute_dimension_z(uuid)                from public, anon;
grant  execute on function public.redeem_invitation(text, text, text)       to authenticated;
grant  execute on function public.place_in_ranking(uuid, public.ranking_bucket, uuid, uuid, jsonb) to authenticated;
grant  execute on function public.recompute_user_scores(uuid)                to authenticated;
grant  execute on function public.recompute_dimension_z(uuid)                to authenticated;
grant  execute on function public.get_invitation_preview(text)               to anon, authenticated;

-- ---------------------------------------------------------------------
-- 17. Storage 存储桶与策略
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('review-photos', 'review-photos', false, 5242880, array['image/webp', 'image/jpeg', 'image/png']),
  ('avatars',       'avatars',       true,  2097152, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;

-- 评价照片：上传到自己的文件夹 {user_id}/...
create policy "upload own review photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'review-photos'
              and (storage.foldername(name))[1] = auth.uid()::text
              and public.is_member());
create policy "delete own review photos" on storage.objects for delete to authenticated
  using (bucket_id = 'review-photos' and (storage.foldername(name))[1] = auth.uid()::text);
-- 读取：自己的，或对应评价对我可见
create policy "read visible review photos" on storage.objects for select to authenticated
  using (bucket_id = 'review-photos' and (
           (storage.foldername(name))[1] = auth.uid()::text
           or exists (select 1 from public.photos p
                       where p.storage_path = storage.objects.name
                         and public.can_view_review(p.review_id))));

-- 头像：公开读取；只能写自己的文件夹
create policy "upload own avatar" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "update own avatar" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "delete own avatar" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

-- ---------------------------------------------------------------------
-- 18. 菜系初始数据
-- ---------------------------------------------------------------------
insert into public.cuisines (slug, name_zh, name_en) values
  ('chinese', '中餐', 'Chinese'), ('japanese', '日料', 'Japanese'), ('korean', '韩餐', 'Korean'),
  ('southeast_asian', '东南亚菜', 'Southeast Asian'), ('indian', '印度菜', 'Indian'),
  ('western', '西餐', 'Western'), ('middle_eastern', '中东菜', 'Middle Eastern'),
  ('latin_american', '拉美菜', 'Latin American'), ('african', '非洲菜', 'African'),
  ('cafe_dessert', '咖啡甜品', 'Café & Dessert'), ('bar', '酒吧小食', 'Bar & Snacks'),
  ('fast_food', '快餐', 'Fast Food'), ('vegetarian', '素食', 'Vegetarian');

insert into public.cuisines (slug, name_zh, name_en, parent_id)
select v.slug, v.name_zh, v.name_en, p.id
from (values
  ('sichuan',    '川菜',      'Sichuan',      'chinese'),
  ('hunan',      '湘菜',      'Hunan',        'chinese'),
  ('cantonese',  '粤菜',      'Cantonese',    'chinese'),
  ('dim_sum',    '早茶点心',  'Dim Sum',      'chinese'),
  ('hotpot',     '火锅',      'Hot Pot',      'chinese'),
  ('noodles',    '面食',      'Noodles',      'chinese'),
  ('bbq_skewers','烧烤串串',  'BBQ & Skewers','chinese'),
  ('taiwanese',  '台湾菜',    'Taiwanese',    'chinese'),
  ('northeastern','东北菜',   'Dongbei',      'chinese'),
  ('jiangzhe',   '江浙菜',    'Jiangzhe',     'chinese'),
  ('sushi',      '寿司',      'Sushi',        'japanese'),
  ('ramen',      '拉面',      'Ramen',        'japanese'),
  ('izakaya',    '居酒屋',    'Izakaya',      'japanese'),
  ('korean_bbq', '韩式烤肉',  'Korean BBQ',   'korean'),
  ('thai',       '泰国菜',    'Thai',         'southeast_asian'),
  ('vietnamese', '越南菜',    'Vietnamese',   'southeast_asian'),
  ('malaysian_singaporean', '马来/新加坡菜', 'Malaysian & Singaporean', 'southeast_asian'),
  ('italian',    '意大利菜',  'Italian',      'western'),
  ('french',     '法餐',      'French',       'western'),
  ('american',   '美式',      'American',     'western'),
  ('steakhouse', '牛排',      'Steakhouse',   'western'),
  ('pizza',      '披萨',      'Pizza',        'western'),
  ('brunch',     '早午餐',    'Brunch',       'western'),
  ('mexican',    '墨西哥菜',  'Mexican',      'latin_american'),
  ('seafood',    '海鲜',      'Seafood',      null)
) as v(slug, name_zh, name_en, parent_slug)
left join public.cuisines p on p.slug = v.parent_slug;
