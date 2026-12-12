# Changelog

All notable changes to this project will be documented in this file.

## [0.28.0] - 2026-12-12

### Added
- **Collapsible Chat Sessions Sidebar**: Added the ability to collapse and expand the left chat sessions panel (`SessionSidebar`) smoothly with width/opacity transitions and keyboard-focus isolation while collapsed.
- **Title Bar, Sidebar Header & Command Palette Controls**: Added a dedicated collapse button to the top of `SessionSidebar`, a left-side sidebar toggle button to `TitleBar` (and the browser fallback header) in chat view, new `panelLeftClose`/`panelLeftOpen` icons across default and Lucide icon sets, and a *Collapse/Expand Chat Sidebar* action in the Command Palette.
- **Customizable Keyboard Shortcut & Persistent Layout**: Added the `toggleChatSidebar` keyboard shortcut (`Ctrl+B` / `Cmd+B`, customizable in Settings → Keyboard Shortcuts) and persisted both the sidebar's collapsed state (`local_llm_session_sidebar_collapsed`) and resized width (`local_llm_session_sidebar_width`) in `localStorage`.

## [0.27.0] - 2026-12-06

### Added
- **Redesigned Resizable Configuration Pane (`ChatConfigSidebar`)**: Rebuilt the right-hand chat configuration sidebar with a draggable width handle (`280px`–`520px`, persisted in `localStorage`), persistent open/closed state across session switches, sticky header/footer with live `N modified` badge and global/per-field reset controls, a top Model Capability Card (parameter size, quantization, family, native context, and `Reasoning`/`Vision`/`Tools` badges), and collapsible accordion sections.
- **Quick Sampling Presets & Advanced Local LLM Parameters**: Added 1-click sampling profiles (*Precise*, *Balanced*, *Creative*, *Deterministic*) and an *Advanced Sampling* section exposing `min_p`, `repeat_penalty`, `frequency_penalty`, `presence_penalty`, `seed` (with randomizer), `stop` sequences (chip input), `jsonMode`, and Ollama `keep_alive` (`0`, `5m`, `30m`, `1h`).
- **Inline Session System Prompt Editing**: Made the active session system prompt directly editable inline inside the Configuration Pane with `Custom` override indicators, one-click *Revert*, and *Save as new Persona*.
- **Thinking Effort Controls & Reasoning Telemetry**: Added 6-level Thinking Effort controls (`Off`, `Auto`, `Low`, `Medium`, `High`, `Max`) plus an optional Thinking Token Budget override in both the Configuration Pane and a quick-picker popover below the chat composer, with provider-native mapping across OpenAI/LM Studio/vLLM (`reasoning_effort`), Ollama (`think` / `gpt-oss` effort levels), and Google Gemini 2.5+ (`thinkingConfig`). Upgraded `ThinkingBlock` to display live elapsed thinking timers and post-response telemetry (`Thought Process · tokens · duration · effort`).
- **Interactive Context & Token Inspector**: Made the chat context ring clickable (opening an interactive Inspector popover) and added a dedicated **Context** tab in the Configuration Pane featuring a hoverable segmented stacked bar (*System Prompt*, *Tool Schemas*, *User*, *Assistant*, *Tool Outputs*, *Draft*, *Reserved Output*), `70%`/`90%` and local effective-context markers, Top Context Consumers with click-to-scroll message highlighting, an interactive per-turn SVG chart (*Tokens* & *Speed/TTFT*), cumulative session statistics (with cloud API cost estimates), live streaming token/speed indicators, and a local VRAM / KV-cache fit indicator.
- **Direct Context Management Actions**: Added one-click *Prune bulky tool outputs*, *Compact Chat* (in-place summarization of older turns), and *New w/ Summary* (continue in a fresh session pre-seeded with a handoff summary).
- **Per-Message Chat Actions**: Added hover/focus action toolbars on chat messages supporting **Edit & Resend** (preserving attached images), **Regenerate** (with current model or an alternate model picker), **Continue** generation on the latest assistant reply, **Fork** to branch any message into a new session, and **Delete** (cleaning up orphaned tool responses).
- **In-Place Model Switching**: Added a *Switch in chat* vs. *Start new chat* toggle inside the chat header model selector so users can switch models mid-conversation while loading model-specific defaults.
- **Sidebar Search, Pinning, Tags & Chat Export**: Added full-text search across conversation titles, models, tags, and indexed message previews (`searchPreview`), a dedicated **Pinned** section with 1-click pinning, inline `#tag` editing and tag filter chips in `SessionSidebar`, and a chat-header **Export** menu supporting Markdown (`.md`), JSON (`.json`), and standalone HTML (`.html`).
- **Rich Offline Markdown (KaTeX, Mermaid & Sandboxed Live Preview)**: Added offline LaTeX/KaTeX math rendering (`remark-math` + `rehype-katex`, bundled in `dist/katex/`), on-demand lazy-loaded Mermaid diagrams (`dist/vendor/mermaid.min.js`) with *Diagram / Source* toggle, and inline sandboxed HTML/SVG Live Preview (`<iframe sandbox="allow-scripts" srcDoc>`) with *Preview / Code* and *Compact / Tall* toggles directly inside `CodeBlock`.
- **Multi-Image & Document/Code Attachments**: Replaced single-image attachment with multi-image upload/paste/drop plus drag-and-drop and file-picker support for document and source-code files (`.md`, `.txt`, `.json`, `.csv`, `.pdf`, `.py`, `.ts`, `.js`, etc.).
- **Concurrent Per-Session Streaming**: Refactored streaming state (`respondingSessions`, `abortControllersRef`, `liveStreamMetricsMap`, `toolIterationsRef`) to be tracked per session so background chats keep generating (with a pulsing indicator in `SessionSidebar`) while users work in another conversation.

