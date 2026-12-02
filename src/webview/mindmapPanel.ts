/**
 * 独立导图面板（WebviewPanel）的轻量入口（设计文档 §3.2）。
 *
 * 与主编辑器 webview（main.ts）共用同一条消息协议：
 * 扩展侧 READY 握手后下发 INIT，之后通过 UPDATE 同步外部改动、
 * SETTINGS_CHANGE / THEME_CHANGE 同步设置与明暗。
 *
 * 区别：面板不挂 CodeMirror，导图编辑产生的新全文直接通过 CONTENT_CHANGE
 * 发回扩展侧（不存在 CM 撤销栈，撤销由 VS Code 文档 undo 承担）。
 */

import { MindMapApp } from './mindmap/mindmapApp.js';
import {
    SelectionToolbar,
    type SelectionToolbarTarget,
} from './editing/selectionToolbar.js';
import { withPathPrefix } from './editing/documentClipboard.js';
import { settingsState } from './settings/settingsState.js';
import {
    setPerfSnapshotProvider,
    syncPerfMonitor,
} from './perf/perfMonitor.js';
import { MESSAGE_TYPES } from '../shared/messageTypes.js';
import { getDefaultSettings, type SettingValue } from '../shared/settings/index.js';
import type { MindMapRuntimeSettings } from './mindmap/types.js';
import type { ThemeType } from '../shared/types.js';

/** VS Code 注入的 webview API（每个 webview 只能 acquire 一次）。 */
interface VsCodeApi {
    postMessage(message: unknown): void;
    getState(): unknown;
    setState(state: unknown): void;
}
declare function acquireVsCodeApi(): VsCodeApi;

const vscode = acquireVsCodeApi();

/** 收到的消息（只按本面板需要的字段宽松解析）。 */
interface IncomingMessage {
    type?: string;
    content?: string;
    theme?: ThemeType;
    documentUri?: string;
    documentRelativePath?: string;
    allSettings?: Record<string, SettingValue>;
}

/**
 * 从 allSettings 抽取导图三项运行时设置，缺失时回落 schema 默认值。
 *
 * @param all INIT / settingsChange 下发的完整设置
 * @returns 导图运行时设置
 */
function readMindmapSettings(
    all: Record<string, SettingValue> | undefined
): MindMapRuntimeSettings {
    const defaults = getDefaultSettings();
    const pick = (key: string): SettingValue => all?.[key] ?? defaults[key];
    const expandLevel = Number(pick('mindmapDefaultExpandLevel'));
    const codeWidth = Number(pick('mindmapCodeWidth'));
    return {
        mindmapTheme: String(pick('mindmapTheme') || 'auto'),
        mindmapDefaultExpandLevel: Number.isFinite(expandLevel) ? expandLevel : 2,
        // 顺带补齐尺寸类设置（此前面板只取三项，靠 CSS 回落兜底）
        mindmapNodeMaxWidth: Number(pick('mindmapNodeMaxWidth')) || 20,
        mindmapNodeMaxLines: Number(pick('mindmapNodeMaxLines')) || 3,
        mindmapCodeWidth: Number.isFinite(codeWidth) ? codeWidth : 60,
        // 手势期清晰度优先：默认关闭
        mindmapGestureCrisp: Boolean(pick('mindmapGestureCrisp')),
        // 内链箭头层：默认开启
        mindmapInternalLinks: Boolean(pick('mindmapInternalLinks')),
        // 快速卡片：开关 + 宽高（0 视为没读到，回退 schema 默认值）
        quickCardEnabled: Boolean(pick('quickCardEnabled')),
        quickCardWidth: Number(pick('quickCardWidth')) || 280,
    };
}

/**
 * 从文档 URI 推导文件名（不含扩展名），作为导图虚拟根文本。
 *
 * @param uri 文档 URI
 * @returns 去扩展名后的文件名
 */
