# FoodCircle

只属于朋友和"朋友的朋友"的餐厅评价地图。架构与设计决策见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。

本仓库采用 [MIT 许可证](LICENSE)，包含应用源码、数据库迁移、配置示例和测试。首次安装请按下方步骤创建空库并配置登录、存储和地图服务。

## 在这台 Windows 电脑上试评一餐

双击项目根目录的 [启动本地评分测试.cmd](启动本地评分测试.cmd)，浏览器会打开 [测试账号入口](http://127.0.0.1:3183/)。先选小林，再选阿青，可以分别给同一顿饭评分。另记一餐可以继续试。测试数据仅保存在这台电脑上。

运行文件在 `%LOCALAPPDATA%\FoodCircle\meal-preview-v1`。首次从原测试环境重启时，启动器会把已关闭的测试库复制到这里，之后点评保存在其 `meal-preview\pgdata` 子目录。评分规则和测试方法见 [评分说明](docs/SCORING.md)。

## 开发进度

| 模块 | 状态 |
|---|---|
| 1. 项目脚手架 + Supabase 连接 + 中英双语 | ✅ |
| 2. 邀请制登录 + 个人资料（配置步骤：[docs/SETUP_AUTH.md](docs/SETUP_AUTH.md)） | ✅ |
| 3. 地图 + 打卡新店（[Google 配置](docs/SETUP_MAPS.md)、[高德配置](docs/SETUP_AMAP.md)） | Google 已测试。本地浏览器已验证高德搜店、拖动选点和地址回填，手动加店已写入本地测试数据。正式域名的地图白名单待上线后验证。 |
| 4. 每餐问答评价 | 同桌共享菜单，各自给菜评分或推荐。三道问答与口味、环境、服务、卫生星级共同生成个人用餐评分。地图显示食友综合评分，口味数据足够时店铺详情也显示个人估分。 |
| 5. 餐厅详情页（照片墙、平均分 + 圈子分和城市排名、菜品口碑、分项评分、口味标签、好友评价置顶、分享） | ✅ 代码完成，等你测试 |
| 6. 个人主页 + 想去清单 | 已完成。本地浏览器使用测试账号验证了个人榜筛选、访客可见范围、收藏移除和分页。 |
| 7. 部署 | 旧版使用过 Vercel。这个版本保留了 [Vercel 配置说明](docs/DEPLOY.md)，自有服务器部署待验证。 |

## 目录结构

```
messages/            中文 / 英文翻译文本（zh.json, en.json）
docs/                架构文档
supabase/migrations/ 数据库建表 SQL
src/
  app/               页面（Next.js App Router：每个文件夹 = 一个网址）
  components/        可复用的界面组件
  i18n/              多语言配置
  lib/supabase/      连接 Supabase 的工具（浏览器端 / 服务端 / 登录刷新）
  proxy.ts           每个请求先经过这里（刷新登录状态）
```

## 第一次本地运行

### 1. 准备工具
- Node.js 22 或更高版本（`node -v` 检查；当前 Supabase SDK 要求至少 22）

### 2. 安装依赖
```powershell
npm install
```

### 3. 创建 Supabase 项目
1. 打开 <https://supabase.com/dashboard>，新建一个项目（Region 选离大多数朋友近的，例如 US West）。
2. 进入项目 → 左侧 **SQL Editor** → New query，**按文件名顺序**把 `supabase/migrations/` 里每个 `.sql` 文件的全部内容粘贴进去 → **Run**（一个文件运行一次）。
   - `20261128000000_init_schema.sql`：建表
   - `20261129000000_grant_table_privileges.sql`：给登录用户开放表权限（新项目必须运行，否则登录后会一直停在填资料页）
   - `20261130000000_visits_scoring.sql`：打卡（一餐）、盲评、食物类别、口味偏好、圈子榜（设计见 `docs/SCORING.md`）
   - `20261201000000_place_provider.sql`：餐厅的地点来源通用化（同时支持高德和 Google）
   - `20261202000000_manual_places.sql`：允许在高德地图上手动选点添加餐厅
   - `20261203000000_remove_own_restaurant.sql`：创建者可以删除自己添加的餐厅，保留其他成员已有记录的餐厅
   看到 "Success. No rows returned" 即成功。
3. 进入 **Project Settings → API Keys**，复制 **Publishable key**；在 **Data API** 页复制 **Project URL**。

### 4. 配置环境变量
```powershell
Copy-Item .env.example .env.local
```
用编辑器打开 `.env.local`，填入上一步的 `NEXT_PUBLIC_SUPABASE_URL` 和 `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`。

### 5. 启动
```powershell
npm run dev
```
用浏览器打开 <http://localhost:3000>。

打开后会跳到登录页。要能登录，还需要按 [docs/SETUP_AUTH.md](docs/SETUP_AUTH.md) 配置 Google 登录，那里也有完整的测试步骤。
要显示地图、搜索和添加餐厅，按 [docs/SETUP_MAPS.md](docs/SETUP_MAPS.md) 配置 Google 地图。

- 登录页右上角点 **English**，整页切换成英文；刷新页面后仍是英文（语言被记住了）。
- 用手机测试：电脑和手机连同一个 Wi-Fi，运行 `npm run dev -- -H 0.0.0.0`，手机浏览器打开 `http://<电脑的局域网IP>:3000`（IP 用 `ipconfig` 查看 "IPv4 地址"）。

### 常用命令
| 命令 | 作用 |
|---|---|
| `npm run dev` | 本地开发（改代码自动刷新） |
| `npm run build` | 生产构建（部署前检查有没有错误） |
| `npm run typecheck` | 只检查 TypeScript 类型错误 |
