# Changelog

## v13.2.0 — 2026-12-21

### Added
- **Gist `ETag` / `304` 省配额与 Revision 冲突锚点**：`ghSync` 向后兼容新增 `lastRemoteEtag` / `lastRemoteRevision`；`onlyIfNewer` 静默拉取与后台冲突预检在存在 ETag 时携带 `If-None-Match`，`304 Not Modified` 零正文解析直接跳过/放行 PATCH；手动强制拉取与冲突合并严禁携带该头；`GET` 200 时优先以服务端 `history[0].version` 判定云端是否变动（免疫客户端时钟偏差），老数据回退 `updatedAt` 比较；推送成功后写入新 revision 与 ETag（响应无 ETag 时清空旧锚点）；切换 Gist ID、清空本机与恢复默认同步清空锚点
- **Chrome MV3 原生 `/_favicon/` 与远程图标负缓存**：`buildChromeFaviconUrl()` 在扩展环境生成本地 `/_favicon/` 地址并排在 `favicon.im` / Google / iowen 之前（自定义图标、品牌 SVG、离线字典仍优先）；内网/本地地址仅尝试本地原生 favicon，绝不回退第三方；新增 `failedRemoteIconHosts` 内存负缓存（24 小时 TTL、上限 500 条），某 host 全部第三方探测失败后直接走首字母兜底，手动刷新图标前清除负缓存
- **统一内网/本地地址拦截**：`isPrivateOrLocalUrl()`（保留 `isPrivateHostOrUrl` 别名）新增无点号单标签主机名（`nas` / `gitlab` / `localhost`）、`.home/.internal/.corp/.localhost/.localdomain` 后缀、IPv6 ULA/链路本地/IPv4 映射识别；快捷收藏、图标回退与死链体检统一复用，内网主机不发往外部服务

### Fixed
- **主题快速连点竞态**：`toggleTheme()` 引入递增 `themeTransitionSeq`，仅最新序号可移除 `theme-no-transition` / `theme-animating`；捕获被中止过渡的 `AbortError`，连续快速切换无残留临时类、零 `unhandledrejection`
- **农历计算固定东八区**：`Intl.DateTimeFormat('zh-CN-u-ca-chinese')` 显式 `timeZone: 'Asia/Shanghai'`，传入日期统一按目标公历年月日的 CST 12:00（`Date.UTC(y, m - 1, d, 4)`）构造，消除非 UTC+8 时区跨午夜偏差
- **弹窗 `inert` 监听精准化**：`bindOverlayInert()` 移除 `document.body` 的 `childList`/`subtree` 全局观察，改为对每个已知静态浮层根节点单独 `observe(el, { attributes: true, attributeFilter: ['class'] })`，使用 `WeakSet` 幂等防重复绑定

### Changed
- **`glass/controls.js` 拆分**：拆为 `glass/spring-buttons.js`（234 行：`Spring`、指针高光、主按钮交互）与 `glass/glass-widgets.js`（229 行：开关/滑块/标签/Dock/`ResizeObserver` 生命周期）；删除旧 `controls.js`；`liquid-glass.js` 门面保持 129 行与全部导出签名兼容；同步更新 `check-release.mjs`、`glass-modules.test.js`、`css-classes.test.mjs` 与 README
- 版本升至 `13.2.0`

### Tests
- 单测扩至 **132 例**：新增 `theme-toggle.test.js`（快速连点 5 次竞态与零 unhandledrejection）、`overlay-inert.test.js`（仅监听浮层节点 class 且幂等同步 inert）；扩充 `net.test.js`（`buildGhHeaders` / `extractGistRevision` / `getResponseEtag` / `isRemoteGistChanged`）、`background-sync.test.js`（ETag 304 放行、revision 优先冲突判定、推送后锚点刷新/清空）、`calendar.test.js`（UTC 与 Asia/Shanghai 跨进程一致）、`url-utils.test.js`（单标签主机名/内网后缀/IPv6）、`icons.test.js`（原生 `/_favicon/` 优先级、内网隔离、负缓存与刷新清除）、`glass-modules.test.js` 与 `css-classes.test.mjs`（新子模块与旧文件清理）
- 全量冒烟扩至 **54 项**：新增快速连点主题 5 次后无残留临时类断言
- 跨端同步 Mock E2E 新增：手动拉取/冲突合并不携带 `If-None-Match`、启动静默拉取携带 `If-None-Match` 命中 304 零正文解析、后台冲突预检 304 放行 PATCH、时钟倒退但服务端 revision 变化仍触发冲突且不覆盖云端

## v13.1.1 — 2026-12-19

