import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { isPathInAllowedBases } from '../electron/pathSecurity';
import { truncateOutput } from '../electron/processRunner';
import { parseNvidiaCsvLine } from '../electron/telemetry';

const tempDirs: string[] = [];

const createTempDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'local-llm-sec-'));
  tempDirs.push(dir);
  return dir;
};

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('electron/pathSecurity', () => {
  it('allows files and nested new paths strictly inside allowed base directories', () => {
    const baseDir = createTempDir();
    const projectDir = path.join(baseDir, 'my-app');
    fs.mkdirSync(projectDir);

    expect(isPathInAllowedBases(projectDir, [baseDir])).toBe(true);
    expect(isPathInAllowedBases(path.join(projectDir, 'src', 'newFile.ts'), [baseDir])).toBe(true);
  });

  it('rejects the base directory itself, sibling prefix paths, and traversal escapes', () => {
    const rootDir = createTempDir();
    const baseDir = path.join(rootDir, 'projects');
    const siblingDir = path.join(rootDir, 'projects-evil');
    fs.mkdirSync(baseDir);
    fs.mkdirSync(siblingDir);

    expect(isPathInAllowedBases(baseDir, [baseDir])).toBe(false);
    expect(isPathInAllowedBases(path.join(siblingDir, 'secret.txt'), [baseDir])).toBe(false);
    expect(isPathInAllowedBases(path.join(baseDir, '..', 'projects-evil', 'secret.txt'), [baseDir])).toBe(false);
    expect(isPathInAllowedBases('', [baseDir])).toBe(false);
  });
});

describe('electron/processRunner', () => {
  it('truncates oversized output with a clear notice', () => {
    expect(truncateOutput('short', 100)).toBe('short');
    const truncated = truncateOutput('x'.repeat(2048), 1024);
    expect(truncated.startsWith('x'.repeat(1024))).toBe(true);
    expect(truncated).toContain('[Output truncated');
  });
});

describe('electron/telemetry', () => {
  it('parses standard 4-column and 5-column NVIDIA CSV lines', () => {
    const standard = parseNvidiaCsvLine('NVIDIA GeForce RTX 4090, 42, 8192, 24576');
    expect(standard).toEqual({
      name: 'NVIDIA GeForce RTX 4090',
      isUnified: false,
      usage: 42,
      memory: { used: 8192 * 1024 * 1024, total: 24576 * 1024 * 1024 },
    });

    const unified = parseNvidiaCsvLine('NVIDIA GB10 DGX Spark, 15, 4096, 131072, Enabled');
    expect(unified?.isUnified).toBe(true);
    expect(unified?.usage).toBe(15);
  });

  it('returns null for malformed lines', () => {
    expect(parseNvidiaCsvLine('')).toBeNull();
    expect(parseNvidiaCsvLine('incomplete, 10')).toBeNull();
  });
});
