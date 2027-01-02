<div align="center">
  <img src="docs/assets/logo.png" width="132" alt="小芽日记 Logo：头顶小芽的宝宝手绘头像" />
  <h1>小芽日记 · Sprout</h1>
  <p><strong>把宝宝长大的每一厘米，记成一本安静的小日记。</strong></p>
  <p>本地优先的宝宝生长记录 PWA · 多宝宝档案 · WS/T 423—2022 百分位曲线 · 家庭端到端加密同步</p>

  <p>
    <a href="https://xiaoya.openz.top/"><img src="https://img.shields.io/badge/%E5%9C%A8%E7%BA%BF%E4%BD%93%E9%AA%8C-xiaoya.openz.top-2f6b55?style=for-the-badge&logo=googlechrome&logoColor=white" alt="在线体验：xiaoya.openz.top"></a>
    <a href="#隐私与安全"><img src="https://img.shields.io/badge/%E6%9C%AC%E5%9C%B0%E4%BC%98%E5%85%88-%E7%A6%BB%E7%BA%BF%E7%85%A7%E5%B8%B8%E8%AE%B0-5c7a5c?style=for-the-badge" alt="本地优先：离线照常记"></a>
    <a href="#隐私与安全"><img src="https://img.shields.io/badge/%E5%AE%B6%E5%BA%AD%E5%90%8C%E6%AD%A5-%E7%AB%AF%E5%88%B0%E7%AB%AF%E5%8A%A0%E5%AF%86-c2604a?style=for-the-badge" alt="家庭同步：端到端加密"></a>
    <a href="#生长标准"><img src="https://img.shields.io/badge/%E7%94%9F%E9%95%BF%E6%A0%87%E5%87%86-WS/T%20423%E2%80%942022-2f6b55?style=for-the-badge" alt="生长标准：WS/T 423—2022"></a>
    <a href="https://github.com/blankPen/sprout"><img src="https://img.shields.io/github/stars/blankPen/sprout?style=for-the-badge&color=e0a33a&label=GitHub%20Star" alt="GitHub Star"></a>
  </p>

  <p>
    <a href="https://xiaoya.openz.top/"><strong>🌱 在线体验：https://xiaoya.openz.top/</strong></a>
  </p>
</div>

<a href="https://xiaoya.openz.top/"><img src="docs/assets/desktop-home.jpg" alt="小芽日记桌面端首页：左侧是实测身高 108.4 cm、百分位印章与精细百分位尺，右侧是带有 7 条官方百分位线 P3–P97 的身高曲线和实测折线" width="100%"></a>

**小芽日记** 是一个给家长用的宝宝生长记录工具：把身高、体重、头围一笔笔记下来，对照国家卫生行业标准 **WS/T 423—2022**，在官方同龄参考曲线上看见孩子的位置；也可以邀请家人，用**端到端加密**把同一本成长日记同步到各自的手机。界面是「暖纸手账 × 儿保生长档案」——骨白纸底、墨绿主色，只用一种珊瑚橙标记**孩子自己的测量**。没有账号体系、没有广告、没有内置数据；记录默认只留在这台设备上，断网也能记。