### Fixed
- **后台同步冲突检测不再静默吞错**：`executeBackgroundPush()` 冲突检测阶段（`GET /gists/:id`、JSON 解析、`resolveGistFileContent()` 补拉 `raw_url`）任何失败立即中止并写入诊断日志，严禁继续 PATCH/POST 覆盖云端；`js/shared/net.js` 新增 `createSyncHttpError()` / `getRetryAfterSeconds()` 统一 HTTP 状态码分级：401/403 致命鉴权错误不进入退避、404 提示 Gist 不存在且不静默覆盖、429 优先遵循 `Retry-After` 或采用更长退避、5xx / 网络异常 / `raw_url` 异常进入后台 `alarms` 退避；页面拉取、页面推送与后台推送保持一致
- **访问统计单一真源**：`recentVisits` 仅记录最近 40 条访问顺序，浮层展示次数统一读取 `ws_v13_visit_stats`（兜底 1），修复被挤出 40 条后再次点击计数归 1 的分叉；删除单条最近访问 / 清空最近访问仅移除历史不删累计统计；重复书签清理改为按剩余书签 `canonicalUrlKey` 集合清理孤儿统计，保留被保留书签的累计访问次数
- **工具弹窗 `ResizeObserver` 泄漏**：`enhanceLiquidControls()` 创建的观察者按容器登记到 `WeakMap`，切换 / 关闭工具与重复增强前统一 `disconnect()`；门面新增导出 `disconnectLiquidControls()`
- **数据中心危险操作箭头**：移除 `textContent` 文本符号覆盖，保留内联 SVG 图标并切换 `rotate-180`（`utilities.css` 定义 + `transition-transform` 平滑过渡），多次展开 / 收起与重开弹窗状态始终一致
- **日历跨午夜刷新**：记录基准日期键，1 秒时钟 tick 与 `visibilitychange` 恢复可见时做 O(1) 字符串比对；停留在昨天月份自动跟进新月份，手动浏览其他年份 / 月份仅重绘高亮与「下一个节日」提示
- **书签卡片悬停过渡与死代码清理**：`.bookmark-card` 恢复 `transform / box-shadow / border-color` 过渡并受 `theme-no-transition` 与 `prefers-reduced-motion` 控制；移除 `tabBtnMemo` / `tabBtnTodo` 残留监听与样式分支
- **空间切换后 Dock 残留描边白框**：`updateSpaceDockActiveState()` 始终为所有 Dock 按钮保留 `border-transparent`，修复来回切换「首页聚焦 / AI 创作 / 媒体设计」后未选中按钮出现浅色边框的问题

### Changed
- **主题切换收敛过渡动画**：切换期间临时添加 `html.theme-no-transition`（通配子元素 `transition: none !important`，不影响 `::view-transition-*`），在 `transition.finished.finally` 中移除；降级分支 `html.theme-animating` 仅作用于关键顶层表面而非通配 `*`；页面隐藏时跳过主题图标弹跳动画
- **空间切换增量更新 Dock**：复用 `updateSpaceDockActiveState()` 原地更新选中态与玻璃透镜滑移，不再整块重建 Dock 按钮、重复挂载 ResizeObserver 与重算折射滤镜；仅在无 Dock 时全量渲染
- **指针高光节流与触屏跳过**：`pointerType === 'touch'` 跳过高光计算；`pointermove` 通过 rAF 合并节流并缓存悬停玻璃表面与 `DOMRect`（滚动 / 尺寸变化时惰性刷新），消除每帧 `closest()` 与布局回流；按钮拖拽复用 pointerdown 缓存矩形
- **渲染、图标查找与空闲动画优化**：`.bookmark-card` 增加 `content-visibility: auto; contain-intrinsic-size: auto 108px`；`renderMainContent()` 直接向 `preloadIconsForBookmarks()` 传入本次实际渲染且含 `iconKey` 的书签子集；`getHighDefIconInfo()` 预建 `host -> svg` Map 实现精确域名与父域名 O(1) 匹配；`.animate-ping` 替换为克制静态圆环 `.live-dot`，页面隐藏时暂停 `.colon-blink`
- **原生 Intl 零依赖农历节日**：`calendar.js` 使用 `Intl.DateTimeFormat('zh-CN-u-ca-chinese')` 动态计算除夕（判断「明天是正月初一」，兼容 29/30 天腊月）/ 春节 / 元宵 / 端午 / 中秋 / 重阳 / 腊八，闰月不误标，突破 `CNY_TABLE` 2032 年限制；保留 `CNY_TABLE` 作为 2026–2032 权威校准
- **可访问性与存储细节**：数据中心页签、左栏 / 弹窗残留 `<12px` 文本、键帽与滑动确认标签统一提升至 `12px`（`0.75rem`）；`storage.onChanged` 自写防回环由固定 60ms 全局窗口改为按写入键 pending 计数 + `storage.set` 回调后短宽限窗口释放
- 版本升至 `13.1.1`

