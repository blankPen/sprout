# 芽记 Sprout

一个安静、克制的宝宝生长记录 PWA：把身高、体重、头围记下来，并在权威同龄参考曲线上看见孩子的位置。名字取「新芽慢慢长，每次长高一点点都记下来」；中文名 **芽记**，英文名 **Sprout**。
界面是「暖纸手账 × 儿保生长档案」——骨白纸底、墨绿主色、只用一种珊瑚橙标记**孩子自己的测量**。

> **本地优先**：记录总是先写进这台设备的浏览器（`localStorage`），支持多个宝宝档案；可选用**腾讯云 COS**（S3 兼容、SigV4 签名）或任意 S3 兼容对象存储做**自动云备份与换机恢复**。没有账号体系，没有内置任何历史数据，密钥只留在本机浏览器里。

## 功能

- **成长（主视图）**：三个指标页签（身高 / 体重 / 头围），带一条会滑动的珊瑚色指示条；**在内容区左右滑动即可切换指标**（左滑看下一项、右滑回上一项；跟手拖动、两端有阻尼不回绕、松手按距离或轻扫速度决定切换还是弹回，竖直滑动仍交给页面原生滚动；在曲线图上起手的滑动留给曲线选点，不会切换指标）。大号实测数值 + 印章式精细百分位（细化到 0.1，如 `58.6`）+ 一句话位置判断（偏高 / 中等偏上 / 中等 / 中等偏下 / 偏低）+ 0–100% 细分百分位尺（每 5% 一格刻度、每 10% 标数字，读数气泡跟着标记走）+ 白话释义（如「比约 58.6% 的同龄女童高，比中位身高高 0.9 cm」）；下方是官方 7 条百分位线（P3 / P10 / P25 / P50 / P75 / P90 / P97）与实测折线。**曲线横轴只画到该指标最近一次记录之后 1–2 岁**（落在下一个整岁刻度上），不会把整张标准表全铺出来；某一项还没有记录时，只显示 0–2 岁的预览。
- **记一笔**：底部中央按钮，弹出底部抽屉，一天一条记录（同一天再记 = 更新）。只填量了的项目即可，打开时光标已在身高输入框；**按回车依次跳到体重、头围，最后一项再按回车即保存**；小数输入做了清洗（逗号可当小数点、最多两位小数）；同一天已存在或编辑撞日期时会明确提示；明显不合理的数值只做软提醒，仍可保存。输入日期可回填当天已有记录。抽屉可**按住顶部手柄下拉关闭**（拉过阈值或快速下甩即滑出，轻拉会弹回；遮罩随下拉变淡），点 ×、按 Esc、点遮罩都会先播完下滑退场再关闭；关闭按钮固定在抽屉右上角，滚动内容时不会跟着滚走。
- **记录（历史列表）**：按年份分组，每天一条，三项指标一览；每项数值下方标出相对上一次同项测量的增减（`较上次 +4`、`较上次 −0.5`、`较上次 ±0`，增加用暖珊瑚色，减少用墨色，持平用灰色；第一次记录标「首次记录」，该项当天没量则显示 `—` 不显示增减；「上一次」取更早记录里最近一次量了这项的那天，中间漏量的日期会跳过）；点击任意一条可编辑、删除（二次确认）。
- **多宝宝档案**：点顶栏的名字（如 `小芽的成长记录 ⌄`）打开档案面板。可以新建宝宝档案（小名、性别、出生日期，校验空名、非法或不晚于今天的出生日期）、一键切换到另一个宝宝、进入正在看的档案编辑或删除（删除前二次确认并写明会删掉多少条记录，至少保留一个档案）。每个档案的身高 / 体重 / 头围、百分位、历史列表、CSV 导出与导入完全独立，切换时主视图整页刷新、回到顶部。首次打开是一份中性的占位档案「小芽（女 / 2024-01-01）」，在设置里改成自己宝宝的小名、性别和生日即可开始记录。
- **设置**：修改当前宝宝的小名、性别（女宝宝 / 男宝宝，标准表按生理性别切换重算）、出生日期；删除当前档案；查看所用标准说明；导出当前档案的 CSV、从 CSV 导入到当前档案；云备份入口。
- **CSV 导入**：设置 →「数据与备份」→「从 CSV 导入」，选一个 CSV 文件后会先给出预览（将新增几条、更新几天、哪些行有问题），确认后才写入。可以直接导入芽记导出的 CSV，也可以用 Excel / WPS / Numbers 自己整理：第一行需要有「日期」列，以及「身高（cm）」「体重（kg）」「头围（cm）」（也认「身高」「体重」「头围」、身长、英文 `date` / `height` / `weight` / `head`，列顺序随意，年龄、月龄、备注等其他列忽略）；逗号、制表符、分号分隔都认，支持带引号的字段与字段内换行；日期接受 `2026-01-10`、`2026/1/10`、`2026.1.10`、`2026年1月10日`、`20260110`；数值可带 `cm` / `kg` / `厘米` / `公斤` 后缀，空、`-`、`—` 视为没量；文件编码支持 UTF-8（带不带 BOM 都行）、GBK / GB18030（中文版 Excel 另存的 CSV）和带 BOM 的 UTF-16（Excel「Unicode 文本」）。**合并规则**：只往当前宝宝档案里加，不删除任何已有记录；同一天只保留一条，CSV 里列出的指标覆盖原值，没列出的指标保持原样；同一天在 CSV 里出现多行时按行序合并；和现有记录完全一样则不改动，也不触发云备份。每行都按记录表单同样的规则校验（真实日期、不早于出生日期、不晚于今天、大于 0、合理范围），有问题的行连同文件行号与原因列出来并跳过，其余行照常导入；表头认不出或文件为空时整份文件不导入并说明原因。单个文件上限 2 MB；`.xlsx` 请先在表格软件里另存为 CSV。
- **云备份（可选，腾讯云 COS / S3 兼容）**：在设置或档案面板底部点「云备份与恢复」，手动填写一次配置（服务商、地域、存储桶、SecretId / SecretKey、备份目录前缀、设备名、自动备份开关）。密钥保存在本机浏览器，浏览器用 WebCrypto 做 AWS Signature V4 直连对象存储，不经过任何中间服务器。
  - **自动备份**：每次保存 / 编辑 / 删除记录、新建 / 删除 / 修改档案后 `revision` 递增，停手约 1.4 秒后自动上传（先传一份快照，再更新本设备的 `latest.json`，然后把旧快照清理到最近 8 份）；失败 15 秒后自动重试，最多 2 次，之后等下一次改动、网络恢复或手动「立即备份」。切换正在看的档案不算改动，不会触发上传。
  - **互不覆盖**：每台设备只写自己的目录 `{prefix}/devices/{deviceId}/`，多台手机共用同一个桶也不会互相覆盖。
  - **换机恢复**：「从云端恢复」会列出该配置下所有设备的最近备份（设备名、备份时间、档案数、记录数、每个档案的条数；损坏或无法识别的文件自动跳过），新的排前面，本机带「本机」标记。选择一份后展开确认，写明会用云端内容替换本机现有多少档案 / 记录且不能撤销；确认后整体替换本机全部档案，并定位到备份里正在看的那个宝宝。
  - **状态与错误**：状态卡实时显示已备份 / 正在备份 / 有改动待备份 / 自动备份已关闭 / 备份失败；对跨域（CORS）、存储桶不存在（含漏了 APPID 后缀）、密钥无效、签名不匹配（SecretKey 或地域不对）、无权限、地域不匹配、本机时间偏差都给出中文说明。