### Changed
- **Decoupled Context Window & Max Output Tokens**: Split *Context Window (`num_ctx`)* and *Max Output Tokens (`max_tokens` / `num_predict`)* into independent controls so large context windows (e.g., `128k`–`256k`) no longer inflate or violate per-reply output limits.
- **Expanded Code-Runner Language Aliases**: Normalized short code fence aliases (`py`, `py3`, `js`, `mjs`, `ts`, `htm`, `sh`/`bash`) in `CodeBlock` and `handleRunCodeSnippet`.

## [0.26.0] - 2026-12-02

### Added
- **Offline-First Local Tailwind CSS Build**: Replaced the runtime Tailwind Play CDN script with a build-time Tailwind CSS (`tailwindcss` + `@tailwindcss/typography`) compilation pipeline (`tailwind.config.js`, `input.css` -> `dist/styles.css`), making styling 100% offline-ready and eliminating browser runtime CSS compilation overhead.
- **On-Demand Lazy-Loaded Icon Sets**: Split optional icon packs (`lucide`, `heroicons`, `feather`, `fontawesome`, `material`) into standalone chunks under `dist/icons/*.js` sharing the app's React runtime, keeping only the lightweight built-in default icons in `renderer.js` and loading alternate packs dynamically when selected.
- **Production & Web Build Scripts**: Added `npm run build:prod` (minified, no sourcemaps) and `npm run build:web` (opt-in `--with-pyodide` for browser-only deployments), and updated all `package*` and `publish` scripts to build in production mode.
- **Command Palette File Index Caching & Refresh**: Cached indexed project files in `CommandPalette` (60-second TTL, invalidated when project definitions change) and added a manual refresh button in the palette search header.
- **Provider Backend Engine / API Flavor**: Added an explicit `engine` field (`ollama`, `lmstudio`, `openai`, `google-gemini`, `custom`) to `LLMProviderConfig` and `ProviderEditorModal`, so cloned or custom Ollama and LM Studio profiles retain full engine-specific metadata (`/api/show`, `/api/v0/models`), `num_ctx`/`num_predict` options, and provider icons.
- **Automated Vitest Unit Test Suite & Typecheck Gate**: Added Vitest (`npm test`, `npm run test:watch`) and `npm run typecheck` (`tsc --noEmit`), with 6 unit test suites (27 tests) covering `thoughtParser`, `providerEngine`, `shortcuts`, `sessionStorageService` + `electron/storage`, `pathSecurity` / `processRunner` / `telemetry`, and `llmService` SSE streaming.
- **CI Quality Gates & macOS Apple Silicon (`arm64`) Builds**: Added `package:mac:arm64` and `macOS arm64` build matrix entries plus mandatory `quality` jobs (`typecheck` + `test`) in both `.github/workflows/build.yml` and `.github/workflows/release.yml`, and switched release builds to `npm run build:prod`.

