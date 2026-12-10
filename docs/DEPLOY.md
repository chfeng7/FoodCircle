# 发布 FoodCircle 到 Vercel

本文记录 Vercel 部署方式。为自己的实例配置正式域名，并在 Supabase 中登记对应的 `https://你的域名/auth/callback`。

## 1. 确认 Supabase 项目

沿用原来的 Supabase 项目可以保留已有的账号、评价和收藏。新数据库按 README 的顺序执行全部迁移。已有数据库只补未执行的迁移，手动选点加店依赖 `20261202000000_manual_places.sql`。[迁移清单](../README.md#3-创建-supabase-项目)

如果前四份迁移已执行，可在 SQL Editor 运行下列只读查询检查第五份。返回的来源约束应包含 `google`、`amap` 和 `manual`。

```sql
select pg_get_constraintdef(oid)
from pg_constraint
where conrelid = 'public.restaurants'::regclass
  and conname = 'restaurants_place_provider_check';
```

## 2. 关联 Vercel 项目

在包含 `package.json` 的目录执行以下命令。登录后选择你管理的 Vercel 账号或团队，关联现有项目或新建一个。框架选 **Next.js**，根目录使用当前目录，Node.js 选 **24.x**（本项目已在 24.x 验证），采用默认构建及输出设置。[Vercel 项目关联说明](https://vercel.com/docs/cli/link)

```powershell
npx vercel login
npx vercel link
```

在项目的 **Settings → Domains** 查看正式域名。在 **Settings → Environment Variables** 选择 **Production** 并填写实际使用的变量。[项目变量模板](../.env.example)

| 用途 | 变量 |
|---|---|
| 网站与登录 | `NEXT_PUBLIC_SITE_URL` 填带 `https://` 的正式网址。`NEXT_PUBLIC_SUPABASE_URL` 和 `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` 取自已有 Supabase 项目。 |
| 高德 | `NEXT_PUBLIC_AMAP_KEY` 配 Web 端 JS API Key，`AMAP_SECURITY_CODE` 配对应的安全密钥。已开通世界地图时才将 `NEXT_PUBLIC_AMAP_WORLD_MAP` 设为 `true`。 |
| Google 地图 | `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`、`NEXT_PUBLIC_GOOGLE_MAP_ID`、`GOOGLE_PLACES_SERVER_KEY`。仅使用高德时可设 `GOOGLE_MAPS_ENABLED=false`。 |
| 默认地图与可选登录 | 两家地图都启用时，用 `NEXT_PUBLIC_MAP_PROVIDER` 选择 `amap` 或 `google`。Apple 登录仅在 Supabase 开通对应登录方式后设置 `NEXT_PUBLIC_ENABLE_APPLE_LOGIN=true`。 |

## 3. 配置正式域名

- 在 Supabase 的 **Authentication → URL Configuration** 将 **Site URL** 设为正式网站地址，并在 **Redirect URLs** 添加精确地址 `https://你的域名/auth/callback`。仍需本地开发时保留 localhost 回调。[Supabase 登录跳转说明](https://supabase.com/docs/guides/auth/redirect-urls)
- 使用 Google 登录时，在 OAuth 客户端加入正式网站来源，授权重定向 URI 使用 Supabase 提供的 `https://项目编号.supabase.co/auth/v1/callback`。使用邮箱登录时，按项目现有设置核对邮件发送和验证码模板。[登录配置](SETUP_AUTH.md)
- Google 地图浏览器 Key 的网站限制加入 `https://你的域名/*`。高德 Web Key 的域名白名单加入正式域名。[Google 地图设置](SETUP_MAPS.md) · [高德设置](SETUP_AMAP.md)

## 4. 发布和验收

```powershell
npm run typecheck
npm run build
npx vercel deploy --prod
```

最后一条命令将代码发布到关联项目的正式域名。以后更新公开环境变量时，重新部署使新值进入浏览器构建。[Vercel 发布说明](https://vercel.com/docs/cli/deploy)

用无痕窗口打开正式域名，确认首页跳转到登录，完成登录后回到同一域名。若是全新数据库，先用自己的账号完成首位成员注册，再把网址发给朋友。用成员账号搜索餐厅和手动选点加店，打卡、发布评价并查看详情。收藏后打开「想去清单」，刷新并取消收藏，检查详情页和清单状态同步。最后用受邀的第二个账号检查朋友的个人主页和盲评可见范围。