- **图表交互**：鼠标悬停 / 触屏点按 / 键盘聚焦查看每个点（日期、年龄、数值、位置）；选中时该点略微放大，并用一条垂直虚线标出它在时间轴上的位置，不画外框、光晕或焦点环；手指在图上左右滑动会沿时间轴逐条切换选中节点，提示与参考线实时跟随（从空白处起手滑动也可以；竖直拖动仍交给页面滚动，不会闪出提示）；鼠标按住拖动同样可以逐点扫过；键盘聚焦时保留可见焦点环，方向键逐个切换、Esc 收起；`查看数据表` 展开等价的表格视图，默认按时间倒序（最近的记录排在最上面）。缺失的指标不会补 0，也不会产生点。
- **PWA**：可添加到主屏幕，离线也能打开和记录（生产构建通过 Service Worker 预缓存全部资源）。

## 运行

```bash
git clone git@github.com:blankPen/sprout.git
cd sprout
npm install
npm run dev        # http://127.0.0.1:5173
```

若 5173 被本机其他进程占用，换一个端口即可：

```bash
npx vite --host 127.0.0.1 --port 5188 --strictPort
```

其他脚本：

```bash
npm test           # Vitest 单元测试（标准数据、百分位、存储、CSV 导出与导入、年龄）
npm run typecheck  # tsc 类型检查
npm run build      # 生产构建 → dist/
npm run preview    # 预览 dist → http://127.0.0.1:4173
node scripts/make-icons.mjs   # 重新生成 PWA 图标（public/icons）
```

## 部署到 Cloudflare（Workers Static Assets）

纯静态站点，不需要 Functions、数据库或任何服务端。仓库根目录的 `wrangler.toml` 把 `dist/` 声明为一个**没有脚本代码的 Worker 静态资源项目**：`wrangler deploy` 只上传构建产物，由 Cloudflare 直接托管；未知路径（深链、旧书签、主屏幕图标恢复旧地址）由 `not_found_handling = "single-page-application"` 回落到 app shell，真实文件照常优先返回。

| Workers Builds 配置项 | 值 |
| --- | --- |
| 项目名称（Worker 名称） | `sprout`（与 `wrangler.toml` 的 `name` 一致；只要求在你自己的账号内唯一，可改） |
| 生产分支 | `main` |
| 构建命令（Build command） | `npm run build` |
| 部署命令（Deploy command） | `npx wrangler deploy` |
| 预览命令（Preview command） | `npx wrangler preview`（默认值即可，只在非 `main` 分支构建时使用） |
| 根目录 | `/`（仓库根，留空即可） |
| Node 版本 | 根目录 `.node-version` 固定为 `22`（Workers Builds 默认也是 22.x）；也可以在项目设置里加环境变量 `NODE_VERSION=22` |