### Changed
- **Production Packaging & Bundle Footprint (−92% `dist/` Size)**: Switched Electron packaging to minified production builds, excluded `*.map` sourcemaps from installers, and made the 13.4 MB Pyodide bundle opt-in (`--with-pyodide`) since desktop builds run Python natively via IPC. Switched `react-feather` to tree-shaken named imports.
- **Cached Platform Icon Generation**: `esbuild.config.js` now hashes the source SVG (`build/icons/.icon-hash`) and skips regenerating `.ico`, `.icns`, and `.png` assets when unchanged, cutting incremental rebuilds to ~1 second.
- **Scoped Density Transitions**: Replaced the global `* { transition: padding, margin, gap, border-radius }` rule with a temporary `html.density-transitioning` class active only during density switches to eliminate continuous layout transition overhead.
- **Optimized Hardware & GPU Telemetry**: Replaced 2-second `nvidia-smi` process spawning with a single persistent `nvidia-smi -l 2` stream (with legacy-driver fallback), cached static GPU metadata on macOS (`system_profiler`) and Windows (`Get-CimInstance` with `wmic` fallback), and automatically paused telemetry polling while the window is minimized or hidden.
- **Non-Blocking Async File Logging**: Converted `log:write` from synchronous `fs.appendFileSync` to a serialized asynchronous `fs/promises.appendFile` queue and made startup log-retention cleanup asynchronous.
- **Expanded Local Tokenizer Coverage & Deduplication**: Added tokenizer mappings for Qwen, DeepSeek, Gemma, and Phi models in `tokenizerService.ts`, deduplicated concurrent `from_pretrained` downloads, and added a 5-minute cooldown after failed/offline loads.
- **Exact OpenAI-Compatible Streaming Token Usage**: Added `stream_options: { include_usage: true }` to streaming chat requests so OpenAI, LM Studio, Ollama, vLLM, and llama.cpp return accurate prompt/completion usage metrics.
- **Modularized Core Architecture**: Split monolithic files into focused modules — `electron/main.ts` (~1,940 → 391 lines via `electron/storage.ts`, `processRunner.ts`, `pathSecurity.ts`, `toolchains.ts`, `telemetry.ts`, `ipc/api.ts`, `ipc/projects.ts`), `ChatView.tsx` (1,608 → 654 lines via `components/chat/*` and `utils/thoughtParser.ts`), `SettingsPanel.tsx` (`components/settings/*`), and `App.tsx` (`hooks/useStreamingDrafts.ts`, `hooks/useSidebarResize.ts`).

### Security
- **Renderer Sandbox & Content Security Policy**: Enabled `sandbox: true` on Electron's `BrowserWindow` and added a strict Content Security Policy (`CSP`) meta tag to `index.html`.
- **Canonical Path Containment & IPC Enforcement**: Upgraded `isPathInAllowedBase` to resolve canonical paths via `fs.realpathSync` (including closest-ancestor resolution for new files) with Windows case-insensitive comparison, and enforced it on `project:delete`, `project:open-folder`, `project:install-deps`, and `project:run-script`.
- **External Link Protocol Validation**: Restricted `setWindowOpenHandler` to open only `http:` and `https:` URLs in the external browser.
- **Code Snippet Execution Limits**: Routed `python:run` and `nodejs:run` through `runCommand()` to enforce the 60-second process timeout (`SIGTERM`/`SIGKILL`) and 100 KB stdout/stderr cap.
- **API Client Safeguards**: Added `http:`/`https:` protocol checks, a 30-second request timeout, up to 5 HTTP redirects (`301`/`302`/`303`/`307`/`308`), and a 5 MB response size cap to `api:make-request`.

### Removed
- Removed the unused CDN `<script type="importmap">` block from `index.html` and the unused legacy `vite.config.ts` file.

### Fixed
- **Google Gemini SDK Integration**: Fixed `fetchModels` to use the configured Settings API key (`getApiKey`) and dynamically list models via `ai.models.list()` (with updated Gemini 2.5/2.0 fallback list); fixed `streamChatCompletionGemini` to iterate the `AsyncGenerator` directly, forward `thinkingConfig` and `abortSignal`, capture `chunk.usageMetadata` and streaming `thought` parts, and safely parse tool call arguments with `try/catch`.
- **React Rules of Hooks in `ModelSelector` & `SettingsPanel`**: Extracted `DetailPill` (`ModelSelector.tsx`) and `ColorSwatchButton` (`components/settings/ColorSelector.tsx`) into dedicated components so `useTooltipTrigger` is never called inside `.map()`.
- **Repository-Wide TypeScript Cleanliness**: Resolved all remaining `tsc --noEmit` errors across `KeyboardShortcutsEditor`, `SettingsPanel`, `StatusBar`, `ToastProvider`, `instrumentation`, and `pyodideService`, and guarded `window` access in `services/logger.ts` for Node/test environments.
- **Model Switcher Dropdown Subtitle**: Replaced non-existent `model.providerId` with `model.owned_by || provider?.name` in `ChatView.tsx`.
- **Quoted Terminal Commands in Project Agent**: Switched `project:run-command` from `command.split(' ')` to shell-aware `runShellCommand()` so commands containing quoted arguments (e.g., `git commit -m "fix bug"`) execute reliably.
- **Toolchain Detection on Windows & JDK**: Updated `detectPythonInterpreters` to match any Windows drive letter (`[A-Za-z]:\\`) instead of only `C:`, and updated `detectJavaCompilers` to capture `stderr` where `java -version` writes its output.
- **Dev Launch from Electron-Based IDEs**: `esbuild.dev.js` now strips `ELECTRON_RUN_AS_NODE` from the child Electron process environment so `npm run dev` launches properly from terminals inside VS Code or other Electron-based editors.

