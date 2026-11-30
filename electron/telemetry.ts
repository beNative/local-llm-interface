import * as os from 'os';
import { spawn, type ChildProcess } from 'child_process';
import type * as electron from 'electron';

export interface GpuStatsResult {
  usage: number;
  name?: string;
  isUnified?: boolean;
  memory: { used: number; total: number };
}

const EMPTY_GPU_STATS: GpuStatsResult = { usage: -1, memory: { used: 0, total: 0 } };

let previousCpuTimes = os.cpus().map(cpu => {
  let total = 0;
  for (const type in cpu.times) {
    total += cpu.times[type as keyof typeof cpu.times];
  }
  return { total, idle: cpu.times.idle };
});

let nvidiaMonitorProcess: ChildProcess | null = null;
let nvidiaMonitorAvailable: boolean | null = null;
let nvidiaUseLegacyQuery = false;
let latestNvidiaStats: GpuStatsResult | null = null;
let cachedStaticGpuStats: GpuStatsResult | null = null;
let staticGpuStatsPromise: Promise<GpuStatsResult> | null = null;

export const parseNvidiaCsvLine = (line: string): GpuStatsResult | null => {
  const trimmed = line.trim();
  if (!trimmed) return null;
  const parts = trimmed.split(',').map(s => s.trim());
  if (parts.length < 4) return null;

  const name = parts[0];
  const usage = parseFloat(parts[1]);
  const used = parseFloat(parts[2]);
  const total = parseFloat(parts[3]);
  const c2cMode = parts[4];

  if (isNaN(used) && isNaN(total) && isNaN(usage)) {
    return null;
  }

  const isUnified = c2cMode === 'Enabled' ||
    name.toLowerCase().includes('blackwell') ||
    name.toLowerCase().includes('grace') ||
    name.toLowerCase().includes('dgx spark');

  return {
    name,
    isUnified,
    usage: isNaN(usage) ? -1 : usage,
    memory: {
      used: isNaN(used) ? 0 : used * 1024 * 1024,
      total: isNaN(total) ? 0 : total * 1024 * 1024,
    },
  };
};

export const stopNvidiaMonitor = () => {
  if (nvidiaMonitorProcess) {
    try {
      nvidiaMonitorProcess.kill();
    } catch {
      // Process may already have exited
    }
    nvidiaMonitorProcess = null;
  }
};

export const startNvidiaMonitor = () => {
  const platform = os.platform();
  if (platform !== 'win32' && platform !== 'linux') return;
  if (nvidiaMonitorAvailable === false || nvidiaMonitorProcess) return;

  const queryFields = nvidiaUseLegacyQuery
    ? 'name,utilization.gpu,memory.used,memory.total'
    : 'name,utilization.gpu,memory.used,memory.total,c2c.mode';

  let receivedData = false;
  let buffer = '';

  try {
    const proc = spawn(
      'nvidia-smi',
      [`--query-gpu=${queryFields}`, '--format=csv,noheader,nounits', '-l', '2'],
      { windowsHide: true },
    );
    nvidiaMonitorProcess = proc;

    proc.stdout?.on('data', (chunk) => {
      buffer += chunk.toString();
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        const parsed = parseNvidiaCsvLine(line);
        if (parsed) {
          receivedData = true;
          nvidiaMonitorAvailable = true;
          latestNvidiaStats = parsed;
        }
      }
    });

    proc.on('error', () => {
      if (nvidiaMonitorProcess === proc) nvidiaMonitorProcess = null;
      nvidiaMonitorAvailable = false;
    });

    proc.on('close', (code) => {
      if (nvidiaMonitorProcess === proc) nvidiaMonitorProcess = null;
      if (!receivedData) {
        if (!nvidiaUseLegacyQuery && code !== 0) {
          nvidiaUseLegacyQuery = true;
          startNvidiaMonitor();
        } else if (code !== 0) {
          nvidiaMonitorAvailable = false;
        }
      }
    });
  } catch {
    nvidiaMonitorProcess = null;
    nvidiaMonitorAvailable = false;
  }
};

const getGpuStatsMac = (): Promise<GpuStatsResult> => {
  return new Promise((resolve) => {
    const profiler = spawn('system_profiler', ['SPDisplaysDataType']);
    let stdout = '';
    profiler.stdout.on('data', (data) => { stdout += data.toString(); });
    profiler.on('close', () => {
      const vramMatch = stdout.match(/VRAM \(Total\):\s+(\d+)\s+GB/i) || stdout.match(/VRAM \(Dynamic, Max\):\s+(\d+)\s+GB/i);
      const totalGB = vramMatch ? parseInt(vramMatch[1], 10) : 0;
      const nameMatch = stdout.match(/Chipset Model:\s+(.*)/i);
      const name = nameMatch ? nameMatch[1].trim() : 'Apple GPU';

      resolve({
        name,
        usage: -1,
        isUnified: true,
        memory: { used: 0, total: totalGB * 1024 * 1024 * 1024 },
      });
    });
    profiler.on('error', () => resolve({ usage: -1, isUnified: true, memory: { used: 0, total: 0 } }));
  });
};