### Tests
- 单测扩至 **116 例**：新增 `background-sync.test.js`（冲突检测 500 / 网络错 / `raw_url` 失败严禁触发 PATCH 并进入退避；401/403/404 不进入退避；429 遵循 `Retry-After`）、`storage-pending.test.js`（按写入键 pending 与宽限释放）；`visit-stats.test.js` 补齐超出 40 条后计数一致、删 / 清空保留 `visitStats`、去重仅清理孤儿统计；`calendar.test.js` 补齐 2026 / 2035 跨十年 Intl 农历节日、闰月边界与跨午夜视图跟随；`icons.test.js` 补齐品牌 Map 查找
- 全量冒烟扩至 **53 项**：新增 Dock 原地更新、`content-visibility: auto`、主题切换期间子元素过渡抑制 / 结束后恢复且无残留类名、工具弹窗关闭后 `ResizeObserver` 正确 `disconnect()`、左栏与数据中心最小字号 ≥12px 且无 `.animate-ping`、危险操作箭头保留内联 SVG 并旋转 / 重开复位

## v13.1.0 — 2026-12-18

### Added
- **Gist `truncated` + `raw_url` 补拉**：`js/shared/net.js` 新增 `resolveGistFileContent(file, { fetcher, signal })` 与 `isAllowedGistRawUrl()`；超过 1MB 被截断的主数据 / 图标文件自动拉取 `raw_url` 完整正文，默认不携带 `Authorization` 头避免 CORS 预检失败；仅允许 `https://gist.githubusercontent.com/` 与本地 Mock 域名，401/403/404 受控报错并写入诊断日志；页面同步与后台冲突比对统一接入
- **独立访问遥测 `ws_v13_visit_stats`**：点击书签仅更新最近足迹与访问频次映射表，不再改写 `bookmarks`、不写入同步时间戳、不触发 `SYNC_PUSH` / 防抖云推送；`search.js` 与地址栏 omnibox 加权检索读取新键并兼容旧 `bm.visits` 字段；导出 / 导入 / 快照恢复 / 清空本机 / 恢复默认 / 清理历史同步维护该键
- **首屏图标预热**：`preloadFirstScreenIcons()` 在首次渲染前预热当前空间前 18 个 `iconKey` 图标（60ms 短超时，不阻塞首屏），保持 LRU 上限 200，非首屏空间继续按需异步加载
- **右侧迷你日历**：时钟天气卡与春节倒计时卡下方新增月历卡片，日期格标注节日 / 活动（元旦、情人节、劳动节、国庆节、程序员节、平安夜、圣诞节、跨年、春节 / 除夕 / 元宵等），支持上下月切换、回到今天与点击日期查看提示；`tests/calendar.test.js` 覆盖网格与节日映射
- **主题切换动效**：`toggleTheme` 使用 View Transitions API 以按钮/点击位置为圆心做 `clip-path` 圆形扩散揭幕，不支持或 `prefers-reduced-motion` 时降级为全局颜色平滑过渡；主题按钮图标带弹跳动画
- **右侧栏重排与图标**：标题行与中栏分组标题行对齐（高 32px / 间距 14px），顺序为时钟天气 → 春节倒计时 → 迷你日历 → 今日待办 → 便签，整列可内部滚动；最近访问浮层改用网站图标
- **数据中心弹窗固定尺寸**：`.dc-modal-card` 固定高度 600px（小屏 `max-height: calc(100vh - 2rem)`），切换 4 个页签不再改变弹窗尺寸
- **数据中心 4 页签**：弹窗顶部新增「云同步 / 导入与备份 / 书签体检 / 维护与诊断」水平分段页签（复用 Liquid Glass 指示器，支持 `← → / Home / End` 键盘切换与 `role="tablist/tab/tabpanel"` 语义），打开默认停留在云同步且首屏一屏完整展示

### Changed
- **`liquid-glass.js` 模块拆分与 WebGL2 懒加载**：拆分为 `js/app/glass/refraction.js`（208 行）/ `controls.js`（391 行）/ `lens-webgl.js`（374 行）+ 统一门面 `liquid-glass.js`（124 行），对外导出签名保持兼容；滑动确认条初始化时动态 `import('./glass/lens-webgl.js')`，常规打开首页零 WebGL 代码解析开销，加载失败无缝降级 CSS 玻璃球
- **无障碍 `inert` 回归基础层**：`bindOverlayInert()` / `syncOverlayInert()` 从液态玻璃模块迁移至 `js/app/ui-utils.js` 并由 `bootstrap.js` 独立初始化，停用液态玻璃层仍保持隐藏弹窗焦点隔离
- **空间导航去重与计数口径统一**：移除左栏底部重复的「空间分组直达」列表；首页左栏标题改为「全部书签」并展示书签总数，与顶部 Dock 的当前空间/置顶计数口径区分
- **搜索区收口**：搜索框右侧新增可点击 `⌘K` 实体键帽按钮（打开命令面板），空输入时「筛选」按钮降级为中性样式、输入关键词或切外部引擎时恢复强调色；压缩搜索舱上下留白约 24–40px
- **右侧仪表盘重排**：时钟/日期/天气/春节倒计时合并为紧凑概览（春节倒计时收敛为内联胶囊并保留倒计时天数与进度条）；「今日待办」与「便签」拆为两张独立卡片排在概览下方，1440×900 首屏无需滚动即可查看并操作
- CI / Release 工作流升级 `actions/checkout@v5` / `actions/setup-node@v5`；`scripts/check-release.mjs` 增加 `js/app/glass/` 打包包含校验
- 版本升至 `13.1.0`

