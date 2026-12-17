# Changelog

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
