/**
 * LiveWriteMD Webview Entry Point
 *
 * webview 侧打包入口，只做装配与启动：
 * - 共享运行态在 host/webviewContext.ts（ctx 对象）
 * - 日志转发 host/logForward.ts；启动诊断与 READY 握手 host/bootStatus.ts
 * - 模式切换与导图联动 host/appState.ts；INIT/UPDATE/THEME_CHANGE host/messageCallbacks.ts
 * - 本文件保留：initialize() 装配（大纲面板 / 右键菜单 / 消息路由 / 焦点与滚动按钮）
 *
 * Design References:
 * - DES-A-002: Extension-Webview communication architecture
 * - DES-A-004: CodeMirror 6 editor design
 * - DES-F-003: Webview file responsibilities
 *
 * Requirements:
 * - REQ-F-002: Webview initialization
 * - REQ-F-003: File loading and CodeMirror display
 * - REQ-F-008: Dark/Light theme support
 * - REQ-F-010: Image display
 *
 * @module webview/main
 */

import { setDocumentBaseUri } from './codemirror/extensions/livePreview/index.js';
import { foldToggleEffect, setPostMessage } from './codemirror/extensions/livePreview/state.js';
import {
    codeFoldSelectionAnchor,
    notifyCodeFoldChanged,
    toggleAllCodeBlocks,
} from './codemirror/extensions/livePreview/decor/codeFold.js';
import { cellAt } from './codemirror/extensions/livePreview/table/tableCellSelection.js';
import { runTableCommand } from './codemirror/extensions/livePreview/table/tableCommands.js';
import { WebviewMessageHandler } from './host/messageHandler.js';
import { OutlinePanel } from './outline/outlinePanel.js';
import { EditorContextMenu, type EditorMode } from './editing/editorContextMenu.js';
import { formatMarkdownLayout } from './editing/markdownLayout.js';
import {
    SelectionToolbar,
    type SelectionToolbarTarget,
} from './editing/selectionToolbar.js';
import { copyTextToClipboard } from './codemirror/editorCreate.js';
import { withDocumentPath } from './editing/documentClipboard.js';
import { settingsState } from './settings/settingsState.js';
import { settingsPanel } from './settings/settingsPanel.js';
import {
    setPerfSnapshotProvider,
    syncPerfMonitor,
} from './perf/perfMonitor.js';
import { buildEditorPerfSnapshot } from './perf/editorSnapshot.js';
import {
    handleImageSaved,
    handleImageSaveError,
} from './editing/imageDropHandler.js';
import type { ThemeType, LiveWriteMdEditorSettings } from '../shared/types.js';
import type { SearchHistoryState } from '../shared/searchHistory.js';
import type { SettingValue } from '../shared/settings/index.js';
import type { ReadingPosition } from '../shared/readingPosition.js';
import type { PersistentViewState } from '../shared/viewState.js';
import { setupViewStatePersistence } from './host/viewState.js';
import { MESSAGE_TYPES } from '../shared/messageTypes.js';
import { BUILD_STAMP } from '../shared/buildStamp.js';
import { collectMemoryStats } from './memoryStats.js';
import { ctx, type IVsCodeApi } from './host/webviewContext.js';
import { sendLog } from './host/logForward.js';
import {
    registerGlobalErrorDiagnostics,
    sendReadyWithDiagnostics,
    scheduleReadyRetry,
    runInitializeOnce,
} from './host/bootStatus.js';
import {
    applyEditorMode,
    getInitialOutlineWidth,
    isInteractiveFocusTarget,
    readMindmapSettings,
    syncQuickCardsVisibility,
} from './host/appState.js';
import { handleInit, handleUpdate, handleThemeChange } from './host/messageCallbacks.js';
import type { CodeMirrorEditor } from './codemirror/editor.js';
import type { WebviewThemeManager } from './theme.js';

// Register postMessage for clipboard operations in widgets
setPostMessage((message: unknown) => ctx.vscode.postMessage(message));

