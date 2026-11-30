import * as crypto from 'crypto';
import * as electron from 'electron';
import { autoUpdater } from 'electron-updater';
import * as fs from 'fs';
import { appendFile, readdir, readFile, stat, unlink, writeFile } from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { pathToFileURL } from 'url';
import type { ChatSession, ChatSessionSummary, GlobalShortcutRegistrationInput, GlobalShortcutRegistrationResult, ShortcutActionId } from '../types';
import { registerApiHandlers } from './ipc/api';
import { registerProjectHandlers } from './ipc/projects';
import { createPathValidator } from './pathSecurity';
import { DEFAULT_COMMAND_TIMEOUT_MS, runCommand } from './processRunner';
import { createStorageService } from './storage';
import { attachSystemStatsMonitor, stopNvidiaMonitor } from './telemetry';
import { detectAllToolchains } from './toolchains';

declare const __dirname: string;

const appDataPath = electron.app.getPath('userData');
const storage = createStorageService(appDataPath);
const isPathInAllowedBase = createPathValidator(storage.readSettings);

let mainWindowInstance: electron.BrowserWindow | null = null;
const registeredGlobalShortcuts = new Map<string, ShortcutActionId>();

const configureAutoUpdater = () => {
  const settings = storage.readSettings() as any;
  autoUpdater.allowPrerelease = !!(settings?.allowPrerelease);
  console.log(`Auto-updater configured: allowPrerelease=${autoUpdater.allowPrerelease}`);
};

const openPathInBrowser = async (targetPath: string) => {
  const fileUrl = pathToFileURL(targetPath).toString();
  await electron.shell.openExternal(fileUrl);
};

const createWindow = () => {
  const preloadScriptPath = path.join(__dirname, 'preload.js');
  const indexPath = path.join(__dirname, 'index.html');

  const mainWindow: electron.BrowserWindow = new electron.BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: {
      preload: preloadScriptPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
    title: 'Local LLM Interface',
    autoHideMenuBar: true,
    frame: false,
    titleBarStyle: 'hidden',
  });

  mainWindowInstance = mainWindow;

  mainWindow.on('maximize', () => {
    mainWindow.webContents.send('window-state-changed', true);
  });
  mainWindow.on('unmaximize', () => {
    mainWindow.webContents.send('window-state-changed', false);
  });

  attachSystemStatsMonitor(mainWindow, () => {
    if (mainWindowInstance === mainWindow) {
      mainWindowInstance = null;
    }
  });

  mainWindow.loadFile(indexPath);

  // Open external HTTP(S) links in the user's default browser instead of a new Electron window.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        void electron.shell.openExternal(url);
      } else {
        console.warn(`[security] Blocked opening external URL with unsupported protocol: ${parsed.protocol}`);
      }
    } catch {
      console.warn(`[security] Blocked opening invalid external URL: ${url}`);
    }
    return { action: 'deny' };
  });
};