## [0.25.0] - 2026-11-23

### Added
- **Per-Session Lazy Disk Storage & Automatic Migration**: Decoupled chat transcripts from the monolithic `settings.json` into individual compact JSON files under `<userData>/sessions/<sessionId>.json` backed by a lightweight `sessions/index.json` metadata index and an in-memory LRU cache. Existing sessions in `settings.json` are migrated automatically on first launch (with a one-time `.pre-migration.bak` backup).
- **Windowed Tail-First Transcript Rendering**: Large conversations now render only the latest 24 messages immediately on open, with automatic scroll-up pagination (preserving exact scroll position) and manual "Load older" / "Load all" controls.
- **Viewport-Lazy Code Syntax Highlighting**: `CodeBlock` defers Prism tokenization via `IntersectionObserver` until blocks approach the viewport and avoids blocking the main thread on massive code dumps (>40k chars / >1,200 lines) with an opt-in "Highlight syntax" button.
- **Model Context & Output Token Controls**: Added Max Context / Output Tokens configuration (input, MAX button, and 8k–256k presets) and "Save as Default for this Model" persistence in the chat configuration sidebar, plus GGUF `context_length` detection and model details formatting.

### Changed
- **Isolated System Telemetry Updates**: Moved `useSystemStats` inside a memoized `StatusBar` so 2-second CPU/GPU/RAM/VRAM updates no longer trigger full-app React re-renders.
- **Non-Blocking Settings Persistence & Caching**: Electron main process now caches settings in memory and uses serialized atomic async writes (`fs/promises`), eliminating synchronous `fs.writeFileSync` / `fs.readFileSync` stalls and main-thread `JSON.stringify` freezes across all chat histories.
- **Collapsed Completed Tool Calls**: Historical finished `ToolCallDisplay` blocks now default to collapsed on load so heavy diffs and JSON highlighters only mount when expanded.
- **Memoized Markdown & Sidebar Pipelines**: Stabilized `remarkGfm` plugin references, memoized markdown rendering and `SessionSidebar` grouping, and decoupled token history calculation from prompt input keystrokes.

### Fixed
- **Chat Configuration Sidebar Disappearing on Interaction**: Removed the orphaned `useClickOutside(paramsSelectorRef, ...)` hook whose ref was never attached to the right `<aside>` sidebar (causing every click inside the sidebar to immediately close it) and added an explicit close (`X`) button in the sidebar header.
- **Atomic Max Tokens / Max Context Updates**: Fixed parameter change handlers in `ChatView.tsx` where consecutive calls to update `maxTokens` and `maxContext` overwrote each other due to reading stale `session.generationConfig`.

## [0.24.1] - 2026-07-26

### Fixed
- **Auto-Update Runtime Crash**: Fixed `ReferenceError: hasSentDownloadingMessage is not defined` thrown in `electron/main.ts` during `update-downloaded` event processing, restoring seamless auto-updating.

## [0.24.0] - 2026-07-26

### Added
- **Collapsible Reasoning Accordion (`ThinkingBlock`)**: Thought processes and chain-of-thought blocks (`<think> ... </think>` or API `reasoning_content`) are now automatically extracted into a sleek collapsible accordion block rendered above the assistant's final answer, keeping the chat clean and un-mangled.
- **Real-Time Streaming Thought Pulse**: Displays an animated pulse indicator ("Thinking...") while reasoning tokens stream in, smoothly transitioning to "Thought Process" upon completion.
- **Prompt Input Think Toggle Button**: Added a quick-access **Think ON / Think OFF** icon button directly below the chat prompt input textarea for one-click reasoning control.
- **Model Reasoning Mode Toggle**: Integrated `enableThinking` and `thinkingBudget` options in session configuration and parameters sidebar, enforcing provider payload parameters (`thinking: false`, `reasoning_effort: "none"`) and system prompt directives when thinking is turned off.
- **Redesigned Application Icon**: Replaced legacy icon with a high-resolution vector AI neural core logo featuring dark glassmorphism, radiant gradient paths, and regenerated `.ico`/`.icns` platform assets.

