import * as crypto from 'crypto';
import * as fs from 'fs';
import { copyFile, mkdir, readdir, readFile, rename, unlink, writeFile } from 'fs/promises';
import * as path from 'path';
import type { ChatSession, ChatSessionSummary } from '../types';
import { buildSessionSearchPreview } from '../utils/chatExport';

const fileWriteQueues = new Map<string, Promise<void>>();

/**
 * Serializes atomic writes to the same file path to prevent race conditions and corruption.
 */
export const enqueueAtomicWrite = (filePath: string, payload: string): Promise<void> => {
  const previous = fileWriteQueues.get(filePath) ?? Promise.resolve();
  const next = previous
    .catch(() => undefined)
    .then(async () => {
      await mkdir(path.dirname(filePath), { recursive: true });
      const tempPath = `${filePath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
      await writeFile(tempPath, payload, 'utf-8');
      try {
        await rename(tempPath, filePath);
      } catch {
        // Fallback on Windows if target file is briefly locked by AV/indexer
        await writeFile(filePath, payload, 'utf-8');
        await unlink(tempPath).catch(() => undefined);
      }
    });

  fileWriteQueues.set(filePath, next);
  return next.finally(() => {
    if (fileWriteQueues.get(filePath) === next) {
      fileWriteQueues.delete(filePath);
    }
  });
};

export const getSafeSessionFilePath = (sessionsDir: string, sessionId: string): string => {
  const safeId = sessionId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const resolved = path.resolve(sessionsDir, `${safeId}.json`);
  const base = path.resolve(sessionsDir) + path.sep;
  if (!resolved.startsWith(base)) {
    throw new Error(`Invalid session id: ${sessionId}`);
  }
  return resolved;
};

export const toSessionSummary = (session: ChatSession): ChatSessionSummary => ({
  id: session.id,
  name: session.name,
  modelId: session.modelId,
  providerId: session.providerId,
  systemPromptId: session.systemPromptId ?? null,
  generationConfig: session.generationConfig,
  projectId: session.projectId ?? null,
  agentToolsEnabled: session.agentToolsEnabled,
  pinned: Boolean(session.pinned),
  tags: Array.isArray(session.tags) ? session.tags : [],
  searchPreview: buildSessionSearchPreview(session.messages),
  createdAt: session.createdAt,
  updatedAt: session.updatedAt,
  messageCount: Array.isArray(session.messages)
    ? session.messages.filter(m => m.role !== 'system' && m.role !== 'tool').length
    : 0,
});

export const createStorageService = (appDataPath: string) => {
  const settingsPath = path.join(appDataPath, 'settings.json');
  const sessionsDir = path.join(appDataPath, 'sessions');
  const sessionsIndexPath = path.join(sessionsDir, 'index.json');

  let cachedSettings: Record<string, any> | null = null;
  let cachedSessionIndex: ChatSessionSummary[] | null = null;
  let legacyMigrationPromise: Promise<void> | null = null;

  const persistSessionIndex = async (summaries: ChatSessionSummary[]): Promise<void> => {
    cachedSessionIndex = summaries;
    await enqueueAtomicWrite(sessionsIndexPath, JSON.stringify(summaries));
  };

  const rebuildSessionIndexFromFiles = async (): Promise<ChatSessionSummary[]> => {
    try {
      await mkdir(sessionsDir, { recursive: true });
      const entries = await readdir(sessionsDir, { withFileTypes: true });
      const summaries: ChatSessionSummary[] = [];

      for (const entry of entries) {
        if (!entry.isFile() || !entry.name.endsWith('.json') || entry.name === 'index.json') {
          continue;
        }
        try {
          const raw = await readFile(path.join(sessionsDir, entry.name), 'utf-8');
          const parsed = JSON.parse(raw) as ChatSession;
          if (parsed && typeof parsed.id === 'string') {
            summaries.push(toSessionSummary(parsed));
          }
        } catch (err) {
          console.warn(`[sessions] Skipping unreadable session file ${entry.name}:`, err);
        }
      }

      await persistSessionIndex(summaries);
      return summaries;
    } catch (error) {
      console.error('[sessions] Failed to rebuild session index:', error);
      return [];
    }
  };

  const readSessionIndex = async (): Promise<ChatSessionSummary[]> => {
    if (cachedSessionIndex !== null) {
      return cachedSessionIndex;
    }
    try {
      const raw = await readFile(sessionsIndexPath, 'utf-8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        cachedSessionIndex = parsed as ChatSessionSummary[];
        return cachedSessionIndex;
      }
    } catch {
      // Index missing or invalid — rebuild from individual session files if any exist.
    }
    return await rebuildSessionIndexFromFiles();
  };

  const importSessionsIntoStore = async (legacySessions: ChatSession[]): Promise<ChatSessionSummary[]> => {
    if (!Array.isArray(legacySessions) || legacySessions.length === 0) {
      return await readSessionIndex();
    }

    await mkdir(sessionsDir, { recursive: true });
    const existing = await readSessionIndex();
    const summaryMap = new Map<string, ChatSessionSummary>();
    for (const s of existing) {
      summaryMap.set(s.id, s);
    }

    for (const rawSession of legacySessions) {
      if (!rawSession || typeof rawSession.id !== 'string') continue;
      const filePath = getSafeSessionFilePath(sessionsDir, rawSession.id);
      await enqueueAtomicWrite(filePath, JSON.stringify(rawSession));
      summaryMap.set(rawSession.id, toSessionSummary(rawSession));
    }

    const nextIndex = Array.from(summaryMap.values());
    await persistSessionIndex(nextIndex);
    return nextIndex;
  };

  /**
   * One-time automatic migration: moves legacy `sessions` embedded inside settings.json
   * into dedicated per-session JSON files under `<userData>/sessions/`.
   */
  const ensureLegacySessionsMigrated = async (): Promise<void> => {
    if (legacyMigrationPromise) {
      return legacyMigrationPromise;
    }

    legacyMigrationPromise = (async () => {
      try {
        if (!fs.existsSync(settingsPath)) {
          return;
        }
        const rawData = await readFile(settingsPath, 'utf-8');
        const parsed = JSON.parse(rawData) as Record<string, any>;
        if (!parsed || typeof parsed !== 'object') {
          return;
        }

        if (Array.isArray(parsed.sessions) && parsed.sessions.length > 0) {
          console.log(`[sessions] Migrating ${parsed.sessions.length} legacy session(s) out of settings.json...`);

          const backupPath = path.join(appDataPath, 'settings.json.pre-migration.bak');
          if (!fs.existsSync(backupPath)) {
            await copyFile(settingsPath, backupPath).catch(() => undefined);
          }

          await importSessionsIntoStore(parsed.sessions as ChatSession[]);

          const { sessions: _removed, ...leanSettings } = parsed;
          cachedSettings = leanSettings;
          await enqueueAtomicWrite(settingsPath, JSON.stringify(leanSettings, null, 2));
          console.log('[sessions] Legacy session migration complete.');
        } else if ('sessions' in parsed) {
          const { sessions: _removed, ...leanSettings } = parsed;
          cachedSettings = leanSettings;
          await enqueueAtomicWrite(settingsPath, JSON.stringify(leanSettings, null, 2));
        } else {
          cachedSettings = parsed;
        }
      } catch (error) {
        console.error('[sessions] Legacy session migration failed:', error);
      }
    })();

    return legacyMigrationPromise;
  };

  const readSettings = (): Record<string, any> | null => {
    if (cachedSettings !== null) {
      return cachedSettings;
    }
    try {
      if (fs.existsSync(settingsPath)) {
        const data = fs.readFileSync(settingsPath, 'utf-8');
        const parsed = JSON.parse(data);
        if (parsed && typeof parsed === 'object') {
          if ('sessions' in parsed) {
            const { sessions: _removed, ...lean } = parsed;
            return lean;
          }
          cachedSettings = parsed;
          return cachedSettings;
        }
      }
    } catch (error) {
      console.error('Failed to read settings file:', error);
    }
    return null;
  };

  const saveSettings = async (settings: Record<string, any>): Promise<void> => {
    try {
      const { sessions: _removed, ...leanSettings } = settings || {};
      cachedSettings = leanSettings;
      await enqueueAtomicWrite(settingsPath, JSON.stringify(leanSettings, null, 2));
    } catch (error) {
      console.error('Failed to save settings file:', error);
    }
  };

  const getSession = async (sessionId: string): Promise<ChatSession | null> => {
    await ensureLegacySessionsMigrated();
    if (!sessionId) return null;
    try {
      const filePath = getSafeSessionFilePath(sessionsDir, sessionId);
      const raw = await readFile(filePath, 'utf-8');
      return JSON.parse(raw) as ChatSession;
    } catch (error: any) {
      if (error?.code !== 'ENOENT') {
        console.error(`[sessions] Failed to read session ${sessionId}:`, error);
      }
      return null;
    }
  };

  const saveSession = async (session: ChatSession): Promise<void> => {
    if (!session || typeof session.id !== 'string') return;
    try {
      await ensureLegacySessionsMigrated();
      const filePath = getSafeSessionFilePath(sessionsDir, session.id);
      await enqueueAtomicWrite(filePath, JSON.stringify(session));

      const currentIndex = await readSessionIndex();
      const nextSummary = toSessionSummary(session);
      const existingIdx = currentIndex.findIndex(s => s.id === session.id);
      const updatedIndex = existingIdx >= 0
        ? currentIndex.map((s, idx) => (idx === existingIdx ? nextSummary : s))
        : [...currentIndex, nextSummary];
      await persistSessionIndex(updatedIndex);
    } catch (error) {
      console.error(`[sessions] Failed to save session ${session.id}:`, error);
    }
  };

  const deleteSessions = async (sessionIds: string[]): Promise<void> => {
    if (!Array.isArray(sessionIds) || sessionIds.length === 0) return;
    try {
      await ensureLegacySessionsMigrated();
      const idSet = new Set(sessionIds);
      await Promise.all(
        sessionIds.map(async (id) => {
          try {
            const filePath = getSafeSessionFilePath(sessionsDir, id);
            await unlink(filePath);
          } catch (err: any) {
            if (err?.code !== 'ENOENT') {
              console.warn(`[sessions] Failed to delete session file for ${id}:`, err);
            }
          }
        })
      );
      const currentIndex = await readSessionIndex();
      const updatedIndex = currentIndex.filter(s => !idSet.has(s.id));
      await persistSessionIndex(updatedIndex);
    } catch (error) {
      console.error('[sessions] Failed to delete sessions:', error);
    }
  };

  return {
    readSettings,
    saveSettings,
    readSessionIndex,
    importSessionsIntoStore,
    ensureLegacySessionsMigrated,
    getSession,
    saveSession,
    deleteSessions,
  };
};
