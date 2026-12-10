-- =====================================================================
-- 允许"手动添加"的店（2026-12-02）
--
-- 地图服务里搜不到的店（新开的、小店、路边摊……），成员可以自己填店名、在地图上选位置添加：
--   place_provider = 'manual'
--   place_id       = 随机生成的 id（不对应任何地图服务）
--   lat / lng      = 在高德地图上选的点（中国境内是 GCJ-02，和高德的店一致）
--
-- 运行方式：Supabase Dashboard → SQL Editor 粘贴整份运行（只需运行一次）。
-- 前提：已运行之前的四份迁移。
-- =====================================================================

-- 1. 删掉旧的"地点来源只能是 google / amap"的检查（不管它叫什么名字）
do $$
declare c record;
begin
  for c in
    select conname
    from pg_constraint
    where conrelid = 'public.restaurants'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%place_provider%'
  loop
    execute format('alter table public.restaurants drop constraint %I', c.conname);
  end loop;
end $$;

-- 2. 新的检查：多一种 manual
alter table public.restaurants
  add constraint restaurants_place_provider_check
  check (place_provider in ('google', 'amap', 'manual'));

comment on column public.restaurants.place_provider is
  '地点来源：google / amap = 地图服务里的地点；manual = 成员手动添加（坐标是在高德地图上选的点，中国境内是 GCJ-02）';
