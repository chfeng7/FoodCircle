# FoodCircle 架构设计（第一阶段 MVP，预留第二/三阶段）

> 状态：**草案，等待确认**。确认后才开始写应用代码。
> 数据库 schema 见 [`supabase/migrations/20261128000000_init_schema.sql`](../supabase/migrations/20261128000000_init_schema.sql)。

---

## 1. 整体架构

```
手机浏览器 (PWA, 移动端优先)
   │
   ▼
Next.js 15 (App Router) on Vercel
   ├─ Server Components：读数据（带用户登录态，RLS 自动过滤）
   ├─ Server Actions：写数据（评价、上传、邀请）
   ├─ /api/places/*：代理 Google Places（隐藏服务端 API Key、做去重）
   └─ next-intl：中 / 英双语（默认中文）
   │
   ▼
Supabase
   ├─ Auth：Google（+ 可选 Apple）OAuth，不做密码
   ├─ PostgreSQL：所有业务表 + Row Level Security（权限的唯一真相来源）
   │     └─ 数据库函数 (RPC)：兑换邀请码、排名插入、分数换算、z-score
   └─ Storage：review-photos（私有桶，按评价可见范围控制读取）
               avatars（公开桶）

Google Maps Platform
   ├─ Maps JavaScript API：地图 + pin
   └─ Places API (New)：餐厅搜索 Autocomplete + Place Details
```

**核心原则：权限全部放在数据库（RLS）里。** 前端/服务端代码就算写错，也不会泄露别人看不到的评价。

### 主要依赖

| 用途 | 库 |
|---|---|
| Supabase 客户端（含 SSR cookie 登录态） | `@supabase/supabase-js`, `@supabase/ssr` |
| 地图 | `@vis.gl/react-google-maps` |
| 多语言 | `next-intl` |
| 图片前端压缩 | `browser-image-compression`（转 WebP，长边 1600px，约 300KB） |
| 表单校验 | `zod` |
| UI | Tailwind CSS（+ 少量自写组件，不引入重型组件库） |

### 页面路由

| 路由 | 说明 |
|---|---|
| `/invite/[code]` | 邀请落地页："XX 邀请你加入"，然后跳转登录 |
| `/login`, `/auth/callback` | OAuth 登录与回调；回调里兑换邀请码、创建资料 |
| `/onboarding` | 首次登录：昵称、头像、所在城市 |
| `/` | 地图首页（国家/城市筛选、pin） |
| `/review/new` | 评价流程（分步骤） |
| `/r/[id]` | 餐厅详情页 |
| `/u/[id]` | 个人主页（排行榜、足迹地图、评价列表） |
| `/wishlist` | 想去清单 |
| `/settings` | 资料、语言、默认可见范围、我的邀请码 |

---

## 2. 关键设计决策

### 2.1 邀请制 + 关系网
- `invitations` 每个码可设使用次数和过期时间。
- 新用户流程：打开 `/invite/ABCD1234` → 码存入 cookie → Google 登录 → 回调调用数据库函数 `redeem_invitation()`：
  校验码 → 创建 `profiles` 行（记录 `invited_by`）→ **自动和邀请人成为好友**（写入 `friendships`）。
- 没有资料（profile）的登录用户在 RLS 下**什么都看不到**，所以"绕过邀请直接用 Google 登录"没有意义。
- 第一个用户（你）不需要邀请码：数据库里还没有任何成员时，`redeem_invitation()` 允许直接创建。
- "朋友的朋友"直接由 `friendships` 计算（两跳），不需要额外存储。

### 2.2 对比式排名 → 0–10 分（核心）

为了 30 秒内完成，又让分数不挤在一起，分两步：

1. **先选档**（1 次点击）：😋 好吃 / 😐 一般 / 😣 不行
   每档对应一个分数区间：好吃 6.5–10，一般 3.5–6.5，不行 0–3.5。
2. **档内二分比较**：从同一档里挑中间那家问"比它好还是差？"，不断折半，最多问 **5 次**
   （档内 31 家以内能精确定位；更多时取近似位置，可以以后再微调）。

换算：某档有 k 家店，排第 i 名（1 = 最好）的分数 = `下限 + (上限 − 下限) × (k − i + 1) / (k + 1)`。
- 每次插入新店后，数据库函数 `recompute_user_scores()` 重新计算该用户所有店的分数、总排名和 z-score。
- 排序键用浮点数 `sort_key`，新店插在两家之间取中点，不需要挪动其他行；每次重算时再规整为 1..k。
- 每一次"更好/更差"的比较都记录在 `ranking_comparisons`——这是很宝贵的**成对偏好数据**，第三阶段可以直接用来训练推荐模型。

### 2.3 分数标准化
- `user_rankings.score_raw`：0–10 原始分；`score_z`：该用户所有分数的 z-score（≥5 条评价才计算，太少不稳定）。
- `review_dimensions`（口味/性价比/环境/服务，1–5 分，可选）也同时存 `score_raw` 和 `score_z`。
- MVP 的餐厅综合分先用原始分平均；以后可以切换成"z-score 平均再映射回 0–10"，数据都已经在了。

### 2.4 口味标签结构化
- `taste_tags`：每条评价 × 每个口味维度一行，值统一为 **0–4 档**（方便将来直接组成向量）：
  | 维度 | 0 | 2 | 4 |
  |---|---|---|---|
  | 辣度 spiciness | 不辣 | 中辣 | 特辣 |
  | 咸淡 saltiness | 很淡 | 适中 | 很咸 |
  | 甜度 sweetness | 不甜 | 适中 | 很甜 |
  | 油腻 oiliness | 清爽 | 适中 | 很油 |
  | 份量 portion | 很少 | 正常 | 很大 |
