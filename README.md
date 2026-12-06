# F1 导播台 / F1-Director

把官方赛时数据摊成可拖拽的导播台：成绩榜、赛段、天气、赛道图、轮胎与车手圈等，本机一键开跑。

**项目名称：** F1 导播台 / F1-Director  
**壳层版本：** [`VERSION`](VERSION) 当前为 **0.3.0+20261206**（只标识本导播台壳；内嵌时序 jar 仍为 **0.1.15_modify**，勿与壳版本混读）

相对 **v0.2.20**（**v0.3.0** Release）：

- 拉丁/数字 UI 字体为 Arial（PR #106、#108 文档对齐）
- 轮胎 compound 字母更轻字重；曾试 0.08em 光学微调后撤掉（PR #104、#105）
- 成绩榜与赛段成绩的「轮胎」列：表头与胎种徽章作为一组整体居中（最终 #122；#120–#121 为过渡）
- 裁切 STOP 状态徽章，去掉旁边杂点（PR #119）
- 夜间主题：「已连接」与排名下降箭头用官方 F1 红（`#e10600` / `--accent`）；排名上升箭头仍用个人最佳绿，不与中性胎绿混用（PR #123）
- 换位箭头展示约 **2s**（PR #102）；修复：动画中途的 live tick 不再提前清掉箭头（PR #100）
- 顶栏场次条在名称旁显示生命周期状态；悬停不再每秒改 tooltip 倒计时（防闪烁）（PR #107、#110）
- 场次条与赛道旗条改为单层胶囊样式（PR #111）
- 标题栏连接 / `rcStatus` 芯片缩短，详情移到标题 tooltip（PR #109）
- 主视图副标题：场次与状态用空格连接，无中点（PR #112）
- 启动：先等到 `/api/health` 再开导播台窗，修复 `:8720` 绑定竞态（PR #113）
- 导播台使用独立 Edge 配置 `%LOCALAPPDATA%\F1-Director\edge-profile`，与日常 Edge 分离；该配置禁止登录与同步；`minimum_font_size` 为 11。扩展仅能通过 `director\Manage-DirectorExtensions.cmd` 装进这份配置；不修改日常 Edge User Data（PR #114、#115、#117、#118）
- 直播填裁过程中地址栏仍可用；改流地址会退出裁切（PR #116）
- 正赛估计赛道图：自有赛段窗口与间隔间距（PR #103）；修复：领先者迷你赛段先 tick 时 follower 不再猛回弹（PR #101）

相对 **v0.2.19**（**v0.2.20** Release）：

- 成绩榜 / 赛段成绩车号改为队色（PR #93）
- 换位动画期间用箭头替代 POS 列排名数字（PR #94）
- 日常启动加速：合并 PowerShell 进程、源未变跳过发布、更快的端口检测（PR #95）；作者家用机二次日常冷启（盖章跳过路径）UIA 连上约 **1.78s**，#95 前约 **3.29s**（单机实测，非承诺）
- 日常关闭加速：去掉控制台 timeout 倒计时等（PR #96）；中间态关窗约 **3.715s**，此前约 **7.115s**（同上）
- 导播台 `--app` 窗口或进程已消失时跳过剩余约 3 秒 goodbye 宽限；F5 / 最小化仍靠 3 秒宽限取消（PR #97）
- 修复 Windows PowerShell 5.1 下误写只读自动变量 `$PID`，导致就绪后约 300ms 自行退出（PR #98）
- #97+#98 后同一台机 UIA `WindowPattern.Close` 关窗约 **1.092s**，v0.2.19 关闭路径约 **7.12s**（单机实测，非承诺）

相对 **v0.2.18**（**v0.2.19** Release）：

- 导播台 Edge `--app` 窗口启动时禁用扩展（`--disable-extensions`），避免 AdGuard 等影响界面；日常 Edge 不受影响（PR #88）
- 估计赛道图：停车或迷你赛段 2052 时，点冻在最后一格，已超前的会回抽；卢赛尔起终点按 FIA 计时线校准（PR #89）
- 补上 2027 赛道轮廓：巴林正赛（bahrain-1）、阿尔加维 / 波尔蒂芒、伊斯坦布尔、马德里 Madring，并校准起点与朝向（PR #90）
- 练习 / 排位场次结束后，清掉赛道上的停车点；进行中仍保留；正赛 / 冲刺规则不变（PR #91）

