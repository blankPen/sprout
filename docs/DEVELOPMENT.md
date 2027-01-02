# 小芽日记 · 开发与部署文档

> 面向用户的产品介绍、截图与交互演示见根目录 [README.md](../README.md)；在线体验：[https://xiaoya.openz.top/](https://xiaoya.openz.top/)。本文档保留功能细则、部署步骤、数据与同步设计、验证记录与已知边界。

一个安静、克制的宝宝生长记录 PWA：把身高、体重、头围记下来，并在权威同龄参考曲线上看见孩子的位置。名字取「新芽慢慢长，每次长高一点点都记下来」，中文名 **小芽日记**。
界面是「暖纸手账 × 儿保生长档案」——骨白纸底、墨绿主色、只用一种珊瑚橙标记**孩子自己的测量**。

> **本地优先**：记录总是先写进这台设备的浏览器（IndexedDB），支持多个宝宝档案，离线照常记。可选开启**家庭同步**：创建一个家庭并邀请家人，把同一份档案用**端到端加密**增量同步到多台设备（静态 PWA + Cloudflare Worker + D1，云端只存密文）；随时可以导出 / 恢复**手动 JSON 备份**。没有账号体系，没有内置任何历史数据。

## 功能

- **成长（主视图）**：三个指标页签（身高 / 体重 / 头围），每格显示该指标最近一次测量的月日（如「身高 12月19日 · 头围 4月18日」，一眼看出哪项量得旧），带一条会滑动的珊瑚色指示条；**在内容区左右滑动即可切换指标**（左滑看下一项、右滑回上一项；跟手拖动、两端有阻尼不回绕、松手按距离或轻扫速度决定切换还是弹回，竖直滑动仍交给页面原生滚动；在曲线图上起手的滑动留给曲线选点，不会切换指标）。大号实测数值 + 印章式精细百分位（细化到 0.1，如 `58.6`）+ 一句话位置判断（偏高 / 中等偏上 / 中等 / 中等偏下 / 偏低）+ 0–100% 细分百分位尺（每 5% 一格刻度、每 10% 标数字，读数气泡跟着标记走）+ 白话释义（如「比约 58.6% 的同龄女童高，比中位身高高 0.9 cm」）；下方是官方 7 条百分位线（P3 / P10 / P25 / P50 / P75 / P90 / P97）与实测折线。**曲线横轴只画到该指标最近一次记录之后 1–2 岁**（落在下一个整岁刻度上），不会把整张标准表全铺出来；某一项还没有记录时，只显示 0–2 岁的预览。头围标准只公布到 3 岁，所以还在标准范围内的孩子头围曲线横轴到 3 岁收尾，不再往右多画一段空白；超过 3 岁才量的头围仍会单独画在标准带右侧。**手机端把主页压成一屏**：宽度 ≤ 520px 时顶栏、指标页签、现状卡与曲线卡切换为紧凑排版，曲线改用更扁的 viewBox（`src/components/GrowthChart.tsx`），整个主页——最新数值、百分位印章与刻度尺、曲线与图例、简短脚注、标准数据来源说明和「查看数据表」——默认一屏完整显示、不用下滑；只有点开「查看数据表」才需要滚动（在 390×844、393×873、360×800、412×915 等常见手机尺寸上验证；极矮的 320×688 等旧机型才需要少量滚动，底部预留了与悬浮导航栏等高的留白，滚到底时来源说明不会被挡住）。桌面宽度仍使用原来的宽松排版与完整脚注。曲线下方的说明写明数据来源：中华人民共和国卫生行业标准 **WS/T 423—2022《7 岁以下儿童生长标准》**（国家卫生健康委员会发布）。**图表支持全屏**：点曲线卡右上角的全屏按钮，或直接**双击 / 双击轻点图表**（鼠标双击、手指连续轻点两下均可，触屏检测门槛 340 ms / 28 px）即可进入全屏；再次双击、按 Esc、点右上角「退出全屏」都能退出。全屏用页内固定覆盖层实现（不依赖 iOS Safari 不支持的 Fullscreen API，手机、平板、桌面与已安装的 PWA 表现一致），曲线随屏幕宽高重新计算 viewBox 铺满可用区域，大字、粗线保持清晰；选中点、参考线和提示气泡在进出全屏时保留，全屏里仍可左右滑动逐点查看；会锁定背后页面滚动并在退出时恢复原滚动位置，焦点移入覆盖层、Tab 只在覆盖层内循环、退出后回到全屏按钮；空记录时的 0–2 岁预览也可以全屏。
- **记一笔**：底部中央按钮，弹出底部抽屉，一天一条记录（同一天再记 = 更新）。只填量了的项目即可（空输入框占位写着「未填」），打开时光标已在身高输入框；每个输入框下方会用小字提示这一项上一次的测量值（如「上次 104.8 cm · 2025年10月11日」），方便核对有没有输错小数点；日期按钮写着「今天｜更改」。**按回车依次跳到体重、头围，最后一项再按回车即保存**；小数输入做了清洗（逗号可当小数点、最多两位小数）；同一天已存在或编辑撞日期时会明确提示；明显不合理的数值只做软提醒，仍可保存。输入日期可回填当天已有记录。抽屉可**按住顶部手柄下拉关闭**（拉过阈值或快速下甩即滑出，轻拉会弹回；遮罩随下拉变淡），点 ×、按 Esc、点遮罩都会先播完下滑退场再关闭；关闭按钮固定在抽屉右上角，滚动内容时不会跟着滚走。
- **语音记一笔（离线）**：进入应用（非欢迎页）后自动在后台下载离线语音包到 Cache Storage（`sprout-voice-v2`，就绪后清理旧的 `sprout-voice-v1`）：sherpa-onnx 流式 Zipformer2-CTC 中文 small int8 模型（`sherpa-onnx-streaming-zipformer-small-ctc-zh-int8-2025-04-01`，单文件 `model.int8.onnx` + `tokens.txt`，byte-BPE，约 26.4 MB）与 sherpa-onnx WASM 运行时（`public/voice-model/asr.wasm`，约 13.8 MB），合计约 40 MB；这些文件不进 Service Worker 预缓存，由 `src/lib/voiceModel.ts` 按需流式下载并报告进度，失败时自动在恢复联网后重试。**下载完成前不能语音输入**：长按底部「记一笔」只会提示当前进度 / 重试；下载完成后会预热 WASM 识别器（Web Worker 内运行，`src/lib/voiceWorker.ts`），音频经 AudioWorklet 采集成 16 kHz 单声道浮点块送入识别器。按住「记一笔」约 0.45 秒唤起语音（移动超过 10px 取消，松手不会触发普通记一笔），打开记一笔抽屉并在顶部显示手绘消息气泡，实时显示识别文字和解析结果（`src/lib/voiceParse.ts`）：支持中文数字（一百零八点四、十七斤半、一米零八）、阿拉伯数字、厘米 / 毫米 / 米 / 公斤 / 斤（斤自动 ×0.5）、按关键词或单位归类、合理性范围校验；日期默认今天，说了「昨天 / 前天 / 12 月 18 号」等才改。自动填入的字段带「语音填入」标记，手动改过的字段不会被后续识别覆盖；说完点「说完了」后可继续修改再保存。识别结束没有任何可用数值时气泡直接提示「识别失败，可以再说一次，或在下面手动填」；解析前会先纠正常见同音误识别（如「投为 / 头为」→ 头围、「体众」→ 体重、「身搞」→ 身高），避免只说单项头围时被单位兜底误填成身高。麦克风权限被拒、找不到麦克风、语音包缺失都有对应中文提示：权限被拒时气泡标题变为「需要麦克风权限」，并按运行环境（已安装的 Android / iOS PWA vs 普通浏览器标签页）列出重新开启麦克风的具体步骤（系统设置 → 应用 → 小芽日记 → 权限 → 麦克风，或 Chrome 站点权限），按钮文案统一为「再说一次」；`getUserMedia` 与语音引擎初始化在同一次长按手势内并发启动，避免 Android PWA 因等待引擎初始化而丢掉用户激活；约束被 WebView 拒绝时自动退回 `{ audio: true }` 重试。
- **记录（历史列表）**：按年份分组，每天一条，三项指标一览；每项数值下方标出相对上一次同项测量的增减（`较上次 +4`、`较上次 −0.5`、`较上次 ±0`，增加用松绿色，减少用珊瑚色提醒，持平用灰色；第一次记录标「首次记录」，该项当天没量则标签与 `—` 一起淡显、不显示增减；「上一次」取更早记录里最近一次量了这项的那天，中间漏量的日期会跳过）；点击任意一条可编辑、删除（二次确认）；删除后的提示条上带「撤销」按钮（停留约 6 秒），点一下原记录就原样恢复，不必去历史版本里翻。在家庭空间里编辑已有记录时，记录面板顶部还提供「查看历史版本」：列出这条记录被较新修改覆盖的旧版本、同步冲突里落败的较旧版本与被删除的版本，可以一键恢复（作为一次新的修改同步给家人）。
- **多宝宝档案**：点顶栏的名字（如 `小芽的成长记录 ⌄`）打开档案面板。可以新建宝宝档案（小名、性别、出生日期，校验空名、非法或不晚于今天的出生日期）、一键切换到另一个宝宝、通过「编辑 / 删除档案」按钮进入编辑或删除（它和「新建宝宝档案」并排在同一行、等宽对齐）（删除前二次确认并写明会删掉多少条记录，至少保留一个档案）。每个档案的身高 / 体重 / 头围、百分位、历史列表与 JSON 备份完全独立，切换时主视图整页刷新、回到顶部。首次打开是一份中性的占位档案「小芽（女 / 2024-01-01）」，在设置里改成自己宝宝的小名、性别和生日即可开始记录。
- **档案与设置**：点头像打开，标题为「档案与设置」：最上方修改当前宝宝的小名、性别（女宝宝 / 男宝宝，标准表按生理性别切换重算）、出生日期，底部「保存档案」只在字段确实改动后才出现（关掉 × 带不透明圆底，滚动内容不会压到按钮上）；下面依次是删除当前档案、家庭同步入口、数据与备份（JSON 备份导出 / 恢复、清除本地缓存）；「关于这份生长标准」的几段说明折叠在最后，点开才展开。
- **家庭同步（可选，端到端加密）**：设置或档案面板底部点「家庭同步」。在本机档案上「创建家庭」会生成一把家庭密钥（以分组「恢复码」显示一次），把当前全部宝宝档案加密后上传；点「邀请另一位家长」生成一个 **6 位数字配对码**（另一位家长或自己的另一台设备都用同一个入口，不再区分设备类型；10 分钟内有效、只能用一次；家庭密钥用配对码派生出的密钥加密后随配对码一起交给服务器，服务器看不到配对码本身，也解不开密钥）。对方在小芽日记里点「加入家庭」（或欢迎页的「加入家庭」）、输入 6 位配对码和设备称呼就加入：新设备拉取全部档案，之后所有设备各自是本机 IndexedDB 的完整副本，改动在 0.8 秒防抖后自动增量推送，打开、切回前台、联网或每 60 秒会自动拉取，也可以随时点「立即同步」。
  - **离线照常记**：没网时改动先以「待同步」留在本机，联网后自动补传；状态区显示同步中 / 离线 / 有 N 条等待同步 / 已被移出家庭 / 具体错误。
  - **多设备与权限**：每台设备有独立凭证（随机 256 位令牌，服务器只存 SHA-256）。**家庭成员权限相同**：任何成员都可以邀请家人（新家长或另一台设备都用同一个配对码加入）、移除家庭里除本机以外的任意设备，也可以在危险区解散家庭并删除云端数据；服务器只校验请求来自家庭里仍在用的设备，不再区分创建者与普通家长（数据库里的 `role` 字段仅为兼容保留）。「移除」只吊销这台设备的令牌，它立刻无法再同步或拉取新数据，家庭密钥保持不变、不做轮换，所以不会再出现「移除后重新加入却解不开数据」的情况；需要时随时可以生成新的配对码让它重新加入。被移除设备已经下载到本机的数据无法远程抹掉。设备称呼可改，家庭成员都能看到设备列表（最近活跃时间、本机 / 我的设备）；已移除的设备不再展示，只保留仍在用的设备。
  - **冲突与历史（第一版）**：同一条记录或同一个宝宝档案由两台设备改动时按客户端修改时间「较新者胜」（时间戳由服务器钳制在最多超前 5 分钟以内，完全相同则设备 id 字典序大者胜）。被覆盖的旧版本、以及落败的较旧版本都会归档进该条目的服务器历史（每条约保留最近 20 个版本或 90 天，先到为准），在记录编辑面板里能查看并恢复。
  - **多空间**：一台设备可以同时有「本机（不参与同步）」空间和多个家庭空间，各自一份完整数据，在家庭同步面板里切换；加入家庭不会动原来的本机档案；被移除或离开家庭时，如果本机空间还是空白的占位档案，会把当前可读到的记录留作本机档案。任何成员都可以「解散家庭并删除云端数据」，也可以「离开这个家庭」。
  - **手动 JSON 备份**：不管开不开家庭同步，都可以在设置里「导出 JSON 备份」——一份明文、完整的 `sprout-growth-backup` 文件（全部宝宝与记录，不含家庭密钥与任何令牌，也不会上传），文件名 `sprout-backup-YYYYMMDD-HHMM.json`；「从 JSON 备份恢复」与「导出 JSON 备份」并排在同一行、等宽对齐，先校验并预览档案数 / 记录数 / 导出时间 / 来源设备，确认后整体覆盖当前空间（在家庭空间里会作为新的修改同步给家人）；损坏或不是小芽日记备份的文件会被拒绝并说明原因，上限 8 MB。
- **图表交互**：鼠标悬停 / 触屏点按 / 键盘聚焦查看每个点（日期、年龄、数值、位置）；选中时该点略微放大，并用一条垂直虚线标出它在时间轴上的位置，不画外框、光晕或焦点环；手指在图上左右滑动会沿时间轴逐条切换选中节点，提示与参考线实时跟随（从空白处起手滑动也可以；竖直拖动仍交给页面滚动，不会闪出提示）；鼠标按住拖动同样可以逐点扫过；键盘聚焦时保留可见焦点环，方向键逐个切换、Esc 收起；`查看数据表` 展开等价的表格视图，默认按时间倒序（最近的记录排在最上面）；表格改成三列——「日期 · 年龄」（日期下面一行小字写当时年龄，省出宽度）、实测值、位置（`中等 · 49.9%` 这种紧凑写法），在 390px 手机上完整显示不再被截断。缺失的指标不会补 0，也不会产生点。
- **首次使用引导（首屏）**：全新的本机（只有占位档案）第一次打开先看到「小芽日记」欢迎页：右上角 GitHub Star 入口（仓库 [blankPen/sprout](https://github.com/blankPen/sprout)）+ 三步引导——创建宝宝档案（小名 / 性别 / 出生日期，保存后立即生效）、创建或加入家庭（可选，直接打开对应步骤）、装到桌面（捕获 `beforeinstallprompt` 时给出「安装到桌面」按钮，否则给出 iPhone / iPad 与安卓 / 电脑的手动安装路径）。点「先随便看看，直接进入」或「开始记录」后写入 `localStorage['sprout.onboarded.v1']`，以后不再出现。
- **PWA 与权限兼容**：可添加到主屏幕，离线也能打开和记录（生产构建通过 Service Worker 预缓存全部资源）。设置里的「从 JSON 备份恢复」把原生 `<input type="file">` 直接覆盖在按钮面上（不再用隐藏 input 的脚本 click），点击就是原生文件选择手势；家庭同步里的复制在 Clipboard API 不可用时把临时文本框放进已打开的模态 `<dialog>` 内再 `execCommand('copy')`，仍失败时自动选中文字并提示手动复制；`Permissions-Policy` 显式允许 `clipboard-write=(self)`。
- **清除本地缓存**：设置 →「数据与备份」最下方有「清除本地缓存…」按钮，用于换人用这台手机、或者页面一直显示旧版本时把设备恢复成刚装好的样子。**二次确认**：第一次点击只展开确认框，按当前数据量写明「会清掉 N 个宝宝档案、M 条记录，以及家庭同步凭证、密钥和离线页面缓存，清掉后无法恢复」，默认焦点落在「先留着」；点「先留着」什么都不动，点「确认清除」才会执行。在家庭空间里确认框还会说明云端家庭数据不会被删除、但这台设备会退出家庭、需要家人重新生成配对码才能再加入（家庭里只剩这一台设备时还会提示清除后将无法再进入这个家庭），并建议先导出 JSON 备份。确认后依次：尽力通知服务器吊销本机在各家庭里的设备（离线或失败不阻塞）、清空 IndexedDB 全部空间 / 会话 / 密钥 / 同步状态、删掉 `localStorage` 里所有 `sprout.` 开头的键（档案镜像、首次引导标记、设备标识）、在线时删除 Service Worker 的 Cache Storage 离线缓存，然后整页刷新回到欢迎页（占位档案、未引导状态）。
- **手机软键盘适配**：所有输入框都在底部抽屉里。`viewport` 声明 `interactive-widget=resizes-content`，Chrome Android 弹出键盘时布局视口直接缩小，抽屉自然贴在键盘上沿；iOS Safari 等布局视口不变、只缩小可视视口（visual viewport）的浏览器，由 `Sheet.tsx` 监听 `window.visualViewport` 的 `resize` / `scroll`，把抽屉整体上移被键盘盖住的高度（`--sheet-kb`，已计入页面被平移的 `offsetTop`），并用可视高度（`--vvh`）限制抽屉最大高度，键盘收起后自动复位。每次视口变化、聚焦或失焦后都会把当前输入框滚回 `.sheet__scroll` 的可见区域（上方多留出标签的位置），底部保存 / 加入按钮始终停在键盘上方可见；记录、加入家庭、配对码、新建宝宝、设置里的输入框都走同一套逻辑，拉下手柄关闭与退场动画不受影响。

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
npm test                   # Vitest 单元测试（标准数据、百分位、存储、年龄、家庭加密、同步核心、JSON 备份、语音解析）
npm run typecheck          # tsc 类型检查（含 worker/）
npm run build              # 生产构建 → dist/（本地会自动跳过 Cloudflare 开通步骤）
npm run preview            # 预览 dist → http://127.0.0.1:4173（仅静态，不含 /api）
npm run db:migrate:local   # 给本地 D1 应用 migrations/
npm run worker:dev         # 本机全栈：Worker + 本地 D1 + dist 静态资源 → http://127.0.0.1:8787
npm run deploy             # 本机已登录 Cloudflare：确保 D1、应用远端迁移并部署（= ci-provision --force --deploy）
node scripts/make-icons.mjs   # 从 design/logo-sprout.jpg 重新生成全部图标（public/icons）
```

本地联调家庭同步：先 `npm run build`，再 `npm run db:migrate:local`，然后 `npm run worker:dev`，打开 `http://127.0.0.1:8787/`（`/api/v1/health` 应返回 `{"ok":true,"db":true,…}`）。只调界面可以用 `npm run dev`：dev server 上没有 `/api`，创建 / 加入家庭会提示连不上同步服务，本机档案不受影响。

## 部署到 Cloudflare（一个 Worker 同时托管静态资源与同步 API）

线上地址：<https://xiaoya.openz.top/>（绑定在同一个 `sprout` Worker 上的自定义域）。Cloudflare 默认的 `https://sprout.529629354.workers.dev/` 域名在大陆被 DNS 污染、直连不通，日常访问与给家人分享请用自定义域；两者背后是同一个 Worker、同一份 D1 数据和同一套 API（客户端全部使用相对路径 `/api/v1`）。

站点仍然部署在同一个名为 `sprout` 的 Worker 上：`worker/index.ts` 只接管 `/api/*`（`run_worker_first = ["/api/*"]`），其余请求由 Cloudflare 的 Assets 绑定直接从 `dist/` 返回（不占 Worker 调用额度；未知路径按 `single-page-application` 回落到 app shell）。同步 API 的数据放在 D1 数据库 `sprout-sync` 里。

| Workers Builds 配置项 | 值 |
| --- | --- |
| 项目名称（Worker 名称） | `sprout`（与 `wrangler.toml` 的 `name` 一致） |
| 生产分支 | `main` |
| 构建命令（Build command） | `npm run build` |
| 部署命令（Deploy command） | `npx wrangler deploy`（默认值即可，不用改） |
| 预览命令（Preview command） | 默认即可（只在非 `main` 分支构建时使用） |
| 根目录 | `/`（仓库根，留空即可） |
| Node 版本 | `.node-version` 固定为 `22`（也可以在项目设置里加 `NODE_VERSION=22`） |

**推上去就会自动完成的事（不需要手动改 Worker 或建库）**

`npm run build` = `tsc -b && vite build && node scripts/ci-provision.mjs`。前两步构建前端；最后一步只在 Workers Builds 里（检测到 `WORKERS_CI`）生效：

1. `npx wrangler d1 list --json` 查账号里有没有叫 `sprout-sync` 的 D1 数据库，没有就用 `wrangler d1 create sprout-sync` 新建；
2. 把真实的 `database_id` 写回**这次构建工作区**里的 `wrangler.toml`（仓库里的 `00000000-0000-0000-0000-000000000000` 只是占位符，不需要手填）；
3. `npx wrangler d1 migrations apply DB --remote` 应用 `migrations/` 下尚未执行的迁移（`0001_init.sql` 建表、`0002_pairing_code.sql` 给 `invites` 加配对码加密列并清掉旧的邀请链接记录；已执行过的记录在 `d1_migrations` 表里，不会重复执行）；
4. 随后的 `wrangler deploy` 就会把 Worker 脚本、D1 绑定与 `dist/` 资源一起发布。

本地运行 `npm run build` 时会打印一行 skipping 并跳过；`npm run deploy` 带 `--force`，在已登录 Cloudflare 的本机做同样的事并直接部署。

**唯一可能需要的一次性回退**：如果 Workers Builds 的 API 令牌没有管理 D1 的权限（`d1 list` / `d1 create` 报认证或权限错误），构建会失败并打印明确提示。这时在 Cloudflare Dashboard → Storage & Databases → D1 手动创建一次名为 `sprout-sync` 的数据库，把它的 Database ID 填进仓库 `wrangler.toml` 的 `database_id`（并提交）；之后的构建查到同名库会直接复用它，继续自动迁移与部署。

**本地全栈验证**

```bash
npm run build
npm run db:migrate:local
npm run worker:dev      # http://127.0.0.1:8787/ ，/api/v1/health 应返回 {"ok":true,"db":true,...}
```

**仓库里已有的 Cloudflare 配置**

- `wrangler.toml`：`main = "worker/index.ts"`、`compatibility_date = "2026-12-01"`、`[assets]`（`directory = "./dist"`、`binding = "ASSETS"`、`run_worker_first = ["/api/*"]`、`not_found_handling = "single-page-application"`）、`[[d1_databases]]`（绑定 `DB`、库名 `sprout-sync`、`migrations_dir = "migrations"`）。
- `public/_headers`（构建后位于 `dist/_headers`）：全站安全头（`X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY`、`Referrer-Policy: strict-origin-when-cross-origin`、`Permissions-Policy` 关闭摄像头 / 定位 / 支付、仅允许同源 `microphone=(self)`（离线语音记一笔用麦克风）与 `clipboard-write=(self)`，以及 CSP `default-src 'self'; script-src 'self' 'wasm-unsafe-eval' https://static.cloudflareinsights.com; …`（`'wasm-unsafe-eval'` 用于编译 sherpa-onnx WASM 运行时）；样式允许内联以支持跟手滑动与页签指示条；`script-src` 额外允许 `https://static.cloudflareinsights.com`，因为自定义域走 Cloudflare 代理时边缘会往 HTML 注入它的无 Cookie 统计脚本 `/cdn-cgi/rum`，不放行会在每个页面报 CSP 拦截错误）；`/assets/*` 一年 `immutable`；`/sw.js`、`/workbox-*.js`、`/registerSW.js`、`/manifest.webmanifest`、`/index.html` 为 `no-cache`；`/icons/*` 缓存一天。API 响应由 Worker 返回，不走静态规则。
- Cloudflare Pages 不再适用：静态 Pages 不能运行这个 Worker 脚本，家庭同步需要部署在 Workers 上。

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

## 存储、同步与加密

### 本机存储（IndexedDB + 兼容镜像）

- IndexedDB 数据库 `sprout`，对象仓库 `kv`（键值对）；IndexedDB 不可用时退回内存。
- 键：
  - `meta:spaces`：这台设备上的空间列表（`local` 加上创建 / 加入过的家庭 id）；`meta:activeSpace`：当前空间。
  - `space:<spaceId>:library`：每个空间各自的完整档案库 `GrowthLibrary = { schemaVersion: 2, activeProfileId, profiles: GrowthState[], updatedAt, revision }`。
  - `space:<familyId>:familyName`：家庭名称（从密文解出后缓存在本机）。
  - `session:<familyId>`：家庭会话——设备 id、成员 id、角色、随机令牌、当前密钥代次与家庭密钥表（`keys`：代次 → 家庭密钥；新家庭只有 `{ "1": <FK> }`，用配对码加入的设备会拿到整个密钥表，旧版本轮换过的家庭也仍能解开旧条目）。
  - `sync:<familyId>:state`：拉取游标 `cursor` 与最近同步时间；`sync:<familyId>:meta`：每个条目的服务器头信息 `rev / seq / clientUpdatedAt / deviceId / epoch / deleted` 以及尚未发出的本地改动 `pending`。
- 兼容镜像：当前空间的库同时写到 `localStorage['sprout.growth.v2']`（旧版本与本地 QA 脚本用的键）。启动时 `bootRepo()` 若发现 `localStorage` 里的内容与 IndexedDB 的本机空间不同，会采纳 `localStorage`（兼容旧版升级与测试 seed）。
- 设备身份：`localStorage['sprout.growth.device.v1'] = { id, name? }`，只用于手动 JSON 备份里标注来源设备与默认设备称呼。
- 档案结构与之前一致：`profiles[i] = { schemaVersion: 2, baby, records }`，`baby = { id, name, gender: 'girls' | 'boys', birthDate }`，`records[i] = { id, date, height?, weight?, head?, createdAt, updatedAt }`；读取时校验与清洗（坏 JSON 降级、丢弃非法档案、修复重复 / 缺失 id、无效的 `activeProfileId` 回退到第一个档案、丢弃早于出生日期的记录），写入失败（隐私模式 / 空间满）会明确告知且不关闭表单。

### 同步模型

- **条目（item）**：每个宝宝档案是一条（`baby`）、每条测量记录是一条（`record`），家庭名称是固定的 `family-meta`（`family`）。条目 id 是稳定的（宝宝 / 记录自身的 id），内容整体加密为一个密文；删除是墓碑（`deleted = true`，不再保存明文）。
- **增量拉取**：家庭有一个单调递增游标 `families.seq`，每个条目有 `seq`；`GET /sync/pull?since=<cursor>` 只返回游标之后变化过的条目，客户端分页拉完并把游标存进 `sync:<familyId>:state`。
- **推送与冲突（LWW）**：每次本地改动先把 `diffLibrary(上一个库, 新库)` 得到的变更排队成 `pending`（800 毫秒防抖后自动推送，每批最多 50 条，单条密文 ≤ 64 KB）；服务端对每条比较 `clientUpdatedAt`（毫秒；比服务器时间超前超过 5 分钟的会被钳制）与 `deviceId`：
  - 来件较新（或时间相同且 deviceId 更大）→ **接受**：旧的头写进 `item_history(reason='superseded')`，条目 `rev + 1`、`seq` 取新的家庭游标；
  - 来件较旧 → **拒绝**并返回当前头：来件内容写进 `item_history(reason='stale')`，不会被丢弃；客户端收到 `stale` 后用服务器头覆盖本地（落败的旧版本留在历史里）。
- 推送在拉取之前进行（push-then-pull）：离线期间的旧编辑先推上去，被判定为 `stale` 并由服务器归档，再拉到胜出的新版本，两端最终收敛到同一个值。
- 历史裁剪：每个条目在 `item_history` 里保留最近 20 条或 90 天内（以先到为准），写入时顺手清理更早的；`GET /items/:id/history` 返回最近 50 条供查看与恢复。
- 首次加入的设备游标为 0，会拉取家庭里现有的全部条目；应用时先合并宝宝档案再合并记录（推送顺序按条目 id 排序，记录可能排在它所属宝宝之前）。
- 家庭名称也作为条目同步，新设备加入后能看到同一个家庭名。
- 自动同步时机：切到家庭空间、联网恢复、页面回到前台、窗口获得焦点、以及页面可见时每 60 秒；没有后台推送或 Service Worker 后台同步。

### 端到端加密（服务器只存密文）

- **家庭密钥（FK）**：32 字节随机数（base64url 43 个字符）。恢复码就是它按每 4 个字符分组、用空格隔开（`xxxx xxxx …`，最后一组 3 个字符）；解析时忽略空白，不把 `-` / `_` 当分隔符（它们本身属于 base64url 字母表）。
- **条目加密**：`AES-GCM-256`，密钥由 FK 经 `HKDF-SHA256`（salt `sprout-family:<familyId>`，info `sprout-item-v1`）派生；12 字节随机 IV；AAD = `<familyId>|<itemId>|<kind>`，把密文绑定到家庭、条目与类型，防止被挪到别处解密。
- **6 位配对码**：生成配对码时用 `crypto.getRandomValues` 做无偏取模，得到 000000–999999 的 6 位数字（保留前导零）。配对码不发给服务器，而是在本机派生出两个值：
  - `lookup = PBKDF2-SHA256(code, 固定公开盐 "sprout-pair-lookup:v1", 310000 次)`（base64url 43 字符），作为邀请记录的查找键 `token_hash` 上传；服务器看到它，但要反推 6 位码必须对 100 万个候选各跑 31 万次 PBKDF2，代价很高。
  - 用随机 16 字节盐再跑一次 `PBKDF2-SHA256(code, salt, 310000 次)` 得到 `AES-GCM-256` 密钥，把整个家庭密钥表 `{ keyEpoch, keys }` 加密成 `wrap = { salt, iv, cipher, iterations }`（AAD `sprout-pair-wrap:v1`）。服务器只存 `lookup` 与 `wrap`，不知道配对码，也就解不开密钥表。
  - 新设备输入配对码后，同样在本机算出 `lookup` 调 `POST /invites/redeem`，拿回 `token` 与该条邀请的 `wrap`，用本机配对码解出家庭密钥表再解密数据。这样用配对码加入的设备自动拿到整个密钥表（包括旧版本轮换过的旧代次密钥），不会出现「旧条目解不开」。配对码 10 分钟内有效、只能用一次。
- **不再轮换家庭密钥**：移除设备只在服务器上把该设备的 `status` 标成 `revoked`，家庭密钥、代次与条目全部不变。客户端没有 ECDH 密钥对、密钥信封、代次提升或刷新密钥的流程；旧版本测试留下的 `session.publicKey / privateKeyJwk` 字段可缺省、`key_epoch` 与 `items.epoch` 列保留兼容，解密遇到 epoch 对不上时会在本机密钥表里逐个尝试。
- **设备名**：用家庭密钥加密（AAD 绑定到 `device-names|<deviceId>|family`）；加入成功后新设备立刻用自己的令牌上传设备称呼，失败也不影响加入（列表里先显示「设备」）。
- 服务器能看到 / 存储的只有：家庭与成员的随机 id、角色与时间、设备名密文、令牌哈希、每个条目的密文与元数据（id、类型、版本号、客户端时间戳、设备 id、密钥代次、是否删除、字节数）、历史密文、邀请的 PBKDF2 查找值与配对码加密后的密钥表；**看不到宝宝名字、生日、性别、测量值、家庭名、设备称呼、6 位配对码与家庭密钥**。本地测试时直接查过本地 D1：`items.ciphertext`、`item_history.ciphertext`、`devices.name_cipher` 没有任何明文片段；`invites.token_hash` 是 PBKDF2 结果而不是配对码。

### 服务端（Cloudflare Worker + D1）

- 代码在 `worker/index.ts`（自包含，不依赖额外运行库；`tsconfig.worker.json` 单独做类型检查），D1 表结构在 `migrations/0001_init.sql` 与 `migrations/0002_pairing_code.sql`：

| 表 | 作用 |
| --- | --- |
| `families` | 家庭：`id`、`seq` 游标、`key_epoch`（兼容保留，新家庭恒为 1）、`items_count` / `bytes_used`（配额计数）、创建时间 |
| `members` | 成员：`id`、`family_id`、`role`（`owner` / `parent`，权限已拉平，仅为兼容保留）、状态 |
| `devices` | 设备：`id`、`member_id`、`pubkey`（兼容保留，新设备为空串）、`token_hash`（唯一）、加密后的设备名、`status`（`active` / `revoked`）、`last_seen_at`、`revoked_at` |
| `invites` | 配对码：`token_hash`（唯一，= 配对码的 PBKDF2 查找值）、绑定的成员（邀请新家长时为空）、角色、`expires_at`（10 分钟）、`used_at`、以及用配对码加密的密钥表 `wrap_salt` / `wrap_iv` / `wrap_cipher` / `wrap_iter`（迁移 0002 新增；旧链接邀请在迁移时清空） |
| `items` | 每个条目当前的头：`(family_id, id)` 主键、`kind`、`seq`、`rev`、`client_updated_at`、`device_id`、`epoch`、`iv`、`ciphertext`、`deleted`、`bytes` |
| `item_history` | 被覆盖 / 落败的旧版本密文：`reason`（`superseded` / `stale`）、`archived_at` |
| `key_envelopes` | 旧版 ECDH 密钥信封表（已停用，仅为兼容保留，新流程不再写入或读取） |
| `rate_limits` | 简单固定窗口限流：建家庭 10 次/小时/IP、兑换配对码 30 次/小时/IP、生成配对码 30 次/小时/设备 |

- 鉴权：`Authorization: Bearer <token>`，令牌是 24 字节随机数的 base64url，服务器只保存其 SHA-256；每次请求按哈希查设备并关联成员，设备已吊销返回 `401 DEVICE_REVOKED`，所有查询都带 `family_id = 当前设备的家庭`，家庭之间互相隔离（用别的家庭的令牌查条目历史只会得到空列表）。`last_seen_at` 每分钟最多更新一次。
- 配对码：`POST /invites`（已认证）由客户端生成 6 位码并在本机算出 `lookup` 与 `wrap`，服务器只保存它们，10 分钟内有效、一次性（原子 `UPDATE … WHERE used_at IS NULL` 占用）；`POST /invites/redeem` 用 `lookup` 找到邀请，原子占用后建 / 绑成员与设备，返回 `token` 与 `wrap`。邀请另一位家长会新建 `parent` 成员（也可以显式邀请 `owner`），「添加我的另一台设备」把新设备绑到自己的成员 id 上，任何成员都可以为家庭成员生成设备配对码；兑换时返回成员当前的 `role`。`push` 不再校验密钥代次（`epoch` 仍原样保存），`/keys/envelopes` 路由已删除（404）。
- 配额与限制：单家庭最多 20000 个条目、50 MB 密文（超限时该条返回 `QUOTA_EXCEEDED`，客户端保留 pending 并显示原因）；单批 ≤ 50 条；单条密文 ≤ 64 KB（超限返回 `BAD_REQUEST`）；`pull` 每页默认 200、最大 500。
- 免费额度（以 Cloudflare 当前免费计划为准）：Workers 每天 100,000 次请求（静态资源走 Assets 不计入）、D1 每天 5,000,000 行读 / 100,000 行写、总存储 5 GB。一个家庭日常使用的请求量很小（每次同步 3～4 个请求），远在免费额度以内；更需要留意的是同一出口 IP 短时间建太多家庭会触发限流。

### API（`/api/v1`，JSON；错误统一为 `{ ok: false, error: { code, message } }`）

| 方法与路径 | 说明 |
| --- | --- |
| `GET /health` | 健康检查 `{ ok, db, time }` |
| `POST /families` | 创建家庭（客户端生成 familyId / memberId / deviceId 与加密的设备称呼），返回 `token`、`keyEpoch: 1` 等 |
| `POST /invites/redeem` | 用 `{ lookup, deviceId }` 兑换配对码：建 / 绑成员、建设备，返回 `token`、`familyId`、`memberId`、`role` 与加密的密钥表 `wrap: { salt, iv, cipher, iterations }` |
| `GET /family` | 家庭信息、成员与仍在用的设备列表（含加密的设备名、最近活跃；已移除设备不再返回） |
| `DELETE /family` | 解散家庭并删除其全部数据（任何在用成员都可以） |
| `POST /invites` | 生成配对码邀请 `{ role? / memberId?, lookup, wrap: { salt, iv, cipher, iterations } }`，返回 `{ expiresAt }`（10 分钟）；`lookup` 须为 43 字符 base64url，`wrap.iterations` 须在 10000–1000000 之间 |
| `POST /sync/push` | 推送条目 `{ changes: [{ id, kind, clientUpdatedAt, epoch, iv, ciphertext, deleted }] }`，返回每条 `accepted` / `stale` / `error` 与当前 `seq` |
| `GET /sync/pull?since=&limit=` | 按游标增量拉取，返回 `{ items, nextSince, hasMore }` |
| `GET /items/:id/history` | 某条目最近 50 条历史版本密文（含代次、时间、设备、原因） |
| `POST /devices/:id/revoke` | 吊销设备（任何在用成员可吊销家庭内任意设备；不能吊销自己唯一的在用设备 `409 LAST_DEVICE`；幂等；不再触发任何密钥轮换） |
| `POST /devices/me/name` | 更新本机设备的称呼密文 |

### 安全与边界

- 家庭密钥、访问令牌只存在于本机 IndexedDB；页面 DOM 与手动 JSON 备份都不包含它们。恢复码里直接带着 FK，**只发给信任的家人**；配对码在 10 分钟内有效且只能用一次，配对码加加密后的密钥表一起拿到的人（包括服务器管理员或截获邀请记录的人）需要暴力尝试 6 位码才能解开密钥，PBKDF2 31 万次迭代 + 短有效期 + 一次性把风险压到很低；配对码仍请只发给信任的家人。
- 这是零知识设计：服务器无法读取内容，也**无法帮任何人找回数据**。所有设备都丢了只能靠之前保存的恢复码（本版还没有「用恢复码重新加入」的界面）。
- 被移除的设备：服务器立即拒绝它的同步请求，它无法再拉取或推送；但家庭密钥不做轮换，所以理论上它手里已有的家庭密钥仍能解开之后被它用别的方式拿到的密文——实际上它拿不到新密文（推送与拉取都被拒绝），而它已经下载到本机的数据也无法远程擦除。这样换取的是流程简单可靠：移除设备后重新生成配对码，任何新设备（包括被移除后重新加入的设备）都能直接解开全部新旧数据。
- 旧的邀请链接（`#invite=…&k=…`）已完全停用：迁移 `0002_pairing_code.sql` 清空了旧邀请记录，服务端不再接受没有 `wrap` 的 `/invites` 请求，客户端也不再解析地址栏里的邀请链接。
- 冲突用客户端时间做 LWW，依赖设备时钟大致准确（服务器只钳制超前 5 分钟的时间）；第一版没有字段级合并，同一个宝宝档案在两台设备同时改不同字段时后改的那份整条生效，另一份进历史可恢复。
- 自动同步只在应用页面处于打开状态时发生；不存在后台推送、实时长连接或管理员后台。
- 每台设备上的家庭副本、会话与令牌存在 IndexedDB（受浏览器同源策略保护），能解锁这台设备的人就能看到已同步的数据。

## 设计说明

- 方向：**quiet paper ledger**。避免「淡紫粉蓝渐变 + 大圆角 + 玻璃拟态 + 到处描边卡片」那类模板化育儿风；用一个纸面底色、发丝分隔线、留白和一套有主见的字体搭配建立气质。
- Logo：`design/logo-sprout.jpg`（深绿底 `#065736` 上头顶嫩芽的插画小女孩 + 奶油白 Sprout 字样）是唯一品牌源图。主屏幕图标直接用它：`icon-192/512`、`favicon-48` 为圆角透明底（`any`），`icon-maskable-512` 与 `apple-touch-icon` 为全出血方形由系统裁形，`favicon.svg` 内嵌 64px PNG；应用顶栏用同一张图裁出的女孩头像 `brand-mark.png`（160px，`<img>` 渲染，手机 38px / 桌面 40px），保证小尺寸下只有清晰的脸而不是缩成一团的字样。
- 色板：纸底 `#f2ecdf`、卡面 `#fbf7ee`、墨绿 `--pine #1e4b3f`、主文字 `#1e2b24`；**珊瑚橙 `#e2603f` 只给孩子自己的实测线和百分位印章**；参考色带用低饱和植物绿。文字对比度按 WCAG 校准（muted ≥ 4.9:1，印章文字 ≥ 4.9:1，图表外沿 ≥ 3:1）。
- 字体：数字用 Fraunces Variable（大字号、细字重、旧式编辑感）；中文标题用系统宋体（Songti SC / Noto Serif CJK 回退），正文用 PingFang SC / 系统无衬线；数字使用 lining + tabular。
- 动效：印章盖下、实测线画出、点浮现、百分位尺从 P50 滑到目标位置；切换指标时内容按方向从侧边轻轻滑入（约 34px + 淡入）、页签指示条平滑滑过去；抽屉进入上滑、退出下滑、遮罩淡入淡出；提示条（toast）停留约 2.8 秒后淡出收起（带「撤销」按钮的停留约 6 秒）；表单提醒/错误文案出现时有轻微淡入。拖拽都是直接写 transform 跟手（不走逐帧 React 状态），回弹用 `cubic-bezier(0.22, 1, 0.36, 1)`。全部尊重 `prefers-reduced-motion`：减弱动效时抽屉直接开关、不做退场等待，动画/过渡压到近乎瞬时。
- 宽屏主页：窗口宽度 ≥ 980px 时主视图改成两栏——左栏是现状卡（大数字、印章、百分位尺、白话释义与来源说明），右栏是生长曲线卡，顶栏、页签与底部导航跟随 980px 的版心；活动页签的指示条在宽屏下保持短条（72px），不再横跨三分之一屏；记录列表、欢迎页与各个抽屉仍保持 480px 的窄栏居中。
- 一屏主页：手机宽度 ≤ 520px 时采用紧凑的纵向节奏（顶栏 54px、页签 50px、现状卡约 183px、曲线卡约 318–336px），曲线 viewBox 从 360×276 收到 360×220，脚注换成一句短版（完整解释仍在桌面宽度显示）；曲线下方的来源说明在常见手机宽度下为两行；内容超出时仍会正常滚动，不会裁切。
- 图表全屏：覆盖层通过 React portal 挂到 `<body>`（主页内容区在滑动动画里带 transform，`position: fixed` 放在里面会相对内容区定位而不是视口），卡片原位留一个同高不可见占位块以保持布局与滚动位置；全屏 viewBox 由画布实测尺寸换算，短边保持 1–1.8 倍单位缩放，横屏矮窗口自动减少纵轴刻度数量并在高度 ≤ 480px 的横屏隐藏图例与脚注。
- 参考与反例：Intent（暖纸 + 衬线标题 + 柑橘色点睛）、Readwise 的暖编辑风排版、Serif Journal 的纸感；刻意避开常见 AI 生成界面的紫色渐变和「每块都描边」。
- 可访问性：跳转主内容链接、原生 `<dialog>` 底部抽屉、完整表单标签（打开后由容器在 `showModal()` 之后补做一次焦点落位）、回车逐项跳转、指标页签的方向键切换（切换时同步滑动页签指示条与内容入场方向）、图表的键盘读取与数据表等价物、全屏覆盖层的 `role=dialog` / `aria-modal` 与 Tab 焦点循环、Esc 退出、退出后焦点回到全屏按钮、触控目标 ≥ 44px（全屏按钮 38px 视觉 + 伪元素扩到 44px 点击区）；手柄只是附加手势，关闭按钮、Esc、遮罩和保存按钮都仍然可用。

## 项目结构

```text
src/
  App.tsx                 顶层状态：多档案库、视图切换、保存/删除/改档案、新建/切换/删除档案、JSON 备份导出恢复、历史版本恢复、欢迎页、toast
  main.tsx                先 bootRepo() 从 IndexedDB 装载空间与档案库再挂载
  hooks/
    useFamilySync.ts      家庭同步状态机：活跃空间、会话、本地改动排队（防抖）、自动 / 手动同步、生成配对码、移除设备、改名、离开 / 解散、历史
  components/
    HomeView.tsx          主视图：现状卡、百分位尺、图表、空/超龄状态；左右滑动切指标与入场方向
    GrowthChart.tsx       自绘 SVG 生长曲线（官方色带 + 实测折线 + 选中参考线 + 提示 + 数据表）；触屏点按 / 左右滑动逐点选点；手机宽度自动换用紧凑 viewBox；全屏按钮 + 双击 / 双点切换 + 固定覆盖层（portal 到 body）
    PercentileRuler.tsx   五段百分位尺
    MetricTabs.tsx        三指标页签（滑动指示条）
    HistoryView.tsx       年度分组的历史列表（逐项对比上一次同项测量，标出 ± 增减）
    RecordSheet.tsx       记一笔 / 编辑 / 删除确认；家庭空间里可展开「历史版本」并恢复
    SettingsSheet.tsx     当前宝宝档案、删除档案、标准说明、JSON 备份（导出 / 校验预览 / 恢复）、清除本地缓存、家庭同步入口
    ProfileSheet.tsx      宝宝档案面板：列表 / 切换 / 新建 / 编辑与删除入口 / 家庭同步入口
    SyncSheet.tsx         家庭同步面板：介绍与空间列表、创建家庭、恢复码、6 位配对码展示 / 复制 / 分享、输入配对码加入家庭、同步状态、成员与设备（移除确认）、恢复码查看、切换空间、离开 / 解散
    BabyFields.tsx        小名 / 性别 / 出生日期共用字段
    Sheet.tsx             原生 dialog 容器：统一关闭按钮、退场动画、下拉手柄关闭
    Icons.tsx / BrandMark.tsx
  lib/
    standards.ts          标准表读取、插值、百分位估算、五档判定
    storage.ts            多档案库结构、记录 / 档案校验与增删改（纯函数）
    repo.ts               设备本地仓库：空间、档案库、家庭会话、同步元数据（IndexedDB，镜像到 localStorage）
    idb.ts                极简 IndexedDB 键值封装（不可用时退回内存）
    crypto.ts             WebCrypto：家庭密钥与恢复码、AES-GCM 条目加解密、6 位配对码生成 / 规范化、PBKDF2 查找值与密钥表封装 / 解封
    syncCore.ts           纯同步逻辑：diffLibrary、pending 队列、push 结果归并、applyHead 把远端条目折回档案库
    sync.ts               同步 API 客户端与引擎：建家庭 / 用配对码加入 / 生成配对码 / 吊销设备 / 离开；pushPending、pullOnce、syncFamily、历史读取
    backup.ts             手动 JSON 备份：构建、校验、文件名、摘要
    deviceInfo.ts         设备身份与默认设备名
    brand.ts              产品名（小芽日记）与 GitHub 仓库地址常量，标题、欢迎页与页脚共用
    age.ts                日期与年龄换算、时间格式化
    format.ts             数值格式化
    chart.ts              图表横轴范围：最近记录之后 1–2 岁，空状态预览 0–2 岁
    *.test.ts             Vitest 单测（standards / chart / storage / format / crypto / syncCore / backup）
  data/wst423.json        官方数值（只读静态资源）
  styles/app.css          全部样式与设计令牌
worker/index.ts           Cloudflare Worker：/api/* 零知识同步 API，其余交给 ASSETS
migrations/0001_init.sql  D1 初始表结构（families / members / devices / invites / items / item_history / key_envelopes / rate_limits）
migrations/0002_pairing_code.sql  给 invites 加配对码加密列（wrap_salt / wrap_iv / wrap_cipher / wrap_iter）并清空旧邀请链接
scripts/ci-provision.mjs  Workers Builds 里自动查找或创建 D1、写回 database_id、应用远端迁移（--force 本机同样可用）
tsconfig.worker.json     worker 的独立 TS 配置（WebWorker 环境）
public/icons/             PWA 图标、favicon.svg 与顶栏头像 brand-mark.png（脚本生成）
public/_headers          Cloudflare 响应头（构建时复制到 dist/）
wrangler.toml            Worker + Assets + D1 绑定配置
scripts/make-icons.mjs   从 design/logo-sprout.jpg 生成全部图标（sharp，索引色 PNG 压缩）
design/logo-sprout.jpg   Logo 源图
qa/                      浏览器验收脚本（Playwright，驱动本机 Chrome）
shots/                   验收截图（可删）
```

## 验证情况

- 体验与视觉优化（`qa/flow_polish.py`，24 项全部通过，本地 wrangler dev 与线上均可运行）：指标页签显示各指标最近测量日期；头围曲线横轴在 3 岁收尾；数据表在 390px 下横向不滚动、行内含日期 / 年龄 / 数值 / 位置（`中等 · 49.9%`）；记一笔空值与各项「上次…」提示、日期「更改」；删除后出现「撤销」按钮、点击后记录原样恢复且提示「已恢复」；「档案与设置」标题、未改动时隐藏保存栏、关闭按钮有不透明圆底、标准说明默认折叠并可点开、改动性别后保存栏出现；档案面板编辑入口为整行次级按钮（高 ≥ 44px、宽 > 250px）；1280×860 宽屏两栏布局、曲线卡不压底部导航、指示条 ≤ 80px、无横向溢出；欢迎页「先随便看看」为安静的文字按钮且点击区 ≥ 44px。截图：`shots/polish-*.png`。回归：同一构建下 `qa/flow_fit.py`（FAILS none）、`qa/flow_history.py`（FAILS none）、`qa/flow_interact.py`（73 项，FAILS none，其中数据表首列选择器改为 `.chart-data__date` 以匹配新的三列表格）、`qa/flow_import.py`（ALL PASS）、`qa/flow_fullscreen.py`、`qa/flow_keyboard.py`（53 项）、`qa/flow_more.py`、`qa/flow_record.py`、`qa/flow_320.py`、`qa/flow_widths.py`、`qa/flow_range.py`、`qa/flow_backup.py`、`qa/flow_pwa.py`、`qa/flow_sync.py`（E2E OK）、`qa/flow_welcome.py`（WELCOME OK）、`qa/flow_clear_cache.py`（本地 + 家庭共 23 项）、`qa/flow_fine.py` / `flow_fine2.py` 全部通过；`npx tsc -b --noEmit` 无错误、`npx vitest run` 82 项通过、`npm run build` 成功。
- `npx vitest run`：7 个测试文件、70 个用例通过（standards 16、chart 4、storage 18、format 5、crypto 8、syncCore 14、backup 5）。crypto 测试覆盖：家庭密钥与恢复码校验、含 `-` / `_` 的密钥往返、恢复码分组为空格、条目加密解密与 AAD 绑定家庭 / 条目 / 类型、6 位配对码生成（含前导零与分布）与格式 / 规范化、PBKDF2 查找值稳定且不等于配对码、密钥表封装解封（错码 / 篡改密文 / 非法迭代次数都拒绝）与密钥表校验；旧版 ECDH 信封相关代码与测试已删除。
- `npx tsc -b --noEmit`：无类型错误（包含 `tsconfig.worker.json` 对 `worker/` 的检查）。
- `npm run build`：成功；产出 `dist/`、`manifest.webmanifest`、`sw.js`、`registerSW.js`、`workbox-*.js`、`icons/`、`_headers`，预缓存 21 项；本地会打印 `[ci-provision] not running in Workers Builds; skipping…` 并跳过 Cloudflare 开通步骤。
- 本地全栈（`npx wrangler dev --port 8787`，Worker + 本地 D1 + `dist/` 静态资源，先应用 `migrations/0002_pairing_code.sql`）：`/api/v1/health` 返回 `{"ok":true,"db":true,…}`。在该环境跑 `qa/flow_sync.py` 全部通过：
  - 设备 A 用本机 8 条记录创建家庭「芽芽家」→ 显示 43 字符分组的恢复码 → 首次推送后状态「已同步 · 1 台设备 · 端到端加密」；点「邀请另一位家长」生成 6 位配对码（面板大号显示为 `822 102` 这样的分组，10 分钟有效），不产生任何 URL hash。
  - 全新设备 B 打开首页 → 欢迎页点「加入家庭」→ 输入 6 位配对码和设备称呼加入 → 自动拉取到完整数据（宝宝 小芽 + 8 条记录、活跃档案正确、镜像到 localStorage），会话里 `keyEpoch: 1`、只有一把密钥；输错配对码提示「配对码不对或已经失效」，用同一配对码再次兑换提示「这个配对码已经用过了」。
  - B 新增一条记录 → A 手动同步后拿到 9 条；A 把 2026-12-19 的身高从 108.4 改为 108.6 → B 同步后同步到 108.6。
  - 冲突：B 断网后把该记录改成 108.5（较早），A 在线改成 108.8 并同步；B 恢复联网后自动同步，落败的 108.5 被记入历史、本地收敛到 108.8。A 在记录编辑面板展开「历史版本」，看到「同步冲突：较旧的版本 · 爸爸的手机 · 身高 108.5」与两条「被较新的修改覆盖 · 本机」（108.6、108.4），点恢复后 108.5 作为新修改同步回 B。
  - 多宝宝：A 新建男宝宝「小豆」并自动切换档案 → B 同步到两个档案，切到小豆只有空记录；B 给小豆记一笔 80.5 cm，A 同步后小豆档案里出现该记录，小芽档案不受影响。
  - 另一台设备：A 点唯一的邀请按钮「邀请另一位家长」生成新的 6 位配对码（面板不再有「添加我的另一台设备」按钮），设备 C 输入后加入并拿到两个档案；A 的设备列表显示 3 台（本机与两台家人设备）。
  - 移除不轮换：A 移除「爸爸的手机」→ 该设备从成员与设备列表里消失（界面与 `GET /family` 都不再返回已移除设备），设备数变为 2、状态「2 台设备 · 端到端加密」，A 的会话仍是 `keyEpoch: 1` 且只有一把密钥；B 打开同步面板显示「这台设备已被移出家庭，无法继续同步」且按钮禁用；A 用同一把密钥写入一条新记录，C（仍是 2 台设备、第 1 把密钥）成功解出新记录，B 拿不到新记录。
  - API 边界：`/keys/envelopes` 返回 404；`POST /invites` 缺 `wrap` 返回 400；直接发原始 6 位码而不是 `lookup` 兑换返回 400 `BAD_INVITE`；未知 `lookup` 返回 404 `BAD_INVITE`。
  - 离开 / 解散：B「离开这个家庭」后清除家庭会话与密钥，本机保留一份可读的本地档案（小芽 9 条、可继续作为本机档案使用）；A「解散家庭并删除云端数据」后回到本机档案，C 再同步收到凭证失效提示。
  - 权限相同（`qa/flow_sync.py` 2b 段）：B 是通过配对码加入的普通成员（库里的 `role` 仍为 `parent`），打开同步面板同样能看到 2 台设备、看到 A 那台「妈妈的 iPhone」的「移除」按钮（自己那台没有），成员与设备列表里不再出现「创建者」标签，危险区同样有「解散家庭并删除云端数据…」与「离开这个家庭…」。B 用「邀请另一位家长」生成新的 6 位配对码，新设备 D 加入并拉到档案、成员记为新建的家长；随后 B 用自己设备的令牌调用 `POST /api/v1/devices/:id/revoke` 移除 D 的设备返回 200，D 再 `pull` 得到 `401 DEVICE_REVOKED`（已移除设备不计入设备数）。截图：`shots/sync-member-panel-390.png`、`shots/sync-member-panel-bottom-390.png`。
- 手动 JSON 备份（`qa/flow_backup.py`，生产预览）：设置里已不再提供 CSV 导出 / 导入，数据与备份只剩 JSON 一种格式；「导出 JSON 备份」下载 `sprout-backup-YYYYMMDD-HHMM.json`，内容 `format: sprout-growth-backup`、`version: 1`、摘要 1 个档案 8 条记录、不含任何令牌或私钥；选入非备份 JSON 报「这个文件不是小芽日记的 JSON 备份，或者内容已经损坏。」；在新设备（空存储）选入该备份先预览「恢复 1 个档案、8 条记录？（导出于…来自 Mac）」，确认后本机档案变为 小芽 + 8 条记录（含 s8 = 108.4），刷新后仍在 IndexedDB 里。
- 直接调用 Worker API 的边界检查：跨家庭拉取为空、跨家庭查条目历史为空列表；较旧时间戳的推送以及时归档进 `item_history(stale)`；一次 51 条返回 `413 BATCH_TOO_LARGE`；超过 64 KB 的密文与非法 JSON 返回 400；缺少 / 错误令牌 401；同一配对码第二次兑换 `410 INVITE_USED`；被吊销设备的令牌访问 `pull` 返回 `401 DEVICE_REVOKED`；普通家长（`parent` 成员）吊销别的成员的设备返回 200，对方随后的 `pull` 返回 `401 DEVICE_REVOKED`；本地 D1 的 `items.ciphertext`、`devices.name_cipher` 中搜不到宝宝名、记录数值等任何明文片段。
- 回归旧验收脚本（`shots.seed` 已改为同时清空 IndexedDB 与 localStorage）：`qa/flow_record.py`、`qa/flow_history.py`（15 项）、`qa/flow_import.py`（34 项）、`qa/flow_more.py`、`qa/flow_fit.py`、`qa/flow_fullscreen.py`、`qa/flow_interact.py`（73 项）、`qa/flow_320.py`、`qa/flow_widths.py`、`qa/flow_range.py` 通过；`qa/flow_pwa.py` 在生产预览下通过（Service Worker 激活并接管、清单与三个图标 200、断网刷新仍可打开并保存记录）。`qa/flow_sync.py`、`qa/flow_backup.py`、`qa/flow_more.py` 与 `qa/flow_import.py` 里的选择器已针对新 UI（家庭同步入口、JSON 备份按钮）做了调整。
- 未在本地验证的部分：Workers Builds 上用构建令牌真正执行 `d1 list / create / migrations apply --remote`（需要线上环境，见「部署」一节的回退方案）；配对码 10 分钟过期（逻辑简单，仅按时间比较）；多个家庭同时存在于同一台设备时的切换只做了单家庭往返。
- 首屏引导与 PWA 权限（`qa/flow_welcome.py`，本地 wrangler dev 与线上均可运行）：41 项全部通过——首屏出现与标题「小芽日记」、GitHub Star 链接、三项引导、390×844 一屏无滚动、320 无横向溢出、创建 / 加入家庭直达对应面板、模拟 `beforeinstallprompt` →「安装到桌面」→ 已安装、创建档案校验与完成态、创建家庭后恢复码面板的复制回退（临时 textarea 位于打开的 `dialog[open]` 内并复制完整恢复码；全部被拦截时自动选中恢复码并提示）、三步全部完成态、开始记录后写入标记且刷新不再出现、设置页新名字与 Star 入口、两个原生文件输入覆盖按钮且触摸命中的就是 input、点击「从 JSON 备份恢复」弹出文件选择器、测试家庭通过界面解散。
- 改名「小芽日记」：`brand.ts`、`index.html`（title / description / apple title）、`vite.config.ts` manifest、`SyncSheet` 分享标题、`SettingsSheet` 备份提示与页脚、`package.json`、`README` / 开发文档；技术标识（`sprout` 包名、存储键、备份格式、数据库与仓库地址）保持不变。
- 软键盘适配（`qa/flow_keyboard.py`，生产预览与线上均可运行）：53 项全部通过。无头 Chrome 没有真实软键盘，脚本用两种方式模拟：替身 `window.visualViewport` 缩小高度（iOS Safari / 旧版 Android WebView）以及 `page.set_viewport_size` 缩小布局视口（Chrome Android `resizes-content`）。覆盖：记录抽屉聚焦最后的头围输入框、键盘盖住 336px 时抽屉上移到可视区底边、面板高度不超过可视高度、输入框在滚动区与可视区内、保存按钮完整露在键盘上方、键盘弹出时仍可输入、键盘收起后抽屉回到屏幕底部且变量复位；加入家庭面板聚焦 6 位配对码与设备称呼两个输入框（键盘 324px）都能看到且可输入 6 位数字；可视视口带 `offsetTop` 平移时按可见带底边计算上移量；`resizes-content` 场景下布局视口缩小后无额外上移、输入框与保存按钮仍可见、视口恢复后复位；全程无页面报错。截图：`shots/keyboard-record-ios-390.png`、`shots/keyboard-join-ios-390.png`、`shots/keyboard-record-resized-390.png`。
- 清除本地缓存（`qa/flow_clear_cache.py`，生产预览与线上可跑本地空间部分；`QA_FAMILY=1` 另需 Worker + D1，本地 wrangler dev 与线上均可）：
  - 本地空间 13 项通过：按钮出现在「数据与备份」；点击后展开确认框，标题「确认清除这台设备上的全部本地缓存？」，说明含「1 个宝宝档案、8 条记录」「无法恢复」「JSON 备份」，本机空间不含云端 / 唯一设备提示；默认焦点在「先留着」；点「先留着」确认框收起、8 条记录与 `sprout.onboarded.v1` 仍在；再点「确认清除」后整页刷新到欢迎页，`sprout.onboarded.v1` 已删，档案变回占位「小芽 / 0 条」，IndexedDB 只剩 `meta:spaces` 与 `space:local:library`（新占位档案），localStorage 只剩新的 `sprout.growth.v2` 镜像，Cache Storage 的 `workbox-precache-v2-…` 被删除且页面无报错。
  - 家庭空间 10 项通过（共 23 项）：A 创建家庭（只有 1 台设备）时确认框提示「唯一在用…无法再进入这个家庭」；B 用配对码加入后 A 打开设置会刷新设备列表，确认框不再出现唯一设备提示，但仍有「云端家庭的数据不会被删除 / 退出家庭 / 重新生成配对码 / 还没同步到云端的改动会一起消失」；A 确认清除后回到欢迎页且本机不留会话与同步数据；B 用原凭证查 `GET /family` 家庭仍在、设备列表只剩 B，A 的旧令牌再拉取返回 401，随后 B 解散测试家庭。截图：`shots/clear-cache-button-390.png`、`shots/clear-cache-confirm-390.png`、`shots/clear-cache-confirm-family-390.png`。
- 其余历史验收（一屏主页、图表全屏、历史差值、交互手势、PWA 离线、320 / 390 / 768 / 1280 宽度截图）在上一版已逐项通过，本轮回归未发现退化。

## 名字由来

- 中文名 **小芽日记**：每个宝宝都是家里的一棵小芽，一天一点长大；日记是一页页手账式的记录。
- 早期名字「芽记 Sprout」：芽、萌芽，也作动词「生长」。技术标识沿用 `sprout`：包名 `sprout`、存储键 `sprout.growth.*`、IndexedDB 数据库 `sprout`、手动备份格式 `sprout-growth-backup`、D1 数据库 `sprout-sync`、GitHub 仓库 [blankPen/sprout](https://github.com/blankPen/sprout)。

## 已知边界

- 身高 / 体重标准表到 81 月龄、头围到 36 月龄；之外只记数值，不给百分位。这是官方标准本身的覆盖范围，不是遗漏。
- 「约第 X 百分位」是基于 7 个官方锚点的估算，不是重新拟合 LMS 曲线；显示到 0.1 是为了读出连续位置，精度仍受 7 个锚点限制。五档位置则由官方阈值直接判定。
- 桌面浏览器里是居中的 480px 宽手机画布（本产品定位为手机 H5/PWA）。
- 同步第一版：LWW 按客户端时间戳（超前服务器 5 分钟以上会被钳制），不做字段级合并；历史每条约 20 条 / 90 天；自动同步只在应用打开时发生（打开 / 切回前台 / 联网 / 每 60 秒），没有后台推送。
- 家庭密钥无法由服务器找回；本版没有「用恢复码重新加入 / 重建密钥」的界面，恢复码用于保存与核对。配对码在 10 分钟内有效且只能用一次，里面加密带着家庭密钥，只发给信任的人。
- 被移除设备已下载的数据无法远程抹除；移除设备只吊销令牌、不轮换家庭密钥（因此移除后再用新配对码重新加入也不会出现密钥失效）。
- 未用线上环境跑过 Workers Builds 的自动开通与部署（本地用 `wrangler dev` + 本地 D1 完整验证了 API、加密与多设备流程）；若构建令牌没有 D1 权限，按「部署」一节的回退手动建库一次即可。
- 备份只有 JSON 一种格式（全部档案与记录，明文导出，不含家庭密钥与令牌）；恢复时会整体覆盖当前空间的档案，不支持按记录合并导入，也不支持 `.xlsx` 等其他格式。
- 清除本地缓存离线时只清本机数据、不删 Service Worker 的离线页面缓存（否则刷新后无法再打开页面），联网后再清除即可；若家庭里只剩这一台设备，服务器会拒绝设备自行吊销（409 `LAST_DEVICE`），云端家庭保留但本机已无密钥与凭证，确认框里已明确提示这一点。
- 软键盘适配只用无头 Chrome 的模拟视口验证，没有在真实 iPhone Safari / Android Chrome 上实测键盘动画；不同输入法键盘高度不同（由 `visualViewport` 实时给出，代码不写死高度），若个别浏览器在键盘弹出期间不更新 `visualViewport`，输入框仍由浏览器自身的聚焦滚动兜底。
- `qa/` 与 `shots/` 只是本地验收痕迹，不影响构建；`qa/flow_sync.py` 需要可用的 Worker + D1，`qa/flow_backup.py` 可用生产预览或 `wrangler dev`。