### Tests
- 单测扩至 **101 例**：新增 `visit-stats.test.js`（访问遥测独立存储、不修改书签/不触发同步、旧 `visits` 字段兼容）、`glass-modules.test.js`（门面导出兼容、子模块行数红线、WebGL2 动态加载守卫）、`calendar.test.js`（月历 42 格与节日/活动映射）；补充 Gist truncated 补拉 / raw_url 白名单 / 401/403/404 报错、首屏图标限量预热、`css-classes.test.mjs` 页签与搜索按钮类名校验
- 全量冒烟扩至 **44 项**：新增左栏去重与计数口径、右栏顺序（标题→时钟天气→春节倒计时→日历→待办→便签）、日历 42 格与节日标注/切月、⌘K 入口与筛选按钮空闲态、常规首页不加载 WebGL2 透镜模块且滑动确认按需加载、数据中心 4 页签与键盘切换
- 跨端同步 Mock E2E 新增 `truncated + raw_url` 补拉断言（含 raw 请求无 Authorization 校验）与「点击书签不触发云推送」断言；会话态 Token / 诊断导出适配维护页签

## v13.0.0 — 2026-12-18

### Added
- **统一 Schema 版本迁移管线**：新增 `js/shared/migrations.js`（顺序执行、快照/回滚、旧标志基线推断）与 `js/app/migrations.js`（v1 旧内嵌图标迁移 → v2 待办/Prompt/墓碑集合规范化 → v3 同步元数据基线）；统一使用 `ws_schema_version`，成功后清理旧 `ws_v11_icon_migrated` 标志；失败自动回滚存储与内存状态并记录诊断事件
- **图标按需加载与 LRU 上限**：`initIconCache()` 不再启动全量读取 IndexedDB；新增 `ensureIconLoaded()` / `preloadIconsForBookmarkIds()`，按当前渲染视图书签并发按需加载并刷新卡片；内存缓存 LRU 上限 200（`ICON_CACHE_LIMIT`），导出备份 / 云同步时按需显式读取全量图标（`getAllIconDataMap()`）
- **本地可观测性**：新增 `js/shared/diagnostics.js`，最近 50 条环形日志缓冲区记录迁移 / 同步 / 存储 / 降级 / 运行时异常；数据中心新增「导出诊断报告」，自动脱敏 GitHub Token、Gist ID、URL 查询参数与敏感字段
- **凭证安全增强**：云同步配置新增「仅当前会话保存 Token」开关（默认关闭）；开启后 Token 仅写入 `chrome.storage.session`（网页端降级 `sessionStorage`），本地 `ghSync` 不落盘 Token，刷新后自动恢复，后台推送同样支持会话 Token
- **跨端同步多上下文 Mock E2E**：新增 `tests/e2e/sync-mock.spec.mjs`（`npm run test:e2e:sync`），A/B 双持久化 Profile 通过 `context.route` 拦截 Gist API，覆盖首次创建 → 拉取基线 → 冲突横幅 → 合并两边 → 墓碑防复活 → 图标哈希跳过 → 500 重试退避与恢复清零，以及会话态 Token 与脱敏诊断报告导出
- 新增单测：`migrations.test.js`、`diagnostics.test.js`、`session-token.test.js`，并补充图标 LRU / 图标哈希稳定性断言

### Changed
- **大文件领域拆分**：`js/app/main.js` 1029 行拆为薄入口 + `bootstrap.js` / `app-runtime.js` / `events-shell.js` / `events-content.js` / `events-modals.js` / `events-global.js`；`background.js` 858 行拆为入口 + `js/background/workspace.js` / `quick-save.js` / `omnibox.js` / `link-check.js` / `sync.js`（全部 <400 行，对外导出与行为保持兼容）
- 修复图标文件内容包含易变 `updatedAt` 导致哈希每次变化、无法跳过上传的问题；图标文件现在仅含 `version / customLogo / icons`
- 隐藏弹窗 / 命令面板增加 `inert` 同步并在 `.hidden` 状态关闭 `backdrop-filter`，杜绝 160ms 退出过渡期焦点泄漏与 GPU 合成层占用；滑动确认箭头 SVG 增加暗色投影
- **会话态 Token 严格隔离**：`resolveBackgroundToken()` 先读取 `ws_v13_token_session_only` 偏好；开启时严格只读 `chrome.storage.session`（即使 session 为空也绝不回退读取 local 中残留的 `ghSync.token`），仅未开启时才使用本地持久化 Token
- **诊断报告合并 Service Worker 后台日志**：后台消息路由新增只读 `GET_BG_DIAGNOSTICS` 返回 SW 内存环形缓冲区脱敏日志；页面导出诊断报告以 800ms 短超时拉取后台日志（非扩展/失败静默降级为空数组），每条日志标记 `context: 'page' | 'background'`，按时间戳合并排序保留最新 100 条并做最终脱敏兜底
- 数据中心弹窗滚动主体新增底部渐隐提示（`pointer-events: none`，兼容浅/深色主题与 `prefers-reduced-transparency`，滚动到底自动隐藏），并收紧卡片间距 2–4px
- 版本升至 `13.0.0`；CI 的 E2E job 增加跨端同步 Mock E2E