相对 **v0.2.17**（**v0.2.18** Release）：

- 估计赛道图：显示点明显超前后改为向前减速滑行，不再猛地向后抽回（PR #86）
- 内嵌 jar 恢复订阅 TimingStats / TopThree，练习/排位/正赛的「最快圈」与各赛段个人最佳会重新有数据（文件名仍为 `0.1.15_modify`）。先前 0.2.17 包里的 jar 漏订了这两路流。

相对 **v0.2.16**（**v0.2.17** Release）：

- 未发车与完赛后冻结估计赛道图圆点；绿旗下 sticky 隐藏停在场上的车（赛后刷新后仍有圈差的车可能仍可见，属预期）
- 在场上车标点对齐赛道中心线
- `state.updates` 不变时跳过整板重绘（剩余时间与 ago 仍 tick）
- 「刷新看板」会先 dispose 旧 iframe，减轻 Edge 内存阶梯上涨
- 内嵌 jar 增加 SSE ping / state 写锁（文件名仍为 `0.1.15_modify`）
- 新增 `director\Pack-Release.ps1`：本地打出官方 win64 zip（UTF-8 文件名与编码标志、with-jre / with-minijre、不含 `docs/` / `.git`，产物与 SHA-256 输出到 `D:\Develop`）

相对 **v0.2.15**（**v0.2.16** Release）：

- Publish-Web 同步末尾自动盖窗口标题：`Sync-WebPublish` 直接调 `Stamp-WindowTitle.ps1`，不再经 cmd `for /f` 解析 `NEEDS_STAMP`；标题分隔符用 `[char]0x00B7`（U+00B7），GBK 代码页不误码
- 增量发布路径：`WebDir` / `DirectorRoot` 与 prune 相对路径在 `GetFullPath` 后再算，`director\..\share\web` 等不再 Substring 抛错，prune 与盖章能跑完
- #69 清理：去掉 `Test-DirectorTitleNeedsStamp` 等遗留跟踪；`Stamp-WindowTitle` 缺 VERSION 用 `return`；按需拷贝 web 内 `VERSION`；`Publish-Web.cmd` / `Start.cmd` 在 sync 失败时正确 `errorlevel` 退出

相对 **v0.2.14**（**v0.2.15** Release）：

- 增量 Publish-Web：仅拷贝内容有变的 UI；`director.html` 标题盖章后以源旁 hash 判断，源未变则不重复拷；源目录已不存在、曾发布过的 web 残留会清理（如已退役的 `fonts-boot.js`），未改动的 `circuits/` 等跳过
- 字体只用系统 UI（拉丁与数字 Arial，中文回退微软雅黑；macOS 栈中含 PingFang SC），首屏不再拉 Google Fonts / Noto
- 冷启动看板 iframe 错峰挂载（成绩榜先、其余约 72ms）；切换布局预设或加看板仍即时挂载，直播/赛道图保活不变
- 启动：`:8720` 已空闲则跳过残留清理；Java 一起动即开导播台窗（不等 `/api/health`）；绑定失败重试一次且不再开第二窗；`Start.cmd` / 便携 JRE 路径补 JVM 启动参数
- 看板数据延迟为 0 时不再保留约 3 分钟缓冲；公告行就地更新、不顶滚列表
- 再次点选当前已保存的布局预设：若经视口缩放后面板已与预设一致则不重建看板；拖改过的布局仍会恢复；「重置布局」行为不变

相对 **v0.2.13**（**v0.2.14** Release 已含）：

- `CIRCUIT_VIEW_ROT`（#44）：12 条赛道用官方 F1.com Track 图标 `bestMatchDeg` 作为默认 `viewRot`（baku 338、catalunya 302、hungaroring 33、interlagos 286、melbourne 46、mexico 33、monaco 339、montreal 230、shanghai 336、spielberg 20、suzuka 233、yas-marina 261）。已与官方一致的赛道仍走 `autoOrientDeg`，不改
- 赛段成绩空提示挪进导播面板 `.p-head`（标题栏右侧，#45），文案「本场次暂无赛段数据」；一旦出现任意 S1/S2/S3/本圈赛段数据即隐藏；底部 `.sectors-note` 已去掉
- 该提示与成绩榜「列」一样右对齐（#46，`flex: 0 1 auto`，spacer 保留）
- 系统窗口标题短号随壳版本：`F1 导播台 · Director · v0.2.14`（仍从 `VERSION` 去掉 `+build`；页内顶栏 logo 不含版本）

