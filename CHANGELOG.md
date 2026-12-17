# Changelog

## v12.0.0 — 2026-12-17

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
- 高清扩展图标资产：`icons/logo.svg` 与 16/32/48/128 PNG（`scripts/gen-icons.mjs` 零依赖生成），`manifest.json` 声明 4 套尺寸，根 `logo.png` 升级为 128px

### Changed
- 首次无本地主题记录时跟随系统 `prefers-color-scheme`，手动切换后以本地记录为准
- 书签卡片 / 工具卡片补充 `tabindex`、`role`、`aria-label`，支持 `Enter`/`Space` 打开；模态框增加 Focus Trap；图标按钮补充 `aria-label`
- `Ctrl/Cmd + Z` 在输入框 / 文本域 / 下拉框 / 可编辑区域聚焦时交还浏览器原生撤销
- 撤销删除书签 / 删除分组时反向清理墓碑、刷新 `updatedAt` 并标记本地变更触发同步
- 墓碑合并前对双方 Key 做 `canonicalUrlKey` 归一化（兼容升级前无协议旧墓碑 Key）
- 追踪参数清洗列表收敛为 `utm_*` / `spm` / `fbclid` / `gclid` / `dclid` / `msclkid` / `mc_cid` / `vd_source`，保留 `ref` 等可能承载业务语义的参数
- Release 工作流按白名单打包运行时文件（含 `icons/`，剔除 tests / package*.json / .github / scripts）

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
