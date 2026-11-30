import * as crypto from 'crypto';
import * as electron from 'electron';
import * as fs from 'fs';
import { copyFile, mkdir, readdir, readFile, writeFile } from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import type { CodeProject, ProjectType } from '../../types';
import { getPythonExecutable, runCommand, runInExternalConsole, runShellCommand } from '../processRunner';

const ignoredDirsAndFiles = new Set(['.git', 'node_modules', 'venv', 'target', '.DS_Store', 'dist', 'release', '__pycache__']);

interface ProjectHandlerDeps {
  readSettings: () => Record<string, any> | null;
  isPathInAllowedBase: (filePath: string) => boolean;
  openPathInBrowser: (targetPath: string) => Promise<void>;
}

const getAllFilesRecursive = async (dirPath: string): Promise<{ name: string; path: string }[]> => {
  let files: { name: string; path: string }[] = [];
  try {
    const dirents = await readdir(dirPath, { withFileTypes: true });
    for (const dirent of dirents) {
      if (ignoredDirsAndFiles.has(dirent.name)) continue;

      const fullPath = path.join(dirPath, dirent.name);
      if (dirent.isDirectory()) {
        files = files.concat(await getAllFilesRecursive(fullPath));
      } else {
        files.push({ name: dirent.name, path: fullPath });
      }
    }
  } catch (error) {
    console.error(`Error getting all files for ${dirPath}:`, error);
  }
  return files;
};