0.2.13 已有：锁定估计赛道图观感（#38–#42，不再改算法：Scheme 3 hold-cruise、同一圈迷你赛段棘轮 + 空洞不信任、曲率巡航 PACE_STRAIGHT 1.15 / PACE_CORNER 0.55 / K 带 10–48 / TAU 120ms；本地 SVG 折线曲率，不是 GPS）、窗口标题从 VERSION 短号写入、共享 `translations.rctrans` 覆盖车手/用语（#36）。

0.2.12 已有：Scheme 3 追赶巡航、rotate-then-fit 朝向、flagBounds 旗语、布局保活赛道图 iframe、空状态「等待成绩数据」、心跳 4s / goodbye ~3s / 失联 ~5s、排名换行 1s（**0.3.0** 起约为 2s，见上方变更）。

---

## 效果图

美国站练习赛。成绩榜（含赛段）、赛道图和直播车载画面排在一起；顶栏是场次、剩余时间和天气，直播条上可以设数据延迟。

![导播台效果：成绩榜、赛道图与直播同屏](docs/director-shot-1.jpg)

另一套布局：成绩榜收在左侧，直播铺开，地址栏可以收起。

![导播台效果：窄成绩榜与铺开的直播](docs/director-shot-2.jpg)

图里赛道图还是旧界面的「OpenF1 场次查询失败」。**当前版本不再请求 OpenF1**：轮廓只用本地 f1db SVG，车位是计时估计（不是官方 GPS）。下面才是我们自己做的赛道图。

估计赛道图旗语上色（银石，全部旗况）：本地 SVG + 已有 `track.yellowSectors` / `doubleYellowSectors` / `globalLevel`，黄 / 双黄 / VSC / 安全车 / 红旗 / 全场黄。不请求 OpenF1。多数赛道按离线 `flagBounds` 切段，不再一律等分。进度 0（计时线；巴林仍是文件起点）有一小块方格旗（估计起终点），旗后沿比赛方向有一枚小箭头。同一张图也在 [`docs/trackmap-flags-silverstone.png`](docs/trackmap-flags-silverstone.png)。

![估计赛道图旗语上色（银石，全部旗况）](docs/trackmap-flags-contact-sheet.png)

比赛方向：默认 zoom 下的奥斯汀估计图。方格旗仍在进度 0；一枚小箭头落在旗后不远处、赛道外侧，沿 `CIRCUIT_PHASE` 定向后的切线指向比赛方向。左夜右昼。

![估计赛道图比赛方向箭头（奥斯汀，日夜）](docs/trackmap-dir-austin.png)

进站 P 徽章：`inPit` / 差距含 PIT 的车不画在轮廓上，也不再摊车队色点。赛道图视口左上角只留一块紧凑徽章：红底「P」+ 当前进站人数；人数为 0 时隐藏。悬停或聚焦可看「进站中的车数（退赛/淘汰不计）」。出站后车点回线。示意是默认 zoom 1.05 的估计图，不是真实维修区几何。

奥斯汀：P 徽章钉在面板左上角。

![进站 P + 人数（奥斯汀）](docs/pit-bay-austin.png)

悬停 / 聚焦徽章时的说明：「进站中的车数（退赛/淘汰不计）」。

![进站 P 徽章悬停提示](docs/pit-bay-tooltip.png)

排名换行：成绩榜和赛段成绩在名次变化时，整行按车号滑到新位置（FLIP / `translateY`，约 **2s** / 2000ms ease），而不是一帧跳变。多车同时换位也会一起动；POS（以及成绩榜的差距列）等落到新位置后再改。`prefers-reduced-motion` 时跳过动画、直接落位。这和 jar 下发的掉位闪烁 / ↓N（drop5 / drop10 / flash）是两套效果，互不影响。

Rank swap: both the main timing board and the sector board slide rows to their new places when positions change (FLIP / `translateY`, ~2s / 2000ms ease) instead of jumping. Multi-car reshuffles animate together; POS (and timing gap/interval) update after the slide lands. `prefers-reduced-motion` skips the motion. Separate from the jar’s drop5/drop10/flash blink + ↓N.

![排名换行示意 / rank-swap demo](docs/rank-swap-demo.gif)

