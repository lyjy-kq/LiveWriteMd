/**
 * 代码块折叠相关的小按钮（Widget）。
 *
 * 三个按钮分工：
 * - {@link CodeBlockFoldToggleWidget}：围栏行右上角，整块收起 / 展开；
 * - {@link CodeBlockMoreBarWidget}：整块收起后占据隐藏区的「折叠 N 行」
 *   横条（块级 widget），点一下展开；
 * - {@link CodeFoldToggleWidget}：代码行末尾的结构折叠箭头（函数 / if /
 *   for / class 等），默认透明，悬停该行才显形。
 *
 * 所有按钮都在 mousedown 里 preventDefault + stopPropagation：
 * 折叠不该移动光标，也不该把行切换成源码态（lineForce 那边同样把
 * 这几个类名当成「自带点击语义的 widget」放行）。
 *
 * @module webview/codemirror/extensions/livePreview/widgets/codeFoldWidgets
 */

import { EditorView, WidgetType } from '@codemirror/view';
import { foldToggleEffect } from '../state.js';
import {
    CODE_FOLD_KEEP_LINES,
    codeFoldSelectionAnchor,
    notifyCodeFoldChanged,
    toggleCodeBlockCollapsed,
    toggleCodeFold,
} from '../decor/codeFold.js';

/** 向下的小箭头（展开态）；折叠态用 CSS 旋转成朝右。 */
const CHEVRON_SVG =
    '<svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true">' +
    '<polyline points="3,4.5 6,7.5 9,4.5" fill="none" stroke="currentColor" ' +
    'stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/**
 * 给按钮挂一个「不移动光标、不改选区」的点击处理器。
 *
 * mousedown 只拦截默认行为（光标不移动、编辑器不抢焦点），真正切换放在
 * click 上 —— 与 gutterFold.ts 同一套时序：在 mousedown 里 dispatch 会被
 * CodeMirror 推迟到 mouseup 才应用装饰，表现为「点一下不动、再点一下才变」。
 *
 * @param el - 按钮元素
 * @param onClick - 真正的切换动作
 */
function onFoldButtonMouseDown(el: HTMLElement, onClick: () => void): void {
    el.addEventListener('mousedown', (event: MouseEvent) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
    });
    el.addEventListener('click', (event: MouseEvent) => {
        event.preventDefault();
        event.stopPropagation();
        onClick();
    });
}

/**
 * 给按钮文字做「放不下就只显示数字」的降级。
 *
 * 按编辑器（导图节点 / 幻灯片块）的可见宽度量文字：放不下时把
 * 「折叠 12 行」缩成「12」，避免文字顶出圆角背景或被节点裁掉。
 *
 * @param pill - 按钮根元素
 * @param label - 文字节点（span）
 * @param full - 完整文案
 * @param compact - 只显示数字时的文案
 */
function fitCompactLabel(
    pill: HTMLElement,
    label: HTMLElement,
    full: string,
    compact: string
): void {
    /** 量文字宽度的共享 canvas（不插入 DOM，不会引发布局）。 */
    const measureCanvas = document.createElement('canvas');
    const measure = (text: string): number => {
        const context = measureCanvas.getContext('2d');
        if (!context) return 0;
        const style = getComputedStyle(label);
        context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        return context.measureText(text).width;
    };
    /** 可见宽度取编辑器（节点）宽：mini-CM 的 contentDOM 可能比节点还宽，不能拿它量。 */
    const visibleWidth = (): number => {
        const editor = pill.closest('.cm-editor') as HTMLElement | null;
        const total = editor?.clientWidth ?? pill.parentElement?.clientWidth ?? 0;
        const pillStyle = getComputedStyle(pill);
        const padding =
            (Number.parseFloat(pillStyle.paddingLeft) || 0) +
            (Number.parseFloat(pillStyle.paddingRight) || 0);
        return Math.max(0, total - padding - 2);
    };
    /** 上次测量的可见宽度：只在宽度变化时重测，避免文字变短→变长来回触发。 */
    let lastWidth = -1;
    const check = (): void => {
        if (!pill.isConnected) return;
        const width = visibleWidth();
        if (width === lastWidth) return;
        lastWidth = width;
        // 文案放不下就只留数字
        label.textContent = measure(full) > width ? compact : full;
    };
    // 首次挂载时量一次；面板宽度变化后再量（只在还没降级时）
    requestAnimationFrame(check);
    const observer = new ResizeObserver(() => {
        if (!pill.isConnected) {
            observer.disconnect();
            return;
        }
        check();
    });
    const target =
        (pill.closest('.cm-editor') as HTMLElement | null) ??
        pill.parentElement ??
        pill;
    observer.observe(target);
}

/**
 * 执行一次折叠状态修改并 dispatch。
 *
 * 修改完立刻检查光标是否被新折叠藏起来了：是就把光标挪到围栏行首。
 * 必须在 mutate 之后、dispatch 之前算，因为隐藏区间是由新的折叠状态决定的。
 *
 * @param view - 编辑器视图
 * @param mutate - 修改折叠状态的同步回调
 */
function applyFoldChange(view: EditorView, mutate: () => void): void {
    mutate();
    const anchor = codeFoldSelectionAnchor(
        view.state,
        view.state.selection.main.head
    );
    view.dispatch({
        effects: foldToggleEffect.of(null),
        ...(anchor !== null ? { selection: { anchor } } : {}),
    });
    // 主编辑器 / 其它导图节点读的是同一份共享状态，这里统一刷新
    notifyCodeFoldChanged(view);
}

