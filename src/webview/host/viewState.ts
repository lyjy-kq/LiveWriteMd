/**
 * Webview 侧视图状态：恢复 / 收集 / 防抖上报。
 *
 * 持久化的内容（见 shared/viewState.ts）：
 * - 实时 / 阅读模式的标题章节、列表子项折叠；
 * - 代码块整块收起与块内结构折叠；
 * - 导图节点的展开 / 收起状态。
 *
 * 阅读位置走另一条独立通道（host/readingPosition.ts），两者共用
 * workspaceState 的项目级存储，但字段互不干扰。
 *
 * @module webview/host/viewState
 */

import type { MindMapTreeNode } from '../mindmap/types.js';
import type { MindMapApp } from '../mindmap/mindmapApp.js';
import {
    codeFoldStore,
    foldToggleEffect,
    foldedLinesOf,
    livePreviewInstanceField,
    setCodeFoldStoreChangeListener,
    setFoldLinesChangeListener,
} from '../codemirror/extensions/livePreview/state.js';
import {
    normalizeViewState,
    type PersistentViewState,
} from '../../shared/viewState.js';
import { MESSAGE_TYPES } from '../../shared/messageTypes.js';
import { ctx } from './webviewContext.js';
import { sendLog } from './logForward.js';

/** 状态变化后多久写回扩展侧（毫秒）。 */
const SAVE_DEBOUNCE_MS = 500;

/** INIT 下发的初始视图状态。 */
let initialState: PersistentViewState | null = null;

/** 防抖计时器。 */
let saveTimer: number | null = null;

/** 上次发出的序列化结果（同一个状态不重复上报）。 */
let lastSerialized = '';

/**
 * 最近一次已知的标题 / 列表折叠行号。
 *
 * 源码模式会卸载 live preview 扩展（实例状态随之消失），但持久化状态
 * 不能跟着丢；切回实时 / 阅读时用这份缓存重新落回折叠集合。
 */
let lastKnownFoldedLines: number[] = [];

/**
 * 记下本次 INIT 下发的视图状态。
 *
 * @param state - 扩展侧读取到的视图状态
 */
export function setInitialViewState(state?: PersistentViewState | null): void {
    initialState = normalizeViewState(state);
    lastKnownFoldedLines = initialState?.foldedLines
        ? [...initialState.foldedLines]
        : [];
    // 新文档的初始状态已经写进编辑器的折叠集合，先把基准对齐，
    // 免得页面隐藏时把同一份状态再写一次
    lastSerialized = initialState ? JSON.stringify(initialState) : '';
}

/** 读取本次 INIT 的视图状态（导图实例创建时用来播种展开状态）。 */
export function getInitialViewState(): PersistentViewState | null {
    return initialState;
}

/**
 * 打开文件后把标题 / 列表 / 代码块折叠恢复进主编辑器。
 *
 * 必须在编辑器创建完成之后、进入导图 / 幻灯片模式之前调用：
 * 代码块折叠状态放在共享 store 里，之后创建的导图节点会直接读到。
 */
export function applyPersistedTextFolds(): void {
    const view = ctx.editor?.getView();
    const state = initialState;
    if (!view || !state) return;

    let changed = false;
    if (state.foldedLines && state.foldedLines.length > 0) {
        const folds = foldedLinesOf(view.state);
        for (const line of state.foldedLines) {
            if (line >= 1 && line <= view.state.doc.lines) {
                folds.add(view.state.doc.line(line).from);
                changed = true;
            }
        }
        lastKnownFoldedLines = [...state.foldedLines];
    }
    if (state.codeCollapsed || state.codeFolded) {
        if (state.codeCollapsed) {
            codeFoldStore.collapsed = new Set(state.codeCollapsed);
        }
        if (state.codeFolded) {
            codeFoldStore.folded = new Map(state.codeFolded);
        }
        changed = true;
    }

    if (changed) {
        // 一次重建把标题折叠箭头、代码块隐藏区间一起刷出来
        view.dispatch({ effects: foldToggleEffect.of(null) });
        sendLog(
            'INFO',
            `View state restored: foldedLines=${state.foldedLines?.length ?? 0} ` +
                `codeCollapsed=${state.codeCollapsed?.length ?? 0} ` +
                `codeFolded=${state.codeFolded?.length ?? 0}`
        );
    }
}

/**
 * 切回实时 / 阅读模式后，把缓存的标题 / 列表折叠重新落回新实例。
 *
 * `setMode` 会重建 live preview 扩展，实例里的 foldedLines 是空的；
 * 这里从持久化缓存补回来，避免「源码模式走一圈，标题折叠全没了」。
 */
export function reapplyHeadingFolds(): void {
    const view = ctx.editor?.getView();
    if (!view) return;
    // 只有 live / viewer 才挂实例字段；源码模式下什么都不做
    if (!view.state.field(livePreviewInstanceField, false)) return;
    if (lastKnownFoldedLines.length === 0) return;

    const folds = foldedLinesOf(view.state);
    if (folds.size > 0) return; // 已经有折叠（用户刚操作过），不覆盖
    let changed = false;
    for (const line of lastKnownFoldedLines) {
        if (line >= 1 && line <= view.state.doc.lines) {
            folds.add(view.state.doc.line(line).from);
            changed = true;
        }
    }
    if (changed) {
        view.dispatch({ effects: foldToggleEffect.of(null) });
    }
}