原先约 320ms 的换位偏「一闪」；拉到 1s 后整行滑动更跟得上；**当前**时长约为 2s。下面左右对照仍是历史示意（320ms vs 1s），不是实况截图。

![成绩榜换位时长对照示意：左约 320ms，右 1s](docs/rank-swap-320vs1s-before-after.gif)

估计车位（Scheme 3，0.2.13 锁定）：迷你赛段 / 赛段一跳时，点按加速度限制追上测量信念，追上后在 cap 上保持约 1× 巡航直到下一格，不是停住再闪。有轮廓时再乘本地 SVG 折线曲率（直道 1.15× / 弯角 0.55× / K 10–48 / TAU 120ms，示意图不是 GPS）。示意对比，非实况截图。

![估计赛道图追赶巡航示意：停住再闪 vs 1× 巡航](docs/trackmap-chase-before-after.gif)

默认朝向：rotate-then-fit。多数赛道较长一边横着铺满模块（竖向先转 +90°，横向 / 近方保持 0°）；和官方 F1.com Track 图标差大约 15° 以上的赛道用 `CIRCUIT_VIEW_ROT` 覆盖自动朝向。因特拉戈斯示意：左竖放两侧留白，右横放铺满。示意对比，非实况截图。

![估计赛道图自动朝向示意：因特拉戈斯竖放 vs 横放](docs/interlagos-orient-before-after.gif)

旗语区段：有 `flagBounds` 的赛道按 MultiViewer 裁判岗投影切弧，不再一律 1/n 等分。因特拉戈斯示意：左等分把区段 9/10 画在错误的弯上，右 `flagBounds` 落在内场那组弯。巴林 / 斯皮尔伯格 / 巴库仍等分。示意对比，非实况截图。

![估计赛道图旗语区段示意：等分弧 vs flagBounds（因特拉戈斯）](docs/interlagos-flag-sectors-before-after.png)

---

## 和原版的关系