### Fixed
- **Multi-Format Thought Parser**: Enhanced parser to handle reasoning models that omit opening `<think>` tags (e.g. Qwen 3.6 27B FP8) or output closing `</think>` tags directly.

## [0.23.0] - 2026-07-26

### Added
- **LM Studio Layout & Aesthetic Alignment**: Primary navigation sidebar updated to match LM Studio dark metallic design, featuring a geometric top brand emblem, left-edge accent active pill (`w-1 h-6 bg-blue-500 rounded-r-full`), and an uncluttered navigation layout without the legacy bottom AI text badge.
- **Multi-Conversation Selection & Bulk Deletion**: Multi-select toggle mode in `SessionSidebar` allowing users to select multiple chat sessions via checkboxes and delete them simultaneously with a single "Delete Selected (N)" action.
- **Provider Cloning**: Added a "Duplicate Provider" button next to all provider entries in Settings to quickly duplicate and create custom server profiles.
- **Prompt Editing & Duplication**: Added inline edit (`settings` icon) and duplicate (`copy` icon) buttons to all Predefined Prompts and System Prompts (Personas) in Settings -> Content, backed by an interactive `PromptEditorModal`.

### Changed
- **Session Sidebar Usability**: Upgraded session list cards with LM Studio uppercase tracking headers (`TODAY`, `YESTERDAY`), crisp model tags, and project context indicators.
- **Settings Panel Management**: Streamlined prompt and provider management workflows.

## [0.22.0] - 2026-05-06

### Added
- **Keyboard Navigation**: Session sidebar now supports full keyboard navigation (Arrow Up/Down to select, Delete to remove, Home/End to jump).
- **Global Error Boundary**: Application-wide crash recovery UI that intercepts rendering errors and offers reload/copy-log actions.
- **Stable Message IDs**: Every chat message now receives a unique `crypto.randomUUID()` ID at creation, used as React keys for improved rendering performance.
- **Log File Retention**: Automatic cleanup of log files older than 7 days on application startup.
- **Dev Watch Mode**: Added `npm run dev` script with esbuild incremental watch mode for fast iterative development.
- **Download Progress UI**: Auto-update download progress now shows real-time percentage and speed (MB/s) in a live-updating toast notification.

### Changed
- **Architecture Refactoring**: Extracted `useSystemStats`, `useAppUpdater`, `useWindowState` hooks and `NavButton`, `RunOutputModal` components from App.tsx (−230 lines).
- **Auto-Update Pipeline**: Rewrote release workflow to publish native installers directly via `electron-builder --publish always`, fixing broken auto-update that previously wrapped artifacts in `.tar.gz` archives incompatible with `electron-updater`.
- **Linux Auto-Update**: Removed `--publish never` from Linux build scripts to enable AppImage auto-updates.
- **Toast System**: Enhanced `ToastProvider` with `updateToast` for in-place toast modifications and support for custom string IDs.

### Fixed
- **Token Estimation**: Fallback prompt token estimator now correctly extracts text from multi-part messages (images + text), fixing artificially low counts.
- **Variable Shadow Bug**: Removed unused outer `let usage` declaration in `llmService.ts`.
- **Duplicate Code**: Consolidated duplicate `autoUpdater.allowPrerelease` configuration into a single `configureAutoUpdater()` helper.
- **CI Cache Key**: Fixed `build.yml` to use `package-lock.json` instead of `package.json` for Electron cache keys.

### Security
- **Process Timeout**: All spawned commands now enforce a 60-second timeout with SIGTERM/SIGKILL enforcement.
- **Output Truncation**: stdout/stderr from tool execution capped at 100KB to prevent memory exhaustion.

### Accessibility
- **Session Sidebar**: Added `aria-label` attributes to icon-only buttons, `title` tooltips for truncated names, and ARIA `listbox`/`option` roles.
- **Meta Description**: Added SEO meta description tag to `index.html`.

## [0.21.0] - 2026-05-06

### Added
- **Native Precision Tokenization**: Integrated `@xenova/transformers` (WASM) to provide 100% accurate, local token counts for major model families (Llama, Gemma, etc.).
- **Verified Token Status**: Added a "Verified" checkmark to the context ring when local tokenization is active, ensuring users can trust the context usage display.
- **Unified Memory Monitoring**: Rewrote GPU diagnostics to support advanced hardware:
    - **Apple Silicon (M1/M2/M3)**: Native detection of unified memory and SOC temperatures.
    - **NVIDIA DGX Spark / Blackwell**: Enhanced support for unified memory architectures and NVLink-C2C interconnects.
    - **Cross-Platform Fallbacks**: Improved reliability for AMD and Intel systems on Windows/Linux.