### Tests
- 单测扩至 **89 例**：新增 `migrations.test.js`（4 例：顺序迁移 / 跳过已应用版本 / 失败回滚 / 旧标志基线推断）、`diagnostics.test.js`（6 例：50 条环形缓冲、Token/Gist/URL 脱敏、页面与后台日志合并排序与 100 条上限、导出兜底）、`session-token.test.js`（3 例：`chrome.storage.session` / `sessionStorage` 降级、`resolveBackgroundToken` 会话态严格只读 session 且不回退本地残留 Token）、图标 LRU 与图标哈希稳定性断言
- 全量冒烟扩至 **31 项**：新增 Schema 版本与旧标志清理、会话态 Token 开关与诊断导出入口、隐藏弹窗 `inert`、数据中心滚动渐隐提示（`pointer-events: none` + 滚到底自动隐藏）、SVG 折射滤镜与 Dock 透镜、确认按钮隐藏、透镜静止停帧
- 跨端同步 Mock E2E 扩至 **2 项**：新增会话态 Token 与脱敏诊断报告导出用例，校验报告包含 `context: 'page' | 'background'` 合并日志与后台同步记录、保留最新 100 条上限且全文不含明文 Token

## v12.3.0 — 2026-12-18

### Added
- **Chromium 原生 SVG 实时折射引擎**（`js/app/liquid-glass.js`）：基于 `feImage` 位移图 + `feDisplacementMap` + `backdrop-filter: url(#filter)`，零截屏、低开销实现真实 DOM 边缘折射
  - 纯函数 `buildDisplacementMapPixels(w,h,r)` 生成圆角矩形边缘折射位移图（R/G 通道向内弯折）
  - `refractionCacheKey(w,h,r)` 按尺寸与圆角缓存位移图与滤镜 ID（LRU 上限 32），相同规格控件复用同一滤镜
  - `prefers-reduced-motion` / `prefers-reduced-transparency` / 非 Chromium / 不支持 `url()` backdrop-filter 时自动降级为常规毛玻璃，不报错
- **Travel**：空间 Dock 新增 `.lg-dock-indicator` 玻璃透镜指示器（`enhanceDockTabs`，重渲染保留起始位实现滑移）；搜索引擎分段胶囊指示器接入 SVG 边缘折射，滑动过渡改为弹簧过冲曲线
- **Flip & Slide**：玻璃开关与滑块按压/拖动时旋钮微幅膨胀变透、轨道施加折射畸变，松手欠阻尼回弹（`cubic-bezier(0.34, 1.65, 0.64, 1)`）
- **Rise & Unfold**：弹窗 / 命令面板 / 右键菜单 / 浮层统一采用弹簧缩放 + 边缘高光过渡（`@starting-style` 进入 + 退出过渡，`visibility` 离散切换）
- **Drag 透镜升级**：WebGL2 滑动确认透镜改为克制的「中性清透玻璃 + 暗红警报光泽」，色散系数 0.05 → 0.016；内部箭头改用内联 SVG 图标并加粗描边；渲染循环改为事件驱动，**静止时 `requestAnimationFrame` 完全停帧**（`data-lg-lens-idle="1"`），仅指针移动时短暂驱动

### Changed
- 滑动确认启用时隐藏下方红色确认按钮（仅保留「取消」，由滑动条完成最终确认；无滑动条降级时恢复显示按钮）
- 命令面板打开时同步聚焦输入框（`focus({ preventScroll: true })` + rAF 兜底），修复首字被吞
- Prompt 片段库空态双栏增加 `min-h-[320px]`，左侧提示精简为「暂无片段，点击右上角新建」并垂直居中
- 首页细节：时钟标签 `LOCAL TELEMETRY` →「今日概览」；搜索框 placeholder 精简为「搜索书签、#标签或拼音首字母…」；深色数据中心「书签死链体检」文字色提亮为 `#fda4af`；`color-picker` 色块输出补充 `escapeHtml`
- 版本升至 `12.3.0`

### Tests
- 单测扩至 **74 例**：新增位移图像素（中心中性 / 边缘内折 / alpha）、缓存键归一化、无浏览器环境降级安全返回测试；`css-classes.test.mjs` 增加 `.lg-dock-indicator` / `.lg-tab-indicator` / `.lg-refracting` 校验
- 全量冒烟扩至 **27 项**：新增 SVG 折射滤镜启用与缓存检查、Dock 透镜指示器、确认按钮隐藏、透镜静止停帧检查

## v12.2.0 — 2026-12-18

