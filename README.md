# 个人效率工作台

[![Chrome MV3](https://img.shields.io/badge/Chrome-MV3-4285F4?logo=googlechrome&logoColor=white)](#安装)
[![Release](https://img.shields.io/github/v/release/LiangLiangVFX/Personal_workspace?label=release)](https://github.com/LiangLiangVFX/Personal_workspace/releases)
[![Runtime deps](https://img.shields.io/badge/runtime%20deps-0-2ea44f)](#开发与测试)
[![Tests](https://img.shields.io/badge/tests-132%20unit%20%C2%B7%2054%20smoke-4c6ef5)](#开发与测试)

面向 CG / UE5 / AI 创作者与开发者的本地优先 Chrome MV3 书签工作台：把常用站点、快捷指令、9 个纯本地工具与私有 Gist 云同步收进一个零依赖、零构建的扩展页面。直接加载即可运行；也可作为普通网页打开（自动降级到 `localStorage`）。

- **最新版本**：[v13.2.0](https://github.com/LiangLiangVFX/Personal_workspace/releases) ｜ **更新日志**：[CHANGELOG.md](./CHANGELOG.md)
- **核心特性**：6 空间书签导航 · 加权检索 / `#标签` · `⌘K` 命令面板 · 右键 / `Alt+S` 快捷收藏 · 私有 Gist 双文件同步（`ETag` 304 / 墓碑合并 / 冲突处理）· 右侧仪表盘（时钟天气 / 春节倒计时 / 农历日历 / 待办 / 便签）· 数据中心 4 页签 · Liquid Glass 交互层

## 功能一览

- **书签导航**：6 个空间（首页聚焦 / AI 创作 / CG & 3D / 媒体设计 / 软件运维 / 本地工具），分组折叠、拖拽排序、置顶、右键菜单、管理模式
- **搜索**：站内加权检索（多词 AND、拼音首字母、访问频次加权、`#标签` 跨空间聚合）+ Google / Bing / GitHub / B 站 / 淘宝 / 京东 外部引擎；搜索框右侧提供可点击 `⌘K` 键帽入口，筛选按钮在空输入时降级为中性样式
- **全局命令面板**：`Ctrl/Cmd + K` 聚合搜索书签、本地工具与 `>` 快捷指令（主题/同步/导出/死链体检等），无结果时回退外部引擎搜索
- **快捷收藏**：任意网页右键菜单或 `Alt+S` 收藏，自动归类并补抓标题、描述与图标
- **云同步**：GitHub 私有 Gist 双文件（主数据 + 图标）同步，墓碑感知合并、冲突横幅、后台 `alarms` 退避补推；图标存于 IndexedDB，未变化时跳过图标文件上传；超过 1MB 的 `truncated` 文件自动经 `raw_url` 补拉（白名单校验、不携带 Authorization、异常写诊断日志）；接入 `ETag` / `If-None-Match`（静默拉取与后台冲突预检 `304` 省配额），并以服务端 `history[0].version` 作为冲突判定一级锚点（免疫客户端时钟偏差）
- **9 个纯本地工具**（按需懒加载）：JSON 格式化、字数统计/去重、图片圆角合成、时间戳/UE5 线性色、取色与主色聚类、图片格式互转压缩、CG 帧率时间码/分辨率、Base64/URL 编解码与强密码、Prompt / 参数片段库（`{{变量}}` 模板）
- **右侧仪表盘**：标题行与中栏分组标题对齐；时钟 & 天气卡 → 春节倒计时大数字卡 → 迷你月历（日期标注节日 / 活动，支持上下月切换与回到今天）→ 今日待办 → 便签，整列可独立滚动；最近访问浮层每条记录显示网站图标
- **数据中心（4 页签）**：云同步 / 导入与备份 / 书签体检 / 维护与诊断四个水平分段页签（支持键盘左右切换）；涵盖 GitHub 同步配置、JSON 备份导出/导入、浏览器 `bookmarks.html` 导入、Chrome 原生书签直读导入（可选权限）、重复网址扫描、四级死链体检、补全默认书签、重置前快照、恢复默认 / 清空本机、脱敏诊断报告导出（合并 Service Worker 后台日志）、会话态 Token 开关
- **多维标签**：书签支持最多 8 个 `#Tag`，点击卡片标签或搜索 `#UE5` 即可跨空间聚合筛选
- **Liquid Glass 交互层（v12.3）**：Chromium 原生 SVG 位移图实时折射（`backdrop-filter: url(#filter)`，按尺寸缓存位移图与滤镜，非 Chromium / 减少动效 / 降低透明度自动降级）；空间 Dock 与搜索引擎分段胶囊的玻璃透镜指示器（弹簧过冲）；玻璃开关/滑块按压膨胀与欠阻尼回弹；弹窗/命令面板/浮层弹簧进出场；破坏性滑动确认条（WebGL2 透镜低色散、静止零 rAF，降级安全，零依赖）
- **图标与视觉（v12.2）**：`js/shared/svg-icons.js` 内联 SVG 图标库（Phosphor 风格 1.5px 描边 + Simple Icons 品牌兜底，<15KB），界面清零系统 Emoji；表面明度分层（侧栏/仪表盘去描边与阴影）、强调色收敛为单色、等宽数字与实体键帽徽标、书签 Favicon 统一底衬
- **工程纵深（v13.0 ~ v13.2）**：统一 `ws_schema_version` 顺序迁移管线（失败自动回滚）；图标按当前视图按需从 IndexedDB 读取 + LRU 上限 200，首屏渲染前预热当前空间前 18 个自定义图标（60ms 短超时）；`main.js` / `background.js` 按职责域拆分为子模块；`liquid-glass.js` 拆分为 `glass/refraction.js` / `spring-buttons.js` / `glass-widgets.js` / `lens-webgl.js`（WebGL2 透镜按需动态 import，常规首页不加载），隐藏浮层 `inert` 精准监听各浮层根节点 class；访问频次与最近足迹使用独立遥测键 `ws_v13_visit_stats`，点击书签不修改 `bookmarks`、不触发云同步；最近 50 条本地诊断环形日志与脱敏报告导出（页面 + 后台合并排序、保留最新 100 条）；可选「仅当前会话保存 Token」（`chrome.storage.session`，后台严格隔离、不回退本地残留 Token）；图标接入 Chrome 原生 `/_favicon/` + 远程负缓存 + 内网主机名统一拦截；跨端同步多上下文 Mock E2E
- **主题与动效**：黑白主题切换使用 View Transitions API 圆形揭幕动画（不支持或减少动效时降级为全局颜色平滑过渡）
- **可访问性**：HIG 对比度达标主题色、浅/深色弱化文本对比度修正、统一 `:focus-visible` 焦点环、触屏 44×44 命中区、`prefers-reduced-motion/transparency/contrast` 降级

## 安装

1. 打开 `chrome://extensions`，开启右上角「开发者模式」
2. 点击「加载已解压的扩展程序」，选择本仓库根目录
3. 点击工具栏图标即可打开工作台

## 快捷键

| 快捷键 | 作用 |
|---|---|
| `/` | 聚焦搜索框 |
| `Ctrl/Cmd + K` | 打开全局命令面板（书签 / 工具 / `>` 快捷指令） |
| `Tab` / `Shift + Tab` | 切换搜索引擎 |
| `1` ~ `6` | 切换空间 |
| `↑` / `↓` | 站内搜索结果键盘导航 |
| `Enter` | 打开选中结果 / 执行外部搜索 |
| `Ctrl/Cmd + Z` | 撤销最近一次删除/删分组（最多 20 步） |
| `?` | 打开快捷键速查面板 |
| `Ctrl/Cmd + 点击` | 后台新标签页打开书签 |
| 管理模式 + 触屏拖拽 | 平板/手机网页端卡片排序、分组调序与跨组移动 |
| `Alt + S` | 快捷收藏当前网页 |
| 地址栏输入 `ws` + 空格 | 拼音/多词直搜书签 |
| `Esc` | 关闭弹窗 / 退出当前浮层 |

## 云同步配置

1. 在 GitHub 生成 **Fine-grained Personal Access Token**，仅授予 **Gist** 读写权限
2. 打开「数据与云端同步中心」，粘贴 Token，点击「立即上传」（首次自动创建私有 Gist）
3. 在另一台设备填入同一 Token 与 Gist ID，即可自动同步
4. 检测到双端冲突时会弹出横幅，提供「合并两边 / 拉取云端 / 覆盖云端」

## 开发与测试

```bash
npm test               # node:test 单元测试 + CSS 类名静态校验（132 例，零依赖）
npm install            # 安装 devDependencies（eslint / prettier / playwright-core）
npm run lint           # ESLint 9（0 error / 0 warning）
npx playwright-core install chromium   # 首次运行 E2E 前安装 Chrome for Testing
npm run test:e2e       # Playwright + node:test 扩展冒烟套件（5 项，tests/e2e/extension.smoke.spec.mjs）
npm run test:e2e:smoke # Playwright 扩展全量冒烟（54 项，scripts/e2e-smoke.mjs）
npm run test:e2e:sync  # 跨端同步多上下文 Mock E2E（A/B 双 Profile + 拦截 Gist API）
npm run capture:ui     # 生成 6 张 2x 视觉复审截图到 .workbuddy-ai/screenshots/
npm run release:check  # 发版前校验：版本一致性 / Release 白名单 / manifest 引用
```

- 扩展本体无构建步骤：修改后在 `chrome://extensions` 重新加载即可
- 单元测试覆盖 `net.js`（合并/墓碑/待办/Prompt/Gist 拆装/图标哈希/HTTP 错误分级与 Retry-After/ETag 与 revision 锚点）、`url-utils.js`（规范化/内网主机名与 IPv6 拦截）、`pinyin.js`、`zip-store.js`、`search.js`（含 `#tag` 检索）、`icon-db.js` 与图标迁移/懒加载/品牌 Map 查找/原生 `/_favicon/`/远程负缓存、`bookmarks-html.js`、`tags.js`、`prompt-library.js`（模板变量）、`command-palette.js`、`liquid-glass.js`（弹簧物理）、`svg-icons.test.js`（图标规范/体积/ZWJ Emoji 前缀/默认空间与工具图标）、`liquid-glass.test.js`（弹簧物理 + 位移图像素/缓存键）、`glass-modules.test.js`（门面导出兼容、新子模块行数红线、旧 controls.js 清理、WebGL2 动态加载守卫）、`visit-stats.test.js`（访问遥测单一真源、40 条挤出计数一致、删/清空保留累计、去重孤儿清理）、`calendar.test.js`（月历网格、2026/2035 原生 Intl 农历节日、闰月边界、跨午夜视图跟随与东八区时区一致性）、`migrations.test.js`（顺序迁移/失败回滚/旧标志基线）、`diagnostics.test.js`（50 条环形缓冲 + Token/Gist/URL 脱敏 + 页面/后台日志合并与 100 条上限）、`session-token.test.js`（chrome.storage.session / sessionStorage 降级 + `resolveBackgroundToken` 会话态严格隔离）、`background-sync.test.js`（后台冲突检测失败中止推送、HTTP 分级退避、ETag 304 与 revision 冲突判定）、`storage-pending.test.js`（按写入键 pending 防回环）、`theme-toggle.test.js`（快速连点主题竞态）、`overlay-inert.test.js`（精准浮层 inert 观察）与 `css-classes.test.mjs`（HTML 与 `js/app/**/*.js` 静态类名 ↔ CSS 定义、幽灵类名扫描、Liquid Glass 类名、设计令牌、无障碍媒体查询）
- E2E 冒烟覆盖：Service Worker 启动、Schema 迁移版本与旧标志清理、首屏渲染与零 Emoji/图标水合、左栏去重与计数口径、右栏待办/便签首屏可见、⌘K 入口与筛选按钮空闲态、主题切换（切换期间过渡抑制、结束后恢复、快速连点 5 次无残留临时类）、站内搜索/空状态、命令面板（书签/工具/`>` 指令）、工具箱懒加载（关闭后 ResizeObserver 释放）、玻璃滑块/开关、SVG 折射滤镜与 Dock 透镜指示器（空间切换原地更新 Dock）、`content-visibility: auto`、常规首页不加载 WebGL2 透镜模块且滑动确认按需加载、Prompt 变量模板、破坏性弹窗滑动确认条（确认按钮隐藏、WebGL2 透镜启用或降级、静止停帧）、危险操作箭头内联 SVG 旋转与重开复位、隐藏浮层 `inert`、数据中心 4 页签与键盘切换（弹窗固定高度不跳动）、滚动渐隐与会话态 Token / 诊断导出入口、左栏/数据中心最小字号 ≥12px、右栏日历 42 格与节日标注/切月、`prefers-reduced-motion` 命中、零页面错误
- 跨端同步 Mock E2E 覆盖：A/B 双持久化 Profile 首次创建 Gist → 拉取基线 → 冲突横幅 → 合并两边（含 `truncated` + `raw_url` 补拉）→ 墓碑防复活 → 图标哈希跳过 → 点击书签不触发云推送 → 500 重试退避与恢复清零；新增手动拉取/合并不携带 `If-None-Match`、启动静默拉取命中 `304` 零正文解析、后台冲突预检 `304` 放行 PATCH、时钟倒退但服务端 revision 变化仍触发冲突；并验证会话态 Token 与脱敏诊断报告导出（含 `context: 'page' | 'background'` 合并日志、后台同步记录、≤100 条上限且全文无明文 Token）
- GitHub Actions：`CI` 在 Push / PR 时运行单测 + Release 校验 + Lint + E2E 三个 job；推送 `v*` 标签自动校验白名单、打包扩展 zip 并发布 Release

## 目录结构

```
manifest.json           MV3 配置（storage / unlimitedStorage / tabs / contextMenus / favicon / alarms）
background.js           Service Worker 薄入口（按域拆分至 js/background/：workspace / quick-save / omnibox / link-check / sync）
index.html              单页应用结构
css/                    style.css（入口）+ effects / components / utilities / liquid-glass / hig（手写样式，无 CDN）
js/
├── default-bookmarks.js    window.WS_DEFAULT_DATA：默认空间、分组、168 条种子书签
├── bookmarks-data.js       window.DEFAULT_BOOKMARKS：离线图标字典（按需异步加载）
├── shared/                 constants.js · net.js · url-utils.js · pinyin.js · tags.js · svg-icons.js · migrations.js · diagnostics.js
└── app/
    ├── main.js（薄入口）→ bootstrap / app-runtime / events-shell / events-content / events-modals / events-global
    ├── migrations.js      应用级 Schema 迁移步骤（v1 图标 / v2 集合规范化 / v3 同步元数据）
    ├── session-token.js   会话态 Token 存储（chrome.storage.session）
    ├── state / storage / sync / render / search / icons / icon-db / telemetry / dnd / ui-utils / zip-store
    ├── liquid-glass.js   液态玻璃统一门面（<150 行）
    ├── glass/            refraction.js（SVG 折射引擎）· spring-buttons.js（弹簧/高光/按钮）· glass-widgets.js（开关滑块/标签/Dock/观察者）· lens-webgl.js（滑动确认 + WebGL2 透镜，按需懒加载）
    ├── command-palette.js 全局命令面板
    ├── tools.js            工具箱路由（动态 import 懒加载）
    ├── tools/              9 个工具子模块 + shared.js
    ├── data-center.js      数据中心门面（统一导出）
    └── data/               bookmark-crud.js · link-checker.js · backup-io.js · bookmarks-html.js
js/background/          workspace.js · quick-save.js · omnibox.js · link-check.js · sync.js（后台按职责域拆分）
scripts/                e2e-smoke.mjs（Playwright 扩展全量冒烟）· capture-ui.mjs（6 场景 2x 截图）· check-release.mjs（发版白名单校验）
tests/                  node:test 单元测试 + css-classes.test.mjs 类名静态校验
tests/e2e/              extension.smoke.spec.mjs（扩展冒烟套件）· sync-mock.spec.mjs（跨端同步多上下文 Mock E2E）
```

## 数据与存储

- 所有数据保存在 `chrome.storage.local`（键前缀 `ws_v10_*` / `ws_v11_*`，以及 `ws_schema_version` 迁移版本、`ws_v13_token_session_only` / `ws_v13_session_token` 会话态键、`ws_v13_visit_stats` 独立访问遥测键）；网页降级模式使用 `localStorage`，会话态 Token 使用 `chrome.storage.session`（无此 API 时降级 `sessionStorage`）
- 版本号单一真源：`manifest.json`，代码内通过 `getAppVersion()` 读取
- 书签去重/同步主键为规范化 URL（自动忽略 `www.`、末尾斜杠大小写及 `utm_*` / `fbclid` / `gclid` 等追踪参数）