[功能亮点](#功能亮点) · [交互演示](#交互演示) · [界面一览](#界面一览) · [隐私与安全](#隐私与安全) · [生长标准](#生长标准) · [技术栈](#技术栈) · [本地运行](#本地运行) · [开发与部署文档](docs/DEVELOPMENT.md)

---

## ✨ 功能亮点

- **成长曲线，一眼看懂位置** — 身高、体重、头围三个指标各自有官方 7 条百分位参考线（P3 / P10 / P25 / P50 / P75 / P90 / P97）与孩子的实测折线；大号实测数值旁是印章式精细百分位（细化到 0.1，如 `49.9`）、一句话位置判断（偏高 / 中等偏上 / 中等 / 中等偏下 / 偏低）、0–100% 细分百分位尺和白话释义。页签上直接标着每项最近一次测量的日期（如「身高 12月19日 · 头围 4月18日」），一眼看出哪项量得旧。
- **手指和键盘都顺手** — 在主页内容区**左右滑动就能切换指标**，跟手拖动、两端有阻尼不回绕，松手按距离或轻扫速度决定切换还是弹回；在曲线上点按或滑动可以逐点查看（垂直参考线 + 日期 / 年龄 / 数值 / 位置提示）；**双击或双点图表**即可全屏看曲线，全屏里依然可以滑动选点。记一笔时**回车依次跳到下一项**，最后一项再按回车直接保存；所有底部抽屉都会避让手机软键盘。
- **记一笔，不用小心翼翼** — 一天一条记录，只填量了的项目即可（空输入框写着「未填」）。每一项下方会用小字提示**上一次的测量值**（如「上次 108.4 cm · 2026年12月19日」），方便核对有没有输错小数点；日期按钮写着「今天｜更改」。同一天再记就是更新，明显不合理的数值只做软提醒、仍可保存。
- **记录与历史** — 按年份分组的成长列表，每项数值下方标出相对上一次同项测量的增减（增加用松绿、减少用珊瑚色、持平用灰、缺失淡显）。记录可随时编辑；**删除后 6 秒内可以「撤销」**，点一下原记录就回来；家庭空间里还能查看被覆盖、冲突落败或被删除的**历史版本**并一键恢复。
- **多宝宝档案** — 一份档案一颗小芽，各自独立的身高 / 体重 / 头围、百分位、历史列表与导出。可以随时新建、切换、编辑或删除档案（至少保留一个），切换时主视图整页刷新。
- **数据始终能带走** — 支持 **CSV 导出 / 导入**（认 Excel、WPS、Numbers 整理的表，导入前先预览新增、更新与问题行）和**手动 JSON 备份 / 恢复**（明文完整备份，校验并预览后才覆盖）。设置里还有「清除本地缓存」：先展开二次确认、写明会清掉多少档案和记录，默认焦点落在「先留着」。
- **家庭同步（可选，端到端加密）** — 创建家庭后，用 **6 位数字配对码**邀请家人加入——另一位家长或自己的另一台设备都走同一个入口（10 分钟内有效、只能用一次）。改完 0.8 秒防抖后自动增量同步，打开、切回前台、联网或每 60 秒自动拉取；没网时改动先留在本机「待同步」，联网后自动补传。**所有家庭成员权限相同**：任何成员都能邀请家人、移除除本机外的任意设备、解散家庭并删除云端数据；移除设备只吊销它的令牌，不轮换家庭密钥，需要时用新配对码重新加入即可。
- **像 App 一样用** — 可添加到主屏幕，Service Worker 预缓存全部资源，离线也能打开和记录。手机宽度 ≤ 520px 时主页压成一屏（最新数值、百分位尺、曲线、图例、脚注与数据表入口一屏看全）；宽屏 ≥ 980px 自动切成两栏（左边看数值，右边看曲线）。首次打开有欢迎页，三步引导创建宝宝档案、创建或加入家庭、安装到桌面。

## 🎬 交互演示

<table>
<tr>
<td align="center" width="50%">
  <img src="docs/assets/demo-swipe.gif" width="260" alt="动图：在主页左右滑动，依次切换身高、体重、头围指标">
  <br><sub><strong>轻扫切换指标</strong> — 跟手拖动，松手切换或回弹；每一项的数值、百分位尺和曲线一起换</sub>
</td>
<td align="center" width="50%">
  <img src="docs/assets/demo-chart.gif" width="260" alt="动图：在身高曲线上滑动逐点查看，再进入全屏查看">
  <br><sub><strong>曲线选点与全屏</strong> — 手指沿时间轴滑动逐点看；一键进入全屏，大字粗线继续滑动选点</sub>
</td>
</tr>
<tr>
<td align="center" width="50%">
  <img src="docs/assets/demo-record.gif" width="260" alt="动图：打开记一笔，输入身高体重并保存，主页更新">
  <br><sub><strong>记一笔</strong> — 每项下方提示上次测量；回车跳到下一项，保存后曲线与百分位即时更新</sub>
</td>
<td align="center" width="50%">
  <img src="docs/assets/demo-undo.gif" width="260" alt="动图：在记录列表删除一条记录，再点提示条上的撤销恢复">
  <br><sub><strong>删除可撤销</strong> — 删除后提示条上带「撤销」，6 秒内点一下原记录原样恢复</sub>
</td>
</tr>
</table>

## 🖼️ 界面一览

<table>
<tr>
<td align="center" width="33%">
  <img src="docs/assets/home-height.png" width="210" alt="首页身高：108.4 cm，约 49.9%，中等，七条官方百分位线">
  <br><sub><strong>首页 · 身高</strong><br>百分位印章、精细百分位尺与 7 条官方百分位线</sub>
</td>
<td align="center" width="33%">
  <img src="docs/assets/home-weight.png" width="210" alt="首页体重：17.6 kg，体重曲线与百分位尺">
  <br><sub><strong>首页 · 体重</strong><br>三个指标各自一条曲线，切换指标整页跟着换</sub>
</td>
<td align="center" width="33%">
  <img src="docs/assets/home-head.png" width="210" alt="首页头围：49.4 cm，头围曲线横轴在 3 岁收尾">
  <br><sub><strong>首页 · 头围</strong><br>头围标准只公布到 3 岁，曲线横轴到 3 岁收尾</sub>
</td>
</tr>
<tr>
<td align="center" width="33%">
  <img src="docs/assets/record-sheet.png" width="210" alt="记一笔底部抽屉：已填身高 109.2 cm、体重 18.0 kg，每项下方有上次测量提示">
  <br><sub><strong>记一笔</strong><br>只填量了的项目，每项下方提示上次测量值</sub>
</td>
<td align="center" width="33%">
  <img src="docs/assets/history.png" width="210" alt="记录历史列表：按年份分组，每项标出较上次的增减">
  <br><sub><strong>记录</strong><br>按年份分组，增减用松绿 / 珊瑚色标出</sub>
</td>
<td align="center" width="33%">
  <img src="docs/assets/table.png" width="210" alt="曲线下方的数据表：日期与年龄、实测值、位置三列">
  <br><sub><strong>数据表</strong><br>与曲线等价的三列表格：日期 · 年龄 / 数值 / 位置</sub>
</td>
</tr>
<tr>
<td align="center" width="33%">
  <img src="docs/assets/profiles.png" width="210" alt="宝宝档案面板：显示小芽的档案和切换、新建、编辑入口">
  <br><sub><strong>宝宝档案</strong><br>一份档案一颗小芽，独立记录、独立导出</sub>
</td>
<td align="center" width="33%">
  <img src="docs/assets/settings-top.png" width="210" alt="档案与设置面板：小名、性别、出生日期，未改动时不显示保存按钮">
  <br><sub><strong>档案与设置</strong><br>只在真正改动后才出现「保存档案」</sub>
</td>
<td align="center" width="33%">
  <img src="docs/assets/settings-bottom.png" width="210" alt="设置里的数据与备份：CSV、JSON 备份、清除本地缓存，以及折叠的生长标准说明">
  <br><sub><strong>数据与备份</strong><br>CSV / JSON 备份、清除本地缓存、折叠的标准说明</sub>
</td>
</tr>
</table>

<table>
<tr>
<td align="center" width="50%">
  <img src="docs/assets/family-sync.png" width="240" alt="家庭同步面板：已同步 2 台设备、邀请家人按钮、成员与设备列表">
  <br><sub><strong>家庭同步</strong> — 6 位配对码邀请家人；所有成员权限相同，每台设备单独授权</sub>
</td>
<td align="center" width="50%">
  <img src="docs/assets/welcome.png" width="240" alt="小芽日记欢迎页：GitHub Star 入口和创建档案、创建或加入家庭、安装到桌面的三步引导">
  <br><sub><strong>首次使用引导</strong> — 创建宝宝档案、创建或加入家庭、安装到桌面，三步安顿好</sub>
</td>
</tr>
</table>

## 🔒 隐私与安全

- **本地优先**：记录先写进这台设备的浏览器（IndexedDB，并镜像一份到 localStorage 兼容旧数据），不需要注册账号；断网照常打开、照常记。
- **零知识的家庭同步**：数据在本机用 AES-GCM 加密后才上传，服务器（Cloudflare Worker + D1）只保存密文，看不到宝宝名字、生日或任何测量数值。6 位配对码里加密带着家庭密钥，只在对方设备上解开；服务器只保存配对码的 PBKDF2 查找值，配对码 10 分钟内有效且只能使用一次。
- **每台设备单独授权**：每台设备有自己的随机令牌，服务器只存它的 SHA-256。家庭成员权限相同，任何成员都能邀请家人、移除设备或解散家庭；被移除的设备立刻无法再同步或拉取新数据，家庭密钥保持不变，不会出现「重新加入却解不开数据」的情况。
- **离线与冲突**：多台设备改到同一条记录时按修改时间「较新者胜」（时间戳被服务器钳制在最多超前 5 分钟以内），落败的旧版本会归档进历史，可在记录面板里查看并恢复；每条约保留最近 20 个版本或 90 天。
- **数据由你掌控**：随时可以导出 CSV 或完整 JSON 备份（备份文件不含家庭密钥与任何令牌，也不会上传）；「清除本地缓存」会先二次确认，写明影响的档案数、记录数，并提示云端数据不会被删除。
- **克制的端上策略**：站点通过 CSP 只放行自身脚本、Cloudflare 边缘注入的 Web Analytics 信标（访问量统计）与样式，`Permissions-Policy` 只允许自有来源写剪贴板；不接入广告或行为追踪 SDK。

## 📏 生长标准

- **依据**：中华人民共和国卫生行业标准 **WS/T 423—2022《7 岁以下儿童生长标准》**（国家卫生健康委员会发布）；男女童分开成表，标准数值内置在 [`src/data/wst423.json`](src/data/wst423.json)，离线可用。
- **覆盖范围**：身高 / 体重 0–81 月龄，头围 0–36 月龄。超出标准月龄仍可以记录数值，只是不再给百分位（头围超过 3 岁才量的值会单独画在标准带右侧）。
- **曲线**：官方 7 条百分位线 P3 / P10 / P25 / P50 / P75 / P90 / P97 与实测折线；曲线横轴只画到最近一次记录之后 1–2 岁（落在下一个整岁刻度上），不会把整张标准表全铺出来。
- **位置判断**：偏高 / 中等偏上 / 中等 / 中等偏下 / 偏低五档由官方阈值直接判定；「约 · 百分位」由 7 个官方锚点插值估算并显示到 0.1，精度受锚点数量限制，不是重新拟合 LMS 曲线。

## 🧱 技术栈

| 层 | 选型 |
| --- | --- |
| 前端 | React 19 + TypeScript + Vite 6 + vite-plugin-pwa |
| 界面 | 自绘 SVG 生长曲线、原生 `<dialog>` 抽屉、暖纸手账设计令牌（`src/styles/app.css`） |
| 本机数据 | IndexedDB 多空间 / 多档案库 + localStorage 兼容镜像；WebCrypto 端到端加密 |
| 云同步 | Cloudflare Worker + D1 + Static Assets，同一 Worker 托管静态站点与 `/api/v1` |
| 质量保障 | Vitest 82 个单元测试；Playwright 驱动真实 Chrome 的验收脚本（`qa/`），覆盖手势、全屏、软键盘、同步冲突与离线 |

## 🚀 本地运行

```bash
npm install
npm run dev        # 本地开发
npm run build      # 生产构建（dist/）
npx vitest run     # 单元测试
```

想在本地连同步 API 一起跑：先 `npm run build`，再用 `npx wrangler dev --port 8787` 启动 Worker + 本地 D1 + `dist/` 静态资源，然后打开 `http://127.0.0.1:8787/`。

## 📚 开发与部署文档

更细的内容都在 **[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)**：

- 每个功能的完整交互细则与边界（滑动切换、全屏图表、下拉关闭、CSV 字段规则、配对码流程……）
- 部署到 Cloudflare 的步骤（Worker 自定义域、D1 数据库、迁移、Workers Builds 自动开通）
- 数据基线、本机存储、同步模型与端到端加密设计、API 一览、安全边界
- 项目结构、验证情况（单元测试、本地与线上浏览器验收）与已知边界

---

<div align="center">
  <sub>名字取「新芽慢慢长，每次长高一点点都记下来」。</sub><br>
  <sub>如果它也陪着你的小芽长大，欢迎去 <a href="https://github.com/blankPen/sprout">GitHub</a> 点一颗 ⭐，或者直接打开 <a href="https://xiaoya.openz.top/">https://xiaoya.openz.top/</a> 记下第一笔。</sub>
</div>
