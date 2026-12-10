# 配置 Google 登录（模块 2）

整个过程大约 10 分钟，只需做一次。需要先完成 README 中"创建 Supabase 项目"那一步。

## 1. 在 Google Cloud 创建 OAuth 客户端

1. 打开 <https://console.cloud.google.com/>，左上角新建一个项目（例如 `FoodCircle`）。
2. 左侧菜单 **APIs & Services → OAuth consent screen**（也可能叫 **Google Auth Platform → Branding**）：
   - App name：`FoodCircle`；User support email：你的邮箱。
   - Audience 选 **External**。
   - 保存后，在 **Audience** 页把状态 **Publish app** 设为 *In production*。
     （保持 *Testing* 状态的话，只有你手动加入的测试用户能登录。我们只请求基础资料，正式发布不需要 Google 审核。）
3. **Clients → Create client**（旧界面叫 **Credentials → Create Credentials → OAuth client ID**）：
   - Application type：**Web application**
   - **Authorized JavaScript origins**：
     - `http://localhost:3000`
     - 以后加上线上域名，例如 `https://foodcircle.vercel.app`
   - **Authorized redirect URIs**：
     - `https://<你的项目ref>.supabase.co/auth/v1/callback`
       （在 Supabase → Authentication → Sign In / Providers → Google 页面里可以直接复制这个地址）
4. 创建后复制 **Client ID** 和 **Client secret**。

## 2. 在 Supabase 开启 Google 登录

1. Supabase Dashboard → **Authentication → Sign In / Providers → Google**。
2. 打开开关，粘贴 Client ID 和 Client secret，保存。
3. **Authentication → URL Configuration**：
   - **Site URL**：`http://localhost:3000`（上线后改成线上域名）
   - **Redirect URLs** 添加：
     - `http://localhost:3000/auth/callback`
     - 用手机在局域网测试时再加：`http://<电脑IP>:3000/auth/callback`
     - 上线后加：`https://<你的域名>/auth/callback`

## 2.5 开启邮箱验证码登录（给没有 Google 账号的朋友）

Supabase 默认已开启 Email 登录，不做任何设置也能用：邮件里是一个**登录链接**，
在发起登录的同一个浏览器里点开即可登录（测试阶段够用）。

要让邮件显示 **6 位验证码**（手机上更方便，不受"在哪个浏览器打开链接"影响），
需要先配置自定义发信服务（SMTP），Supabase 才允许修改邮件模板。

### 配置 SMTP（推荐用 Gmail，免费，每天最多约 500 封，不需要域名）

1. 你的 Google 账号必须开启两步验证：<https://myaccount.google.com/security> → **2-Step Verification**。
2. 创建"应用专用密码"：<https://myaccount.google.com/apppasswords>
   - App name 填 `FoodCircle Supabase` → **Create** → 复制显示的 16 位密码（只显示一次）。
3. Supabase → **Authentication → Emails → SMTP Settings** → 打开 **Enable custom SMTP**：
   - **Sender email**：你的 Gmail 地址
   - **Sender name**：`FoodCircle`
   - **Host**：`smtp.gmail.com`
   - **Port**：`465`
   - **Username**：你的 Gmail 地址
   - **Password**：上一步的 16 位应用专用密码（不要填 Gmail 登录密码）
   - **Save**
4. 配置后 Supabase 默认每小时最多发 30 封，可在 **Authentication → Rate Limits** 调整。

> 以后有了自己的域名，可以换成 Resend 等专业发信服务，送达率更高。

### 修改邮件模板（配置 SMTP 之后才能改）

1. Supabase Dashboard → **Authentication → Emails → Templates**。
2. 选 **Magic link or OTP** 模板：
   - **Subject**：`FoodCircle 登录验证码 / Your sign-in code`
   - **Body** 全部替换为：
     ```html
     <h2>FoodCircle</h2>
     <p>你的登录验证码 / Your sign-in code:</p>
     <p style="font-size:32px;font-weight:bold;letter-spacing:6px">{{ .Token }}</p>
     <p>验证码 1 小时内有效。如果不是你本人操作，请忽略这封邮件。<br>
        The code expires in 1 hour. If you didn't request it, ignore this email.</p>
     ```
   - 点 **Save**。
3. 对 **Confirm signup** 模板做同样的修改并保存（第一次用邮箱登录的人收到的是这个模板）。
4. 检查 **Authentication → Sign In / Providers → Email**：
   **Enable Email provider** 为开启状态，保存。

## 3. 测试流程

1. 启动项目：`npm run dev`，打开 <http://localhost:3000>，会自动跳到登录页。
2. **你是第一个用户**：点"用 Google 登录" → 填昵称、国家、城市（邀请码留空）→ 完成。
   数据库里还没有成员时不需要邀请码。
3. 点右上角头像进入设置页：
   - 换头像、改昵称、切换语言，点保存。
   - 在"邀请朋友"里生成一个邀请码，点"分享"（电脑上是复制链接）。
4. **模拟朋友加入**：打开一个**无痕窗口**，粘贴邀请链接 → 看到"XX 邀请你加入" → 接受邀请 →
   用**另一个** Google 账号登录 → 填资料 → 进入首页。
5. 在 Supabase → Table Editor 检查：
   - `profiles` 有两行，第二个人的 `invited_by` 是你；
   - `friendships` 有一行 `status = accepted`；
   - `invitations` 中该码的 `used_count` 变成 1。
6. 邮箱验证码：无痕窗口打开邀请链接 → 接受邀请 → 在登录页下方输入邮箱 → 收到验证码并输入 → 填资料。
7. 反向测试：无痕窗口直接打开 <http://localhost:3000>，用第三个 Google 账号登录、不填邀请码，
   应该提示"邀请码无效"，无法进入。

## 4. Apple 登录（以后再做）

需要 Apple 开发者账号（每年 99 美元）。配置好 Supabase 的 Apple provider 后，
把 `.env.local` 中的 `NEXT_PUBLIC_ENABLE_APPLE_LOGIN` 改为 `true`，登录页就会出现 Apple 按钮。