**怎么部署**

- **连接 Git（推荐）**：Cloudflare Dashboard → Workers & Pages → 创建应用程序 → 来自 Git 仓库 → 选 `blankPen/sprout` → 按上表填写后部署。之后每次 push 到 `main` 自动构建并发布；其他分支和 PR 会生成独立的预览版本。
- **命令行直传**：`npm run build && npx wrangler deploy`（首次会要求登录 Cloudflare；部署到 `wrangler.toml` 里写的 `sprout`）。
- `wrangler` 已列在 `devDependencies`，构建时 `npx wrangler deploy` 用的是锁定的版本；`npm run build` 之后的 `npx wrangler deploy --dry-run` 可以在不登录的情况下检查配置和产物清单。

**仓库里已有的 Cloudflare 配置**

- `wrangler.toml`：`name = "sprout"`、`compatibility_date`、`[assets] directory = "./dist"` 与 `not_found_handling = "single-page-application"`。
- `public/_headers`（构建后位于 `dist/_headers`）：
  - 全站安全头：`X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY`、`Referrer-Policy: strict-origin-when-cross-origin`、`Permissions-Policy`（关闭摄像头 / 麦克风 / 定位 / 支付），以及一条 CSP：脚本、字体、Worker、manifest 只允许同源；样式允许 `'unsafe-inline'`（滑动跟手和页签指示条用 React 内联 style）；`connect-src` 放行 `https:`，这样浏览器可以直接连任意 S3 兼容 / 腾讯云 COS 端点。
  - 缓存：`/assets/*`（带哈希的脚本、样式、字体）一年 `immutable`；`/sw.js`、`/workbox-*.js`、`/registerSW.js`、`/manifest.webmanifest`、`/index.html` 为 `no-cache`，保证新版本发布后 Service Worker 能及时拿到更新；`/icons/*` 缓存一天。
- `wrangler.toml` 与 `_headers` 由 Cloudflare 读取，不会作为普通资源对外提供（请求 `/_headers`、`/wrangler.toml` 等未知路径时拿到的是 app shell）。

**用 Cloudflare Pages 也可以**

Pages 的配置同样兼容，只是多一个文件：在 `public/` 下新建 `_redirects`，写入 `/*    /index.html   200`（Pages 用这条做深链回落；Workers 不需要它，因此默认没有放这个文件）。然后在 Pages 的 Git 集成里选 `blankPen/sprout`，构建命令 `npm run build`、输出目录 `dist`、生产分支 `main`、框架预设 None 或 Vite；或者命令行 `npm run build && npx wrangler pages deploy dist --project-name <项目名>`。

**部署后要做的两件事**

- 打开部署得到的网址（Workers 默认是 `https://sprout.<你的子域>.workers.dev`；Pages 是 `https://<项目名>.pages.dev`，项目名全局唯一，`sprout` 若被占用就换一个，或绑定自定义域名），确认能正常打开并「添加到主屏幕」。
- 如果启用云备份，把新网址加进腾讯云 COS 的 CORS 来源（调试时可先填 `*`）。Cloudflare 提供的是 HTTPS，属于安全上下文，浏览器端 WebCrypto 签名可以直接使用；本地 `http://localhost` 调试 S3 的例外在 Cloudflare 上用不到。

## 数据基线：WS/T 423—2022

