/* ==========================================================================
   统一 Schema 版本迁移管线（顺序执行 + 失败回滚保护）
   - 迁移步骤按 version 升序执行，只执行大于当前版本的步骤
   - 每步执行前调用 snapshot() 备份，失败时调用 restore() 回滚并保留原版本号
   - 步骤实现与存储适配由调用方注入，便于纯函数单测
   ========================================================================== */

/**
 * @param {object} opts
 * @param {Array<{version:number,id:string,up:Function}>} opts.steps
 * @param {number} opts.currentVersion
 * @param {() => Promise<any>} opts.snapshot
 * @param {(snap:any) => Promise<void>} opts.restore
 * @param {(version:number) => Promise<void>} opts.persistVersion
 * @param {(event:object) => void} [opts.onEvent]
 */
export async function runMigrations({
  steps = [],
  currentVersion = 0,
  snapshot,
  restore,
  persistVersion,
  onEvent = () => {}
} = {}) {
  const ordered = [...steps]
    .filter(s => s && Number.isFinite(s.version) && typeof s.up === 'function')
    .sort((a, b) => a.version - b.version);

  let version = Number.isFinite(currentVersion) ? Math.max(0, currentVersion) : 0;
  const applied = [];

  for (const step of ordered) {
    if (step.version <= version) continue;
    let snap = null;
    try {
      snap = typeof snapshot === 'function' ? await snapshot(step) : null;
    } catch (err) {
      onEvent({ type: 'migration-error', level: 'error', category: 'migration', message: `迁移 ${step.id} 快照失败，已中止`, meta: { version: step.version, id: step.id, error: String(err?.message || err) } });
      return { version, applied, failed: { version: step.version, id: step.id, error: String(err?.message || err), stage: 'snapshot' }, rolledBack: false };
    }

    try {
      await step.up({ fromVersion: version, toVersion: step.version });
      if (typeof persistVersion === 'function') await persistVersion(step.version);
      version = step.version;
      applied.push(step.id);
      onEvent({ type: 'migration', level: 'info', category: 'migration', message: `数据迁移完成：v${step.version} ${step.id}`, meta: { version: step.version, id: step.id } });
    } catch (err) {
      let rolledBack = false;
      try {
        if (typeof restore === 'function') {
          await restore(snap, step);
          rolledBack = true;
        }
      } catch (restoreErr) {
        onEvent({ type: 'migration-error', level: 'error', category: 'migration', message: `迁移 ${step.id} 回滚失败`, meta: { version: step.version, id: step.id, error: String(restoreErr?.message || restoreErr) } });
      }
      onEvent({ type: 'migration-error', level: 'error', category: 'migration', message: `迁移 ${step.id} 失败${rolledBack ? '，已回滚' : ''}`, meta: { version: step.version, id: step.id, error: String(err?.message || err), rolledBack } });
      return {
        version,
        applied,
        failed: { version: step.version, id: step.id, error: String(err?.message || err), stage: 'up' },
        rolledBack
      };
    }
  }

  return { version, applied, failed: null, rolledBack: false };
}

/** 根据旧版零散标志位推断初始 schema 版本（兼容历史数据） */
export function inferBaselineSchemaVersion(saved = {}) {
  const version = Number(saved?.ws_schema_version);
  if (Number.isFinite(version) && version > 0) return version;
  // 旧版已执行过图标迁移标志，视为 schema v1 基线
  if (saved?.ws_v11_icon_migrated === true) return 1;
  return 0;
}