electron.app.whenReady().then(() => {
  // --- Settings & Per-Session Storage IPC ---
  electron.ipcMain.handle('settings:get', async () => {
    await storage.ensureLegacySessionsMigrated();
    return storage.readSettings();
  });
  electron.ipcMain.handle('settings:save', async (_, settings) => {
    await storage.saveSettings(settings);
  });

  electron.ipcMain.handle('sessions:list', async (): Promise<ChatSessionSummary[]> => {
    await storage.ensureLegacySessionsMigrated();
    return await storage.readSessionIndex();
  });
  electron.ipcMain.handle('sessions:get', async (_, sessionId: string): Promise<ChatSession | null> => {
    return await storage.getSession(sessionId);
  });
  electron.ipcMain.handle('sessions:save', async (_, session: ChatSession): Promise<void> => {
    await storage.saveSession(session);
  });
  electron.ipcMain.handle('sessions:delete', async (_, sessionIds: string[]): Promise<void> => {
    await storage.deleteSessions(sessionIds);
  });
  electron.ipcMain.handle('sessions:import-legacy', async (_, legacySessions: ChatSession[]): Promise<ChatSessionSummary[]> => {
    await storage.ensureLegacySessionsMigrated();
    return await storage.importSessionsIntoStore(legacySessions);
  });

  // --- Global Shortcuts ---
  electron.ipcMain.handle('shortcuts:register-global', (_event, registrations: GlobalShortcutRegistrationInput[]): GlobalShortcutRegistrationResult[] => {
    registeredGlobalShortcuts.forEach((_, accelerator) => {
      electron.globalShortcut.unregister(accelerator);
    });
    registeredGlobalShortcuts.clear();

    const results: GlobalShortcutRegistrationResult[] = [];
    const usedAccelerators = new Map<string, ShortcutActionId>();

    registrations.forEach(({ actionId, accelerator, enabled }) => {
      if (!enabled || !accelerator) {
        results.push({ actionId, accelerator, success: true });
        return;
      }

      const existing = usedAccelerators.get(accelerator);
      if (existing) {
        results.push({ actionId, accelerator, success: false, error: `Conflicts with ${existing}` });
        return;
      }

      try {
        const success = electron.globalShortcut.register(accelerator, () => {
          if (!mainWindowInstance) return;
          if (mainWindowInstance.isMinimized()) mainWindowInstance.restore();
          mainWindowInstance.show();
          mainWindowInstance.focus();
          mainWindowInstance.webContents.send('shortcuts:trigger', actionId);
        });

        if (success) {
          usedAccelerators.set(accelerator, actionId);
          registeredGlobalShortcuts.set(accelerator, actionId);
          results.push({ actionId, accelerator, success: true });
        } else {
          results.push({ actionId, accelerator, success: false, error: 'Registration failed' });
        }
      } catch (error) {
        results.push({
          actionId,
          accelerator,
          success: false,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    });

    return results;
  });

  // --- App Metadata & Toolchains ---
  electron.ipcMain.handle('app:is-packaged', () => electron.app.isPackaged);
  electron.ipcMain.handle('app:get-version', () => electron.app.getVersion());
  electron.ipcMain.handle('detect:toolchains', detectAllToolchains);

  // --- Non-Blocking File Logging & Retention ---
  let logWriteQueue: Promise<void> = Promise.resolve();

  electron.ipcMain.handle('log:write', (_, entry: { timestamp: string; level: string; message: string }) => {
    const date = new Date().toISOString().split('T')[0];
    const logFile = path.join(appDataPath, `local-llm-interface-${date}.log`);
    const formatted = `[${entry.timestamp}] [${entry.level}] ${entry.message}\n`;

    const writeOp = logWriteQueue
      .catch(() => undefined)
      .then(() => appendFile(logFile, formatted, 'utf-8'));

    logWriteQueue = writeOp.catch((error) => {
      console.error('Failed to write to log file:', error);
    });

    return writeOp;
  });

  void (async () => {
    try {
      const LOG_RETENTION_DAYS = 7;
      const cutoff = Date.now() - LOG_RETENTION_DAYS * 86400000;
      const logFilePattern = /^local-llm-interface-\d{4}-\d{2}-\d{2}\.log$/;
      const files = await readdir(appDataPath);
      let cleaned = 0;
      for (const file of files) {
        if (!logFilePattern.test(file)) continue;
        const filePath = path.join(appDataPath, file);
        try {
          const fileStat = await stat(filePath);
          if (fileStat.mtimeMs < cutoff) {
            await unlink(filePath);
            cleaned++;
          }
        } catch { /* skip unreadable files */ }
      }
      if (cleaned > 0) {
        console.log(`[log-retention] Cleaned up ${cleaned} log file(s) older than ${LOG_RETENTION_DAYS} days.`);
      }
    } catch (error) {
      console.warn('[log-retention] Failed to clean old log files:', error);
    }
  })();

  // --- Code Snippet Runners (with timeout & output cap) ---
  electron.ipcMain.handle('python:run', async (_, code: string): Promise<{ stdout: string; stderr: string }> => {
    const settings: any = storage.readSettings();
    const pythonCommand = settings?.selectedPythonPath || 'python';
    const tempDir = os.tmpdir();
    const tempFilePath = path.join(tempDir, `pyscript_${crypto.randomBytes(6).toString('hex')}.py`);

    await writeFile(tempFilePath, code, 'utf-8');
    try {
      console.log(`Executing python script with command: ${pythonCommand}`);
      return await runCommand(pythonCommand, [tempFilePath], tempDir, DEFAULT_COMMAND_TIMEOUT_MS);
    } catch (error) {
      const errorMessage = `Failed to execute script with command "${pythonCommand}": ${error instanceof Error ? error.message : String(error)}. Please check the Python Command in Settings.`;
      console.error(errorMessage);
      return { stdout: '', stderr: errorMessage };
    } finally {
      await unlink(tempFilePath).catch(() => undefined);
    }
  });

  electron.ipcMain.handle('nodejs:run', async (_, code: string): Promise<{ stdout: string; stderr: string }> => {
    const settings: any = storage.readSettings();
    const nodeCommand = settings?.selectedNodePath || 'node';
    const tempDir = os.tmpdir();
    const tempFilePath = path.join(tempDir, `nodescript_${crypto.randomBytes(6).toString('hex')}.js`);

    await writeFile(tempFilePath, code, 'utf-8');
    try {
      return await runCommand(nodeCommand, [tempFilePath], tempDir, DEFAULT_COMMAND_TIMEOUT_MS);
    } catch (error) {
      const errorMessage = `Failed to execute script: ${error instanceof Error ? error.message : String(error)}`;
      console.error(errorMessage);
      return { stdout: '', stderr: errorMessage };
    } finally {
      await unlink(tempFilePath).catch(() => undefined);
    }
  });

  electron.ipcMain.handle('html:run', async (_, code: string): Promise<{ stdout: string; stderr: string }> => {
    try {
      const snippetDir = path.join(os.homedir(), 'Downloads', 'local-llm-interface-snippets');
      fs.mkdirSync(snippetDir, { recursive: true });

      const snippetFileName = `html_snippet_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.html`;
      const snippetFilePath = path.join(snippetDir, snippetFileName);
      await writeFile(snippetFilePath, code, 'utf-8');
      await openPathInBrowser(snippetFilePath);

      return {
        stdout: `Successfully opened HTML snippet in default browser. Path: ${snippetFilePath}`,
        stderr: '',
      };
    } catch (error) {
      const errorMessage = `Failed to open HTML snippet: ${error instanceof Error ? error.message : String(error)}`;
      console.error(errorMessage);
      return { stdout: '', stderr: errorMessage };
    }
  });

  // --- Settings Import / Export ---
  electron.ipcMain.handle('settings:export', async (_, settings) => {
    try {
      const { canceled, filePath } = await electron.dialog.showSaveDialog({
        title: 'Export Settings',
        defaultPath: 'settings.json',
        filters: [{ name: 'JSON Files', extensions: ['json'] }],
      });
      if (canceled || !filePath) return { success: true };

      await writeFile(filePath, JSON.stringify(settings, null, 2), 'utf-8');
      return { success: true };
    } catch (error) {
      console.error('Failed to export settings:', error);
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  electron.ipcMain.handle('settings:import', async () => {
    try {
      const { canceled, filePaths } = await electron.dialog.showOpenDialog({
        title: 'Import Settings',
        filters: [{ name: 'JSON Files', extensions: ['json'] }],
        properties: ['openFile'],
      });
      if (canceled || !filePaths || filePaths.length === 0) {
        return { success: true, content: null };
      }
      const content = await readFile(filePaths[0], 'utf-8');
      return { success: true, content };
    } catch (error) {
      console.error('Failed to import settings:', error);
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  // --- Window Controls & Auto-Updater ---
  electron.ipcMain.handle('window:minimize', () => mainWindowInstance?.minimize());
  electron.ipcMain.handle('window:maximize', () => mainWindowInstance?.maximize());
  electron.ipcMain.handle('window:unmaximize', () => mainWindowInstance?.unmaximize());
  electron.ipcMain.handle('window:close', () => mainWindowInstance?.close());

  electron.ipcMain.handle('updates:check', () => {
    if (!electron.app.isPackaged) {
      console.log('Update check skipped: App is not packaged.');
      mainWindowInstance?.webContents.send('update-not-available', { version: electron.app.getVersion() });
      return;
    }
    configureAutoUpdater();
    return autoUpdater.checkForUpdates();
  });
  electron.ipcMain.handle('updates:install', () => autoUpdater.quitAndInstall());

  // --- Modular IPC Handlers ---
  registerApiHandlers();
  registerProjectHandlers({
    readSettings: storage.readSettings,
    isPathInAllowedBase,
    openPathInBrowser,
  });

  createWindow();

  if (electron.app.isPackaged) {
    configureAutoUpdater();
    const settings = storage.readSettings() as any;
    const autoCheckEnabled = settings?.autoCheckForUpdates !== false;
    if (autoCheckEnabled) {
      autoUpdater.checkForUpdates();
    } else {
      console.log('Automatic update checks are disabled in settings.');
    }
  }

  electron.app.on('activate', () => {
    if (electron.BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

// --- AutoUpdater Event Listeners ---
autoUpdater.on('update-available', (info) => {
  mainWindowInstance?.webContents.send('update-available', info);
});
autoUpdater.on('update-not-available', (info) => {
  mainWindowInstance?.webContents.send('update-not-available', info);
});
autoUpdater.on('error', (err) => {
  mainWindowInstance?.webContents.send('update-error', err);
});
autoUpdater.on('download-progress', (progressObj) => {
  mainWindowInstance?.webContents.send('update-download-progress', {
    percent: Math.round(progressObj.percent),
    bytesPerSecond: progressObj.bytesPerSecond,
    transferred: progressObj.transferred,
    total: progressObj.total,
  });
  console.log(`Download speed: ${progressObj.bytesPerSecond} - Downloaded ${progressObj.percent}% (${progressObj.transferred}/${progressObj.total})`);
});
autoUpdater.on('update-downloaded', (info) => {
  mainWindowInstance?.webContents.send('update-downloaded', info);
});

electron.app.on('window-all-closed', () => {
  if (os.platform() !== 'darwin') {
    electron.app.quit();
  }
});

electron.app.on('will-quit', () => {
  stopNvidiaMonitor();
  electron.globalShortcut.unregisterAll();
});
