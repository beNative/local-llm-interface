# Technical Manual

This document describes the technical architecture of the Local LLM Interface application.

## 1. High-Level Architecture

The application is an [Electron](https://www.electronjs.org/) application that wraps a [React](https://reactjs.org/) single-page application (SPA). This allows for a rich, modern user interface built with web technologies, while also granting the low-level system access of a desktop application (e.g., for file I/O and running native processes).

- **Main Process**: The Electron main process (`electron/main.ts`) is the backend of the application. It manages the application lifecycle, creates the browser window, and handles all interactions with the operating system.
- **Renderer Process**: The React application (`index.tsx` and all component files) runs in the Electron browser window. It is responsible for the entire user interface and user experience. It cannot directly access Node.js or OS-level APIs.
- **Preload Script**: The preload script (`electron/preload.ts`) is a bridge between the renderer and main processes. It uses Electron's `contextBridge` to securely expose specific Node.js/Electron functionalities from the main process to the renderer process.

## 2. Technology Stack

- **Electron**: Core framework for building the cross-platform desktop app.
  - **`electron-updater`**: Handles automatic application updates.
- **React**: Library for building the user interface.
- **TypeScript**: For static typing and improved code quality.
- **esbuild**: A very fast JavaScript/TypeScript bundler used for building the main, renderer, preload, and lazy icon-set bundles.
- **TailwindCSS**: A utility-first CSS framework compiled at build time (`tailwind.config.js` + `input.css` -> `dist/styles.css`) with `@tailwindcss/typography` for 100% offline-ready styling.
- **diff-match-patch**: Library used to compute and render the diff view for AI-assisted file modifications.
- **@xenova/transformers**: A WASM-based tokenizer service used to provide accurate, local token counts without model interaction.

## 3. Project Structure

- `dist/`: The output directory for all bundled and copied files, which Electron runs.
- `electron/`: Contains code for the Electron-specific parts.
  - `main.ts`: Window lifecycle, settings/session/shortcut/logging/updater IPC orchestration.
  - `preload.ts`: The context bridge script.
  - `storage.ts`: Atomic writes, settings cache, per-session disk storage, and legacy migration.
  - `processRunner.ts`: Subprocess/shell runners with timeout and output truncation.
  - `pathSecurity.ts`: Canonical `realpathSync`-based project path containment checks.
  - `toolchains.ts`: Cross-platform Python, Java, Node.js, and Delphi detection.
  - `telemetry.ts`: Lifecycle-aware CPU, RAM, and GPU/VRAM monitoring.
  - `ipc/api.ts` & `ipc/projects.ts`: Modular API-client and project-management IPC handlers.
- `src/` (aliased in `esbuild.config.js` to root): Contains all the React application source code.
  - `components/`: Reusable React components (including `components/chat/`, `components/settings/`, and `components/iconSets/`).
  - `services/`: Modules for handling business logic (API calls, logging, tokenization, etc.).
  - `hooks/`: Reusable React hooks (including `useStreamingDrafts`, `useSidebarResize`, `useSystemStats`, `useAppUpdater`).
  - `utils/`: Shared pure utilities (`thoughtParser.ts`, `providerEngine.ts`, `messageId.ts`).
  - `tests/`: Vitest unit test suites (`vitest.config.ts`).
  - `types.ts`: TypeScript type definitions.
  - `constants.ts`: Application-wide constants.
  - `App.tsx`: The root React component, which manages global state.
  - `index.tsx`: The entry point for the React application.
- `input.css` & `tailwind.config.js`: Local Tailwind CSS entry stylesheet and configuration.
- `esbuild.config.js` & `esbuild.dev.js`: Production/development build and watch scripts.
- `package.json`: Project metadata and dependencies.

## 4. State Management & Session Storage

The application separates lightweight global settings (`config` in `settings.json`) from chat conversation transcripts:
- **Per-Session Disk Storage**: Each chat session is stored asynchronously as a compact JSON file under `<userData>/sessions/<sessionId>.json`, indexed by a lightweight `<userData>/sessions/index.json` summary list (`ChatSessionSummary[]`). Legacy sessions embedded in `settings.json` are migrated automatically on startup with a `.pre-migration.bak` backup.
- **Lazy Loading & LRU Cache**: `App.tsx` keeps only session metadata in `sessionSummaries` for the sidebar and command palette, loading the active session's messages on demand via `services/sessionStorageService.ts` and caching recently opened sessions in an in-memory LRU cache.
- **Windowed Rendering & Viewport-Lazy Highlighting**: `ChatTranscript` renders a tail-first window of the latest 24 messages with automatic scroll-up pagination and exact scroll-position preservation, while `CodeBlock` defers Prism syntax highlighting via `IntersectionObserver` until code blocks approach the viewport. Completed historical `ToolCallDisplay` entries default to collapsed, and `useSystemStats` is isolated inside a memoized `StatusBar` to prevent periodic whole-app re-renders.
- For global cross-cutting concerns like notifications and tooltips, React Context is used (`ToastProvider`, `TooltipProvider`).

## 5. Electron IPC & Security Model

The renderer process runs with `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, and a strict Content Security Policy (CSP) defined in `index.html`. Communication with the main process is handled exclusively via IPC:

- `electron/preload.ts` exposes a `window.electronAPI` object to the renderer.
- This API includes functions like `getSettings`, `saveSettings`, `listSessions`, `getSession`, `saveSession`, `deleteSessions`, `importLegacySessions`, `runPython`, `projectGetFileTree`, `api:make-request`, `detect:toolchains`, `projectRunCommand`, `project:find-file`, `settings:export`, `settings:import`, `updates:check`, and `updates:install`.
- **Canonical Path Containment**: All project filesystem and deletion handlers (`project:delete`, `project:open-folder`, `project:install-deps`, `project:run`, `project:run-script`, `project:read-*`, `project:write-*`, `project:run-command`) validate paths through `isPathInAllowedBase`, which resolves canonical paths via `fs.realpathSync` (falling back to the deepest existing ancestor for new files) and applies case-insensitive comparison on Windows.
- **Execution & Network Safeguards**:
  - `project:run-command`, `python:run`, and `nodejs:run` enforce a 60-second process timeout (`SIGTERM`/`SIGKILL`) and a 100 KB stdout/stderr cap; `project:run-command` uses shell-aware `runShellCommand()` to preserve quoted arguments.
  - `api:make-request` restricts requests to `http:`/`https:`, enforces a 30-second timeout, follows up to 5 HTTP redirects, and caps response bodies at 5 MB.
  - `setWindowOpenHandler` validates external links to allow only `http:` and `https:` protocols before calling `shell.openExternal`.
- For asynchronous events like system stats or application updates, the main process sends messages to the renderer using `mainWindow.webContents.send()`. The preload script exposes listener functions (e.g., `onUpdateAvailable`, `onUpdateDownloadProgress`, `onUpdateDownloaded`) with corresponding `remove...Listener` helpers to prevent memory leaks.

## 6. Key Feature Implementation

### LM Studio Navigation Layout & Aesthetics
1. **Glassmorphic Navigation Bar**: Implemented in `MainSidebar.tsx` using `bg-[--bg-sidebar]/95 backdrop-blur-xl`.
2. **Left-Edge Accent Indicator**: Active view item renders an absolute positioned glow pill (`w-1 h-6 bg-[--accent-chat] rounded-r-full`) to match LM Studio visual cues.
3. **Logo Emblem & Uncluttered Layout**: Replaced empty header container with a geometric node logo emblem, and removed the legacy bottom `"AI"` text block for a clean, professional sidebar.

### Multi-Conversation Selection & Batch Deletion
1. **Multi-Select State**: `SessionSidebar.tsx` maintains `isSelectMode` (boolean) and `selectedIds` (`Set<string>`).
2. **Batch IPC & Storage Updates**: Clicking "Delete Selected" invokes `onDeleteMultipleSessions` passed from `App.tsx`. The handler `handleDeleteMultipleSessions` filters `config.sessions` by the set of deleted IDs and automatically shifts `activeSessionId` to the next available session if the currently active session was deleted.

### Provider & Prompt Duplication / Editing
1. **Provider Duplication & Backend Engine Resolution**: Connection settings in `SettingsPanel.tsx` renders a copy button next to every provider. Clicking duplicate triggers `handleDuplicateProvider`, opening `ProviderEditorModal` with pre-filled title `${name} (Copy)`, unique ID `custom_${Date.now()}`, and preserved `engine` flavor (`ollama`, `lmstudio`, `openai`, `google-gemini`, or `custom`). `utils/providerEngine.ts` (`resolveProviderEngine`) ensures cloned and custom Ollama/LM Studio profiles keep full engine-specific metadata (`/api/show`, `/api/v0/models`), `num_ctx`/`num_predict` options, and provider icons.
2. **Prompt Management**: Predefined Prompts and System Prompts (Personas) support inline editing (`settings` icon) and duplication (`copy` icon). Both trigger `PromptEditorModal` and update state via `handleUpdatePrompt` or `handleUpdateSystemPrompt`.

### Collapsible Reasoning Accordion & Thinking Control
1. **Multi-Format Thought Parser (`parseThoughtAndContent`)**: `ChatView.tsx` evaluates assistant messages via regex scanning for closing tags (`</think>`, `</thought>`, `</reasoning>`), opening tags, or implicit streaming headers (`Here's a thinking process:`). It separates thought strings from final response text without breaking markdown formatting.
2. **Accordion Rendering (`ThinkingBlock`)**: Renders reasoning output inside a collapsible accordion element. Features real-time pulsing animations during active generation (`isThinkingActive = true`) and clean custom scrolling.
3. **Thinking Mode Controls (`GenerationConfig`)**: Supports `enableThinking?: boolean` and `thinkingBudget?: number`. `llmService.ts` translates these into provider payload options (`thinking: false`, `reasoning_effort: "none"`, `thinking_budget`) and injects system directives (`[SYSTEM DIRECTIVE: Answer directly and concisely...]`) when thinking is disabled.
4. **Quick Prompt Toolbar Toggle**: Renders a dedicated Think ON/OFF button below the prompt textarea in `ChatView.tsx` that directly updates `session.generationConfig.enableThinking`.

### Custom Title Bar
The application utilizes Electron's frameless window feature to achieve a modern, integrated UI, similar to applications like VS Code.
1.  **Frameless Window**: In `electron/main.ts`, the `BrowserWindow` is created with the `frame: false` option. This removes the default OS-provided window frame (title bar, minimize/maximize/close buttons).
2.  **Custom React Component**: A dedicated React component, `TitleBar.tsx`, is rendered at the top of the `App` component. This component is responsible for drawing the entire custom title bar UI.
3.  **Draggable Region**: The main container of the `TitleBar` component has the CSS property `-webkit-app-region: drag;` applied. This tells Electron that this area should act as a draggable handle for the window.
4.  **Non-Draggable Elements**: All interactive elements within the title bar (navigation buttons, search box, window controls) have `-webkit-app-region: no-drag;` applied so that they remain clickable and don't trigger a window drag.
5.  **IPC for Window Controls**: The custom minimize, maximize, and close buttons in the `TitleBar` component are simple HTML buttons. Their `onClick` handlers call functions exposed on the `window.electronAPI` object (e.g., `minimizeWindow()`). These functions, defined in `electron/preload.ts`, send IPC messages (`window:minimize`, `window:maximize`, `window:close`) to the main process.
6.  **Main Process Handlers**: In `electron/main.ts`, `ipcMain.handle` listeners for these channels call the corresponding `BrowserWindow` methods (`mainWindow.minimize()`, etc.) to control the actual native window.
7.  **State Sync**: To correctly display the maximize/restore icon, the main process listens for the `maximize` and `unmaximize` events on the `BrowserWindow` instance. When these events fire, it sends a `window-state-changed` IPC message to the renderer, which updates its state and re-renders the correct icon.

### Application Updates
The update system uses the `electron-updater` library and a system of IPC events to provide a seamless user experience.
1.  **Main Process Logic (`electron/main.ts`)**:
    - On startup, `autoUpdater.checkForUpdates()` is called.
    - Event listeners are attached to `autoUpdater` for `update-available`, `update-downloaded`, `update-not-available`, and `error`. A special `update-downloading` event is synthesized on the first `download-progress` chunk for more granular feedback.
    - When these events fire, the main process sends an IPC message (e.g., `mainWindow.webContents.send('update-available', info)`) to the renderer process.
2.  **IPC Handlers**:
    - `updates:check`: An `ipcMain.handle` that allows the renderer to manually trigger `autoUpdater.checkForUpdates()`.
    - `updates:install`: An `ipcMain.handle` that calls `autoUpdater.quitAndInstall()` to restart the app and apply the update.
3.  **Renderer Logic (`App.tsx`)**:
    - The root `App` component uses a `useEffect` hook to register listeners for all the update-related IPC channels exposed by the preload script (e.g., `window.electronAPI.onUpdateAvailable`).
    - When an event is received, it uses the global `ToastProvider` to display a notification to the user (e.g., "New version found, downloading...").
    - The "Restart & Install" button in the `update-downloaded` toast is wired to call `window.electronAPI.quitAndInstallUpdate()`.

### Guaranteed JSON Mode
This feature improves the reliability of the API Client by instructing the model to return a structured JSON response.
- **Implementation**: The logic resides in `services/llmService.ts` within the `textCompletionOpenAI` and `textCompletionGemini` functions.
- **Mechanism**: When the `jsonMode` flag is `true` in the `generationConfig`:
  - For OpenAI-compatible endpoints (Ollama, LMStudio), the request payload includes `response_format: { type: 'json_object' }`.
  - For Google Gemini, the request configuration includes `responseMimeType: 'application/json'`.
- **UI**: The "Guaranteed JSON Mode" toggle in `components/ApiView.tsx` controls this flag.

### Tool Use / Function Calling
This transforms the chat into an agent. The entire workflow is orchestrated by the `processConversationTurn` and `handleToolApproval` functions in `App.tsx`.
1.  **Tool Definition**: A list of available `Tool` objects is defined in `App.tsx`. A global `executePython` tool is always available in the desktop app. Project-specific tools (`listFiles`, `readFile`, `writeFile`, `runTerminalCommand`) are added to the list only when a project is active and the "Project Agent" is enabled. These definitions are passed to the LLM service.
2.  **API Call**: `services/llmService.ts`'s `streamChatCompletion` function includes the `tools` array in the request to the LLM.
3.  **Response Parsing**: The service streams the response, watching for `tool_calls` chunks. It carefully assembles streamed JSON fragments into complete `ToolCall` objects.
4.  **Approval Flow**: Back in `App.tsx`, if the response contains tool calls, they are stored in the `pendingToolCalls` state, which triggers the `ToolCallApprovalModal`. The modal distinguishes between safe (read-only) and dangerous (write/execute) tools, requiring explicit user consent for the latter.
5.  **Tool Execution**: In `handleToolApproval`, the approved tool calls are executed. The `executeToolCall` function acts as a router, mapping the tool name to the corresponding `electronAPI` function (e.g., `listFiles` -> `window.electronAPI.projectListFilesRecursive`). These functions are implemented in `electron/main.ts` and perform the actual system operations.
6.  **Sending Results**: The output from each tool is formatted into a `ToolResponseMessage`.
7.  **Final Response**: The original conversation history, plus the assistant's `tool_calls` message, and the new `ToolResponseMessage` messages are sent back to the LLM in a new call to `processConversationTurn`. The model uses the tool results to formulate its final, synthesized answer to the user.

### AI-Assisted File Modification
This workflow is an integrated part of the **Tool Use / Function Calling** system.
1.  **User Request**: The user asks the AI to modify a file (e.g., "refactor `utils.py` to be more efficient").
2.  **Tool Selection**: The AI determines that the `writeFile` tool is the most appropriate action. It may first use the `readFile` tool to get the current content.
3.  **Content Generation**: The AI generates the new, modified content for the file.
4.  **Tool Call**: The AI issues a `writeFile` tool call with the file path and the new content as arguments.
5.  **Approval & Diffing**: The tool call is intercepted by the application's security approval flow. Because `writeFile` is a "dangerous" operation, the user is presented with a modal. For this specific tool, the application automatically fetches the original content of the file and presents a color-coded, line-by-line diff view directly within the tool call panel in the chat, showing exactly what will change.
6.  **Action Handling**: The user can approve or deny the action. If approved, the main process executes the `writeFile` IPC call, overwriting the file on disk. The result is then sent back to the model, which confirms the action to the user.

### Chat Performance Optimization
The chat view faced a performance degradation issue in long conversations, where input latency increased significantly. This was caused by the re-rendering of the entire message list on every keystroke in the input box. The issue was resolved by memoizing the individual chat message component (`MemoizedChatMessage` using `React.memo`). This ensures that only the message components whose props have changed (e.g., the last message being streamed) are re-rendered, while the rest of the conversation history is not, leading to a consistently smooth user experience regardless of conversation length.

### Application Scale
The application supports a custom zoom factor (from 50% to 200%) to improve accessibility.
- **Implementation**: The application uses Electron's native `webFrame.setZoomFactor` API.
- **Consistency**: Unlike CSS `zoom`, native scaling ensures that the entire rendering context (including mouse coordinates, `getBoundingClientRect()` values, and viewport units like `vh/vw`) remains perfectly synchronized in a single "logical" coordinate space. This eliminates misalignment in absolute-positioned elements like tooltips and splitters.
- **Fallback**: In the browser version, the app gracefully falls back to standard CSS transforms where `setZoomFactor` is unavailable.

### Native Tokenization (Local Verification)
To ensure precise context management, the app performs local tokenization for major model families.
- **TokenizerService**: A dedicated service (`services/tokenizerService.ts`) wraps `@xenova/transformers`. It maps Qwen, DeepSeek, Gemma, Phi, Llama 2/3, Mistral/Mixtral, Claude, and GPT/Gemini models to WASM tokenizers, deduplicates concurrent `from_pretrained` downloads, and applies a 5-minute cooldown after offline/failed loads before falling back to heuristic estimation.
- **Verified Status**: When a compatible model is detected, the UI displays a "Verified" checkmark in the context ring, indicating that the token count is 100% accurate and calculated locally rather than estimated via heuristics.

### Lazy-Loaded Icon Sets & Command Palette Caching
- **Icon Packs (`components/IconProvider.tsx`, `components/iconSets/`)**: Only the lightweight built-in `default` SVG icons are bundled directly into `renderer.js`. Optional packs (`lucide`, `heroicons`, `feather`, `fontawesome`, `material`) are compiled into standalone chunks under `dist/icons/*.js` that share the app's React runtime and load on demand when selected, falling back seamlessly to `default` while loading.
- **Command Palette Cache (`components/CommandPalette.tsx`)**: Indexed project files are cached in memory for 60 seconds (keyed by project signature) with an explicit refresh button in the search bar to avoid recursive disk scans on every `Cmd/Ctrl+K`.

### Hardware Monitoring & Async Logging
The main process (`electron/main.ts`) monitors system diagnostics with minimal overhead and pushes updates to the renderer via `system-stats-update`:
- **Lifecycle-Aware Polling**: Telemetry polling and background monitors pause automatically when the window is minimized or hidden and resume immediately on restore/show.
- **GPU Dispatcher**:
    - **NVIDIA**: Runs a single persistent `nvidia-smi -l 2` stream process (with fallback for older drivers lacking `c2c.mode`), avoiding 2-second process spawning overhead.
    - **Apple Silicon**: Queries `system_profiler` once and caches the static unified memory and GPU metadata.
    - **Windows Generic Fallback**: Queries `Get-CimInstance Win32_VideoController` (falling back to `wmic`) once and caches the static adapter memory.
    - **DGX Spark / Blackwell**: Detects unified memory architectures (NVLink-C2C).
- **Non-Blocking File Logging**: The `log:write` IPC handler uses a serialized asynchronous `fs/promises.appendFile` queue, and 7-day log retention cleanup runs asynchronously at startup.

### Services Deep Dive

- **`llmService.ts`**: Handles all communication with the LLM server.
  - `fetchModels`: Sends a GET request to `/models` (or LM Studio's `/api/v0/models`, Ollama's `/api/show`, or Google Gemini's `ai.models.list()` with curated fallback) dispatched via `resolveProviderEngine(provider)`.
  - `streamChatCompletion`: Streams responses via SSE with `stream_options: { include_usage: true }` for OpenAI-compatible servers, or iterates `ai.models.generateContentStream()` directly for Google Gemini (mapping `thinkingConfig`, `abortSignal`, streaming `thought` parts, and `usageMetadata`).
  - `generateTextCompletion`: A non-streaming version used for internal tasks like session title and API client generation.
- **`logger.ts`**: Implemented as a singleton class. It maintains an in-memory array of log entries and uses a subscriber pattern to notify components (like the `LoggingPanel`) of new logs.

## 7. Build Process

The `esbuild.config.js` script handles the entire build process:
1.  Cleans the `dist/` directory.
2.  Generates platform icons (`.ico`, `.icns`, `.png`) from `assets/icon.svg` when changed, caching them via `build/icons/.icon-hash` so incremental builds skip redundant icon rendering.
3.  Copies static assets (`index.html` and documentation) to `dist/`. Pyodide assets are omitted from desktop builds by default and included only when `--with-pyodide` (or `npm run build:web`) is specified.
4.  Runs in parallel: Tailwind CSS compilation (`input.css` -> `dist/styles.css`), main/preload/renderer bundling, and lazy icon-set chunk generation (`dist/icons/*.js`).
5.  Development watch mode (`npm run dev` via `esbuild.dev.js`) runs esbuild and Tailwind watchers concurrently and launches Electron (stripping `ELECTRON_RUN_AS_NODE` so IDE terminals work cleanly).
6.  Quality verification runs via `npm run typecheck` (`tsc --noEmit`) and `npm test` (`vitest run`), both enforced as required CI gates in `.github/workflows/build.yml` and `.github/workflows/release.yml` before packaging.
7.  Packaging scripts (`npm run package`, `npm run publish`, including `package:mac:arm64` for Apple Silicon) run `npm run build:prod` (`--production`) to emit minified bundles without sourcemaps (`!dist/**/*.map`).