- 菜系：`cuisines` 字典表（中英文名，支持父子层级，如 川菜 → 中餐），评价通过 `review_cuisines` 多选关联。
- 注意含义：标签描述的是**这家店的客观特征**；第二阶段把"店的特征 × 这个人给的标准化分数"结合，才得到"这个人喜欢什么"。这样即使大家在不同国家、从没去过同一家店，也能比较口味。

### 2.5 隐私与可见范围
- 每条评价有 `visibility`：`friends` / `friends_of_friends`（默认）/ `all_members`。
- 评价的所有子数据（维度分、口味标签、菜品评价、照片、排名分数）都**跟随父评价的可见范围**。
- 照片存在**私有**存储桶，读取时数据库检查对应评价是否可见，前端用签名 URL 显示。
- 餐厅本身（名字、地址、坐标）所有成员可见；但地图上只显示**你能看到至少一条评价**的餐厅，综合分也只用你能看到的评价计算（视图 `restaurant_pins` 使用 `security_invoker`，自动套用 RLS）。
  → 不同人看到的综合分可能略有不同，这是隐私设置的必然结果。

### 2.6 一人一店一条评价
- MVP 中 `reviews` 对 (用户, 餐厅) 唯一；再去吃一次就编辑原评价（排名也可以重新比较）。
- 以后如需"多次到访记录"，加一张 `visits` 表即可，不影响现有结构。

### 2.7 价位
只存 `$`–`$$$$`（1–4），不存金额，避免多国货币问题。

---

## 3. 数据表一览

| 表 | 作用 |
|---|---|
| `profiles` | 用户资料（对应需求中的 users；Supabase 的 `auth.users` 管登录，这张表管业务资料） |
| `invitations` | 邀请码；`profiles.invited_by` 记录谁邀请了谁 |
| `friendships` | 好友关系（邀请自动成为好友；也支持成员之间发好友请求） |
| `restaurants` | 餐厅，`google_place_id` 唯一去重 |
| `cuisines` | 菜系字典（中英双语，已内置常见菜系） |
| `reviews` | 评价主表：会不会再去、必吃/踩雷、价位、评论、可见范围 |
| `user_rankings` | 每个用户的个人排序 + 0–10 分 + z-score |
| `ranking_comparisons` | 每次两两比较的记录（未来训练数据） |
| `review_dimensions` | 分维度打分（口味/性价比/环境/服务） |
| `taste_tags` | 结构化口味标签（0–4） |
| `review_cuisines` | 评价 × 菜系 |
| `dishes` | 菜品（每家店内按名字去重） |
| `dish_ratings` | 某次评价里点的菜：好吃/一般/踩雷 |
| `photos` | 照片（可关联到具体菜品） |
| `wishlists` | 想去清单（`share_for_matching` 预留给第三阶段"清单重合提醒"） |
| 视图 `restaurant_pins` | 地图 pin + 综合分 + 必吃/踩雷数 + 会再去比例 |

**为后续阶段预留（本次只建空表，不写功能）：**

| 表 | 阶段 | 作用 |
|---|---|---|
| `user_taste_profiles` | 二 | 用户口味向量（pgvector）、菜系偏好 |
| `user_similarities` | 二/三 | 两两口味相似度、共同好友数（后台任务计算，用户不能直接读） |
| `meetup_requests` | 三 | 约饭邀请，必须对方接受 |

已提供函数 `mutual_friend_count(other)` 用于第三阶段显示共同好友数。

---

## 4. 评价流程（手机端，目标 30 秒）

1. **找店**：搜索框（Google Places 自动补全，优先显示附近），已有的店直接选中。
2. **选档**：😋 / 😐 / 😣 三个大按钮。
3. **比较**：屏幕上下两张卡片"这家 vs 你吃过的 XX"，点更好的那张；0–5 次。
4. **快速标签**（一屏）：会不会再去（3 个按钮）、🔥必吃 / 💣踩雷、价位 $–$$$$ → **到这一步已可保存**。
5. **可选补充**（可跳过）：拍照/选图、口味滑块、菜系、点了哪些菜、维度分、文字评论、可见范围。

所有按钮放在屏幕下半部分，方便单手操作。

---

## 5. 需要你确认的问题

1. **地图用 Google Maps 还是 Mapbox？**
   我建议 **Google Maps**：餐厅搜索本来就用 Google Places，而 Google 的条款要求 Places 数据显示在 Google 地图上；一套 API Key、一个账单，更简单。
   另外 Google 条款对"长期缓存 Places 数据"有限制（`place_id` 可永久存，坐标等原则上要定期刷新）。我在 `restaurants` 表里留了 `place_data_refreshed_at`，以后可以加定期刷新任务。私人小圈子使用量很小，免费额度通常够用。
2. **Apple 登录**需要 Apple 开发者账号（每年 99 美元）。建议先只做 Google 登录，以后再加 Apple（代码结构上预留）。
3. **一人一店一条评价**（再去时编辑）可以吗？
4. **评价默认可见范围**设为"好友的好友"可以吗？（每条可改，个人设置里也能改默认值）
5. **成员资料**（昵称、头像、城市）是否对所有成员可见？我目前是这样设计的，因为"所有成员可见"的评价需要显示作者。

---

## 6. 实现顺序（确认后按模块逐步进行）

1. 项目脚手架 + Supabase 连接 + 多语言 + `.env.example`
2. 邀请制登录 + Onboarding + 个人资料
3. 地图首页 + 添加餐厅（Places 搜索、去重）
4. 评价流程（排名比较 → 标签 → 照片上传）
5. 餐厅详情页
6. 个人主页（排行榜、足迹地图、评价列表）+ 想去清单
7. 部署到 Vercel（步骤文档）

每个模块完成后会说明本地运行和测试方法。