// 构建戳：webview 启动即回写「输出 → LiveWriteMD」，排查跑的是不是最新包。
// 用 WARN 级（sendLog 只把 ERROR/WARN 转发给宿主，INFO 会被丢掉）
sendLog('WARN', `[build] webview ${BUILD_STAMP}`);

registerGlobalErrorDiagnostics();
sendLog('INFO', 'Webview script loaded and diagnostics registered');

// Expose log function globally for plugins
(window as unknown as { livewritemdLog: typeof sendLog }).livewritemdLog = sendLog;

// Expose vscode API globally for livePreview link handling
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(window as any).__vscodeApi = ctx.vscode;

// =============================================================================
// Export Functions for Testing
// =============================================================================

/**
 * Get the current document URI.
 * Exported for imageHandler to use for local image path resolution.
 *
 * @returns The current document URI
 */
export function getCurrentDocumentUri(): string {
    return ctx.currentDocumentUri;
}

/**
 * Get the VS Code API instance.
 * Exported for testing purposes.
 *
 * @returns The VS Code API instance
 */
export function getVsCodeApi(): IVsCodeApi {
    return ctx.vscode;
}

/**
 * Get the CodeMirrorEditor instance.
 * Exported for testing purposes.
 *
 * @returns The CodeMirrorEditor instance or null if not created
 */
export function getEditor(): CodeMirrorEditor | null {
    return ctx.editor;
}

/**
 * Get the WebviewThemeManager instance.
 * Exported for testing purposes.
 *
 * @returns The WebviewThemeManager instance or null if not created
 */
export function getThemeManager(): WebviewThemeManager | null {
    return ctx.themeManager;
}

/**
 * 导图里可以放心做行内格式的节点类型。
 *
 * 与 mindmapApp 的 TEXT_NODE_KINDS 同一口径；这里不直接 import 那个常量，
 * 是因为 mindmapApp 走惰性动态加载，静态引用会把整包导图代码拖进首屏。
 */
const MINDMAP_INLINE_KINDS = new Set(['heading', 'list', 'para', 'quote']);

/**
 * 幻灯片里允许行内格式的块类型（代码 / 表格 / 公式 / 图片只读）。
 */
const SLIDES_INLINE_KINDS = new Set(['heading', 'para', 'list', 'quote']);

/**
 * 选中文字工具栏当前应该作用在哪个编辑器上。
 *
 * 三种宿主共用一套 UI：
 * - 正文：主 CodeMirror（viewer 只读，写入按钮由工具栏自动禁用）；
 * - 导图：节点编辑会话里的 mini-CM，多「拆分为子节点 / 兄弟节点」两个按钮；
 * - 幻灯片：块编辑会话里的 mini-CM，块级格式关闭（改结构会重新分页）。
 */
function resolveSelectionToolbarTarget(): SelectionToolbarTarget | null {
    const mode = ctx.currentEditorMode;

    if (mode === 'mindmap') {
        const app = ctx.mindmapApp;
        const session = app?.editSession;
        if (!app || !session || session.display.destroyed) return null;
        const inline = MINDMAP_INLINE_KINDS.has(session.kind);
        return {
            view: session.display.view,
            mode,
            allowInline: inline,
            // 导图节点里改标题 / 列表 / 代码块结构会破坏树结构，
            // 这些操作留给节点工具条与源文档
            allowBlockOps: false,
            allowLinkEditing: false,
            showSplit: true,
            canSplit: () => inline && Boolean(app.splitCapture),
            onSplit: (placement) => {
                const capture = app.splitCapture;
                if (capture) app.splitSelection(capture, placement);
                ctx.selectionToolbar?.hide();
            },
        };
    }

    if (mode === 'slides') {
        const app = ctx.slidesApp;
        const view = app?.getEditingView() ?? null;
        if (!app || !view) return null;
        return {
            view,
            mode,
            allowInline: SLIDES_INLINE_KINDS.has(app.getEditingKind() ?? ''),
            allowBlockOps: false,
            allowLinkEditing: false,
            showSplit: false,
            canSplit: () => false,
            onSplit: () => undefined,
        };
    }

    const view = ctx.editor?.getView() ?? null;
    if (!view) return null;
    return {
        view,
        mode,
        allowInline: true,
        allowBlockOps: true,
        allowLinkEditing: true,
        showSplit: false,
        canSplit: () => false,
        onSplit: () => undefined,
    };
}

