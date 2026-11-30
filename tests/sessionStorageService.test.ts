import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { sanitizeSessionRecord, toSessionSummary } from '../services/sessionStorageService';
import { createStorageService, getSafeSessionFilePath } from '../electron/storage';
import type { ChatSession } from '../types';

const tempDirs: string[] = [];

const createTempDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'local-llm-test-'));
  tempDirs.push(dir);
  return dir;
};

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('sessionStorageService helpers', () => {
  it('excludes system and tool messages from summary messageCount', () => {
    const session: ChatSession = {
      id: 'session_1',
      name: 'Test Chat',
      modelId: 'llama3',
      providerId: 'ollama',
      systemPromptId: null,
      projectId: null,
      createdAt: 1000,
      updatedAt: 2000,
      messages: [
        { role: 'system', content: 'sys' },
        { role: 'user', content: 'hi' },
        { role: 'tool', tool_call_id: '1', name: 'readFile', content: '{}' },
        { role: 'assistant', content: 'hello' },
      ],
    };

    const summary = toSessionSummary(session);
    expect(summary.messageCount).toBe(2);
    expect(summary.name).toBe('Test Chat');
  });

  it('migrates legacy provider names to providerId', () => {
    const { sanitized, migrated } = sanitizeSessionRecord(
      { id: 'session_legacy', provider: 'LMStudio' } as Partial<ChatSession> & { id: string; provider?: string },
      'ollama',
    );
    expect(migrated).toBe(true);
    expect(sanitized.providerId).toBe('lmstudio');
    expect(sanitized.projectId).toBeNull();
  });
});

describe('electron/storage per-session persistence', () => {
  it('sanitizes traversal characters in session file paths', () => {
    const dir = createTempDir();
    const resolved = getSafeSessionFilePath(dir, '../../evil/../../id');
    expect(resolved.startsWith(path.resolve(dir) + path.sep)).toBe(true);
  });

  it('saves, lists, retrieves, and deletes sessions atomically on disk', async () => {
    const dir = createTempDir();
    const storage = createStorageService(dir);

    const session: ChatSession = {
      id: 'session_123',
      name: 'Architecture Test',
      modelId: 'qwen3',
      providerId: 'ollama',
      systemPromptId: null,
      projectId: null,
      createdAt: 1000,
      updatedAt: 2000,
      messages: [{ role: 'user', content: 'ping' }],
    };

    await storage.saveSession(session);
    const list = await storage.readSessionIndex();
    expect(list).toHaveLength(1);
    expect(list[0].id).toBe('session_123');

    const loaded = await storage.getSession('session_123');
    expect(loaded?.messages).toHaveLength(1);

    await storage.deleteSessions(['session_123']);
    expect(await storage.readSessionIndex()).toHaveLength(0);
    expect(await storage.getSession('session_123')).toBeNull();
  });

  it('migrates legacy sessions out of settings.json with backup', async () => {
    const dir = createTempDir();
    const settingsPath = path.join(dir, 'settings.json');
    fs.writeFileSync(
      settingsPath,
      JSON.stringify({
        theme: 'dark',
        sessions: [
          {
            id: 'legacy_1',
            name: 'Old Chat',
            modelId: 'llama3',
            providerId: 'ollama',
            systemPromptId: null,
            projectId: null,
            createdAt: 1,
            updatedAt: 2,
            messages: [{ role: 'user', content: 'legacy' }],
          },
        ],
      }),
      'utf-8',
    );

    const storage = createStorageService(dir);
    await storage.ensureLegacySessionsMigrated();

    expect(fs.existsSync(path.join(dir, 'settings.json.pre-migration.bak'))).toBe(true);
    const updatedSettings = JSON.parse(fs.readFileSync(settingsPath, 'utf-8'));
    expect(updatedSettings.sessions).toBeUndefined();
    expect(updatedSettings.theme).toBe('dark');

    const index = await storage.readSessionIndex();
    expect(index).toHaveLength(1);
    expect(index[0].id).toBe('legacy_1');
  });
});