/**
 * 给新建的导图实例播种持久化的展开状态。
 *
 * 只在该文档第一次创建导图实例时调用一次：用户之后在本次会话里改的
 * 展开状态会覆盖持久化记录，不能在每次切模式时重新播种。
 *
 * @param app - 刚创建的导图应用
 */
export function seedMindMapViewState(app: MindMapApp): boolean {
    const state = initialState;
    if (!state) return false;
    const hasMindmapState =
        state.mindmapKnown !== undefined ||
        state.mindmapCollapsed !== undefined ||
        state.mindmapExpanded !== undefined;
    if (!hasMindmapState) return false;
    for (const uid of state.mindmapKnown ?? []) app.knownUids.add(uid);
    for (const uid of state.mindmapCollapsed ?? []) app.collapsedUids.add(uid);
    for (const uid of state.mindmapExpanded ?? []) app.expandedUids.add(uid);
    sendLog(
        'INFO',
        `Mindmap view state seeded: known=${state.mindmapKnown?.length ?? 0} ` +
            `collapsed=${state.mindmapCollapsed?.length ?? 0} ` +
            `expanded=${state.mindmapExpanded?.length ?? 0}`
    );
    return true;
}

/** 递归收集一棵导图树的全部 uid（含收起子树）。 */
function collectTreeUids(tree: MindMapTreeNode | null, out: Set<string>): void {
    if (!tree) return;
    out.add(tree.data.uid);
    for (const child of tree.children) collectTreeUids(child, out);
}

/** 过滤掉已经不在当前树里的 uid，避免持久化表越积越大。 */
function filterUids(
    values: ReadonlySet<string>,
    alive: Set<string>
): string[] {
    return Array.from(values)
        .filter((uid) => alive.has(uid))
        .sort();
}

/**
 * 收集当前所有可持久化的视图状态。
 *
 * 只收集**当前存在**的部分：没打开导图时不下发导图字段，
 * 扩展侧合并时就不会覆盖上次保存的导图状态。
 */
function collectViewState(): PersistentViewState | null {
    const state: PersistentViewState = {};
    let hasField = false;

    const view = ctx.editor?.getView();
    if (view) {
        // 源码模式下实例字段不存在：沿用缓存，别把已有折叠覆盖成空
        if (view.state.field(livePreviewInstanceField, false)) {
            const folds = foldedLinesOf(view.state);
            lastKnownFoldedLines = Array.from(folds)
                .map((pos) => view.state.doc.lineAt(pos).number)
                .sort((a, b) => a - b);
        }
        state.foldedLines = lastKnownFoldedLines;
        state.codeCollapsed = Array.from(codeFoldStore.collapsed).sort(
            (a, b) => a - b
        );
        state.codeFolded = Array.from(codeFoldStore.folded.entries()).sort(
            (a, b) => a[0] - b[0]
        );
        hasField = true;
    }

    const app = ctx.mindmapApp;
    if (app?.currentTree) {
        const alive = new Set<string>();
        collectTreeUids(app.currentTree, alive);
        state.mindmapCollapsed = filterUids(app.collapsedUids, alive);
        state.mindmapKnown = filterUids(app.knownUids, alive);
        state.mindmapExpanded = filterUids(app.expandedUids, alive);
        hasField = true;
    }

    return hasField ? state : null;
}

/** 立即把当前视图状态发给扩展侧（状态没变则跳过）。 */
export function flushViewStateSave(): void {
    if (saveTimer !== null) {
        window.clearTimeout(saveTimer);
        saveTimer = null;
    }
    const state = collectViewState();
    if (!state) return;
    const serialized = JSON.stringify(state);
    if (serialized === lastSerialized) return;
    lastSerialized = serialized;
    ctx.vscode.postMessage({
        type: MESSAGE_TYPES.VIEW_STATE_CHANGE,
        state,
    });
}

/** 安排一次视图状态保存（防抖）。 */
export function scheduleViewStateSave(): void {
    if (saveTimer !== null) return;
    saveTimer = window.setTimeout(() => {
        saveTimer = null;
        flushViewStateSave();
    }, SAVE_DEBOUNCE_MS);
}

/**
 * 注册折叠状态监听与关闭前落盘。
 *
 * 在 main.ts 启动时调用一次。
 */
export function setupViewStatePersistence(): void {
    setFoldLinesChangeListener(scheduleViewStateSave);
    setCodeFoldStoreChangeListener(scheduleViewStateSave);

    // 关闭 / 切走 / 隐藏前把防抖窗口里的最后一次变化落盘。
    // webview 真正卸载后 postMessage 不保证送达，这三条覆盖绝大多数关闭场景。
    window.addEventListener('pagehide', flushViewStateSave);
    window.addEventListener('beforeunload', flushViewStateSave);
    window.addEventListener('blur', flushViewStateSave);
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') flushViewStateSave();
    });
}
