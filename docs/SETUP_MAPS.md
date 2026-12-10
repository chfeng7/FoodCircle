# 配置 Google 地图（模块 3）

用 Google Maps Platform 来显示地图、搜索餐厅和选城市。大约 20 分钟，只需做一次。

中国大陆的店在 Google 上很少，而且在中国大陆不翻墙打不开 Google。
需要的话，可以再配置高德（见 [SETUP_AMAP.md](SETUP_AMAP.md)），两家会同时启用，页面上可以切换。

下面写的是英文界面上的按钮名，括号里是中文界面上的名字。

## 费用：每个功能每月有免费次数

绑定信用卡以后，每个功能**单独**计算每月免费次数，超出部分才收费：

| 本项目用到的功能 | 什么时候调用 | 每月免费 | 超出后 |
|---|---|---|---|
| 地图加载（Dynamic Maps） | 每打开一次首页地图 | 10,000 次 | $7 / 1000 次 |
| 搜索联想（Autocomplete Requests） | 搜店、搜城市时，每次输入停顿后 | 10,000 次 | $2.83 / 1000 次 |
| 地点详情，Enterprise 档 | 每**新建**一家店时，服务器核对一次店的资料 | 1,000 次 | $20 / 1000 次 |
| 地点详情，Pro 档 | 每选一次"所在城市" | 5,000 次 | $17 / 1000 次 |