### Changed
- **Native Scaling Migration**: Replaced the non-standard CSS `zoom` property with native Electron `webFrame.setZoomFactor`. This resolves coordinate mismatch bugs for splitters, tooltips, and popovers.
- **Simplified Tooltip Engine**: Removed complex "un-scaling" math from the tooltip system, making it more robust and easier to maintain.

### Fixed
- **Splitter Precision**: Corrected a long-standing issue where sidebar splitters would "jump" or be offset from the cursor at non-100% scales.
- **Icon Consistency**: Removed non-interactive decorative icons from the sidebar and title bar to avoid UI confusion.

## [0.20.0] - 2026-05-06

### Added
- **Advanced Performance Metrics**: Introduced real-time generation speed (TOK/SEC) and Time to First Token (TTFT) metrics for precise local LLM benchmarking.
- **Detailed Token Breakdown**: Added tooltips to message metadata showing exactly how many tokens were used for the prompt vs. the completion.
- **Interactive System Hints**: Implemented professional, styled tooltips for all status bar indicators (CPU, GPU, RAM, VRAM) and performance metrics.
- **Message Copy Actions**: Added convenient hover-triggered "Copy to Clipboard" buttons at the top-right of every message bubble.
- **Real-Time Context Preview**: The context usage ring now provides a live estimate of tokens as you type, helping manage large conversations.

### Changed
- **Status Bar Redesign**: Optimized system monitoring indicators into compact, fixed-size capsules to prevent layout shifting and improve professionalism.
- **Gemini Model Support**: Added explicit context window metadata (1M-2M tokens) for Gemini 1.5 Flash and Pro models.
- **Improved Token Estimation**: Refined fallback token counters to be history-aware, preventing "context reset" visual bugs when native usage data is missing.

### Fixed
- **Tool-Calling Heuristics**: Injected stricter system guidelines to minimize unnecessary tool invocations in complex conversations.
- **Gemini Stream Reliability**: Resolved issues where Gemini streams could prematurely resolve or fail to capture final usage metadata.

## [0.19.3] - 2025-10-06

### Changed
- Synchronized the release checklist and supporting manuals to call out preparing GitHub release notes alongside the Markdown
  documentation audit.

### Fixed
- Refreshed documentation references so in-app manuals and examples reflect version 0.19.3 for the upcoming release.

## [0.19.2] - 2025-10-05

### Fixed
- Corrected several documentation references so the packaged manuals accurately describe the latest interface updates.
- Clarified the release checklist to emphasize validating Markdown content prior to publishing.

## [0.19.1] - 2025-10-04

### Changed
- Refined release documentation to clarify the steps required to package and publish the desktop build.
- Reviewed and synchronized all Markdown manuals so the in-app docs match the latest interface updates.

## [0.19.0] - 2025-10-03

### Added
- **Custom VS Code-Style Title Bar**: Replaced the standard OS title bar with a custom, integrated header for a modern, seamless look (Desktop app only).
- **Integrated Command Palette**: The command palette search is now embedded directly in the new custom title bar for quick and easy access.

### Changed
- Refined application layout to support the new frameless window design.

## [0.18.0] - 2025-10-02

### Fixed
- **Critical Startup Crash**: Resolved a fatal error where the application would show a blank screen on startup. This was caused by the `ToastProvider` attempting to use tooltips before the `TooltipProvider` was available in the React component tree. The provider order has been corrected to ensure stability.
- **Console Error**: Removed a link to a non-existent `index.css` file from `index.html` that was causing an error in the developer console.

## [0.17.0] - 2025-10-01

### Added
- **Professional Update System**: Implemented a comprehensive and user-friendly update system (Desktop app only).
  - **Toast Notifications**: The app now provides non-intrusive toast notifications to inform the user about the entire update process: when an update is available, when it's downloading, and when it's ready to install.
  - **Actionable Updates**: The "update downloaded" notification includes a "Restart & Install" button, allowing for immediate one-click updates.
  - **Manual Update Check**: Added a "Check for Updates" button in "Settings > General > Updates" to allow users to manually trigger the update check at any time.

## [0.16.0] - 2025-09-30