function fileNameFromUri(uri: string): string {
    try {
        const withoutQuery = decodeURIComponent(uri.split('?')[0] ?? uri);
        const base = withoutQuery.split(/[\\/]/).pop() ?? '';
        return base.replace(/\.(md|markdown)$/i, '');
    } catch {
        const fallback = uri.split(/[\\/]/).pop() ?? '';
        return fallback.replace(/\.(md|markdown)$/i, '');
    }
}

/** 把错误上报给扩展侧弹提示，避免面板静默失败。 */
function reportError(error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    const stack = error instanceof Error ? error.stack : undefined;
    vscode.postMessage({ type: MESSAGE_TYPES.ERROR, message, stack });
}

const host = document.getElementById('mindmap') as HTMLElement | null;

/** 导图应用（INIT 时惰性创建，之后复用）。 */
let app: MindMapApp | null = null;
/** 当前明暗主题，auto 配色跟随它。 */
let currentTheme: ThemeType = 'dark';
/** 当前文件名（虚拟根文本）。 */
let currentFileName = '';
/** 当前文档相对路径（「高级复制」首行使用）。 */
let currentRelativePath = '';
/** 当前全文：性能浮层要报「行 / KB」，面板没有 CM 只能自己留一份。 */
let currentContent = '';
/** 选中文字浮动工具栏（独立面板同样要有格式 + 拆分入口）。 */
let selectionToolbar: SelectionToolbar | null = null;

/** 面板里可以放心做行内格式的节点类型（与 mindmapApp 的 TEXT_NODE_KINDS 同口径）。 */
const PANEL_INLINE_KINDS = new Set(['heading', 'list', 'para', 'quote']);

// 独立面板也是「一个打开的文件」：把导图指标 + 文档大小交给全局性能浮层。
setPerfSnapshotProvider(() => {
    const lines = currentContent ? currentContent.split('\n').length : 0;
    const kb = Math.round(currentContent.length / 102.4) / 10;
    const base = `导图 · 行 ${lines} · ${kb}KB`;
    const stats = app?.debugStats();
    if (!stats) return { line: base, raw: { mode: 'mindmap', lines } };
    return {
        line: `${base} · 节点 ${stats.nodes}/${stats.mounted} · 队列 ${stats.queue}`,
        raw: { mode: 'mindmap', lines, ...stats },
        createdTotal: Number(stats.createdTotal) || 0,
    };
});

/**
 * 惰性创建导图应用。面板没有 CM 实例，onEdit 直接发 CONTENT_CHANGE。
 *
 * @returns 导图应用实例；容器缺失时返回 null
 */
function ensureApp(): MindMapApp | null {
    if (app) return app;
    if (!host) {
        reportError(new Error('Mind map panel host element #mindmap is missing'));
        return null;
    }
    app = new MindMapApp(host, {
        onEdit: (newFullText: string) => {
            vscode.postMessage({ type: MESSAGE_TYPES.CONTENT_CHANGE, content: newFullText });
        },
        // Ctrl+S：带上全文强制写回并保存（扩展侧不会被同步防环跳过）
        onSave: (newFullText: string) => {
            vscode.postMessage({ type: MESSAGE_TYPES.SAVE_DOCUMENT, content: newFullText });
        },
        // 迭代 N8：面板没有隐藏 CM，撤销/重做经 extension 走文档 undo/redo
        onUndo: () => {
            vscode.postMessage({ type: 'mindmapUndoRedo', kind: 'undo' });
        },
        onRedo: () => {
            vscode.postMessage({ type: 'mindmapUndoRedo', kind: 'redo' });
        },
        // 迭代 N3：导图导出 → extension 存盘
        onExport: (payload) => {
            vscode.postMessage({ type: 'saveMindmapExport', ...payload });
        },
        // 画布上改的设置（拖动快速卡片左边界 = quickCardWidth）：本地
        // settingsState 同步 + 走 UPDATE_SETTING 落盘（扩展侧会再广播回来）
        onPersistSetting: (key, value) => {
            settingsState.set(key, value);
            vscode.postMessage({ type: MESSAGE_TYPES.UPDATE_SETTING, key, value });
        },
    });
    app.setTheme(currentTheme);
    ensureSelectionToolbar();
    return app;
}

