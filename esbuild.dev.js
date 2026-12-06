/**
 * Development watch script for Local LLM Interface.
 *
 * Usage:  npm run dev
 *
 * Runs esbuild in watch mode (main, preload, renderer, lazy icon sets) plus
 * Tailwind CSS in watch mode, then launches Electron.
 */
const esbuild = require('esbuild');
const { spawn, execFile } = require('child_process');
const { promisify } = require('util');
const path = require('path');
const fs = require('fs-extra');

const execFileAsync = promisify(execFile);

const appDir = __dirname;
const outDir = path.join(__dirname, 'dist');
const includePyodide = process.argv.includes('--with-pyodide');
const LAZY_ICON_SETS = ['lucide', 'heroicons', 'feather', 'fontawesome', 'material'];

function createSharedReactShimPlugin() {
    return {
        name: 'shared-react-shim',
        setup(build) {
            build.onResolve({ filter: /^react$/ }, () => ({
                path: 'react',
                namespace: 'shared-react-shim',
            }));
            build.onResolve({ filter: /^react\/jsx-runtime$/ }, () => ({
                path: 'react/jsx-runtime',
                namespace: 'shared-react-shim',
            }));
            build.onLoad({ filter: /^react$/, namespace: 'shared-react-shim' }, () => ({
                contents: 'module.exports = window.__LOCAL_LLM_REACT__;',
                loader: 'js',
            }));
            build.onLoad({ filter: /^react\/jsx-runtime$/, namespace: 'shared-react-shim' }, () => ({
                contents: 'module.exports = window.__LOCAL_LLM_JSX_RUNTIME__;',
                loader: 'js',
            }));
        },
    };
}

// Ensure dist exists and copy static assets once at startup
async function prepareDistDir() {
    await fs.ensureDir(outDir);
    await fs.ensureDir(path.join(outDir, 'icons'));

    // Copy index.html
    await fs.copy(path.join(appDir, 'index.html'), path.join(outDir, 'index.html'));

    // Copy docs
    const docFiles = ['README.md', 'FUNCTIONAL_MANUAL.md', 'TECHNICAL_MANUAL.md', 'CHANGELOG.md'];
    for (const file of docFiles) {
        const src = path.join(appDir, file);
        if (await fs.pathExists(src)) {
            await fs.copy(src, path.join(outDir, file));
        }
    }

    // Copy offline KaTeX CSS/fonts and lazy-loaded Mermaid bundle
    const katexDistDir = path.join(path.dirname(require.resolve('katex/package.json')), 'dist');
    const katexOutDir = path.join(outDir, 'katex');
    await fs.ensureDir(katexOutDir);
    await Promise.all([
        fs.copy(path.join(katexDistDir, 'katex.min.css'), path.join(katexOutDir, 'katex.min.css')),
        fs.copy(path.join(katexDistDir, 'fonts'), path.join(katexOutDir, 'fonts')),
        fs.copy(
            path.join(path.dirname(require.resolve('mermaid/package.json')), 'dist', 'mermaid.min.js'),
            path.join(outDir, 'vendor', 'mermaid.min.js')
        ),
    ]);

    // Copy Pyodide assets only when explicitly requested
    if (includePyodide) {
        const pyodideDest = path.join(outDir, 'pyodide');
        if (!(await fs.pathExists(pyodideDest))) {
            const pyodidePackagePath = path.dirname(require.resolve('pyodide/package.json'));
            await fs.copy(pyodidePackagePath, pyodideDest);
        }
    }
}

function makeWatchPlugin(label) {
    return {
        name: `watch-${label}`,
        setup(build) {
            build.onEnd(result => {
                const timestamp = new Date().toLocaleTimeString();
                if (result.errors.length > 0) {
                    console.error(`[${timestamp}] ❌ ${label} build failed (${result.errors.length} error(s))`);
                } else {
                    console.log(`[${timestamp}] ✅ ${label} rebuilt`);
                }
            });
        },
    };
}