- 唯一主基线是中华人民共和国卫生行业标准 **WS/T 423—2022《7 岁以下儿童生长标准》**（国家卫生健康委员会 2022-09-19 发布，2023-03-01 实施）。
- 官方发布页：<https://www.nhc.gov.cn/wjw/c100179/202211/5522cdcd113a4c3a89e0acf318818460/files/1733125082501_81468.pdf>
- 标准详情页：<https://std.samr.gov.cn/hb/search/stdHBDetailedCNF?id=EC750173B7E313C0E05397BE0A0A07E5>
- 覆盖范围：女童、男童各三套表（年龄别体重、年龄别身长/身高、年龄别头围）。出生至 24 月龄逐月一行；之后每 3 个月一行。**身高、体重表到 81 月龄（6 岁 9 个月）；头围表只到 36 月龄（3 岁）**。
- 数据文件：`src/data/wst423.json`，由 `refs/extract_standards.py` 从官方 PDF 逐表解析并校验（月龄网格、严格递增、中位数一致、P3/P97 与 SD 表的单调关系），同时保留附录 B 的标准差表供核对。应用只使用附录 A 的 7 个官方百分位（P3 / P10 / P25 / P50 / P75 / P90 / P97）。
- 计算口径（`src/lib/standards.ts`）：
  - 相邻两档官方月龄之间，对 7 列百分位分别做线性插值；不修改、不平滑官方数字，也不外推标准线。
  - 五档位置直接用插值后的官方 P3 / P25 / P75 / P97 判定，对应标准里的「下 / 中下 / 中 / 中上 / 上」。
  - 连续的「约第 X 百分位」由这 7 个锚点在标准正态 z 空间分段线性插值估算（尾段沿相邻区间斜率外推，z 限制在 ±8 内），始终显示到小数点后一位（0.1 个百分点），例如 `58.6`，并同时给出百分比释义「比约 58.6% 的同龄女童高」。它是**约数**，细化到 0.1 是为了读起来连续，不代表标准本身公布了更细的精度；界面上标注「约」，设置页里也有说明。百分位低于 0.1 或高于 99.9 时显示 `<0.1` / `>99.9`。
  - 曲线横轴范围由 `src/lib/chart.ts` 的 `chartAxisMax` 决定：取该指标最近一次测量的月龄，加 12 个月后向上取整到整岁，因此总是在最近记录之后 1–2 岁之间；没有任何记录（或只有新生儿阶段记录）时固定预览 0–2 岁。例如最近一次身高记录在 4 岁 8 个月，横轴画到 6 岁；头围最近记录在 2 岁 11 个月，画到 4 岁（官方色带仍在 3 岁处结束并标注「标准表到 3 岁」）。纵轴也会随可见范围收紧。以后新增更大的记录时，横轴自动往后延。
  - 图表背景画出附录 A 现有的全部七条官方百分位线：P3、P97 为色带外沿，P25、P75 为实线，P10、P90 为点状细线，P50 加粗；右侧直接标注全部七个值，标签自动错开避免重叠。百分位尺则是一条 0–100 的连续刻度尺（3 / 25 / 75 / 97 处仍以五段底色对应官方五档）。
  - 早于出生日期 → 不评价；超出表格月龄（例如 3 岁以上的头围、6 岁 9 个月后的身高体重）→ **只记录和展示实测值**，不做百分位判定，图上也不把标准带向外延伸。
  - 年龄一律实时按出生日期和测量日期计算：整月龄展示用日历借位（"4岁8个月"），图上的月龄用天数 ÷ 30.4375。
- 关于「2025 / 2026 新版标准」：目前没有官方新版中国儿童生长标准；网上流传的多为对 2025 年《婴幼儿营养喂养评估服务指南（试行）》解读的误读。WHO 2006 / 2007 标准仍是现行的国际参考。本项目不混用基线，以免出现「按 A 标准偏高、按 B 标准中等」的错位。年龄别体重只描述体重在同龄人中的位置，不是胖瘦或健康诊断。

## 存储与备份

### 本地存储（`localStorage`）

- `sprout.growth.v2`（当前数据）：`GrowthLibrary = { schemaVersion: 2, activeProfileId, profiles: GrowthState[], updatedAt, revision }`。
  - `profiles[i]`：`{ schemaVersion: 2, baby, records }`；`baby = { id, name, gender: 'girls' | 'boys', birthDate: 'YYYY-MM-DD' }`，首次打开为占位档案 `小芽 / 女 / 2024-01-01`，可在设置里修改。
  - `records[i]`：`{ id, date, height?, weight?, head?, createdAt, updatedAt }`，单位 cm / kg / cm；没量的指标不写入字段。列表按日期倒序存储，一天最多一条。
  - `revision`：每次数据变更（保存 / 删除记录、新建 / 删除 / 修改档案）加一；`updatedAt` 也只随数据变更更新。仅切换 `activeProfileId` 不改这两个值，因此不会触发云备份。
  - 读取时校验与清洗：坏 JSON 降级为空库、丢弃非法档案（必须带 `baby` 对象与合法 `records`）、修复重复 / 缺失 id、无效的 `activeProfileId` 回退到第一个档案、丢弃早于出生日期的记录；写入失败（隐私模式 / 空间满）会明确告知且不关闭表单。
- `sprout.growth.cloud.v1`：云备份配置（服务商、地域、存储桶、endpoint、pathStyle、prefix、`accessKeyId`、`secretAccessKey`、`autoBackup`）。**只在本机浏览器**，不写进任何备份、导出或页面 DOM。
- `sprout.growth.device.v1`：`{ id, name }`，设备 id 为自动生成的不透明随机串（只用于分目录），设备名默认从 UA 推断（iPhone / Android 手机 / Mac …）并可自定义。
- `sprout.growth.backup.v1`：`{ lastBackedUpRevision, lastBackedUpAt, lastRestoredAt? }`，用来判断「有没有尚未备份的改动」。
- 只读取以上四个以 `sprout.` 开头的键；`localStorage` 里其他键（别的应用或更早版本留下的数据）不会被读取、导入或删除。

### 云端对象布局（S3 / 腾讯云 COS）

```text
{prefix}/devices/{deviceId}/latest.json                 每台设备最新的完整备份
{prefix}/devices/{deviceId}/snapshots/{时间戳}.json      历史快照，自动清理到最近 8 份
```