/**
 * Initialize the Webview when DOM is ready.
 *
 * This function:
 * 1. Sets up the WebviewMessageHandler with callbacks
 * 2. Sets up focus event listener to handle external focus restoration
 * 3. Sends the READY message to the Extension
 *
 * Design Reference: DES-A-002
 */
function initialize(): void {
    sendLog(
        'INFO',
        `Webview initializing: readyState=${document.readyState}, hasEditor=${Boolean(document.getElementById('editor'))}`
    );

    // 全局性能监测：提供者只读 ctx，切模式后下一次刷新自动换指标；
    // 此时 settingsState 还是 schema 默认值（off），INIT 应用完 allSettings
    // 后会再 sync 一次真正挂上。
    setPerfSnapshotProvider(buildEditorPerfSnapshot);
    syncPerfMonitor();

    // 右侧大纲面板直接复用 HTML 里准备好的壳子，只负责渲染和交互。
    const panelEl = document.getElementById('outline-pane');
    const contentEl = document.getElementById('outline-content');
    const resizerEl = document.getElementById('outline-resizer');
    if (panelEl && contentEl && resizerEl) {
        ctx.outlinePanel = new OutlinePanel(panelEl, contentEl, resizerEl, {
            initialWidth: getInitialOutlineWidth(),
            onWidthChange: (width: number) => {
                ctx.vscode.postMessage({
                    type: MESSAGE_TYPES.OUTLINE_WIDTH_CHANGE,
                    width,
                });
            },
            onNavigateToLine: (line: number) => {
                // 任务 16：导图模式下大纲点击 → 选中对应标题节点并画布居中
                // （大纲行号是 1-based，导图 _lineRange 是 0-based）
                if (ctx.currentEditorMode === 'mindmap' && ctx.mindmapApp) {
                    if (ctx.mindmapApp.selectNodeAtLine(line - 1)) return;
                }
                // 幻灯片模式：跳到包含该行的物理页（行号同样 1-based → 0-based）
                if (
                    ctx.currentEditorMode === 'slides' &&
                    ctx.slidesApp &&
                    ctx.slidesApp.goToLine(line - 1)
                ) {
                    return;
                }
                ctx.editor?.scrollToLine(line);
            },
            isEditable: () => ctx.editor?.isEditable() ?? false,
            getDocument: () => ctx.editor?.getContent() ?? '',
            onApplyHeadingEdits: (edits) => {
                const view = ctx.editor?.getView();
                if (!view || edits.length === 0) return;
                // 一批替换一次性 dispatch；编号只动各标题行首，互不重叠
                view.dispatch({ changes: edits });
            },
        });
        // 注册设置改动的持久化回调；设置面板的打开入口在编辑器标题栏（openSettings 命令）。
        settingsPanel.registerChangeHandler((key, value) => {
            ctx.vscode.postMessage({ type: MESSAGE_TYPES.UPDATE_SETTING, key, value });
            // 导图设置在本 webview 立即生效，不等扩展侧回环：
            // UPDATE_SETTING → 写配置 → onDidChangeConfiguration → 再广播回来，
            // 隔着两次 IPC，拖滑杆时节点要滞后一拍才变（用户看到的就是
            // 「代码块宽度改了没反应，再动一下才生效」）。
            // settingsState 已在面板 commit 时更新过，这里直接重测重排。
            // quickCard* 也是导图运行时设置（卡片栏开关），
            // 只匹配 mindmap 前缀会让「快速卡片」分组拖滑杆没反应。
            if (
                (key.startsWith('mindmap') || key.startsWith('quickCard')) &&
                ctx.mindmapApp
            ) {
                ctx.mindmapApp.setSettings(readMindmapSettings());
            }
            // live / 幻灯片卡片栏共用同一组 quickCard 设置：开关与宽度
            // 也要本地立即生效（等扩展侧回环会慢一拍）
            if (key.startsWith('quickCard')) syncQuickCardsVisibility();
            // 幻灯片设置（deck 主题 / 自动分页标题级别）同样本地立即生效：
            // settingsState 在面板 commit 时已经写入，applySettings 会清缓存重排
            if (key.startsWith('slides') && ctx.slidesApp) {
                ctx.slidesApp.applySettings();
            }
            // 性能监测是全局浮层：本地改完立刻挂 / 摘，不等扩展侧回环
            if (key === 'perfMonitor') {
                syncPerfMonitor();
            }
        });
        sendLog('INFO', 'Outline panel initialized');
    } else {
        sendLog('ERROR', 'Outline panel DOM is missing, right-side outline is unavailable');
    }

    // Markdown 正文右键菜单只绑定到编辑器正文容器，不覆盖大纲和其它 UI。
    // 菜单顶部是「切换模式」一级菜单（悬停展开五种模式），其余是正文编辑动作。
    ctx.editorContextMenu = new EditorContextMenu({
        // 编辑器视图给菜单取线号 / 选区 / 撤销深度；没就绪时菜单自动降级
        getView: () => ctx.editor?.getView() ?? null,
        isEditable: () => ctx.editor?.isEditable() ?? false,
        onInsertImage: () => ctx.messageSender.sendEditorAction('insertImage'),
        canFormatLayout: () => ctx.editor?.isEditable() ?? false,
        onFormatLayout: () => {
            const view = ctx.editor?.getView();
            if (!view) return;
            const ranges = view.state.selection.ranges.filter((range) => !range.empty);
            formatMarkdownLayout(view, ranges.length > 0 ? ranges : undefined);
            view.focus();
        },
        // 全局折叠：右键菜单里的「收起 / 展开全部代码块」。
        // 收起 = 每个代码块只留前 3 行；展开 = 连同块内结构折叠一起复原。
        onCollapseAllCodeBlocks: () => {
            const view = ctx.editor?.getView();
            if (!view) return;
            toggleAllCodeBlocks(view.state, true);
            // 光标如果正好在被收起的那几行里，先把它挪到围栏行首
            const anchor = codeFoldSelectionAnchor(
                view.state,
                view.state.selection.main.head
            );
            view.dispatch({
                effects: foldToggleEffect.of(null),
                ...(anchor !== null ? { selection: { anchor } } : {}),
            });
            notifyCodeFoldChanged(view);
            view.focus();
        },
        onExpandAllCodeBlocks: () => {
            const view = ctx.editor?.getView();
            if (!view) return;
            toggleAllCodeBlocks(view.state, false);
            view.dispatch({ effects: foldToggleEffect.of(null) });
            notifyCodeFoldChanged(view);
            view.focus();
        },
        onExportAsHtml: () => ctx.messageSender.sendEditorAction('exportAsHtml'),
        onExportAsPdf: () => ctx.messageSender.sendEditorAction('exportAsPdf'),
        onDownloadRemoteImages: () => ctx.messageSender.sendEditorAction('downloadRemoteImages'),
        // 保存：先落盘编辑器当前全文（未提交的表格编辑不在这里，正文内容已同步）
        onSave: () => {
            const text = ctx.editor?.getContent();
            if (text !== undefined) {
                ctx.vscode.postMessage({ type: MESSAGE_TYPES.SAVE_DOCUMENT, content: text });
            }
        },
        // 切换模式复用编辑器标题栏那套入口：扩展侧 provider.setEditorMode
        // 统一维护 editorModeMap / rememberLastMode / setContext，再回发 editorMode
        onSwitchMode: (mode) => ctx.messageSender.sendEditorAction('setMode', mode),
        getCurrentMode: () => ctx.currentEditorMode,
        // 右键落在表格格子上时，先把这一格变成选区再弹菜单 ——
        // 后面的增删行列都作用在「当前选区覆盖的格子」上，这样点哪儿动哪儿。
        // 已经框选了一片格子、右键又落在选区里的话就别动它，否则一右键就把框选弄丢了。
        resolveTableContext: (event: MouseEvent) => {
            const view = ctx.editor?.getView();
            if (!view || !ctx.editor?.isEditable()) return false;
            const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
            if (pos === null) return false;
            const cell = cellAt(view.state, pos);
            if (!cell) return false;
            const selection = view.state.selection.main;
            const insideSelection =
                !selection.empty && selection.from <= cell.to && cell.from <= selection.to;
            if (!insideSelection) {
                view.dispatch({ selection: { anchor: cell.from, head: cell.to } });
            }
            return true;
        },
        onTableCommand: (command) => {
            const view = ctx.editor?.getView();
            if (!view) return;
            // 作用对象是当前选区：框选了一片格子就整片动，只点了一格就动那一格
            runTableCommand(view, command, view.state.selection.main.from);
        },
    });

    // 选中文字浮动工具栏：正文 / 导图节点 / 幻灯片块三处共用一个实例，
    // 每次刷新时按当前模式解析目标编辑器（见 resolveSelectionToolbarTarget）。
    ctx.selectionToolbar = new SelectionToolbar({
        resolveTarget: resolveSelectionToolbarTarget,
        isEnabled: () => settingsState.getBoolean('selectionToolbar'),
        // 普通复制：保持纯净，只写选中文字本身
        onCopy: (text) => copyTextToClipboard(text),
        // 高级复制：正文 / 导图 / 幻灯片三种宿主都带上文档相对路径
        onCopyWithPath: (text) => copyTextToClipboard(withDocumentPath(text)),
    });
    // 调试句柄（与 __lwmDebug 同一思路）：无头探针 / DevTools 看工具栏状态
    (window as unknown as { __lwmSelToolbar?: SelectionToolbar }).__lwmSelToolbar =
        ctx.selectionToolbar;

    // Capture documentBaseUri and handle viewerMode from raw messages
    window.addEventListener('message', (event: MessageEvent) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const msg = event.data as any;
        if (msg?.type) {
            sendLog('DEBUG', `Raw window message received: type=${msg.type}`);
        }
        if (msg && msg.type === 'init') {
            if (msg.documentBaseUri) {
                setDocumentBaseUri(msg.documentBaseUri);
                sendLog('DEBUG', `documentBaseUri set: ${msg.documentBaseUri}`);
            }
            if (typeof msg.documentRelativePath === 'string') {
                ctx.documentRelativePath = msg.documentRelativePath;
                sendLog(
                    'DEBUG',
                    `documentRelativePath set: ${ctx.documentRelativePath}`
                );
            }
            if (msg.settings && ctx.editor && ctx.editor.isReady()) {
                ctx.editor.applySettings(msg.settings);
            }
        }
        if (msg && msg.type === 'viewerMode') {
            if (ctx.editor && ctx.editor.isReady()) {
                ctx.editor.setEditable(!msg.readOnly);
                sendLog('INFO', `Viewer mode: ${msg.readOnly ? 'ON' : 'OFF'}`);
            }
            if (msg.readOnly) {
                ctx.currentEditorMode = 'viewer';
            } else if (ctx.currentEditorMode === 'viewer') {
                ctx.currentEditorMode = 'live';
            }
            // 只读预演不属于 live / 幻灯片：卡片栏跟着收起 / 恢复
            syncQuickCardsVisibility();
        }
        if (msg && msg.type === 'editorMode') {
            void applyEditorMode(msg.mode as EditorMode);
        }
        if (msg && msg.type === 'settingsChange') {
            if (ctx.editor && ctx.editor.isReady() && msg.settings) {
                ctx.editor.applySettings(msg.settings);
                sendLog(
                    'INFO',
                    `Settings updated: lineNumbers=${msg.settings.lineNumbers}, wordWrap=${msg.settings.wordWrap}, readableLineLength=${msg.settings.readableLineLength}, fontScale=${msg.settings.fontScale}`
                );
            }
            // 幻灯片正文字号跟 live 走：编辑器重配后再读一次当前字号
            ctx.slidesApp?.applySettings();
            // 「选中文字浮动工具栏」开关可能刚被关掉：立即重算显隐
            ctx.selectionToolbar?.refresh();
        }
        // 编辑器标题栏的“显示/隐藏大纲”按钮走这条消息，可见性状态仍由 Webview 持有。
        if (msg && msg.type === 'outlineToggle') {
            ctx.outlinePanel?.toggleVisible();
            sendLog('INFO', `Outline visibility toggled: ${ctx.outlinePanel?.isOutlineVisible()}`);
        }
        if (msg && msg.type === 'imageSaved') {
            handleImageSaved(msg, () => ctx.editor?.getView() ?? null);
        }
        if (msg && msg.type === 'imageSaveError') {
            handleImageSaveError(msg, (m) => ctx.vscode.postMessage(m));
        }
        // 「显示内存占用」命令：收集 webview 统计回发扩展侧
        if (msg && msg.type === 'collectMemoryStats') {
            const view = ctx.editor?.getView();
            ctx.vscode.postMessage({
                type: 'memoryStatsReport',
                stats: collectMemoryStats({
                    docLength: view?.state.doc.length ?? 0,
                    docLines: view?.state.doc.lines ?? 0,
                    mode: ctx.currentEditorMode,
                    mapStats: ctx.mindmapApp ? ctx.mindmapApp.debugStats() : null,
                    slidesStats: ctx.slidesApp ? ctx.slidesApp.debugStats() : null,
                }),
            });
        }
    });

    // Set up message handler with CodeMirror integration callbacks
    const messageHandler = new WebviewMessageHandler({
        onInit: (
            content: string,
            theme: ThemeType,
            documentUri: string,
            searchHistory: SearchHistoryState,
            settings?: LiveWriteMdEditorSettings,
            mode?: EditorMode,
            outlineWidth?: number,
            allSettings?: Record<string, SettingValue>,
            readingPosition?: ReadingPosition,
            viewState?: PersistentViewState
        ): void => {
            // INIT 会重建编辑器 / 换文档：旧选区坐标已经失效，先收工具栏
            ctx.selectionToolbar?.hide();
            void handleInit(
                content,
                theme,
                documentUri,
                searchHistory,
                settings,
                mode,
                outlineWidth,
                allSettings,
                readingPosition,
                viewState
            );
        },
        onUpdate: handleUpdate,
        onThemeChange: handleThemeChange,
        onSettingsChange: (msg) => {
            // 完整设置 → CSS 变量 / 运行时读取
            if (msg.allSettings) settingsState.replaceAll(msg.allSettings);
            // 全局性能监测浮层：档位可能被外部设置 / 迁移改变
            syncPerfMonitor();
            // 导图运行时设置（主题 / 展开层级 / 尺寸等）
            ctx.mindmapApp?.setSettings(readMindmapSettings());
            // 快速卡片（live / 幻灯片）：开关 / 宽度即时生效（关掉再打开会补建实例）
            syncQuickCardsVisibility();
            // 结构化设置（行号 / 换行等）重配置编辑器
            if (msg.settings && ctx.editor?.isReady()) {
                ctx.editor.applySettings(msg.settings);
            }
            // 幻灯片：字号 / 缩放 / 字体族可能刚变化，读完 live 当前字号再重建
            ctx.slidesApp?.applySettings();
            // 浮动工具栏开关 / 主题相关设置变化后重新判一次显隐
            ctx.selectionToolbar?.refresh();
            sendLog('INFO', 'Settings change applied');
        },
        onOpenSettings: () => {
            // registerChangeHandler 时已保存持久化回调，直接打开即可
            settingsPanel.open();
        },
        onSystemFonts: (fonts) => {
            // 扩展宿主枚举的本机字体；设置面板的字体输入框用它做候选列表
            settingsPanel.setSystemFonts(fonts);
        },
    });

    // Register message listener
    sendLog('INFO', 'Registering WebviewMessageHandler listener');
    messageHandler.setup();
    // 折叠 / 导图展开状态：注册防抖持久化与关闭前落盘
    setupViewStatePersistence();
    sendLog('INFO', 'WebviewMessageHandler listener registered');

    // Ctrl+C 保持浏览器 / CodeMirror 的普通复制行为，不再拦截加文件路径
    // （需要带路径时用浮动工具条首个「高级复制」）

    // Set up focus listener to restore ctx.editor focus when webview receives focus
    // This fixes the issue where clicking on webview from outside (e.g., desktop)
    // doesn't properly focus the CodeMirror ctx.editor
    //
    window.addEventListener('focus', () => {
        sendLog('DEBUG', 'Window focus event received');
        // 幻灯片模式下主编辑器是隐藏的（#editor hidden），别把焦点抢过去，
        // 否则页面内的块编辑器会立刻失焦、提交刚点开的编辑
        if (ctx.currentEditorMode === 'slides') {
            sendLog('DEBUG', 'Editor focus restore skipped in slides mode');
            return;
        }
        if (isInteractiveFocusTarget(document.activeElement)) {
            sendLog('DEBUG', 'Editor focus restore skipped for interactive element');
            return;
        }
        if (ctx.editor && ctx.editor.isReady()) {
            ctx.editor.focus();
            sendLog('DEBUG', 'Editor focus restored');
        }
    });

    // Also handle click on the ctx.editor container to ensure focus
    document.addEventListener('click', (event) => {
        const target = event.target as HTMLElement;
        const editorContainer = document.getElementById('editor');
        if (editorContainer && editorContainer.contains(target)) {
            if (isInteractiveFocusTarget(target)) {
                return;
            }

            if (ctx.editor && ctx.editor.isReady()) {
                // Small delay to let CodeMirror handle the click first
                setTimeout(() => {
                    if (isInteractiveFocusTarget(document.activeElement)) {
                        return;
                    }
                    ctx.editor?.focus();
                }, 10);
            }
        }
    });

    // Reload content button
    const reloadBtn = document.getElementById('reload-content');
    if (reloadBtn) {
        reloadBtn.addEventListener('click', () => {
            reloadBtn.classList.add('spinning');
            ctx.vscode.postMessage({ type: 'reloadContent' });
            // Auto-stop spinner after 3s as safety net
            setTimeout(() => reloadBtn.classList.remove('spinning'), 3000);
        });
    }

    // Scroll jump buttons
    const scrollTopBtn = document.getElementById('scroll-top');
    const scrollBottomBtn = document.getElementById('scroll-bottom');
    if (scrollTopBtn) {
        scrollTopBtn.addEventListener('click', () => {
            const scroller = document.querySelector('.cm-scroller');
            if (scroller) {
                scroller.scrollTo({ top: 0, behavior: 'instant' });
            }
        });
    }
    if (scrollBottomBtn) {
        scrollBottomBtn.addEventListener('click', () => {
            const scroller = document.querySelector('.cm-scroller');
            if (scroller) {
                scroller.scrollTo({ top: scroller.scrollHeight, behavior: 'instant' });
            }
        });
    }

    // Notify Extension that Webview is ready to receive messages
    sendReadyWithDiagnostics('initial');
    scheduleReadyRetry(250, 1);
    scheduleReadyRetry(1000, 2);
    scheduleReadyRetry(2500, 3);

    sendLog('INFO', 'READY handshake scheduled');
}
// Register DOMContentLoaded listener
sendLog('INFO', `Registering DOMContentLoaded listener: readyState=${document.readyState}`);
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => runInitializeOnce('DOMContentLoaded', initialize));
} else {
    runInitializeOnce(`readyState-${document.readyState}`, initialize);
}
