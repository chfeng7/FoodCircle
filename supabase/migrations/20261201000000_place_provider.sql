-- =====================================================================
-- 餐厅地点来源通用化：同时支持 Google 地图和高德地图（2026-12-01）
--
-- 之前 restaurants 表用 google_place_id 去重。改成：
--   place_provider：地点来自哪家地图（'google' / 'amap'）
--   place_id      ：该地图里的地点 id
--   去重规则：同一家地图、同一个 id 只能有一条
--
-- 运行方式：Supabase Dashboard → SQL Editor 粘贴整份运行（只需运行一次）。
-- 前提：已运行之前的三份迁移。
-- =====================================================================

-- 1. 改列名（这时表里应该还没有餐厅；即使有，数据也会原样保留）
alter table public.restaurants rename column google_place_id    to place_id;
alter table public.restaurants rename column google_types       to place_types;
alter table public.restaurants rename column google_price_level to place_price_level;

-- 2. 新增"地点来源"列。已有的数据都来自 Google；之后新增时必须写明来源
alter table public.restaurants
  add column place_provider text not null default 'google'
  check (place_provider in ('google', 'amap'));
alter table public.restaurants alter column place_provider drop default;

-- 3. 去重规则：原来只按 google_place_id 唯一 → 改为 (来源, id) 唯一
alter table public.restaurants drop constraint restaurants_google_place_id_key;
alter table public.restaurants
  add constraint restaurants_place_key unique (place_provider, place_id);

comment on column public.restaurants.place_id is
  '地图服务里的地点 id（Google place id 或高德 POI id）。高德在中国境内的坐标是 GCJ-02，境外是 WGS-84';

-- 4. 地图 pin 视图引用了旧列名，重建（内容和上一版相同，只是列名变化）
drop view if exists public.restaurant_pins;
create view public.restaurant_pins with (security_invoker = true) as
select
  r.id, r.place_provider, r.place_id, r.name, r.formatted_address,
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

grant select on public.restaurant_pins to authenticated;
grant all on public.restaurant_pins to service_role;