### Added
- **Raw Settings Editor**: Added a section in "Settings > Advanced" to view and edit the raw `settings.json` configuration file in a syntax-highlighted editor.
- **Settings Import/Export**: Added functionality to import and export the `settings.json` file, allowing for easy backup and sharing of configurations (Desktop app only).

### Fixed
- **Tooltip Stability**: Resolved a recurring issue where the tooltip component could crash the application due to improper state updates in asynchronous contexts. The state management has been made more robust.

## [0.15.0] - 2025-09-23

### Added
- **About Dialog**: Added an "About" dialog accessible from the Info view, displaying application credits, version, and copyright information.

### Fixed
- **React Hooks**: Resolved a critical React error ("Rendered more hooks than during the previous render") in the Chat view's persona selector by refactoring the list item into its own component. This ensures hooks are called consistently, improving stability.

## [0.14.0] - 2025-09-22

### Added
- **Application Scale**: Added a setting in "Settings > Personalization" to adjust the application's overall zoom level, improving accessibility and readability on different displays.
- **Control Density**: Added a "Control Density" setting with "Compact", "Normal", and "Comfortable" options to adjust the spacing and padding of UI elements for a customized user experience.

## [0.13.0] - 2025-09-16

### Added
- **Pre-release Updates**: Added a setting in "Settings > General > Updates" to allow users to opt-in to receiving pre-release versions of the application from GitHub.

## [0.12.1] - 2025-09-15

### Changed
- **UI Refinement**: Removed the main "Local LLM Interface" title from the header bar for a cleaner, more minimalist appearance. The primary navigation is now the main focus.

## [0.12.0] - 2025-09-14

### Changed
- **Standard Installation Behavior**: The application now adheres to operating system standards by storing all configuration and log files in the user's application data directory (`%APPDATA%` on Windows, `~/Library/Application Support` on macOS, `~/.config` on Linux). This changes the application from a "portable" app to a standard installed application, improving system integration and security.

## [0.11.0] - 2025-09-07

### Fixed
- **Gemini API Integration**: Correctly implemented response and stream chunk handling by accessing the `.text` property directly, resolving issues with empty or malformed responses from the Gemini API.
- **Multimodal Chat**: Fixed a typo in the `FileReader` API (`readAsDataURL` instead of `readDataURL`) that prevented image attachments from working.
- **Session Naming**: Improved the reliability of automatic session name generation by safely handling complex message types (like images) when creating the summary prompt.
- **Tooltip Stability**: Resolved several issues in the tooltip system, including incorrect `setTimeout` usage and potential memory leaks, to improve stability.
- **Tool Execution**: Enhanced the tool approval workflow to correctly handle messages with mixed content types (text and images).

## [0.10.0] 

### Added
- **Ollama Model Details**: The model details modal for Ollama models now fetches and displays the model's file size, family, parameter count, Modelfile content, parameters, and template.

### Changed
- The sections within the model details modal are now scrollable to better handle long content.

## [0.9.0] 

### Added
- **Agentic Tool Use / Function Calling**: Transformed the chat into a true agent. When a project context is active, the AI can now use tools to interact with the file system and run terminal commands (`listFiles`, `readFile`, `writeFile`, `runTerminalCommand`).
- **Interactive Tool Dashboard**: A new UI appears in the chat when the AI uses tools, showing the exact commands and parameters.
- **Security Approval Flow**: For any dangerous actions (writing files, running commands), a modal now appears requiring explicit user approval before the AI can proceed.
- **Guaranteed JSON Mode**: Added a "Guaranteed JSON Mode" toggle to the API Client. This instructs compatible models (Ollama, LMStudio, Gemini) to return valid, structured JSON, dramatically improving the reliability of the "Generate Request" feature.

### Changed
- Updated all documentation files (README, Manuals) to reflect the new agentic capabilities and JSON mode.

## [0.8.0] 

### Changed
- **UI/UX Overhaul**: Performed a comprehensive visual polish across the entire application. All views, components, and controls have been refined for a cleaner, more modern, and more intuitive user experience. This includes improved component styling, consistent spacing and shadows, and more responsive visual feedback on interactions.
- **Code Refinement**: Conducted a general cleanup across the codebase to improve readability and ensure best practices are followed.
- **Documentation Sync**: Updated the functional manual, README, and changelog to accurately reflect the polished interface and its features.

## [0.7.0] 

### Improved
- **Chat**: Code blocks now feature automatic language detection, ensuring more reliable syntax highlighting and enabling contextual actions (like "Run" or "Save") even when the language is not specified in the markdown.