const getGpuStatsWinGeneric = (): Promise<GpuStatsResult> => {
  return new Promise((resolve) => {
    const ps = spawn(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        '(Get-CimInstance Win32_VideoController | Sort-Object AdapterRAM -Descending | Select-Object -First 1).AdapterRAM',
      ],
      { windowsHide: true },
    );
    let stdout = '';
    ps.stdout.on('data', (data) => { stdout += data.toString(); });
    ps.on('close', (code) => {
      const ram = parseInt(stdout.trim(), 10);
      if (code === 0 && !isNaN(ram) && ram > 0) {
        resolve({ usage: -1, memory: { used: 0, total: ram } });
        return;
      }
      const wmic = spawn('wmic', ['path', 'win32_VideoController', 'get', 'AdapterRAM'], { windowsHide: true });
      let wmicOut = '';
      wmic.stdout.on('data', (data) => { wmicOut += data.toString(); });
      wmic.on('close', () => {
        const lines = wmicOut.trim().split('\n');
        const fallbackRam = lines.length > 1 ? parseInt(lines[1].trim(), 10) : 0;
        resolve({ usage: -1, memory: { used: 0, total: isNaN(fallbackRam) ? 0 : fallbackRam } });
      });
      wmic.on('error', () => resolve(EMPTY_GPU_STATS));
    });
    ps.on('error', () => resolve(EMPTY_GPU_STATS));
  });
};

const getCachedStaticGpuStats = async (fetcher: () => Promise<GpuStatsResult>): Promise<GpuStatsResult> => {
  if (cachedStaticGpuStats) return cachedStaticGpuStats;
  if (!staticGpuStatsPromise) {
    staticGpuStatsPromise = fetcher()
      .then((stats) => {
        cachedStaticGpuStats = stats;
        return stats;
      })
      .catch(() => EMPTY_GPU_STATS)
      .finally(() => {
        staticGpuStatsPromise = null;
      });
  }
  return staticGpuStatsPromise;
};

export const getGpuStats = async (): Promise<GpuStatsResult> => {
  const platform = os.platform();
  if (platform === 'darwin') {
    return getCachedStaticGpuStats(getGpuStatsMac);
  }
  if (platform === 'win32' || platform === 'linux') {
    if (nvidiaMonitorAvailable !== false) {
      if (!nvidiaMonitorProcess) startNvidiaMonitor();
      if (latestNvidiaStats) return latestNvidiaStats;
    }
    if (platform === 'win32' && nvidiaMonitorAvailable === false) {
      return getCachedStaticGpuStats(getGpuStatsWinGeneric);
    }
  }
  return EMPTY_GPU_STATS;
};

export const attachSystemStatsMonitor = (mainWindow: electron.BrowserWindow, onClosed?: () => void) => {
  let statsInterval: ReturnType<typeof setInterval> | null = null;

  const emitSystemStats = async () => {
    if (mainWindow.isDestroyed() || mainWindow.isMinimized() || !mainWindow.isVisible()) {
      return;
    }

    const cpus = os.cpus();
    let totalCpuUsage = 0;
    for (let i = 0; i < cpus.length; i++) {
      const cpu = cpus[i];
      const prevCpu = previousCpuTimes[i];
      let total = 0;
      for (const type in cpu.times) {
        total += cpu.times[type as keyof typeof cpu.times];
      }
      const idle = cpu.times.idle;
      const totalDiff = total - prevCpu.total;
      const idleDiff = idle - prevCpu.idle;
      totalCpuUsage += totalDiff > 0 ? (1 - idleDiff / totalDiff) * 100 : 0;
      previousCpuTimes[i] = { total, idle };
    }

    const avgCpuUsage = totalCpuUsage / cpus.length;
    const totalSystemMem = os.totalmem();
    const usedSystemMem = totalSystemMem - os.freemem();
    const gpuStats = await getGpuStats();

    if (mainWindow.isDestroyed()) return;

    mainWindow.webContents.send('system-stats-update', {
      cpu: avgCpuUsage,
      memory: { used: usedSystemMem, total: totalSystemMem },
      gpu: gpuStats.usage,
      vram: { ...gpuStats.memory, isUnified: gpuStats.isUnified },
    });
  };

  const startStatsPolling = () => {
    if (statsInterval || mainWindow.isDestroyed()) return;
    startNvidiaMonitor();
    statsInterval = setInterval(() => {
      void emitSystemStats();
    }, 2000);
  };

  const stopStatsPolling = () => {
    if (statsInterval) {
      clearInterval(statsInterval);
      statsInterval = null;
    }
    stopNvidiaMonitor();
  };

  startStatsPolling();
  mainWindow.on('minimize', stopStatsPolling);
  mainWindow.on('hide', stopStatsPolling);
  mainWindow.on('restore', () => {
    startStatsPolling();
    void emitSystemStats();
  });
  mainWindow.on('show', () => {
    startStatsPolling();
    void emitSystemStats();
  });
  mainWindow.on('closed', () => {
    stopStatsPolling();
    onClosed?.();
  });
};
