/**
 * Webview 侧阅读位置：滚动回落、防抖上报、打开时恢复。
 *
 * 三种文本模式（live / viewer / source）共用同一个 anchor：
 * 视口顶部行 + 行内比例 + 记录时总行数。模式切换只改渲染，不改文字行，
 * 因此同一份 anchor 在三种模式下都能落回同一段内容。
 *
 * @module webview/host/readingPosition
 */

import {
    normalizeReadingPosition,
    type ReadingPosition,
} from '../../shared/readingPosition.js';
import { MESSAGE_TYPES } from '../../shared/messageTypes.js';
import { ctx } from './webviewContext.js';
import { sendLog } from './logForward.js';

/** 滚动停下多久后写回扩展侧（毫秒）。 */
const SAVE_DEBOUNCE_MS = 400;

/** 待保存的阅读位置。 */
let pendingSave: ReadingPosition | null = null;

/** 保存防抖计时器。 */
let saveTimer: number | null = null;

/** 恢复代次：用户开始操作 / 新的恢复请求会让旧恢复失效。 */
let restoreToken = 0;

/** 当前恢复流程挂上的取消监听清理函数；再次恢复时先摘掉旧的。 */
let activeRestoreCleanup: (() => void) | null = null;

/**
 * 安排一次阅读位置保存（防抖）。
 *
 * @param position - 最新阅读位置
 */
export function scheduleReadingPositionSave(position: ReadingPosition): void {
    const normalized = normalizeReadingPosition(position);
    if (!normalized) {
        return;
    }

    pendingSave = normalized;
    if (saveTimer !== null) {
        return;
    }

    saveTimer = window.setTimeout(() => {
        saveTimer = null;
        flushReadingPositionSave();
    }, SAVE_DEBOUNCE_MS);
}

/**
 * 立即把待保存的阅读位置发给扩展侧。
 *
 * 在切模式、窗口失焦、页面隐藏 / 关闭前调用，避免防抖窗口里的最后
 * 一次滚动因为面板销毁而丢失。
 */
export function flushReadingPositionSave(): void {
    if (saveTimer !== null) {
        window.clearTimeout(saveTimer);
        saveTimer = null;
    }
    if (!pendingSave) {
        return;
    }

    const position = pendingSave;
    pendingSave = null;
    ctx.vscode.postMessage({
        type: MESSAGE_TYPES.READING_POSITION_CHANGE,
        position,
    });
}

/**
 * 打开文件后恢复阅读位置。
 *
 * live 模式里的图片 / Mermaid / 公式会在首帧之后才量出真实高度，
 * 所以这里做几次延迟重试；用户一旦滚动或按键就立即取消，避免把已经
 * 开始阅读的人来回拽。
 *
 * @param position - INIT / 模式切换时拿到的阅读位置
 */
export function restoreReadingPosition(position?: ReadingPosition | null): void {
    const normalized = normalizeReadingPosition(position);
    if (!normalized) {
        return;
    }

    // 同步先落一次：既让位置尽快生效，也立刻打开编辑器的「恢复期不上报」
    // 窗口。否则初始化 / 切模式过程中一次 scrollTop=0 的布局滚动可能已经
    // 排进 rAF，等它执行时把旧位置写回存储。
    ctx.editor?.scrollToReadingPosition(normalized);

    // 上一次恢复可能还没走完，先摘掉它的监听，避免叠加。
    activeRestoreCleanup?.();
    activeRestoreCleanup = null;

    const token = ++restoreToken;
    const events = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

    const cleanup = (): void => {
        for (const event of events) {
            window.removeEventListener(event, cancel, true);
        }
        if (activeRestoreCleanup === cleanup) {
            activeRestoreCleanup = null;
        }
    };

    const cancel = (): void => {
        if (token === restoreToken) {
            restoreToken += 1;
        }
        // 用户开始操作：解除恢复期屏蔽，接下来的 scroll 要正常写回。
        ctx.editor?.clearReadingPositionSuppression();
        cleanup();
    };

    for (const event of events) {
        window.addEventListener(event, cancel, true);
    }
    activeRestoreCleanup = cleanup;

    const apply = (): void => {
        if (token !== restoreToken) {
            return;
        }
        const view = ctx.editor?.getView();
        if (!view) {
            return;
        }
        // 先让 CodeMirror 用当前布局量一次高度，再在下一帧落滚动位置。
        view.requestMeasure();
        window.requestAnimationFrame(() => {
            if (token !== restoreToken) {
                return;
            }
            try {
                ctx.editor?.scrollToReadingPosition(normalized);
            } catch (error) {
                sendLog(
                    'WARN',
                    `Reading position restore skipped: ${
                        error instanceof Error ? error.message : String(error)
                    }`
                );
            }
        });
    };

    // 0ms 先落一次（源码 / viewer 通常首帧就够），后面几次覆盖
    // live 模式的异步 widget 高度变化。
    const delays = [0, 150, 450, 900];
    delays.forEach((delay, index) => {
        window.setTimeout(() => {
            if (token !== restoreToken) {
                return;
            }
            apply();
            if (index === delays.length - 1) {
                cleanup();
            }
        }, delay);
    });

    sendLog(
        'INFO',
        `Reading position restore scheduled: line=${normalized.line} ratio=${normalized.offsetRatio}`
    );
}

// 面板销毁 / 切到后台前把最后一次滚动落盘。webview 的 postMessage 在
// 页面真正卸载后不保证送达，但失焦 / 隐藏这两条路径覆盖了绝大多数关闭场景。
window.addEventListener('pagehide', flushReadingPositionSave);
window.addEventListener('blur', flushReadingPositionSave);
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
        flushReadingPositionSave();
    }
});