价格来自 [Google 官方价目表](https://developers.google.com/maps/billing-and-pricing/pricing)（2026 年 11 月查的），以官方为准。

朋友圈子的用量远低于这些免费次数。还有两点要知道：
- **预算提醒只发邮件，不会停止扣费**，而且账单数据可能延迟最多 48 小时。
- 真正能防止扣费的是第 6 步的**每日上限**。到了上限，这个功能当天停用，第二天（美国太平洋时间零点）恢复，期间不会扣钱。

---

## 0. 先运行数据库迁移 4（如果还没运行）

不运行的话，添加餐厅会提示"添加失败，请稍后再试"。

1. 打开 Supabase → 左侧 **SQL Editor** → **New query**。
2. 打开 [`supabase/migrations/20261201000000_place_provider.sql`](../supabase/migrations/20261201000000_place_provider.sql)，全选（`Ctrl+A`）并复制。
3. 粘贴到 SQL Editor，点 **Run**。看到 `Success. No rows returned` 就成功了。

## 1. 确认项目和结算账号

1. 打开 <https://console.cloud.google.com/>，在页面顶部的项目下拉框里选好项目。
   - 如果你是从 Google Maps Platform 的注册页进来的，Google 可能新建了一个项目（例如 `My First Project`）。
     用哪个项目都可以，只要下面的 API、key、结算都在**同一个项目**里。
2. 左侧菜单 **Billing（结算）**：确认显示了这个项目关联的结算账号。
   - 如果提示没有结算账号，点 **Link a billing account（关联结算账号）**，按提示操作。绑卡需要你自己完成。

## 2. 启用两个 API

分别打开下面两个链接，确认顶部选的是你的项目，然后点 **Enable（启用）**。
如果按钮显示 **Manage（管理）**，说明已经启用了。

- **Maps JavaScript API**（显示地图）：<https://console.cloud.google.com/apis/library/maps-backend.googleapis.com>
- **Places API (New)**（搜索餐厅、选城市）：<https://console.cloud.google.com/apis/library/places.googleapis.com>
  - 一定要用名字带 **(New)** 的这个。旧版的 "Places API" 本项目不用。

Google 注册流程可能还顺带启用了很多别的地图 API，不用管。下面会把 key 限制成只能用这两个。

## 3. 创建"浏览器 key"

这个 key 会出现在网页代码里，任何人都能看到，所以**必须加限制**。

1. 打开 **APIs & Services → Credentials（API 和服务 → 凭据）**：<https://console.cloud.google.com/apis/credentials>
2. 如果列表里已经有 Google 自动生成的 key（名字类似 `Maps Platform API Key` 或 `API key 1`），
   **直接点它的名字进入编辑页**，把它用作浏览器 key。
   如果没有，就点顶部 **+ Create credentials（创建凭据）→ API key（API 密钥）**。
   - 如果创建时的面板里可以直接填名字和限制，就在面板里填；否则先创建，再点 key 的名字进入编辑页。
3. 在编辑页里填写：
   - **Name（名称）**：`FoodCircle browser`
   - **Application restrictions（应用限制）**：选 **Websites（网站）**。
     点 **Add（添加）**，输入下面这行，然后点 **Done（完成）**：
     ```
     http://localhost:3000/*
     ```
     - 如果要用手机连同一个 Wi-Fi 测试，再加一行 `http://你电脑的局域网IP:3000/*`，例如 `http://192.168.1.23:3000/*`。
     - 上线时再加 `https://你的域名/*`（模块 7）。
   - **API restrictions（API 限制）**：选 **Restrict key（限制密钥）**。在下拉框里只勾选下面两个，然后点 **OK（确定）**：
     - **Maps JavaScript API**
     - **Places API (New)**
4. 点页面底部 **Save（保存）**。新设置最多 5 分钟后生效。
5. 回到凭据列表，在这个 key 那一行点 **Show key（显示密钥）**，复制。它以 `AIza` 开头。
   第 7 步要把它填进 `.env.local`。

## 4. 创建"服务器 key"

这个 key 只在服务器上用，不会出现在网页里。用途是：添加餐厅时，服务器向 Google 核对店名、地址和坐标，防止有人伪造数据。

1. 在同一个凭据页再点 **+ Create credentials → API key**，然后进入它的编辑页：
   - **Name**：`FoodCircle server`
   - **Application restrictions**：选 **None（无）**。
     原因是服务器的 IP 不固定（现在是你的电脑，上线后是 Vercel）。
     这个 key 靠三点保证安全：只放在服务器代码里、只能调用 Places API (New)、受第 6 步的每日上限约束。
   - **API restrictions**：选 **Restrict key**，**只**勾选 **Places API (New)**。
   - 点 **Save**。
2. 用 **Show key** 复制这个 key。第 7 步要用。

> **浏览器 key 和服务器 key 必须是两个不同的 key。**
> 浏览器 key 限制了网站，Google 会拒绝来自服务器的请求，添加餐厅就会失败。

## 5. 创建 Map ID（建议做；跳过也能用）

彩色的餐厅图钉需要 Map ID。如果不填，开发时会用 Google 示例里的测试 ID（`DEMO_MAP_ID`），也能正常显示。上线前最好换成自己的。

1. 左侧菜单 **Google Maps Platform → Map Management（地图管理）** → **Create map ID（创建地图 ID）**。
2. 填写：
   - **Name**：`FoodCircle`
   - **Map type（地图类型）**：选 **JavaScript**，再选 **Vector（矢量）**。
3. 点 **Save**，复制页面上显示的 **Map ID**。它不是秘密。

## 6. 防止意外扣费（强烈建议）

> **如果你用的是 Google Cloud 免费试用（$300 赠金，90 天）：**
> - 试用期间 Google 不会扣你的卡。
> - 赠金用完或 90 天到期后，地图和搜索会**停止工作**，不会开始扣费。
>
> 所以试用期内可以先不做这一步。但要注意两点：
> - 到期后要升级成付费账号，才能继续用地图。
> - 在点 **Activate（激活）** 升级之前，**一定要先做 6.1**。
>
> 想确认自己是不是还在试用期：打开 **Billing → Overview（概览）**，如果显示 Free trial account，旁边还有 Activate 按钮，就说明还在试用期。
> 来源：[Google 官方说明](https://cloud.google.com/free/docs/free-cloud-features)。

### 6.1 设每日上限（这一步才是真正防扣费的）

左侧菜单 **Google Maps Platform → Quotas（配额）**，在顶部的 API 下拉框里选择 API。
在表格里找到对应的项，点右边的 ✏️ 编辑，填入新值并保存（可能叫 **Submit request**）。

| API | 找名字里带 **per day** 的项 | 建议上限 | 为什么 |
|---|---|---|---|
| Maps JavaScript API | 地图加载次数，名字类似 `Map loads per day` | `300` | 10,000 ÷ 31 天 ≈ 322 |
| Places API (New) | 自动补全（Autocomplete）相关的 | `300` | 10,000 ÷ 31 ≈ 322 |
| Places API (New) | 地点详情（GetPlace / Place Details）相关的 | `30` | 1,000 ÷ 31 ≈ 32 |

- 每天最多新建约 30 家店，朋友之间够用了。真不够时再调高。
- 如果某个 API 只有 **per minute（每分钟）** 的项、没有 per day 的，那个 API 就跳过，靠预算提醒和"服务器 key 不公开"来保护。

### 6.2 设预算提醒

1. 左侧菜单 **Billing（结算）→ Budgets & alerts（预算和提醒）→ Create budget（创建预算）**。
2. 填写：
   - 范围选这个项目。
   - 金额选 **Specified amount（指定金额）**，填 `5`（美元）。
   - 提醒比例保持 50% / 90% / 100%。
3. 点 **Finish（完成）**。之后用量超过这些比例时，Google 会给你发邮件。

## 7. 填写 `.env.local` 并重启

1. 用编辑器打开项目根目录的 `.env.local`，找到下面几行，在 `=` 后面粘贴值：
   ```
   NEXT_PUBLIC_MAP_PROVIDER=google
   NEXT_PUBLIC_GOOGLE_MAPS_API_KEY=第 3 步的浏览器 key
   NEXT_PUBLIC_GOOGLE_MAP_ID=第 5 步的 Map ID（没做第 5 步就留空）
   GOOGLE_PLACES_SERVER_KEY=第 4 步的服务器 key
   ```
   - 第一行如果是 `amap`，改成 `google`。
   - 值的前后不要加引号，`=` 两边也不要有空格。
   - key 只填在这里，**不要发到聊天里**。
2. 保存文件。
3. 在运行 `npm run dev` 的终端按 `Ctrl+C` 停掉它，再重新运行 `npm run dev`。环境变量只在启动时读取。

## 8. 测试

1. 打开 <http://localhost:3000>，首页应该显示 Google 地图。
2. 测选城市：右上角头像 → 设置 → **所在城市** → **更换** → 输入 `Vancouver`，选中候选项，然后点 **保存**。
   用 Google 时，城市名统一存成英文。
3. 测打卡：
   1. 首页右下角点 **＋ 打卡**。
   2. 点 📍，允许浏览器定位，搜附近一家店，选中。
   3. 选同桌的朋友（可以不选），点 **📍 打卡**。
   4. 页面会跳到这家店。点 **在 Google 地图中打开**，应该打开 Google 地图上的同一家店。
4. 回到首页，地图上应该有这家店的图钉，点它会弹出卡片。

## 9. 常见问题

先按 `F12` 打开浏览器的 **Console（控制台）**，看有没有红色报错。

| 现象 / 报错 | 原因和解决办法 |
|---|---|
| `RefererNotAllowedMapError` | 第 3 步的网站限制没写对（应为 `http://localhost:3000/*`），或者刚保存还没生效。等 5 分钟再试。 |
| `ApiNotActivatedMapError` | 第 2 步没启用 Maps JavaScript API。 |
| `ApiTargetBlockedMapError` | 浏览器 key 的 API 限制里没勾选 Maps JavaScript API。 |
| `BillingNotEnabledMapError` | 这个项目没关联结算账号（第 1 步）。 |
| `InvalidKeyMapError` | key 填错了：多了空格或引号，或者复制得不完整。 |
| 地图正常，但搜不到任何店，Console 里有 `Places API (New) has not been used…` 或 `403` | 第 2 步没启用 Places API (New)，或者浏览器 key 的 API 限制里没勾选它。 |
| 搜到店，选中后提示 "Google 上找不到这家店的资料" | 服务器 key 有问题。运行 `npm run dev` 的终端会打印 `[fetchPlaceDetails] 403 …`。检查第 4 步，确认两个 key 没有填反。 |
| 提示 "服务器还没配置 Google key" | `.env.local` 里没填 `GOOGLE_PLACES_SERVER_KEY`，或者改完没有重启。 |
| 提示 "添加失败，请稍后再试" | 多半是第 0 步的迁移 4 还没运行。 |
| 页面显示 "地图还没配置" | `.env.local` 没保存，或者改完没有重启。 |

## 10. 上线前（模块 7）

- 在 Vercel 的 Environment Variables 里填同样的 4 个变量。
- 在浏览器 key 的网站限制里加上线上域名 `https://你的域名/*`。
- 创建自己的 Map ID，不再用 `DEMO_MAP_ID`。