/**
 * 独立面板的选中文字工具栏。
 *
 * 旧节点菜单里的「拆分」已经移除，没有这条工具栏的话独立导图面板
 * 会失去拆分入口（子节点 / 兄弟节点两个按钮都在这里）；
 * 与主编辑器 webview 共用同一个组件的实现。
 */
function ensureSelectionToolbar(): void {
    if (selectionToolbar) return;
    selectionToolbar = new SelectionToolbar({
        resolveTarget: (): SelectionToolbarTarget | null => {
            const instance = app;
            const session = instance?.editSession;
            if (!instance || !session || session.display.destroyed) return null;
            const inline = PANEL_INLINE_KINDS.has(session.kind);
            return {
                view: session.display.view,
                mode: 'mindmap',
                allowInline: inline,
                allowBlockOps: false,
                allowLinkEditing: false,
                showSplit: true,
                canSplit: () => inline && Boolean(instance.splitCapture),
                onSplit: (placement) => {
                    const capture = instance.splitCapture;
                    if (capture) instance.splitSelection(capture, placement);
                    selectionToolbar?.hide();
                },
            };
        },
        isEnabled: () => settingsState.getBoolean('selectionToolbar'),
        // 面板没有主 webview 的剪贴板 relay，交给扩展宿主写系统剪贴板
        onCopy: (text) => vscode.postMessage({ type: 'copyToClipboard', text }),
        // 高级复制：首行带上当前文档相对路径
        onCopyWithPath: (text) =>
            vscode.postMessage({
                type: 'copyToClipboard',
                text: withPathPrefix(text, currentRelativePath),
            }),
    });
}

window.addEventListener('message', (event: MessageEvent) => {
    const msg = event.data as IncomingMessage | undefined;
    if (!msg?.type) return;
    try {
        if (msg.type === MESSAGE_TYPES.INIT) {
            currentTheme = msg.theme ?? 'dark';
            currentFileName = fileNameFromUri(String(msg.documentUri ?? ''));
            currentRelativePath = String(msg.documentRelativePath ?? '');
            currentContent = String(msg.content ?? '');
            // 面板没有主编辑器那套初始化，字体 / 颜色等 CSS 变量要自己落到
            // :root，否则「英文字体 / 中文字体」等设置在这个独立窗口里不生效。
            settingsState.replaceAll(msg.allSettings ?? {});
            // 全局性能浮层：设置一到就挂上（off 时什么都不做）
            syncPerfMonitor();
            const instance = ensureApp();
            if (!instance) return;
            instance.setSettings(readMindmapSettings(msg.allSettings));
            instance.setDocument(String(msg.content ?? ''), currentFileName);
            // 面板 webview 在后台创建时容器尺寸可能为 0，就绪并激活后再 fit 一次
            void instance.whenReady().then(() => instance.setActive(true));
        } else if (msg.type === MESSAGE_TYPES.UPDATE) {
            currentContent = String(msg.content ?? '');
            app?.setDocument(currentContent, currentFileName);
        } else if (msg.type === MESSAGE_TYPES.THEME_CHANGE) {
            if (msg.theme) {
                currentTheme = msg.theme;
                app?.setTheme(currentTheme);
            }
        } else if (msg.type === MESSAGE_TYPES.SETTINGS_CHANGE) {
            if (msg.allSettings) settingsState.replaceAll(msg.allSettings);
            syncPerfMonitor();
            app?.setSettings(readMindmapSettings(msg.allSettings));
        }
    } catch (error) {
        reportError(error);
    }
});

// 握手：扩展侧收到 READY 后下发 INIT
vscode.postMessage({ type: MESSAGE_TYPES.READY });