/**
 * 围栏行右上角的「整块收起 / 展开」按钮。
 */
export class CodeBlockFoldToggleWidget extends WidgetType {
    /**
     * @param collapsed - 当前是否处于整块收起态
     * @param fenceLineNumber - 围栏行号（源文档 1-based，折叠状态的 key）
     * @param endFenceLineNumber - 结束围栏行号（源文档 1-based）
     */
    constructor(
        private readonly collapsed: boolean,
        private readonly fenceLineNumber: number,
        private readonly endFenceLineNumber: number
    ) {
        super();
    }

    eq(other: CodeBlockFoldToggleWidget): boolean {
        return (
            this.collapsed === other.collapsed &&
            this.fenceLineNumber === other.fenceLineNumber &&
            this.endFenceLineNumber === other.endFenceLineNumber
        );
    }

    ignoreEvent(): boolean {
        return true;
    }

    toDOM(view: EditorView): HTMLElement {
        const btn = document.createElement('span');
        btn.className =
            'cm-md-codeblock-fold-toggle' + (this.collapsed ? ' is-folded' : '');
        btn.innerHTML = CHEVRON_SVG;
        btn.title = this.collapsed
            ? '展开代码块'
            : `收起代码块（保留前 ${CODE_FOLD_KEEP_LINES} 行）`;
        btn.setAttribute('aria-label', btn.title);
        onFoldButtonMouseDown(btn, () => {
            applyFoldChange(view, () =>
                toggleCodeBlockCollapsed(
                    this.fenceLineNumber,
                    this.endFenceLineNumber
                )
            );
        });
        return btn;
    }
}

/**
 * 整块收起后占据隐藏区的「折叠 N 行」横条（块级 widget，点击展开）。
 */
export class CodeBlockMoreBarWidget extends WidgetType {
    /**
     * @param hiddenLines - 被隐藏的内容行数
     * @param fenceLineNumber - 围栏行号（源文档 1-based，折叠状态的 key）
     * @param endFenceLineNumber - 结束围栏行号（源文档 1-based）
     */
    constructor(
        private readonly hiddenLines: number,
        private readonly fenceLineNumber: number,
        private readonly endFenceLineNumber: number
    ) {
        super();
    }

    eq(other: CodeBlockMoreBarWidget): boolean {
        return (
            this.hiddenLines === other.hiddenLines &&
            this.fenceLineNumber === other.fenceLineNumber &&
            this.endFenceLineNumber === other.endFenceLineNumber
        );
    }

    /** 首次挂载前的高度估值：约一行代码的高度，量到真实值后会覆盖。 */
    get estimatedHeight(): number {
        return 24;
    }

    ignoreEvent(): boolean {
        return true;
    }

    toDOM(view: EditorView): HTMLElement {
        const btn = document.createElement('div');
        btn.className = 'cm-md-codeblock-more-bar';
        const label = document.createElement('span');
        label.className = 'cm-md-codeblock-more-label';
        label.textContent = `折叠 ${this.hiddenLines} 行`;
        btn.appendChild(label);
        btn.title = `已折叠 ${this.hiddenLines} 行，点击展开`;
        fitCompactLabel(
            btn,
            label,
            `折叠 ${this.hiddenLines} 行`,
            String(this.hiddenLines)
        );
        onFoldButtonMouseDown(btn, () => {
            applyFoldChange(view, () =>
                toggleCodeBlockCollapsed(
                    this.fenceLineNumber,
                    this.endFenceLineNumber
                )
            );
        });
        return btn;
    }
}

/**
 * 代码行末尾的结构折叠箭头（函数体 / if / for / class ...）。
 */
export class CodeFoldToggleWidget extends WidgetType {
    /**
     * @param keyLineNumber - 折叠起始行号（源文档 1-based，折叠状态的 key）
     * @param endLineNumber - 被隐藏的末行行号（源文档 1-based）
     * @param folded - 当前是否已经折叠
     * @param hiddenLines - 这个折叠会隐藏的行数
     */
    constructor(
        private readonly keyLineNumber: number,
        private readonly endLineNumber: number,
        private readonly folded: boolean,
        private readonly hiddenLines: number
    ) {
        super();
    }

    eq(other: CodeFoldToggleWidget): boolean {
        return (
            this.keyLineNumber === other.keyLineNumber &&
            this.endLineNumber === other.endLineNumber &&
            this.folded === other.folded &&
            this.hiddenLines === other.hiddenLines
        );
    }

    ignoreEvent(): boolean {
        return true;
    }

    toDOM(view: EditorView): HTMLElement {
        const btn = document.createElement('span');
        btn.className = 'cm-md-codefold-toggle' + (this.folded ? ' is-folded' : '');
        btn.innerHTML = CHEVRON_SVG;
        if (this.folded) {
            const label = document.createElement('span');
            label.className = 'cm-md-codefold-count';
            btn.appendChild(label);
            fitCompactLabel(
                btn,
                label,
                `${this.hiddenLines} 行`,
                String(this.hiddenLines)
            );
        }
        btn.title = this.folded
            ? `展开（已折叠 ${this.hiddenLines} 行）`
            : `折叠这段（${this.hiddenLines} 行）`;
        onFoldButtonMouseDown(btn, () => {
            applyFoldChange(view, () =>
                toggleCodeFold(this.keyLineNumber, this.endLineNumber)
            );
        });
        return btn;
    }
}
