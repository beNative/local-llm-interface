import * as os from 'os';
import * as path from 'path';
import type { Toolchain, ToolchainStatus } from '../types';
import { execCommand } from './processRunner';

export async function detectPythonInterpreters(): Promise<Toolchain[]> {
  const interpreters = new Set<string>();
  const commands = os.platform() === 'win32'
    ? ['py -0p', 'where python', 'where python3']
    : ['which -a python3', 'which -a python'];

  for (const cmd of commands) {
    try {
      const [command, ...args] = cmd.split(' ');
      const output = await execCommand(command, args);
      const lines = output.split('\n').filter(Boolean);

      if (cmd === 'py -0p') {
        lines.forEach(line => {
          const match = line.match(/\s+([A-Za-z]:\\.*\.exe)/i);
          if (match) interpreters.add(match[1].trim());
        });
      } else {
        lines.forEach(line => interpreters.add(line.trim()));
      }
    } catch { /* command might not exist, ignore */ }
  }

  const toolchains: Toolchain[] = [];
  for (const p of interpreters) {
    try {
      const versionOutput = await execCommand(p, ['--version'], { combineStderr: true });
      const version = versionOutput.split(/\s+/)[1] || versionOutput;
      toolchains.push({ path: p, version, name: `Python ${version}` });
    } catch {
      console.warn(`Could not get version for python at ${p}`);
    }
  }
  return toolchains;
}

export async function detectJavaCompilers(): Promise<Toolchain[]> {
  const compilers = new Set<string>();
  const cmd = os.platform() === 'win32' ? 'where javac' : 'which javac';

  try {
    const [command, ...args] = cmd.split(' ');
    const output = await execCommand(command, args);
    output.split('\n').filter(Boolean).forEach(p => compilers.add(p.trim()));
  } catch { /* ignore */ }

  const toolchains: Toolchain[] = [];
  for (const p of compilers) {
    try {
      const javaPath = p.replace('javac.exe', 'java.exe').replace('/bin/javac', '/bin/java');
      // `java -version` writes version details to stderr
      const versionOutput = await execCommand(javaPath, ['-version'], { combineStderr: true });
      const versionMatch = versionOutput.match(/"(\d+(?:\.\d+)*)(?:_?\d*)?"/);
      const version = versionMatch ? versionMatch[1] : 'Unknown';
      const jdkPath = path.dirname(path.dirname(p));
      toolchains.push({ path: jdkPath, version, name: `JDK ${version}` });
    } catch {
      console.warn(`Could not get version for java at ${p}`);
    }
  }
  return toolchains;
}

export async function detectNodeJS(): Promise<Toolchain[]> {
  const nodes = new Set<string>();
  const cmd = os.platform() === 'win32' ? 'where node' : 'which node';
  try {
    const [command, ...args] = cmd.split(' ');
    const output = await execCommand(command, args);
    output.split('\n').filter(Boolean).forEach(p => nodes.add(p.trim()));
  } catch { /* ignore */ }

  const toolchains: Toolchain[] = [];
  for (const p of nodes) {
    try {
      const versionOutput = await execCommand(p, ['--version']);
      toolchains.push({ path: p, version: versionOutput, name: `Node.js ${versionOutput}` });
    } catch {
      console.warn(`Could not get version for node at ${p}`);
    }
  }
  return toolchains;
}

export async function detectDelphiCompilers(): Promise<Toolchain[]> {
  if (os.platform() !== 'win32') return [];
  try {
    const output = await execCommand('reg', ['query', 'HKCU\\Software\\Embarcadero\\BDS', '/s', '/v', 'RootDir']);
    const toolchains: Toolchain[] = [];
    const regex = /HKEY_CURRENT_USER\\Software\\Embarcadero\\BDS\\(\d+\.\d+)\s+RootDir\s+REG_SZ\s+(.*)/g;
    let match;
    while ((match = regex.exec(output)) !== null) {
      const version = match[1];
      const rootPath = match[2].trim();
      toolchains.push({ path: rootPath, version, name: `RAD Studio ${version}` });
    }
    return toolchains;
  } catch {
    return [];
  }
}

export async function detectAllToolchains(): Promise<ToolchainStatus> {
  console.log('Detecting toolchains...');
  const [python, java, nodejs, delphi] = await Promise.all([
    detectPythonInterpreters(),
    detectJavaCompilers(),
    detectNodeJS(),
    detectDelphiCompilers(),
  ]);
  console.log(`Detected: ${python.length} Python, ${java.length} Java, ${nodejs.length} Node, ${delphi.length} Delphi`);
  return { python, java, nodejs, delphi };
}