### Added
- **内联 SVG 图标体系**：新增 `js/shared/svg-icons.js`（14.7KB，Phosphor 风格 1.5px 描边 + Simple Icons 品牌兜底），统一输出 `width="1em" height="1em" stroke-width="1.5" aria-hidden="true"`；提供 `icon()` / `iconizeText()` / `splitEmojiPrefix()` / `hydrateIcons()`，界面系统 Emoji 清零（含 ZWJ 组合序列如 🏴‍☠️）
- **6 场景 2x 视觉复审截图脚本**：`scripts/capture-ui.mjs`（`npm run capture:ui`），复用 Playwright 扩展加载逻辑输出浅色首页 / 深色首页 / 命令面板 / 数据中心 / Prompt 片段库 / 破坏性滑动确认弹窗到 `.workbuddy-ai/screenshots/`

### Changed
- **表面分层与去 AI 化**：移除极光背景光晕、点阵背景、顶部彩色光晕与卡片 spotlight 光效；侧栏与右侧仪表盘卡片去掉描边/阴影，改用表面明度差分层；书签卡片悬停改为轻抬升 + 中性阴影；书签 Favicon 统一连续曲率底衬与 5px 内边距
- **强调色收敛**：`theme-grad-bg`、`dock-item-active`、Liquid Glass 分段指示器/开关/滑块、春节倒计时进度条与标题全部改为单色强调，去掉双色/多色渐变
- **排版细节**：时钟、倒计时、天气温度、字数统计、时间码等统一 `font-variant-numeric: tabular-nums`；快捷键徽标（`⌘K` / `Tab` / `?` / `Esc`）升级为等宽字体 + 内阴影实体键帽 `.keycap`
- **微文案**：窗口标题/扩展名称/描述精简为「个人效率工作台」；替换「全景 OS」「一键」「极光靛蓝」「智能合并」「恢复出厂」等宣传腔为冷静精准的动宾表达；右键菜单标题移除 Emoji；分组名称渲染时剥离前缀 Emoji 并替换为 SVG 图标（存储格式保持兼容）
- 空间与内置工具图标字段由 Emoji 改为语义化图标名；版本升至 `12.2.0`

### Tests
- 单测扩至 **71 例**：新增 `tests/svg-icons.test.js`（SVG 规范、品牌实心/未知回退、源文件 ≤15KB、ZWJ 前缀拆分、`iconizeText` 转义、`hydrateIcons`、默认空间/工具图标有效性）
- `tests/e2e/extension.smoke.spec.mjs` 首屏用例新增断言：`data-icon` 全部水合为内联 SVG、首屏无系统 Emoji 文本
- `tests/css-classes.test.mjs` 增加 `.keycap` / `.ico` / `.ico-inline` 必需类校验；全量冒烟 23 项与 release 校验保持通过

## v12.1.0 — 2026-12-17

### Added
- **Liquid Glass 液态玻璃交互层**（`js/app/liquid-glass.js` + `css/liquid-glass.css`，零依赖 Vanilla 移植，不引入 React/WebGL 库）：
  - 主按钮弹簧物理：悬停双相位"呼吸"、按压膨胀、松手果冻回弹；`data-lg-pull` 按钮支持按住拖拽橡皮筋回弹（拖拽超过 6px 自动吞掉 click 防误触）
  - 指针跟随镜面高光：功能层玻璃表面与主按钮的 `--lg-x / --lg-y` 高光随光标移动
  - 玻璃分段标签：搜索引擎切换胶囊的弹簧滑动指示器（`MutationObserver` 跟随 `.engine-tab-active`）
  - 玻璃开关：数据中心「自动同步」复选框增强为 44×26 玻璃开关，保留原生表单语义与键盘可达
  - 玻璃滑块：工具箱「圆角半径」「输出画质」滑块增强为玻璃轨道 + 弹簧滑块球
  - 滑动确认条：破坏性确认弹窗新增「向右滑动确认」轨道，旋钮内置 **WebGL2 折射透镜**（色散/菲涅尔边缘/指针光源，失败自动降级 CSS 玻璃球），支持 `← → End Home` 键盘操作
- **`css/hig.css`（Apple HIG 可访问性精修）**：
  - 主题色拆分为 `--accent`（装饰/高光）、`--accent-fill` / `--accent-sec-fill`（白字按钮底色 ≥ 4.5:1）、`--accent-text-light` / `--accent-text-dark`（主题文本与徽标 ≥ 4.5:1）
  - 浅色模式弱化文本 `#94a3b8 → #5b6b82`（白底 5.4:1），深色模式 `dark:text-slate-500 → #94a3b8`（暗底 7.7:1）
  - `:focus-visible` 焦点环扩展到按钮/链接/输入/自定义 tabindex 元素
  - 粗指针设备关键控件命中区 ≥ 44×44（HIG iOS 最小触控目标）
  - `prefers-reduced-motion` / `prefers-reduced-transparency` / `prefers-contrast` 完整降级

