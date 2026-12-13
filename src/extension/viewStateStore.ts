/**
 * 视图状态（折叠 / 导图展开）的扩展侧存储封装。
 *
 * 和阅读位置同一套口径：使用 workspaceState，按项目隔离；关闭项目后
 * 记录仍在，重新打开同一个文件时恢复。
 *
 * 存储结构是「文档 URI -> PersistentViewState」的扁平表。消息层传来的是
 * **部分更新**（例如这次没进导图，就不带导图字段），这里与已有记录合并，
 * 不会把没涉及的部分清空。
 *
 * @module extension/viewStateStore
 */

import * as vscode from 'vscode';
import {
    normalizeViewState,
    type PersistentViewState,
} from '../shared/viewState.js';

/** 视图状态表在 workspaceState 中的键名。 */
const STORAGE_KEY = 'liveWriteMd.fileViewStates';

/**
 * 读取当前项目内的视图状态表。
 *
 * @param context - 扩展上下文
 * @returns 文档 URI -> 视图状态
 */
function readStore(context: vscode.ExtensionContext): Record<string, PersistentViewState> {
    const raw = context.workspaceState.get<unknown>(STORAGE_KEY);
    if (!raw || typeof raw !== 'object') return {};

    const store: Record<string, PersistentViewState> = {};
    for (const [uri, value] of Object.entries(raw as Record<string, unknown>)) {
        const state = normalizeViewState(value);
        if (state) store[uri] = state;
    }
    return store;
}

/**
 * 读取某个文件在当前项目里的视图状态。
 *
 * @param context - 扩展上下文
 * @param uri - 文档 URI
 * @returns 视图状态；没有记录时返回 undefined
 */
export function getViewState(
    context: vscode.ExtensionContext,
    uri: vscode.Uri
): PersistentViewState | undefined {
    return readStore(context)[uri.toString()];
}

/**
 * 合并保存某个文件的视图状态。
 *
 * @param context - 扩展上下文
 * @param uri - 文档 URI
 * @param state - 最新状态（只覆盖传入的字段）
 * @returns workspaceState 写入 Promise
 */
export function saveViewState(
    context: vscode.ExtensionContext,
    uri: vscode.Uri,
    state: PersistentViewState
): Thenable<void> {
    const normalized = normalizeViewState(state);
    if (!normalized) return Promise.resolve();

    const key = uri.toString();
    const store = readStore(context);
    const merged: PersistentViewState = { ...store[key], ...normalized };
    // 状态没变就不写盘：滚动 / 失焦 / 切模式都会触发一次上报
    if (JSON.stringify(store[key] ?? null) === JSON.stringify(merged)) {
        return Promise.resolve();
    }

    store[key] = merged;
    return context.workspaceState.update(STORAGE_KEY, store);
}