### Fixed
- **API Client**: Fixed critical JSON parsing errors that occurred when the LLM returned request headers as an object instead of an array, or when the request body contained unescaped characters. The client is now significantly more robust against variations in model output.

## [0.6.0] 

### Added
- **Drag & Drop File Import**: Users can now drag files from their operating system and drop them directly onto a folder in the Project view's file tree. A confirmation dialog appears before the file is copied into the project.

## [0.5.0] 

### Added
- **Model Parameter Tuning**: A new "Parameters" popover in the chat header allows for adjusting Temperature, Top-K, and Top-P for the current session.
- **Detailed Model Info**: An "Info" icon on Ollama model cards in the selection screen opens a modal with technical details, including context window size and the full Modelfile.

### Changed
- **Improved Session List**: The sidebar now displays the model used for each conversation under the session title for better clarity.

### Fixed
- **Chat Input Performance**: Resolved a major performance issue where the chat input box would become very slow in long conversations by memoizing message components.

## [0.4.0] 

### Added
- **AI-Assisted File Modifications**: Empower the AI to propose changes directly to project files. Users can review these changes in an interactive diff view and accept or reject them with a single click.
- **Smart Context (RAG)**: A new "Smart Context" toggle for project-based chats. When enabled, the AI first identifies the most relevant project files for a query, reads their content, and then generates a highly context-aware response.
- **API Client View**: A new major feature that allows users to generate, edit, and send HTTP requests using natural language prompts. It's a powerful tool for testing and interacting with APIs.
- **System Prompts (Personas)**: Users can now create, save, and switch between different system prompts (personas) for the AI, allowing for specialized behavior in each chat session.
- **Appearance Customization**: Added extensive theme customization options in Settings, including the ability to change chat colors, font family, and font size.
- **Command Palette**: A powerful `Cmd/Ctrl+K` command palette has been added for fast navigation. Users can search for and jump to any chat session, project, project file, or application view.
- **Advanced Project Support**: Added full project management support for **Java (Maven)** and **Delphi**, including creation, building, and running.
- **Toolchain Detection**: The application now automatically detects installed development toolchains (Python, JDK, Node.js, Delphi) and allows users to select a specific version in Settings.
- **Status Bar**: A new status bar at the bottom of the window displays real-time application CPU and Memory usage (Electron app only).

## [0.3.0] 

### Added
- **Resizable Sidebar**: The session list sidebar can now be resized by dragging its edge, allowing for more flexible layout customization.
- **Multimodal Chat**: Added support for attaching images to chat messages for local models that support multimodal inputs (e.g., LLaVA).
- **"Stop Generation" Button**: A button now appears during model response generation to allow users to interrupt the stream.
- **Auto-resizing Chat Input**: The text input area for chat messages now automatically grows in height as you type.
- **Auto-generate Session Name Button**: A new icon button next to each session allows for manually triggering the automatic naming feature.

### Changed
- **Improved Error States**: The "Model Selection" view now includes a "Go to Settings" button when a connection fails or no models are found, improving user guidance.

### Fixed
- **Session Renaming**: Fixed an issue where the smart session renaming feature was not working correctly due to an incorrect API call.

## [0.2.0] 

### Added
- **Project Context Awareness**: In the Chat view, you can now select an active project from a dropdown menu. When a project is selected, its entire file tree is automatically sent to the LLM as context with your prompt. This enables more intelligent, project-aware questions like "Where is the database logic?" or "Refactor the `ProductCard` component."

## [0.1.1] 

### Added
- **In-App Documentation Viewer**: A new "Info" tab in the header opens a view to read application documentation directly.
- **Documentation Files**: Added `README.md`, `FUNCTIONAL_MANUAL.md`, `TECHNICAL_MANUAL.md`, and this `CHANGELOG.md`.
- **Packaging**: The build process now includes all documentation files in the packaged application, making them available offline.

## [0.1.0] 

### Initial Release

- **LLM Connectivity**: Connect to Ollama, LMStudio, and other OpenAI-compatible APIs.
- **Model Selection**: View and select from a list of available LLM models.
- **Chat Interface**: Real-time, streaming chat with conversation history.
- **Markdown Rendering**: Responses are rendered as Markdown with syntax highlighting for code.
- **Python Code Execution**: Run Python code blocks from the chat interface (native via Electron, WASM via Pyodide in browser).
- **Logging System**: A toggleable logging panel with level filtering, copy-to-clipboard, and clear functionality.
- **File Logging**: Option to save logs to a file in the Electron app for debugging.
- **UI Features**: Light and Dark theme support.
- **Persistence**: Settings are saved between sessions (to a file in Electron, localStorage in browser).