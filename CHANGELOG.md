# Changelog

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