### Changed
- 功能层（弹窗 / 命令面板 / 浮层 / Toast）升级为 Regular 液态玻璃材质：`blur(28px) saturate(1.45)` + 半透明填充 + 发丝高光边；内容卡片按 HIG 分层原则保持非玻璃材质
- 主按钮使用对比度达标底色，主题文本使用可读性更高的主题文本色

### Tests
- 单测扩充至 **64 例**：新增弹簧物理收敛/果冻回弹/回归原点与 `clamp` 测试；新增 `tests/css-classes.test.mjs` 静态校验（index.html 与 `js/app/**/*.js` 静态类名 ↔ CSS 定义、幽灵类名扫描、`lg-*` 类覆盖、关键组件类与设计令牌、无障碍媒体查询）
- 新增 `tests/e2e/extension.smoke.spec.mjs`（`npm run test:e2e`，Playwright + `node:test` 5 项）：加载项目根目录为已解压 MV3 扩展，验证首屏零 pageerror、`Ctrl/Cmd+K` 命令面板、`?` 快捷键浮层、快捷键 `6` 切换本地工具并触发动态 `import()` 懒加载、`1` 回首页且全程无致命 Console Error
- 保留全量冒烟 `scripts/e2e-smoke.mjs`（`npm run test:e2e:smoke`，23 项）：加载真实 MV3 扩展验证 Service Worker、首屏渲染、主题切换、站内搜索与空状态、命令面板（书签/工具/`>` 指令）、工具箱懒加载、玻璃滑块/开关、Prompt 变量模板、破坏性弹窗滑动确认条与 WebGL2 透镜（不可用降级）、`prefers-reduced-motion`、零页面错误
- 新增 `npm run release:check`：校验 manifest/package 版本一致、CHANGELOG 条目、Release 白名单与 manifest 引用文件；接入 CI 与 Release 工作流（CI 新增 E2E job）
- 修复 `utilities.css` 缺失的布局类（`max-w-lg` / `max-w-xl` / `max-h-[50vh]` / `max-h-[60vh]` / `max-h-80` / `min-h-[80px]` / `py-3` / `space-y-0.5` / `whitespace-pre-wrap` / `border-indigo-500/25|40` / `border-slate-200/50`），修正命令面板与导入预览弹窗缺少最大宽度的问题；补充 `--lg-x / --lg-y` 默认令牌；补充 `sm:grid-cols-5` / `sm:col-span-2` / `sm:col-span-3`（修复 Prompt 片段库桌面端分栏布局缺失）

## v12.0.0 — 2026-12-17

### Fixed
- 恢复使用项目原始 `logo.png` 与 `manifest.json` 图标声明，移除自动生成的图标资产

### Added
- **多维 `#Tag` 标签系统**：书签支持 `tags`（最多 8 个，自动去重/去 `#` 前缀/限长 24）；编辑弹窗新增标签输入；卡片展示可点击标签；搜索框输入 `#UE5` 或多标签 `#UE5 #材质` 跨空间聚合筛选；同步随 `updatedAt` 合并（远端清空标签可生效）
- **全局命令面板（`Ctrl/Cmd + K`）**：聚合书签（加权 + 拼音）、本地工具、快捷指令（`>` 前缀：主题切换、上传/拉取云端、导出备份、死链体检、数据中心、管理模式、右栏面板）；站内无结果时回退为「按 Enter 使用外部引擎搜索」；`↑↓` 选择、`Enter` 执行、`Esc` 关闭
- **Prompt / 参数片段库工具**（第 9 个本地工具）：分类筛选（AI 绘画 / LLM 提示词 / UE5 控制台命令 / FFmpeg 常用参数 / 其他）、`{{变量名}}` 自动识别与变量填充预览、一键复制成品；存储键 `ws_v11_prompts`，墓碑式跨端增删同步（30 天清理）
- **触屏拖拽排序**：管理模式新增基于 Pointer Events 的卡片排序、跨分组/置顶/空间移动与分组调序（鼠标仍走原生 HTML5 DnD）
- **Chrome 原生书签直读导入**：`optional_permissions: ["bookmarks"]` 按需授权，读取 `chrome.bookmarks` 书签树并复用导入预览去重流程；释放敏感权限按钮同时覆盖全网探测与书签读取权限
- JSON 备份 / 重置前快照 / 导入恢复同步支持 `prompts` 字段

### Changed
- `Ctrl/Cmd + K` 由聚焦搜索框升级为打开全局命令面板；`/` 保持聚焦搜索框
- 快捷键速查面板更新命令面板说明

### Tests
- 单测扩充至 54 例：新增标签规范化与 `#tag` 搜索打分、Prompt 模板变量识别/填充与合并、命令面板结果构造与外部搜索兜底

## v11.4.0 — 2026-12-17