本仓库是对 [F1-RaceControl-Desktop](https://github.com/Xixixiao2007/F1-RaceControl-Desktop) 的**壳层增强**，不是重写整条时序链路。

| 层级 | 来源 | 说明 |
|------|------|------|
| 时序引擎（SignalR → HTTP/SSE、本地 jar） | 上游 + 本地 `_modify` 补丁 | `share/F1-RaceControl-Desktop-0.1.15_modify.jar` |
| 导播台壳（`director.html`、布局、UI 覆盖） | 本仓库 | 启动时发布到 `share/web/`，与 jar 同端口 |

上游主仓：[Xixixiao2007/F1-RaceControl](https://github.com/Xixixiao2007/F1-RaceControl)（MIT）。Desktop 发行说明见其 GitHub Releases。

---

## 致谢

| 角色 | 谁 | 做什么 |
|------|-----|--------|
| 思路 / 产品方向 | **Ryan** | 导播台形态、交互与效果目标 |
| 壳层实现 | **Lumi**（助手 / Grok Bot） | 导播台页、启动脚本、布局持久化、UI 与补丁整合 |
| 启动器图标 | **Lumi** | 透明底赛车剪影 + 描边（`director/assets/F1-Director.ico`，并嵌入 `启动导播台.exe` / 浏览器标签图标） |
| 原版 Race Control | [Xixixiao2007](https://github.com/Xixixiao2007/F1-RaceControl-Desktop) | 官方/社区赛时数据管线与本地方案 |

对外介绍时请写清：**想法归 Ryan，壳层实现归 Lumi，时序底座归上游。**

---

## 开源协议

本仓库壳层（`director/` 下脚本、导播台页、UI 覆盖等）为 **MIT**，见 [`LICENSE`](LICENSE)，版权声明：`Copyright (c) 2026 Ryan / F1 导播台`。

| 项目 | 协议 | 链接 |
|------|------|------|
| F1-RaceControl（时序源码） | MIT · Copyright (c) 2026 Xixixiao2007 | https://github.com/Xixixiao2007/F1-RaceControl |
| F1-RaceControl-Desktop | 以该仓说明为准；时序底座与上表同源 | https://github.com/Xixixiao2007/F1-RaceControl-Desktop |

再分发时请保留本仓 `LICENSE`，并致谢上游 MIT；`share/` 内 jar / JRE 按上游与本仓约定使用，勿单独当成「纯本仓 MIT 二进制」对外宣称。

---

## 怎么运行

1. **推荐：** 双击项目根目录 **`启动导播台.exe`**  
   - 资源管理器里直接显示赛车图标（图标已嵌进 exe，无需再生成 `.lnk`）  
   - 浏览器导播台标签 / Edge 应用窗也会用同一套 favicon（`director/assets/`）
2. 也可以双击 `director\Start.cmd`（无自定义图标）。
3. 脚本会：停掉旧实例 → 把 `director/` UI 发布到 `share/web/` → 用 `share/jre` 拉起 jar（端口 **8720**）→ 等到 `/api/health` 就绪 → 用 Edge/Chrome `--app=` 打开导播台。
4. **关掉导播台标签/窗口后约 3 秒**会停 jar（`visibilitychange` hidden / `pagehide` / `fetchLater` → `/goodbye`）。F5 刷新不会误杀。切标签或最小化不会停服。若标签异常消失，约 **5 秒**无心跳也会停服（心跳间隔 **4 秒**）。也可随时 `director\Stop.cmd`。

端口：

- 导播台页 / API：`8720`
- 生命周期心跳：`8721`（仅本机）

不要直接双击 `director.html`（`file://` 下 SSE/心跳不可用）。

若要把快捷方式放到桌面：对 `启动导播台.exe` 选「发送到 → 桌面」，图标会跟着 exe 走。

### 导播台专用浏览器配置与扩展

导播台使用独立的 Edge/Chrome 用户目录（`%LOCALAPPDATA%\F1-Director\edge-profile`），与日常浏览器分开；新配置默认没有扩展，也不应登录账号或同步。

要在导播台里安装或开关扩展，双击 `director\Manage-DirectorExtensions.cmd`，会打开这份专用配置的扩展页。导播台开着或关着都可以用。这里装的插件只作用于导播台，不会进到日常 Edge。

建议先打开导播台，再运行这个入口。AdGuard 这类会改页面的插件如果装进这份配置，可能再次影响到导播台界面。请勿在这份配置里登录微软账号，否则日常插件可能被同步进来。

启动参数会在上述独立目录下尽量阻止隐式登录与同步（不写系统级 Edge 策略，日常 Edge 不受影响）。若该目录里曾经已经登录或同步过，需要在本机对该配置手动退出账号或删掉整个 `edge-profile` 目录后重装扩展。

每次打开导播台或扩展管理页面前，会尝试在该配置的 `Default\Preferences` 里写入 `webkit.webprefs.minimum_font_size = 11`（仅影响这份专用配置的最小字号，不改页面 CSS）。若导播台 Edge 仍在运行导致文件被占用，需完全关闭导播台窗口后再启动一次才会写入。

---

## 目录结构

| 路径 | 说明 |
|------|------|
| `启动导播台.exe` | 根目录启动器（内嵌图标 → 调 `director\Start.cmd`） |
| `director/` | 导播台源：页面、脚本、UI 覆盖 |
| `director/Start.cmd` | 实际启动入口 |
| `director/Stop.cmd` | 强制停 jar、释放 `:8720` |
| `director/Manage-DirectorExtensions.cmd` | 打开导播台专用 Edge 配置的扩展页（`edge://extensions`） |
| `director/director.html` | 导播台壳页面（引用 `director.css` / `director-app.js`） |
| `director/director.css` | 导播台壳样式（发布到 `share/web/`） |
| `director/director-app.js` | 导播台壳逻辑（发布到 `share/web/`） |
| `director/web-override/` | 覆盖 UI（`app.js` / `rank-swap.js` / `style.css` / 状态 SVG 等） |
| `director/web-override/circuits/` | 本地赛道轮廓 SVG（f1db，不联网） |
| `docs/` | 效果图、旗语拼图、奥斯汀进站 P 示意、比赛方向箭头、排名换行 GIF、追赶 / 朝向 / 旗语区段示意 |
| `director/layouts.json` | 首次布局种子（写入 `share/web/layouts.json` 后以运行时为准） |
| `director/assets/` | 图标源与 favicon（`F1-Director.ico`、浏览器图标） |
| `director/Publish-Web.cmd` | 把 UI（含 assets）拷到 `share/web/` |
| `share/` | 运行时：jar + JRE + 已发布 `web/`（JRE/web 默认不进 Git） |
| `share/F1-RaceControl-Desktop-0.1.15_modify.jar` | 带本地补丁的时序包 |
| `VERSION` | 壳层版本号 |
| `.gitignore` | 忽略 `share/jre/`、`share/web/`、本地 `*.lnk` 等 |

---

## 主要功能（当前）

- 可拖拽多面板：成绩榜、赛段成绩、赛道图、天气、实时流等；布局可锁定（锁定后仍可切换预设，不可重置/删预设）
- 切换布局预设 / 重置时**沿用正在播的直播面板**，估计赛道图 iframe 同样保活（整块面板留在页面里，只改位置和尺寸并 relayout；chase 与旋转不丢，iframe / video 不拆走、不重新载入）。成绩榜等其它看板仍重建。「刷新看板」强制重建看板 iframe（缓存清空，直播不停）
- 看板数据延迟只推迟四周看板和左上角场次，**不改变直播画面**。秒数记在本标签的 sessionStorage：关掉标签即丢，同一标签刷新还在。启动时清掉旧的 localStorage 延迟，避免上一场的缓冲留到下次打开
- 日/夜主题：按钮点击处约 **1s** 圆形扩散切换（View Transition）；启动读盘与布局预设仍瞬时切主题；`prefers-reduced-motion` 时跳过动画
- 顶栏剩余时间：jar 按官方 `Extrapolating`/`Utc` **本地外推**；SSE **至少 1Hz** 推送；秒级向上取整，减轻跳秒
- 赛段 S1–S3：紫/绿/黄（总最佳 / 个人最佳 / 更慢），迷你赛段条与可选 +delta；白天黄/绿/紫与夜间同亮，格子描边更浅
- 赛段成绩有「最快圈」列：各车个人最快（`TimingData.BestLapTime` / TimingStats），全场最快紫、其余绿；「本圈」同色规则
- 赛道图车位是**估计**：轮廓只读 `director/web-override/circuits/` 里的本地 f1db SVG，不请求 OpenF1，也不用官方 GPS。练习 / 排位沿赛段和迷你赛段，正赛用相对领先者的时间差。进站车（`inPit` / 差距含 PIT）不画在轮廓上，只计入视口左上角「P + 人数」徽章；出站后回线。顶栏只有红色「估计」和旋转。默认朝向仍是 rotate-then-fit：多数赛道较长一边横着铺（竖向 +90° / 横向 0°）；和官方 F1.com Track 图标差大约 15° 以上的赛道用 `CIRCUIT_VIEW_ROT` 覆盖 `autoOrientDeg`。对不上的赛道写「未识别赛道」，不联网。已知赛道的进度 0 用 `CIRCUIT_PHASE` 对到计时线（巴林仍是文件起点），并画一小块方格旗（估计起终点）；旗后沿比赛方向有一枚小箭头。画面沿圈加速度限制追赶测量信念（Scheme 3，0.2.13 锁定）：迷你赛段 tick 之间在 cap 上保持约 1× 巡航（有轮廓时再乘折线曲率，弯慢直快：直道 **1.15×** / 弯角 **0.55×** / K 带 **10–48** / **TAU 120ms**；本地 SVG 示意图，不是 GPS），不是停住再闪；新计时若只比外推略靠后，车位保持不回退；迷你赛段前缀褪色或中间出洞也不按残留亮格回拉；真后撤 / 进站仍收回。P 徽章、安全车和起跑线对齐都不是真实几何。细节见 [`director/TRACKMAP.md`](director/TRACKMAP.md)
- 赛道图旗语：用现有 `track.yellowSectors` / `doubleYellowSectors` 上色（黄 / 深黄）。多数赛道按离线 `CIRCUIT_PHASE.flagBounds` 切弧（MultiViewer 裁判岗投到轮廓），`ring.count` 对不上 `flagCount` 时回退等分。巴林无相位、斯皮尔伯格投影离线、巴库中点不沿圈递增，这三站仍等分。红旗、安全车、虚拟安全车给整圈上色。没有弯道实测桩位。预览见上方效果图
- 开赛前成绩榜 / 赛段成绩内容区居中「等待成绩数据」，无数据不显示表头；赛道图空文案稳定为「等待场次信息」
- 轮胎扁圆徽章；成绩榜与**赛段成绩**斑马纹（`tbody` 兼容选择器）；强调色 F1 红 `#e10600`
- 成绩榜 / 赛段成绩排名换行：名次变了时按车号 FLIP 滑动（约 2s / 2000ms），POS 落位后再改；`prefers-reduced-motion` 跳过。不是 jar 的 drop/flash 掉位闪烁
- 轮胎 `Compound`：官方 Stints 增量常只推圈数、不带胎种；jar `deepMerge` 不再用空 Compound 盖掉旧值，读胎种自新到旧扫 stint 并 sticky 最近一次非空，避免成绩榜灰色 `—`
- 正赛预设种子：成绩榜略增高、赛道图略减矮（`director/layouts.json`）
- 天气顶栏：气温、赛道温、湿度、风速风向（中文方位）、气压 hPa、降雨文案；悬停分项提示
- 状态列 SVG：进站 / 出站 / 停止 / 退赛 / 出局等
- 页面关闭自动停服；心跳 **4s**，告别宽限约 **3s**，失联兜底约 **5s**
---

## 开发与发布备注

- 改 `director/web-override/` 或 `director.html` 后跑一次 `director\Publish-Web.cmd`，或直接再开 `启动导播台.exe`（启动流程会发布）。
- 系统窗口标题（浏览器 / Edge `--app` 的 `<title>`）在 Publish-Web / Start 时从根目录 `VERSION` 写入，格式 `F1 导播台 · Director · v{短版本}`（去掉 `+build`）；页内顶栏 logo 不含版本。
- 排名换行自测：`node director/web-override/rank-swap.test.js`；界面上换位成绩榜或赛段成绩里任意两车的 POS 应看到整行滑动。
- 关页停服时序自测：`node director/lifecycle-heartbeat.test.js`（心跳 4s / 告别 ~3s / 失联 ~5s）。
- 窗口标题版本自测：`node director/window-title-version.test.js`。
- 直播地址历史自测：`node director/stream-url-history.test.js`（载入记历史、去重、上限 20、单条删除；清除只停当前流）。
- `share/web/` 为生成物，以 `director/` 为源。
- 内嵌 jar（`share/F1-RaceControl-Desktop-0.1.15_modify.jar`）含本地补丁：顶栏剩余时间外推 + SSE ≥1Hz 推送、Stints `Compound` sticky / `deepMerge` 保胎种、SSE ping / state 写锁、TimingStats / TopThree 订阅等；壳层版本见 `VERSION`，勿与 jar 标号混读。
- 打官方 Release zip：在 Windows 本机（`D:\Develop\F1-Director`）跑 `director\Pack-Release.cmd`。会先 `Publish-Web`，再打出 `F1-Director-v{短版本}-with-jre-win64.zip` 与 `-with-minijre-win64.zip`（ZIP 使用 UTF-8 文件名与语言编码标志；不含 `docs/`、`.git`、`*.bak`）；仅输出到 `D:\Develop`，打完清理 staging 并打印每个 zip 的体积与 SHA-256。不创建 GitHub Release（需另行上传）。
- 合并进 `main` 请用 **`git merge --no-ff`**，不要快进合并。
- 分支命名：`{base}_{content}`（如 `main_timingWeatherCache`）。
- GitHub Releases 同一壳版本可能提供两个 win64 zip（亦可用 `director\Pack-Release.cmd` 在本地打出同款布局）：
  - `F1-Director-vX.Y.Z-with-jre-win64.zip` — 完整 Temurin JRE（体积大）
  - `F1-Director-vX.Y.Z-with-minijre-win64.zip` — jlink 精简运行时（`java.base`、`jdk.crypto.ec`、`jdk.crypto.cryptoki`、`jdk.crypto.mscapi`、`jdk.httpserver`；体积小很多）
- mini 足够跑导播台壳（Edge `--app` UI）；若行为异常，再试完整 with-jre zip。
- 仓库仍不提交 `share/jre`（以及 `share/web`）；带 JRE 的「解压即用」包只走 GitHub Release。
- **v0.2.15** 起 GitHub Release zip 不含 `docs/`（README 截图仍留在仓库 / GitHub 页面）。
- Windows 任务栏 / 小尺寸 ICO 条目应保持 BMP/DIB（仅 256 用 PNG），避免 Shell 忽略 PNG 小图后把 256 缩小显示。
---

## 相关链接

- 本仓：https://github.com/Ryan-1021/F1-Director  
- 上游 Desktop：https://github.com/Xixixiao2007/F1-RaceControl-Desktop  