- `prefix` 默认 `sprout-growth`，可改（例如同一个桶放多个家庭）。设备目录按设备 id 隔离，任何设备都不会写或删别的设备的目录；快照清理失败不影响备份成功。
- 备份文件 `BackupFile`：`{ format: 'sprout-growth-backup', version: 1, exportedAt, device: { id, name }, summary: { profileCount, recordCount, profiles: [{ id, name, gender, birthDate, recordCount }] }, library: GrowthLibrary }`。`summary` 只用于列表展示，恢复时会重新校验整份文件并重算摘要；`format` / `version` 不认识、JSON 损坏或库结构不合法的文件会被跳过。
- 备份是**明文 JSON**（包含全部档案与记录，不包含密钥与配置），所以存储桶必须保持私有。
- 以腾讯云 COS 为例：端点 `https://cos.{region}.myqcloud.com`，虚拟主机风格 `https://{bucket}.cos.{region}.myqcloud.com/{key}`（2024-01-01 之后新建的桶不支持 path-style）；签名是 AWS Signature V4（`AWS4-HMAC-SHA256`，service 为 `s3`），上传带真实 payload 的 SHA-256，`x-amz-content-sha256` / `x-amz-date` / `host` 均参与签名。国内 COS 常用地域如 `ap-guangzhou`、`ap-shanghai`、`ap-beijing`、`ap-chengdu`、`ap-nanjing`、`ap-hongkong`；「其他 S3 兼容」可用于 AWS S3、Cloudflare R2、MinIO 等（可勾选 Path-style）。

### 在腾讯云 COS 上准备一个私有桶

1. 在对象存储控制台创建一个存储桶，记下**地域**和**完整桶名**（带 APPID 后缀，如 `examplebucket-1250000000`）；访问权限保持「私有读写」。
2. 在「访问管理 CAM」新建一个**子账号**并生成 API 密钥，只授予这个存储桶的最小权限：`GetObject`（读备份）、`PutObject`（上传）、`DeleteObject`（清理旧快照）、`GetBucket`（列举备份），资源范围可以限定到 `sprout-growth/*`。**不要填写主账号密钥**。
3. 给存储桶配置跨域访问（CORS）规则：来源填本应用部署后的网址（调试时可先 `*`），方法勾选 `GET`、`PUT`、`DELETE`、`HEAD`，Allow-Headers 填 `*`，Expose-Headers 填 `ETag`。没有这条规则，浏览器会拦截上传并提示跨域错误。
4. 打开应用 → 设置（或档案面板）→「云备份与恢复」→ 选「腾讯云 COS」，填入地域、桶名、SecretId / SecretKey，保存并开启。首次保存后会自动上传一份；再到另一台设备填同一组配置，点「从云端恢复」选这台设备的备份即可。

