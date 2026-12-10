-- =====================================================================
-- 补充表权限（2026-11-29）
--
-- 新的 Supabase 项目默认不再自动把 public 下的表开放给"已登录用户"(authenticated)。
-- 不授权的话，网站读任何表都会报 permission denied（例如读不到自己的资料，
-- 导致 onboarding 后一直被送回填资料页）。
--
-- 安全性不变：每张表都开启了 RLS，谁能看/改哪一行仍由第一份迁移里的策略决定。
-- 未登录用户 (anon) 依旧不能直接读任何表（只能调用 get_invitation_preview）。
-- =====================================================================

grant usage on schema public to authenticated, service_role;

-- 已登录用户：表和视图的增删查改（具体行仍受 RLS 限制）
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- 后台服务（以后的定时任务 / 推荐算法用）：完全权限，它本身会绕过 RLS
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;

-- 重新收紧"只能改部分字段"的两张表（上面的整表 update 授权会覆盖掉列级限制）
revoke update on public.profiles from authenticated;
grant update (nickname, avatar_url, home_city_name, home_city_place_id, home_country_code,
              locale, default_review_visibility)
  on public.profiles to authenticated;

revoke update on public.invitations from authenticated;
grant update (revoked_at, note) on public.invitations to authenticated;

-- 以后新建的表也自动授权（同样要记得给新表开 RLS）
alter default privileges in schema public
  grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public
  grant usage, select on sequences to authenticated;
alter default privileges in schema public
  grant all on tables to service_role;
alter default privileges in schema public
  grant all on sequences to service_role;