### Added
- 图标存储迁移至 IndexedDB（`js/app/icon-db.js`，库 `ws_icon_store_v1`，受限环境自动降级内存 Map）：书签仅保留轻量 `iconKey`，旧内嵌 base64 `customIcon` 启动时一次性迁移；图标库读取支持 HTTP 图标链接兼容
- 云同步仅打包 `source === 'custom'` 的自定义图标，并按内容哈希 `ws_v11_icon_sync_hash` 判断：图标未变化时跳过图标文件上传，仅 PATCH 主数据
- JSON 备份 / 重置前快照包含 `icons` 字典；导入自动写入图标库并兼容旧版内嵌 base64 备份
- `tools.js` 拆分为路由 + `js/app/tools/*.js` 8 个按需动态 `import()` 懒加载子模块（json-formatter / text-stats / image-round / time-ue5-color / color-picker / image-convert / cg-timecode / codec-password + shared）
- `data-center.js` 拆分为门面 + `js/app/data/{bookmark-crud,link-checker,backup-io}.js`，对外导出保持不变
- 浏览器书签 HTML 导入：解析 `bookmarks.html`（Netscape 格式），支持文件夹嵌套建组 / 归入指定分组、规范化 URL 去重与导入前预览
- 快捷键速查面板（`?` 打开、`Esc` 关闭）

### Changed
- 首次无本地主题记录时跟随系统 `prefers-color-scheme`，手动切换后以本地记录为准
- 书签卡片 / 工具卡片补充 `tabindex`、`role`、`aria-label`，支持 `Enter`/`Space` 打开；模态框增加 Focus Trap；图标按钮补充 `aria-label`
- `Ctrl/Cmd + Z` 在输入框 / 文本域 / 下拉框 / 可编辑区域聚焦时交还浏览器原生撤销
- 撤销删除书签 / 删除分组时反向清理墓碑、刷新 `updatedAt` 并标记本地变更触发同步
- 墓碑合并前对双方 Key 做 `canonicalUrlKey` 归一化（兼容升级前无协议旧墓碑 Key）
- 追踪参数清洗列表收敛为 `utm_*` / `spm` / `fbclid` / `gclid` / `dclid` / `msclkid` / `mc_cid` / `vd_source`，保留 `ref` 等可能承载业务语义的参数
- Release 工作流按白名单打包运行时文件（剔除 tests / package*.json / .github）

### Tests
- 单测扩充至 42 例：新增图标库降级与迁移、图标懒加载去重、墓碑 Key 归一化、图标哈希、`bookmarks.html` 解析与去重

## v11.3.0 — 2026-12-17

### Fixed
- 分组折叠点击缺少 `markLocalChangeAndSync` 导入导致 `ReferenceError`
- `autoSyncTimer` 触发后未置空，导致每次隐藏/关闭页面都强制推送云端；恢复出厂/清空本机后可能误推云端
- 停止死链体检后进度面板停留在「正在探测」状态
- 恢复出厂默认未清空墓碑且默认书签无 `updatedAt`，合并时会被旧墓碑误删
- 切换外部搜索引擎后主内容区不刷新、Dock 空间高亮丢失
- 删除自定义 Logo / 图标后拉取云端会重新「复活」
- 新增书签输入不带协议域名时被原生 `type="url"` 校验拦截，自动补全 `https://` 不生效
- `tabs.sendMessage(APPLY_SEARCH_QUERY)` 死路径，改为 `runtime.sendMessage` 广播并保留回退
- 重置界面 / 恢复重置前快照未触发云同步
- 天气 30 分钟~3 小时缓存被误标为 fresh
- 冲突合并后推送前未等待存储落盘，存在后台读到旧数据的竞态
- 后台排队推送被前端误报为「已成功上传」

### Added
- 待办墓碑化同步：`id` / `updatedAt` / `deleted`，删除可跨端传播，30 天后物理清理
- 多级撤销栈（最多 20 步），支持 `Ctrl/Cmd + Z`
- `canonicalUrlKey` 自动剔除 `utm_*`、`spm`、`fbclid`、`gclid`、`ref` 等追踪参数
- 全网探测权限「释放」按钮，贯彻最小权限
- `getAppVersion()` 版本号单一真源，`manifest.json` 升级为 11.3.0
- `unlimitedStorage` 权限，解除 `chrome.storage.local` 10MB 硬上限（图标迁移 IndexedDB 为后续项）
- `bookmarks-data.js`（242KB）改为按需异步加载，不再阻塞首屏
- `storage.onChanged` 按变更键做局部刷新
- `node:test` 单元测试 29 例 + `package.json` + ESLint / Prettier 配置 + GitHub Actions（CI / Release）
- `README.md`、`CHANGELOG.md`、`.gitignore`

### Changed
- 冲突合并时便签双份副本标记更清晰，并在合并摘要中提示
- 同步 Token 引导改为推荐 Fine-grained PAT（仅 Gist 读写权限）

## v11.2.0

- 将 4,224 行单文件 `js/app.js` 拆分为 `js/app/*` 与 `js/shared/*` 模块
- 缓存图标优化、数据中心与云端同步中心调整、拖拽排序与分类优化
