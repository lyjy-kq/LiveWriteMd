/**
 * 阅读位置的扩展侧存储封装。
 *
 * 使用 workspaceState 而不是 globalState：workspaceState 天然按项目隔离，
 * 同一个文件在不同项目里可以有各自的阅读位置；重新打开同一个项目时，
 * 这些记录会一起恢复。
 *
 * 存储结构是一张「文档 URI -> ReadingPosition」的扁平表，每个文件只占
 * 三个数字字段，几十万个文件也不会带来明显体积问题（当前不做淘汰）。
 *
 * @module extension/readingPositionStore
 */

import * as vscode from 'vscode';
import {
    normalizeReadingPosition,
    type ReadingPosition,
} from '../shared/readingPosition.js';

/** 阅读位置表在 workspaceState 中的键名。 */
const STORAGE_KEY = 'liveWriteMd.readingPositions';

/**
 * 读取当前项目内的阅读位置表。
 *
 * @param context - 扩展上下文
 * @returns 文档 URI -> 阅读位置
 */
function readStore(context: vscode.ExtensionContext): Record<string, ReadingPosition> {
    const raw = context.workspaceState.get<unknown>(STORAGE_KEY);
    if (!raw || typeof raw !== 'object') {
        return {};
    }

    // 只保留能通过归一化的记录，旧版本 / 损坏数据自动忽略。
    const store: Record<string, ReadingPosition> = {};
    for (const [uri, value] of Object.entries(raw as Record<string, unknown>)) {
        const position = normalizeReadingPosition(value);
        if (position) {
            store[uri] = position;
        }
    }
    return store;
}

/**
 * 读取某个文件在当前项目里的阅读位置。
 *
 * @param context - 扩展上下文
 * @param uri - 文档 URI
 * @returns 阅读位置；没有记录时返回 undefined
 */
export function getReadingPosition(
    context: vscode.ExtensionContext,
    uri: vscode.Uri
): ReadingPosition | undefined {
    return readStore(context)[uri.toString()];
}

/**
 * 保存某个文件在当前项目里的阅读位置。
 *
 * @param context - 扩展上下文
 * @param uri - 文档 URI
 * @param position - 最新阅读位置
 * @returns workspaceState 写入 Promise
 */
export function saveReadingPosition(
    context: vscode.ExtensionContext,
    uri: vscode.Uri,
    position: ReadingPosition
): Thenable<void> {
    const normalized = normalizeReadingPosition(position);
    if (!normalized) {
        return Promise.resolve();
    }

    const key = uri.toString();
    const store = readStore(context);
    const previous = store[key];
    // 位置没变就不写盘：滚动停下后同一位置可能被连续上报，
    // 每次都序列化整张表没有意义。
    if (
        previous &&
        previous.line === normalized.line &&
        previous.offsetRatio === normalized.offsetRatio &&
        previous.totalLines === normalized.totalLines
    ) {
        return Promise.resolve();
    }

    store[key] = normalized;
    return context.workspaceState.update(STORAGE_KEY, store);
}
