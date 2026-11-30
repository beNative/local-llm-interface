import * as os from 'os';
import * as path from 'path';
import { spawn } from 'child_process';

/** Maximum output size in bytes before truncation (100 KB). */
export const MAX_OUTPUT_SIZE = 100 * 1024;

/** Default timeout for spawned processes in milliseconds (60 seconds). */
export const DEFAULT_COMMAND_TIMEOUT_MS = 60_000;

/**
 * Truncates a string to `maxLength` characters, appending a notice if truncated.
 */
export const truncateOutput = (output: string, maxLength: number = MAX_OUTPUT_SIZE): string => {
  if (output.length <= maxLength) return output;
  return output.slice(0, maxLength) + `\n\n[Output truncated — exceeded ${Math.round(maxLength / 1024)}KB limit]`;
};

export const runCommand = (
  command: string,
  args: string[],
  cwd: string,
  timeoutMs: number = DEFAULT_COMMAND_TIMEOUT_MS,
): Promise<{ stdout: string; stderr: string }> => {
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd, shell: os.platform() === 'win32', windowsHide: true });
    let stdout = '';
    let stderr = '';
    let killed = false;

    const timer = setTimeout(() => {
      killed = true;
      child.kill('SIGTERM');
      setTimeout(() => {
        try { child.kill('SIGKILL'); } catch { /* already dead */ }
      }, 2000);
    }, timeoutMs);

    child.stdout.on('data', (data) => {
      const chunk = data.toString();
      if (stdout.length < MAX_OUTPUT_SIZE) {
        stdout += chunk;
      }
    });
    child.stderr.on('data', (data) => {
      const chunk = data.toString();
      if (stderr.length < MAX_OUTPUT_SIZE) {
        stderr += chunk;
      }
    });

    child.on('error', (error) => {
      clearTimeout(timer);
      console.error(`Spawn error for ${command}`, error);
      stderr += `\nFailed to start command: ${error.message}`;
      resolve({ stdout: truncateOutput(stdout), stderr: truncateOutput(stderr) });
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      if (killed) {
        stderr += `\nProcess was terminated — exceeded ${timeoutMs / 1000}s timeout.`;
      } else if (code !== 0) {
        stderr += `\nProcess exited with non-zero code: ${code}`;
      }
      resolve({ stdout: truncateOutput(stdout), stderr: truncateOutput(stderr) });
    });
  });
};

export const runShellCommand = (
  command: string,
  cwd: string,
  timeoutMs: number = DEFAULT_COMMAND_TIMEOUT_MS,
): Promise<{ stdout: string; stderr: string }> => {
  return new Promise((resolve) => {
    const child = spawn(command, [], { cwd, shell: true, windowsHide: true });
    let stdout = '';
    let stderr = '';
    let killed = false;

    const timer = setTimeout(() => {
      killed = true;
      child.kill('SIGTERM');
      setTimeout(() => {
        try { child.kill('SIGKILL'); } catch { /* already dead */ }
      }, 2000);
    }, timeoutMs);

    child.stdout.on('data', (data) => {
      const chunk = data.toString();
      if (stdout.length < MAX_OUTPUT_SIZE) {
        stdout += chunk;
      }
    });
    child.stderr.on('data', (data) => {
      const chunk = data.toString();
      if (stderr.length < MAX_OUTPUT_SIZE) {
        stderr += chunk;
      }
    });

    child.on('error', (error) => {
      clearTimeout(timer);
      console.error(`Shell spawn error for ${command}`, error);
      stderr += `\nFailed to start command: ${error.message}`;
      resolve({ stdout: truncateOutput(stdout), stderr: truncateOutput(stderr) });
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      if (killed) {
        stderr += `\nProcess was terminated — exceeded ${timeoutMs / 1000}s timeout.`;
      } else if (code !== 0) {
        stderr += `\nProcess exited with non-zero code: ${code}`;
      }
      resolve({ stdout: truncateOutput(stdout), stderr: truncateOutput(stderr) });
    });
  });
};

export const runInExternalConsole = (commandWithArgs: string, cwd: string): Promise<{ stdout: string; stderr: string }> => {
  const platform = os.platform();

  if (platform !== 'win32') {
    const msg = `External console only implemented for Windows. Cannot run on ${platform}.`;
    console.log(msg);
    return Promise.resolve({ stdout: '', stderr: msg });
  }

  return new Promise((resolve) => {
    const command = `start "Python Runner" cmd.exe /k ${commandWithArgs}`;
    const child = spawn(command, { cwd, shell: true });

    let stderr = '';
    child.stderr.on('data', (data) => { stderr += data.toString(); });

    child.on('error', (error) => {
      console.error(`Spawn error for external console:`, error);
      resolve({ stdout: '', stderr: `Failed to start external console: ${error.message}` });
    });

    child.on('close', (code) => {
      if (code === 0) {
        resolve({ stdout: `Process started in a new console window.`, stderr });
      } else {
        const errorMsg = `Command to start external console exited with code ${code}. Stderr: ${stderr}`;
        console.error(errorMsg);
        resolve({ stdout: '', stderr: errorMsg });
      }
    });
  });
};

export const getPythonExecutable = (venvPath: string): string => {
  if (os.platform() === 'win32') {
    return path.join(venvPath, 'Scripts', 'python.exe');
  }
  return path.join(venvPath, 'bin', 'python');
};

export const execCommand = (
  cmd: string,
  args: string[] = [],
  options?: { combineStderr?: boolean },
): Promise<string> => {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { shell: os.platform() === 'win32', windowsHide: true });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', data => { stdout += data.toString(); });
    child.stderr.on('data', data => { stderr += data.toString(); });
    child.on('error', reject);
    child.on('close', code => {
      if (code === 0) {
        const combined = options?.combineStderr
          ? [stdout.trim(), stderr.trim()].filter(Boolean).join('\n')
          : stdout.trim();
        resolve(combined);
      } else {
        reject(new Error(stderr.trim() || `Command exited with code ${code}`));
      }
    });
  });
};