> 腾讯云文档：[在兼容 S3 的第三方应用中使用 COS 的通用配置](https://cloud.tencent.com/document/product/436/41284)、[设置跨域访问](https://cloud.tencent.com/document/product/436/13318)、[对象存储 COS API 授权策略使用指引](https://cloud.tencent.com/document/product/436/31923)。

### 安全与边界

- 密钥以明文存放在本机 `localStorage`（与其他纯前端应用相同），换取「不经过服务器、不注册账号」；请使用最小权限子账号密钥。清除网站数据或换设备后需要重新填写。
- 备份里只有宝宝档案和测量记录，没有密钥；页面 DOM、日志、CSV 导出都不包含密钥。
- 不做多端合并：每台设备各自写自己的目录，恢复是「用某台设备的最近备份整体覆盖本机」。恢复后本机的 `revision` 记为已备份，不会立刻把同一份内容再传一遍。
- 浏览器端 SigV4 依赖 WebCrypto（`crypto.subtle`），只在安全上下文（HTTPS，或 `localhost` / `127.0.0.1` 调试）可用；部署到公网需要 HTTPS。
- 自动备份在本应用页面打开时触发（防抖计时器 + `online` 事件），不使用后台同步；PWA 关掉后重新打开会先比对 `revision` 再补传。

## 设计说明

- 方向：**quiet paper ledger**。避免「淡紫粉蓝渐变 + 大圆角 + 玻璃拟态 + 到处描边卡片」那类模板化育儿风；用一个纸面底色、发丝分隔线、留白和一套有主见的字体搭配建立气质。
- 色板：纸底 `#f2ecdf`、卡面 `#fbf7ee`、墨绿 `--pine #1e4b3f`、主文字 `#1e2b24`；**珊瑚橙 `#e2603f` 只给孩子自己的实测线和百分位印章**；参考色带用低饱和植物绿。文字对比度按 WCAG 校准（muted ≥ 4.9:1，印章文字 ≥ 4.9:1，图表外沿 ≥ 3:1）。
- 字体：数字用 Fraunces Variable（大字号、细字重、旧式编辑感）；中文标题用系统宋体（Songti SC / Noto Serif CJK 回退），正文用 PingFang SC / 系统无衬线；数字使用 lining + tabular。
- 动效：印章盖下、实测线画出、点浮现、百分位尺从 P50 滑到目标位置；切换指标时内容按方向从侧边轻轻滑入（约 34px + 淡入）、页签指示条平滑滑过去；抽屉进入上滑、退出下滑、遮罩淡入淡出；提示条（toast）停留约 2.8 秒后淡出收起；表单提醒/错误文案出现时有轻微淡入。拖拽都是直接写 transform 跟手（不走逐帧 React 状态），回弹用 `cubic-bezier(0.22, 1, 0.36, 1)`。全部尊重 `prefers-reduced-motion`：减弱动效时抽屉直接开关、不做退场等待，动画/过渡压到近乎瞬时。
- 参考与反例：Intent（暖纸 + 衬线标题 + 柑橘色点睛）、Readwise 的暖编辑风排版、Serif Journal 的纸感；刻意避开常见 AI 生成界面的紫色渐变和「每块都描边」。
- 可访问性：跳转主内容链接、原生 `<dialog>` 底部抽屉、完整表单标签（打开后由容器在 `showModal()` 之后补做一次焦点落位）、回车逐项跳转、指标页签的方向键切换（切换时同步滑动页签指示条与内容入场方向）、图表的键盘读取与数据表等价物、触控目标 ≥ 44px；手柄只是附加手势，关闭按钮、Esc、遮罩和保存按钮都仍然可用。

## 项目结构

```text
src/
  App.tsx                 顶层状态：多档案库、视图切换、保存/删除/改档案、档案新建/切换/删除、云端恢复、toast
  hooks/
    useCloudBackup.ts     云备份状态机：配置/设备/元数据、自动备份防抖、失败重试、手动备份、恢复标记
  components/
    HomeView.tsx          主视图：现状卡、百分位尺、图表、空/超龄状态；左右滑动切指标与入场方向
    GrowthChart.tsx       自绘 SVG 生长曲线（官方色带 + 实测折线 + 选中参考线 + 提示 + 数据表）；触屏点按 / 左右滑动逐点选点
    PercentileRuler.tsx   五段百分位尺
    MetricTabs.tsx        三指标页签（滑动指示条）
    HistoryView.tsx       年度分组的历史列表（逐项对比上一次同项测量，标出 ± 增减）
    RecordSheet.tsx       记一笔 / 编辑 / 删除确认
    SettingsSheet.tsx     当前宝宝档案、删除档案、标准说明、CSV 导出与导入（预览 / 确认 / 结果）、云备份入口
    ProfileSheet.tsx      宝宝档案面板：列表 / 切换 / 新建 / 编辑与删除入口 / 云备份入口
    CloudSheet.tsx        云备份面板：配置表单（COS / S3）、状态卡、立即备份、从云端恢复、断开
    BabyFields.tsx        小名 / 性别 / 出生日期共用字段
    Sheet.tsx             原生 dialog 容器：统一关闭按钮、退场动画、下拉手柄关闭
    Icons.tsx / BrandMark.tsx
  lib/
    standards.ts          标准表读取、插值、百分位估算、五档判定
    storage.ts            多档案库 localStorage 读写、记录/档案校验与增删改
    brand.ts              产品名（芽记 / Sprout）常量，标题与页脚共用
    s3.ts                 浏览器端 S3 客户端：AWS SigV4 签名、PUT/GET/DELETE、ListObjectsV2、错误中文化
    cloud.ts              云配置校验与存取、设备身份、备份文件构建/校验、performBackup、listCloudBackups
    age.ts                日期与年龄换算、备份时间格式化
    format.ts / export.ts  数值格式化、CSV 生成与下载
    csvImport.ts          CSV 导入：解码（UTF-8 / GBK / UTF-16）、解析与校验、按日期合并进档案
    chart.ts              图表横轴范围：最近记录之后 1–2 岁，空状态预览 0–2 岁
    *.test.ts             Vitest 单测（standards / chart / storage / s3 / cloud / csvImport）
  data/wst423.json        官方数值（只读静态资源）
  styles/app.css          全部样式与设计令牌
public/icons/             PWA 图标（脚本生成）
public/_headers          Cloudflare 响应头（构建时复制到 dist/）
wrangler.toml            Cloudflare Workers Static Assets 配置：发布 dist/，SPA 回落
scripts/make-icons.mjs    图标生成
qa/                       浏览器验收脚本（Playwright，驱动本机 Chrome）
shots/                    验收截图（可删）
```

## 验证情况

- `npx vitest run`：7 个测试文件、72 个用例通过（standards 16、chart 4、storage 19、s3 8、cloud 9、csvImport 11、format 5）：官方抽查值、月龄网格、插值、五档边界、男女差异、超范围、单调性、一位小数的百分位格式与百分比释义、七个官方锚点回算、图表横轴范围规则；多档案库往返、默认占位档案与键名、忽略无关旧键且不删除、清洗修复、档案新建/切换/删除保护、记录隔离、同日 upsert、编辑冲突、CSV 导出、年龄换算；SigV4 复现 AWS 公开的 *GET Object* 测试向量签名、COS 虚拟主机地址与查询串规范化、分页列举、404/403/NoSuchBucket/网络错误映射、Path-style；配置校验（COS 必须带 APPID、前缀清洗）、密钥不进备份、备份文件校验与摘要重算、设备身份与元数据、`performBackup` 先快照后 latest 并按设备目录清理到 8 份、`listCloudBackups` 聚合多设备并跳过损坏文件；数值格式化与差值符号（增加带 `+`、减少带 `−`、持平 `±0`、两位小数舍入与去尾零）；CSV 导入的导出往返、UTF-8 BOM / GBK / UTF-16 解码、制表符与分号分隔、任意列序与多余列、带引号与字段内换行时的行号、五种日期写法与全角数字、单位后缀与空值记号、同日多行合并、八类坏行逐行报错并跳过、表头缺失 / 空文件报格式错误、合并进档案时新增 / 更新 / 保持不变 / 补齐缺失指标 / 无改动时原样返回。
- `npx tsc -b --noEmit`：无类型错误。
- `npm run build`：成功；产出 `dist/`、`manifest.webmanifest`、`sw.js`、`registerSW.js`、`workbox-*.js`、`icons/`、`_headers`，预缓存 20 项（约 515 KiB）。
- Cloudflare Workers Static Assets 本地模拟（`npx wrangler dev`，读取 `wrangler.toml`）：`/` 与深链 `/some/deep/link` 均返回 app shell（200）；`/assets/*` 返回 `Cache-Control: public, max-age=31536000, immutable`，`/sw.js`、`/workbox-*.js`、`/registerSW.js`、`/manifest.webmanifest`、`/index.html` 返回 `no-cache`，`/icons/*` 一天，CSP 与其余安全头生效；`/_headers`、`/wrangler.toml` 等不作为文件暴露。在该环境下重跑 `qa/flow_cloud.py`（67 项全过）、`qa/flow_record.py`（含 CSV 导出下载，控制台无报错）、`qa/flow_pwa.py`（Service Worker 激活并接管、清单与三个图标 200、断网刷新后主视图仍在、离线仍可保存记录）全部通过。`npx wrangler deploy --dry-run` 校验通过（读取 19 个资源文件，无需登录）。
- 浏览器验收（Playwright + 本机 Chrome，脚本在 `qa/`）：在 320 / 360 / 390 / 768 / 1280 宽度截图核对；通过真实 UI 走通「空表单报错 → 录入三项 → 同日再记变更新 → 换日期新增 → 软提醒仍可保存 → 非法值拦截 → 历史列表 → 编辑撞日期 → 删除确认 → 切换男童 → 导出 CSV」；验证图表悬停/键盘提示、数据表、头围超 3 岁只展示数值、键盘页签；生产预览下 Service Worker 激活，断网刷新可打开并继续记录。
- 交互验收（`qa/flow_interact.py`，390×844 触屏上下文，CDP 派发真实 touch 事件 + 指针拖拽）：左滑身高→体重、右滑返回、快速轻扫切换、慢速短拖弹回、头围端左滑阻尼不回绕、竖直手势只滚动不切换、在图表上滑动逐条选点且不切指标（提示与参考线实时跟随）、从空白处起手滑动按时间轴选最近点、竖直拖动图表只滚页面不闪提示、轻点图表圆点出提示且不出现边框或焦点环（只有键盘 Tab 聚焦才显示焦点环）、点空白同时收起提示与参考线、聚焦后方向键切换与 Esc 收起、展开数据表时最近的记录排在最上面且表头说明按时间倒序；页签指示条落到当前指标下方，切页时入场动画方向正确（`paneInNext` / `paneInPrev`）；抽屉打开后身高输入框自动聚焦，Enter 身高→体重→头围→保存，toast 进入/退场（`toastOut`）正常移除；× / Esc / 遮罩 / 下拉手柄四种关闭路径与下拉跟手、遮罩变淡、轻拉弹回、上拉阻尼均通过；设置抽屉同样可关闭；`prefers-reduced-motion: reduce` 下关闭与下拉关闭均立即生效；320 宽度无横向溢出、抽屉不超出视口；控制台无报错。
- 多档案与云备份验收（`qa/flow_cloud.py`，67 项全过，dev 与生产预览各跑一遍；无真实 COS 密钥，用 Playwright `page.route` 拦截 `https://*.myqcloud.com/**` 模拟一个会校验 `Authorization: AWS4-HMAC-SHA256` 头的 S3 兼容端点，并模拟 AccessDenied 403 与网络中断）：
  - 全新安装与旧键隔离：空存储首次打开是「小芽的成长记录」、无任何记录，`<title>` 带「芽记」、设置页脚为「芽记 Sprout · …」；首次保存前不写任何存储。预先埋入无关的旧键（含另一份档案库和一份带密钥的旧云配置）后刷新，仍显示空的「小芽」，新键不被写入，旧键原样保留、既不导入也不删除。
  - 多档案：空表单与未来生日被拦截；新建小满后自动切换、首页为空状态、toast 提示；面板显示两个档案且标出「正在看」；切回小芽记录仍在且切换不加 `revision`；给小满记一笔只进小满；设置里删除需二次确认（写明 1 条记录、云端备份不自动删），「先留着」取消，确认后回退到小芽并 toast；只剩一个档案时不再显示删除入口。
  - 云备份：空提交报地域错误；密钥可显示 / 隐藏；保存后配置落在 `sprout.growth.cloud.v1`、密钥不进本地库、不进页面 DOM；约 1.4 秒内自动发出 PUT 快照 → PUT latest（虚拟主机风格 COS 地址、SigV4 头、region 与桶正确），备份体格式 / 摘要 / 设备名正确且不含密钥；状态变为「自动备份已开启 · 最近备份在…」并列出桶、地域、目录、设备；新增记录先本地生效、经防抖后自动上传新 revision 并新增快照；新建档案触发含两个档案的备份；切换档案 2.2 秒内无任何上传；「立即备份」上传期间按钮禁用、完成后恢复；AccessDenied 显示权限中文提示、断网显示含 CORS 指引的提示、恢复后手动重试回到已备份；10 个更早的假快照在备份后被清理到最新 8 份；从云端恢复列表按时间倒序、标识「本机」、跳过损坏文件、卡片摘要正确；确认区写明替换数量与不可撤销，「再想想」收起，确认后本地库被替换（2 档案 3 记录）、活跃档案跟随备份、toast 报数、元数据记为已恢复且 2.3 秒内不回传；断开云备份确认后清除配置回到表单，此后再记一笔不会上传。
  - 390 / 320 宽度：云备份状态页、S3 表单、恢复列表与确认区均不横向溢出、不超出视口，主按钮高度 ≥ 44px；截图核对档案面板、新建档案、设置删除确认、COS / S3 表单、状态卡（成功 / 失败）、恢复列表与确认态。
- 交互回归 `qa/flow_interact.py` 71 项全过；`qa/flow_record.py`、`qa/flow_cloud.py`（67 项）、`qa/flow_import.py`（34 项）仍通过。
- 历史差值验收（`qa/flow_history.py`，15 项全过，390 与 320 宽度截图核对）：最新一条显示 `较上次 +5` / `+0.6` / `+0.6`；身高回落的记录显示 `较上次 −0.5` 并换墨色；体重不变的显示 `较上次 ±0`；当天没量的头围显示 `—` 且没有增减行，下一次量头围时跳过漏量那天、对比更早的值（`+1.2`）；最早一条三项都标「首次记录」；按钮的 aria-label 把增减读成「比上次增加 / 减少 X cm」「与上次持平」「首次记录」；320 宽度下所有增减文字都留在各自列内、页面无横向溢出；控制台无报错。
- CSV 导入验收（`qa/flow_import.py`，34 项全过，390 与 320 宽度截图核对）：设置里同时有「导出 CSV 备份」与「从 CSV 导入」；选入混合文件后先预览「从《import.csv》导入 3 条记录？」——新增 2 条、更新 1 天、另有 3 行不会导入，问题列表逐行写出第 5 / 6 / 7 行的原因（日期看不懂、身高「abc」不是有效的数字、早于出生日期）；确认前本地库不变，点「取消」不改任何数据，取消后还能再次选择同一个文件；确认后结果面板与 toast 报数一致，本地库从 8 条变为 10 条且 `revision` 加 1：已有日期保留原 id 与创建时间、换上 CSV 的身高与头围、保留 CSV 没列的体重，`2026/11/20` 与 `2026年11月21日` 都变成新记录，未涉及的旧记录原样不动；关闭设置后主视图显示导入后的最新身高、历史列表 10 条；GBK 编码的 Excel CSV 能正确解码并新增 1 条；原样再导入一次显示「1 条不变」、`revision` 不变、不弹 toast；只有表头的文件给出无确认按钮的空预览，缺少测量列与 0 字节文件分别给出表头说明与空文件提示；320 宽度下面板不横向溢出、按钮高度 46px；控制台无报错。为让短促轻扫在帧间隔抖动时也稳定识别，轻扫判定改为「逐事件平滑速度与整段平均速度取较大者」，阈值 0.25 px/ms。

## 名字由来

- 中文名 **芽记**：新芽破土、一天一点，像宝宝的身高曲线；「记」是手账式的记录。
- 英文名 **Sprout**：芽、萌芽，也作动词「生长」。技术标识统一用 `sprout`：包名 `sprout`、存储键 `sprout.growth.*`、默认云备份目录 `sprout-growth`、备份格式 `sprout-growth-backup`、GitHub 仓库 [blankPen/sprout](https://github.com/blankPen/sprout)。

## 已知边界

- 身高 / 体重标准表到 81 月龄、头围到 36 月龄；之外只记数值，不给百分位。这是官方标准本身的覆盖范围，不是遗漏。
- 「约第 X 百分位」是基于 7 个官方锚点的估算，不是重新拟合 LMS 曲线；显示到 0.1 是为了读出连续位置，精度仍受 7 个锚点限制。五档位置则由官方阈值直接判定。
- 桌面浏览器里是居中的 480px 宽手机画布（本产品定位为手机 H5/PWA）。
- 未做账号体系、多端合并 / 冲突解决、后台定时同步；CSV 导入只针对当前宝宝档案，只读取日期与身高 / 体重 / 头围（年龄、月龄等列会忽略），不导入 `.xlsx` 等其他格式，也不做跨档案批量导入；未用真实腾讯云密钥联调（S3 客户端已用 AWS 官方签名测试向量与浏览器内模拟 COS 端点验证；正式使用前建议先用测试桶走一遍保存、立即备份与恢复）。
- 云备份明文存放，依赖桶保持私有与子账号最小权限；密钥存于浏览器 `localStorage`，清除站点数据后需重新填写。
- `qa/` 与 `shots/` 只是本地验收痕迹，不影响构建。
