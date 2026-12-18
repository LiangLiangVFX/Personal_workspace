/* ==========================================================================
   应用级数据迁移步骤（v1 → v3）
   统一使用 ws_schema_version 替代历史零散标志位（如 ws_v11_icon_migrated）
   ========================================================================== */

import { KEYS } from '../shared/constants.js';
import { prunePrompts, pruneTodos, pruneTombstones } from '../shared/net.js';
import { sanitizeBookmarksList } from '../shared/url-utils.js';
import { inferBaselineSchemaVersion, runMigrations } from '../shared/migrations.js';
import { logEvent } from '../shared/diagnostics.js';
import { migrateLegacyIconsToDb } from './icons.js';
import { state } from './state.js';
import { storeGetAll, storeRemove, storeSet } from './storage.js';

const SNAPSHOT_KEYS = [
  KEYS.bookmarks,
  KEYS.spaceGroups,
  KEYS.todos,
  KEYS.prompts,
  KEYS.tombstones,
  KEYS.syncMeta,
  KEYS.schemaVersion,
  KEYS.iconMigrated
];

async function setOrThrow(patch) {
  const ok = await storeSet(patch);
  if (!ok) throw new Error('storage write failed');
}

export function createAppMigrationSteps() {
  return [
    {
      version: 1,
      id: 'legacy-icon-migration',
      up: async () => {
        const migrated = await migrateLegacyIconsToDb(state.bookmarks);
        if (migrated > 0) await setOrThrow({ [KEYS.bookmarks]: state.bookmarks });
      }
    },
    {
      version: 2,
      id: 'normalize-collections',
      up: async () => {
        const patch = {};
        const nextTodos = pruneTodos(Array.isArray(state.todos) ? state.todos : []);
        if (JSON.stringify(nextTodos) !== JSON.stringify(state.todos)) {
          state.todos = nextTodos;
          patch[KEYS.todos] = nextTodos;
        }
        const nextPrompts = prunePrompts(Array.isArray(state.prompts) ? state.prompts : []);
        if (JSON.stringify(nextPrompts) !== JSON.stringify(state.prompts)) {
          state.prompts = nextPrompts;
          patch[KEYS.prompts] = nextPrompts;
        }
        const nextTomb = pruneTombstones(state.tombstones && typeof state.tombstones === 'object' ? state.tombstones : {});
        if (JSON.stringify(nextTomb) !== JSON.stringify(state.tombstones)) {
          state.tombstones = nextTomb;
          patch[KEYS.tombstones] = nextTomb;
        }
        if (Object.keys(patch).length > 0) await setOrThrow(patch);
      }
    },
    {
      version: 3,
      id: 'sync-meta-baseline',
      up: async () => {
        const existing = (await storeGetAll([KEYS.syncMeta]))[KEYS.syncMeta];
        if (!existing || typeof existing !== 'object') {
          await setOrThrow({ [KEYS.syncMeta]: { lastPushAt: 0, lastPullAt: 0, lastError: '' } });
        }
      }
    }
  ];
}

async function snapshot() {
  const data = await storeGetAll(SNAPSHOT_KEYS);
  return JSON.parse(JSON.stringify(data || {}));
}

async function restore(snap) {
  const current = await storeGetAll(SNAPSHOT_KEYS);
  const extraKeys = SNAPSHOT_KEYS.filter(k => !(snap && k in snap) && k in current);
  if (extraKeys.length > 0) await storeRemove(extraKeys);
  if (snap) await storeSet(snap);
  if (snap && Array.isArray(snap[KEYS.bookmarks])) state.bookmarks = sanitizeBookmarksList(snap[KEYS.bookmarks]);
  if (snap && snap[KEYS.spaceGroups] && typeof snap[KEYS.spaceGroups] === 'object') state.spaceGroups = snap[KEYS.spaceGroups];
  if (snap && Array.isArray(snap[KEYS.todos])) state.todos = pruneTodos(snap[KEYS.todos]);
  if (snap && Array.isArray(snap[KEYS.prompts])) state.prompts = prunePrompts(snap[KEYS.prompts]);
  if (snap && snap[KEYS.tombstones] && typeof snap[KEYS.tombstones] === 'object') state.tombstones = snap[KEYS.tombstones];
}

export async function runAppMigrations(saved = {}) {
  const baseline = inferBaselineSchemaVersion(saved);
  const result = await runMigrations({
    steps: createAppMigrationSteps(),
    currentVersion: baseline,
    snapshot,
    restore,
    persistVersion: async version => {
      await setOrThrow({ [KEYS.schemaVersion]: version });
    },
    onEvent: event => logEvent(event.category, event.message, { level: event.level, meta: event.meta })
  });
  if (!result.failed) {
    // 收敛旧标志位：schema 版本接管后移除历史迁移标志
    await storeRemove(KEYS.iconMigrated);
  }
  return result;
}