async function dev() {
    console.log('[dev] Preparing dist directory...');
    await prepareDistDir();

    const tailwindCli = require.resolve('tailwindcss/lib/cli.js');
    const tailwindArgs = [
        tailwindCli,
        '-c', path.join(appDir, 'tailwind.config.js'),
        '-i', path.join(appDir, 'input.css'),
        '-o', path.join(outDir, 'styles.css'),
    ];

    console.log('[dev] Compiling initial Tailwind CSS...');
    await execFileAsync(process.execPath, tailwindArgs, { cwd: appDir });

    const tailwindWatcher = spawn(process.execPath, [...tailwindArgs, '--watch'], {
        cwd: appDir,
        stdio: 'inherit',
    });

    console.log('[dev] Building lazy icon sets...');
    const sharedReactPlugin = createSharedReactShimPlugin();
    await Promise.all(
        LAZY_ICON_SETS.map((setName) =>
            esbuild.build({
                entryPoints: [path.join(appDir, 'components', 'iconSets', `${setName}.tsx`)],
                bundle: true,
                format: 'iife',
                platform: 'browser',
                target: 'chrome120',
                outfile: path.join(outDir, 'icons', `${setName}.js`),
                jsx: 'automatic',
                loader: { '.tsx': 'tsx', '.ts': 'ts' },
                sourcemap: true,
                treeShaking: true,
                define: {
                    'process.env.NODE_ENV': '"development"',
                },
                plugins: [sharedReactPlugin],
            })
        )
    );

    console.log('[dev] Starting esbuild watchers...\n');

    // Main process watcher
    const mainCtx = await esbuild.context({
        entryPoints: [path.join(appDir, 'electron/main.ts')],
        bundle: true,
        platform: 'node',
        target: 'node18',
        outfile: path.join(outDir, 'main.js'),
        external: ['electron'],
        sourcemap: true,
        plugins: [makeWatchPlugin('main')],
    });

    // Preload script watcher
    const preloadCtx = await esbuild.context({
        entryPoints: [path.join(appDir, 'electron/preload.ts')],
        bundle: true,
        platform: 'node',
        target: 'node18',
        outfile: path.join(outDir, 'preload.js'),
        external: ['electron'],
        sourcemap: true,
        plugins: [makeWatchPlugin('preload')],
    });

    // Renderer process watcher
    const rendererCtx = await esbuild.context({
        entryPoints: [path.join(appDir, 'index.tsx')],
        bundle: true,
        platform: 'browser',
        target: 'chrome120',
        outfile: path.join(outDir, 'renderer.js'),
        jsx: 'automatic',
        loader: { '.tsx': 'tsx', '.ts': 'ts' },
        sourcemap: true,
        define: {
            'process.env.NODE_ENV': '"development"',
        },
        external: [],
        plugins: [makeWatchPlugin('renderer')],
    });

    // Start watching all three
    await Promise.all([
        mainCtx.watch(),
        preloadCtx.watch(),
        rendererCtx.watch(),
    ]);

    console.log('[dev] Watchers active. Launching Electron...\n');

    // Launch Electron (strip ELECTRON_RUN_AS_NODE so launching from Electron-based IDEs works)
    const electronBin = require('electron');
    const electronEnv = { ...process.env, NODE_ENV: 'development' };
    delete electronEnv.ELECTRON_RUN_AS_NODE;
    const child = spawn(electronBin, ['.'], {
        stdio: 'inherit',
        env: electronEnv,
    });

    const cleanup = async () => {
        try { tailwindWatcher.kill(); } catch { /* ignore */ }
        await mainCtx.dispose();
        await preloadCtx.dispose();
        await rendererCtx.dispose();
    };

    child.on('close', async (code) => {
        console.log(`\n[dev] Electron exited with code ${code}. Stopping watchers...`);
        await cleanup();
        process.exit(code ?? 0);
    });

    // Forward termination signals
    for (const signal of ['SIGINT', 'SIGTERM']) {
        process.on(signal, () => {
            try { tailwindWatcher.kill(signal); } catch { /* ignore */ }
            child.kill(signal);
        });
    }
}

dev().catch((err) => {
    console.error('[dev] Failed to start:', err);
    process.exit(1);
});