const generateFileTree = async (dirPath: string, prefix = ''): Promise<string> => {
  let tree = '';
  try {
    const dirents = (await readdir(dirPath, { withFileTypes: true }))
      .filter(d => !ignoredDirsAndFiles.has(d.name) && !d.name.startsWith('.'));

    dirents.sort((a, b) => {
      if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

    for (let i = 0; i < dirents.length; i++) {
      const dirent = dirents[i];
      const isLast = i === dirents.length - 1;
      const connector = isLast ? '└── ' : '├── ';
      tree += `${prefix}${connector}${dirent.name}\n`;

      if (dirent.isDirectory()) {
        const newPrefix = prefix + (isLast ? '    ' : '│   ');
        tree += await generateFileTree(path.join(dirPath, dirent.name), newPrefix);
      }
    }
  } catch (error) {
    console.error(`Error generating file tree for ${dirPath}:`, error);
    return `[Error reading directory: ${dirPath}]`;
  }
  return tree;
};

export const registerProjectHandlers = ({ readSettings, isPathInAllowedBase, openPathInBrowser }: ProjectHandlerDeps) => {
  electron.ipcMain.handle('dialog:select-directory', async () => {
    const { canceled, filePaths } = await electron.dialog.showOpenDialog({
      properties: ['openDirectory'],
    });
    if (!canceled && filePaths.length > 0) {
      return filePaths[0];
    }
    return null;
  });

  electron.ipcMain.handle('project:create', async (_, { projectType, name, basePath }: { projectType: ProjectType; name: string; basePath: string }) => {
    const projectPath = path.join(basePath, name);
    if (fs.existsSync(projectPath)) {
      throw new Error(`Project directory already exists: ${projectPath}`);
    }
    fs.mkdirSync(projectPath, { recursive: true });

    try {
      if (projectType === 'python') {
        const settings: any = readSettings();
        const pythonCommand = settings?.selectedPythonPath || 'python';
        const venvPath = path.join(projectPath, 'venv');
        const { stderr } = await runCommand(pythonCommand, ['-m', 'venv', venvPath], projectPath);
        if (stderr) throw new Error(stderr);
      } else if (projectType === 'nodejs') {
        const settings: any = readSettings();
        const npmCommand = settings?.selectedNodePath ? path.join(path.dirname(settings.selectedNodePath), 'npm') : 'npm';
        const { stderr } = await runCommand(npmCommand, ['init', '-y'], projectPath);
        if (stderr) throw new Error(stderr);
      } else if (projectType === 'java') {
        const srcPath = path.join(projectPath, 'src/main/java/com/example');
        fs.mkdirSync(srcPath, { recursive: true });

        const pomContent = `
<project xmlns="http://maven.apache.org/POM/4.0.0" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
  xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 http://maven.apache.org/xsd/maven-4.0.0.xsd">
  <modelVersion>4.0.0</modelVersion>
  <groupId>com.example</groupId>
  <artifactId>${name}</artifactId>
  <version>1.0-SNAPSHOT</version>
  <properties>
    <maven.compiler.source>1.8</maven.compiler.source>
    <maven.compiler.target>1.8</maven.compiler.target>
  </properties>
  <build>
    <plugins>
      <plugin>
        <groupId>org.codehaus.mojo</groupId>
        <artifactId>exec-maven-plugin</artifactId>
        <version>3.0.0</version>
        <configuration>
          <mainClass>com.example.Main</mainClass>
        </configuration>
      </plugin>
    </plugins>
  </build>
</project>`;
        fs.writeFileSync(path.join(projectPath, 'pom.xml'), pomContent);

        const mainJavaContent = `package com.example;

public class Main {
    public static void main(String[] args) {
        System.out.println("Hello, Java World from ${name}!");
    }
}`;
        fs.writeFileSync(path.join(srcPath, 'Main.java'), mainJavaContent);
      } else if (projectType === 'delphi') {
        const dprContent = `program ${name};

{$APPTYPE CONSOLE}

uses
  System.SysUtils;

begin
  try {
    WriteLn('Hello from ${name}!');
  } except
    on E: Exception do
      WriteLn(E.ClassName, ': ', E.Message);
  end;
end.
`;
        fs.writeFileSync(path.join(projectPath, `${name}.dpr`), dprContent);
      } else if (projectType === 'webapp') {
        fs.writeFileSync(path.join(projectPath, 'index.html'), `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${name}</title>
</head>
<body>
    <h1>Welcome to ${name}</h1>
</body>
</html>`);
      }
    } catch (e: any) {
      if (fs.existsSync(projectPath)) {
        fs.rmSync(projectPath, { recursive: true, force: true });
      }
      throw new Error(`Failed to create project: ${e.message}`);
    }

    return {
      id: crypto.randomBytes(8).toString('hex'),
      name,
      type: projectType,
      path: projectPath,
    };
  });

  electron.ipcMain.handle('project:delete', async (_, projectPath: string) => {
    if (!isPathInAllowedBase(projectPath)) {
      throw new Error(`Deletion denied: path is outside allowed project directories (${projectPath}).`);
    }
    if (fs.existsSync(projectPath)) {
      fs.rmSync(projectPath, { recursive: true, force: true });
    }
  });

  electron.ipcMain.handle('project:open-folder', async (_, folderPath: string) => {
    if (!isPathInAllowedBase(folderPath)) {
      throw new Error(`Access denied to path: ${folderPath}`);
    }
    await electron.shell.openPath(folderPath);
  });

  electron.ipcMain.handle('project:open-webapp', async (_, projectPath: string) => {
    const indexPath = path.join(projectPath, 'index.html');
    if (isPathInAllowedBase(projectPath) && fs.existsSync(indexPath)) {
      await openPathInBrowser(indexPath);
    } else {
      throw new Error(`index.html not found in project or path is not allowed: ${projectPath}`);
    }
  });

  electron.ipcMain.handle('project:install-deps', async (_, project: CodeProject) => {
    if (!isPathInAllowedBase(project.path)) {
      throw new Error('Access denied: project path is outside allowed directories.');
    }
    const settings: any = readSettings();
    if (project.type === 'python') {
      const reqFile = path.join(project.path, 'requirements.txt');
      if (!fs.existsSync(reqFile)) {
        fs.writeFileSync(reqFile, '# Add your python dependencies here');
        return { stdout: 'Created empty requirements.txt.', stderr: '' };
      }
      const venvPath = path.join(project.path, 'venv');
      const pythonExec = getPythonExecutable(venvPath);
      return await runCommand(pythonExec, ['-m', 'pip', 'install', '-r', 'requirements.txt'], project.path);
    } else if (project.type === 'nodejs') {
      const npmCommand = settings?.selectedNodePath ? path.join(path.dirname(settings.selectedNodePath), 'npm') : 'npm';
      return await runCommand(npmCommand, ['install'], project.path);
    } else if (project.type === 'java') {
      return await runCommand('mvn', ['install'], project.path);
    }
    return { stdout: '', stderr: `Dependency installation is not applicable for project type: ${project.type}` };
  });

  electron.ipcMain.handle('project:run', async (_, project: CodeProject): Promise<{ stdout: string; stderr: string }> => {
    const settings: any = readSettings();
    if (!isPathInAllowedBase(project.path)) {
      return { stdout: '', stderr: 'Execution denied: project path is not in an allowed base directory.' };
    }

    if (project.type === 'webapp') {
      const indexPath = path.join(project.path, 'index.html');
      if (fs.existsSync(indexPath)) {
        await openPathInBrowser(indexPath);
        return { stdout: `Successfully opened ${indexPath} in the default browser.`, stderr: '' };
      }
      return { stdout: '', stderr: `Could not find index.html in ${project.path}` };
    }

    if (project.type === 'python') {
      const entryPoints = ['main.py', 'app.py'];
      const entryFile = entryPoints.find(f => fs.existsSync(path.join(project.path, f)));
      if (!entryFile) {
        return { stdout: '', stderr: `Could not find an entry point (e.g., ${entryPoints.join(', ')}) in project.` };
      }
      if (os.platform() === 'win32') {
        const activateScript = path.join('venv', 'Scripts', 'activate.bat');
        const commandToRun = `"${activateScript}" && python ${entryFile}`;
        return runInExternalConsole(commandToRun, project.path);
      }
      const pythonExec = getPythonExecutable(path.join(project.path, 'venv'));
      return runCommand(pythonExec, [entryFile], project.path);
    }

    if (project.type === 'nodejs') {
      const packageJsonPath = path.join(project.path, 'package.json');
      const nodeCommand = settings?.selectedNodePath || 'node';
      const npmCommand = settings?.selectedNodePath ? path.join(path.dirname(settings.selectedNodePath), 'npm') : 'npm';

      if (fs.existsSync(packageJsonPath)) {
        try {
          const pkg = JSON.parse(fs.readFileSync(packageJsonPath, 'utf-8'));
          if (pkg.scripts && pkg.scripts.start) {
            return runCommand(npmCommand, ['start'], project.path);
          }
        } catch (e) {
          return { stdout: '', stderr: `Error reading package.json: ${e instanceof Error ? e.message : String(e)}` };
        }
      }

      let entryFile: string | undefined;
      if (fs.existsSync(packageJsonPath)) {
        try {
          const pkg = JSON.parse(fs.readFileSync(packageJsonPath, 'utf-8'));
          if (pkg.main) entryFile = pkg.main;
        } catch { /* fallback to file search */ }
      }

      if (!entryFile) {
        const scriptEntryPoints = ['index.ts', 'main.ts', 'app.ts', 'server.ts', 'index.js', 'main.js', 'app.js', 'server.js'];
        entryFile = scriptEntryPoints.find(f => fs.existsSync(path.join(project.path, f)));
      }

      if (entryFile) {
        if (entryFile.endsWith('.ts')) {
          const npxCommand = settings?.selectedNodePath ? path.join(path.dirname(settings.selectedNodePath), 'npx') : 'npx';
          return runCommand(npxCommand, ['ts-node', entryFile], project.path);
        }
        return runCommand(nodeCommand, [entryFile], project.path);
      }

      const indexPath = path.join(project.path, 'index.html');
      if (fs.existsSync(indexPath)) {
        await openPathInBrowser(indexPath);
        return { stdout: `No script found. Opened ${indexPath} in the default browser.`, stderr: '' };
      }

      return { stdout: '', stderr: `Could not find an entry point. Looked for: 'npm start' script, common script files (e.g., index.js, index.ts), or an index.html file.` };
    }

    if (project.type === 'java') {
      return runCommand('mvn', ['compile', 'exec:java'], project.path);
    }

    if (project.type === 'delphi') {
      if (!settings?.selectedDelphiPath) {
        return { stdout: '', stderr: 'Delphi compiler path not set. Please configure it in Settings > Advanced > Toolchains.' };
      }
      const compilerPath = path.join(settings.selectedDelphiPath, 'bin', 'dcc32.exe');
      if (!fs.existsSync(compilerPath)) {
        return { stdout: '', stderr: `Delphi compiler not found at expected path: ${compilerPath}` };
      }
      const dprFile = `${project.name}.dpr`;
      const dprPath = path.join(project.path, dprFile);
      if (!fs.existsSync(dprPath)) {
        return { stdout: '', stderr: `Project file not found: ${dprPath}` };
      }
      const command = os.platform() === 'win32' ? `"${compilerPath}"` : compilerPath;
      return runCommand(command, ['-B', '-Q', dprFile], project.path);
    }

    return { stdout: '', stderr: `Project type "${project.type}" cannot be run.` };
  });

  electron.ipcMain.handle('project:run-script', async (_, { project, code }: { project: CodeProject; code: string }) => {
    if (!isPathInAllowedBase(project.path)) {
      throw new Error('Access denied: project path is outside allowed directories.');
    }
    const settings: any = readSettings();
    const extension = project.type === 'python' ? 'py' : project.type === 'java' ? 'java' : 'js';
    const tempFileName = `script_${crypto.randomBytes(6).toString('hex')}.${extension}`;
    const tempFilePath = path.join(project.path, tempFileName);

    fs.writeFileSync(tempFilePath, code, 'utf-8');

    try {
      if (project.type === 'python') {
        const pythonExec = getPythonExecutable(path.join(project.path, 'venv'));
        return await runCommand(pythonExec, [tempFilePath], project.path);
      } else if (project.type === 'nodejs') {
        const nodeCommand = settings?.selectedNodePath || 'node';
        return await runCommand(nodeCommand, [tempFilePath], project.path);
      }
      return { stdout: '', stderr: `Running standalone scripts is not supported for project type: ${project.type}` };
    } finally {
      if (fs.existsSync(tempFilePath)) {
        fs.unlinkSync(tempFilePath);
      }
    }
  });

  electron.ipcMain.handle('project:read-dir', async (_, dirPath: string) => {
    if (!isPathInAllowedBase(dirPath)) throw new Error('Access denied to path.');

    const dirents = await readdir(dirPath, { withFileTypes: true });
    const files = await Promise.all(dirents.map(async (dirent) => {
      if (ignoredDirsAndFiles.has(dirent.name)) return null;
      return {
        name: dirent.name,
        path: path.join(dirPath, dirent.name),
        isDirectory: dirent.isDirectory(),
      };
    }));

    return files.filter((f): f is NonNullable<typeof f> => f !== null).sort((a, b) => {
      if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  });

  electron.ipcMain.handle('project:read-file', async (_, filePath: string) => {
    if (!isPathInAllowedBase(filePath)) throw new Error('Access denied to path.');
    return await readFile(filePath, 'utf-8');
  });

  electron.ipcMain.handle('project:write-file', async (_, filePath: string, content: string) => {
    const dirPath = path.dirname(filePath);
    if (!isPathInAllowedBase(dirPath)) throw new Error('Access denied to path.');

    await mkdir(dirPath, { recursive: true });
    await writeFile(filePath, content, 'utf-8');
  });

  electron.ipcMain.handle('project:add-file-from-path', async (_, { sourcePath, targetDir }: { sourcePath: string; targetDir: string }) => {
    if (!isPathInAllowedBase(targetDir)) throw new Error('Access denied to path.');
    const targetPath = path.join(targetDir, path.basename(sourcePath));
    await copyFile(sourcePath, targetPath);
  });

  electron.ipcMain.handle('project:get-all-files', async (_, projectPath: string) => {
    if (!isPathInAllowedBase(projectPath)) throw new Error('Access denied to path.');
    return await getAllFilesRecursive(projectPath);
  });

  electron.ipcMain.handle('project:list-files-recursive', async (_, projectPath: string): Promise<string[]> => {
    if (!isPathInAllowedBase(projectPath)) throw new Error('Access denied to path.');
    const allFiles = await getAllFilesRecursive(projectPath);
    return allFiles.map(f => path.relative(projectPath, f.path));
  });

  electron.ipcMain.handle('project:run-command', async (_, { projectPath, command }: { projectPath: string; command: string }) => {
    if (!isPathInAllowedBase(projectPath)) throw new Error('Access denied to path.');
    const trimmedCommand = command.trim();
    if (!trimmedCommand) {
      return { stdout: '', stderr: 'No command provided.' };
    }
    console.log(`Running shell command in project: ${trimmedCommand} in ${projectPath}`);
    return await runShellCommand(trimmedCommand, projectPath);
  });

  electron.ipcMain.handle('project:find-file', async (_, { projectPath, fileName }: { projectPath: string; fileName: string }) => {
    if (!isPathInAllowedBase(projectPath)) throw new Error('Access denied to path.');
    const allFiles = await getAllFilesRecursive(projectPath);
    const foundFile = allFiles.find(f => f.path.endsWith(path.normalize(fileName)));
    return foundFile ? foundFile.path : null;
  });

  electron.ipcMain.handle('project:get-file-tree', async (_, projectPath: string) => {
    if (!isPathInAllowedBase(projectPath)) throw new Error('Access denied to path.');
    const projectName = path.basename(projectPath);
    const tree = await generateFileTree(projectPath);
    return `${projectName}/\n${tree}`;
  });
};
