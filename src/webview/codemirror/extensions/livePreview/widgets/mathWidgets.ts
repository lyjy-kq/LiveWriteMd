/**
 * Live Preview Widget（从 widgets.ts 拆出）：数学公式 widget：行内 + 块级
 *（含 mathScaleCache、盒宽高测量与尺寸变化后的重新适配）。
 *
 * @module webview/codemirror/extensions/livePreview/mathWidgets
 */

import { EditorView, WidgetType } from '@codemirror/view';

// =============================================================================
// Math Widgets (KaTeX)
// =============================================================================

import katex from 'katex';
// KaTeX 样式注入与字符串渲染统一放在 mathRender.ts，表格单元格那边的公式
// 走的是同一个入口，样式只注入一次。
import { ensureKatexCss } from '../math/mathRender.js';
// 公式外框的 padding / border：和 stylesChrome 里的 CSS 同源，
// 主编辑器里算「可用宽高」时要把它们扣掉。
import {
    MATH_BLOCK_BORDER_PX,
    MATH_BLOCK_MAX_LINES,
    MATH_BLOCK_MIN_LINES,
    MATH_BLOCK_PAD_X_EM,
    MATH_BLOCK_PAD_Y_PX,
} from '../math/mathMetrics.js';
// 「只读显示态」小文档标记：导图节点 / 幻灯片块的 mini-CM 走这个分支，
// 它们的字号 / 行高由所在容器决定，和主编辑器不是一套口径。
import { livePreviewDisplayOnly } from '../state.js';

/**
 * 点击公式时，把光标放到「点击处对应的源码字符」上，从而切到文本模式。
 *
 * 为什么必须自己接管：公式是整段**替换**成 widget 的，而 `WidgetType.ignoreEvent`
 * 默认对所有事件返回 true（编辑器一律忽略 widget 里面的事件），所以点公式既不会
 * 移动光标、也不会展开源码——这就是「点公式没反应」的原因。
 *
 * 位置**由构造方传进来**（sourceFrom / sourceTo 是公式原文的准确区间），不去猜：
 * 早先的写法是拿 `posAtDOM(host, 0)` 当起点、再用 `indexOf(tex)` 往后找，
 * 多行公式一带缩进、或者块级 widget 的位置落在别处，就找不到、光标落到公式外面，
 * 表现就是「点中间没反应」。
 *
 * @param view - 当前编辑器视图
 * @param host - 公式 widget 的根节点
 * @param tex - 公式源码（不含定界符）
 * @param sourceFrom - 公式源码在文档里的起点
 * @param sourceTo - 公式源码在文档里的终点
 * @param event - 触发定位的鼠标事件
 */
function placeMathCaret(
    view: EditorView,
    host: HTMLElement,
    tex: string,
    sourceFrom: number,
    sourceTo: number,
    event: MouseEvent
): void {
    // 只读模式（Viewer）只让 CM6 照常处理，不动光标
    if (!view.state.facet(EditorView.editable)) return;

    const doc = view.state.doc;
    if (sourceFrom < 0 || sourceTo > doc.length || sourceFrom >= sourceTo) return;

    const rect = host.getBoundingClientRect();
    const ratioX = rect.width > 0 ? (event.clientX - rect.left) / rect.width : 0;
    const ratioY = rect.height > 0 ? (event.clientY - rect.top) / rect.height : 0;

    // 多行公式：先按纵向比例选出第几行，再在那一行里按横向比例选字符
    const lines = tex.split('\n');
    const lineIndex = Math.max(0, Math.min(lines.length - 1, Math.round(ratioY * (lines.length - 1))));
    let offset = 0;
    for (let i = 0; i < lineIndex; i++) offset += lines[i].length + 1;
    offset += Math.round(ratioX * lines[lineIndex].length);

    // 落在公式区间内，别越界跑到别的段落上去
    const pos = Math.max(sourceFrom, Math.min(sourceTo, sourceFrom + offset));
    view.dispatch({ selection: { anchor: pos } });
    view.focus();
}

/**
 * Widget that renders an inline math expression ($...$).
 */
export class InlineMathWidget extends WidgetType {
    /**
     * @param tex - 公式源码（不含定界符）
     * @param sourceFrom - 公式源码在文档里的起点
     * @param sourceTo - 公式源码在文档里的终点
     */
    constructor(
        private tex: string,
        private sourceFrom: number,
        private sourceTo: number
    ) {
        super();
    }

    eq(other: InlineMathWidget): boolean {
        return (
            this.tex === other.tex &&
            this.sourceFrom === other.sourceFrom &&
            this.sourceTo === other.sourceTo
        );
    }

    toDOM(view: EditorView): HTMLElement {
        const span = document.createElement('span');
        span.className = 'cm-md-math-inline';
        // 点击公式 → 光标落在点击处 → 这一行进入文本模式（显示 $...$ 源码）
        span.addEventListener('mousedown', (event: MouseEvent) => {
            if (event.button !== 0) return;
            event.preventDefault();
            event.stopPropagation();
            placeMathCaret(view, span, this.tex, this.sourceFrom, this.sourceTo, event);
        });
        try {
            ensureKatexCss();
            katex.render(this.tex, span, {
                throwOnError: false,
                output: 'htmlAndMathml',
            });
        } catch (e) {
            console.error('[LiveWriteMD] InlineMath KaTeX render error:', e, 'tex:', this.tex);
        }
        return span;
    }
}

// =============================================================================
// 块级公式：高度随公式自适应（1~3 行）+ 只缩不放
// =============================================================================

/**
 * 公式的首选字号（相对正文基准字号）。
 *
 * 1em 时 KaTeX 自己还会乘 1.21，实际字形已经比正文大两成，正好是公式该有的
 * 观感。只有超宽 / 超过 3 行时才往下缩，**不再为了「填满 3 行」放大单行公式**
 * —— 那正是渲染后上下各空一行、字号忽大忽小的根源。
 */
const MATH_BLOCK_PREFERRED_SCALE = 1;

/**
 * 行数判断的容差：内容高度略超一行（例如 1.08 行）仍按一行算。
 *
 * 公式的字形盒天然比正文行高松一点；不留余量的话，普通单行公式会被判成两行。
 * 外框是 `height: auto`（CSS 里只有 min/max-height），多出来的这一点点高度
 * 不会被裁掉，所以容差只影响行数估算，不影响观感。
 */
const MATH_LINE_TOLERANCE = 0.1;

/**
 * 公式缩放比例缓存：key 是「可用宽 + 高度预算 + 基准字号 + 公式源码」
 * （见 mathScaleKey）。
 *
 * 量自然尺寸必须等元素挂进 DOM（toDOM 里量不到），所以第一次渲染是
 * 「先按首选字号挂上、下一帧量完再决定要不要缩」。存下来之后，主编辑器里
 * 同一个公式再渲染就可以同步套缓存，首帧就是缩好的，不会闪；mini-CM 在
 * 下一帧按真实盒宽高查缓存。
 */
const mathScaleCache = new Map<string, number>();

/**
 * 公式的自然尺寸缓存：key 是「基准字号 + 公式源码」（见 mathNaturalKey）。
 *
 * 存的是**首选字号下**的宽高。缩放比例 = min(1, 可用宽 / 自然宽,
 * 高度预算 / 自然高)，保存比例的同时把自然宽高一并存下来：命中比例缓存时
 * 就不用再量，ResizeObserver 重新适配时也能拿到基准尺寸。
 */
const mathNaturalSizeCache = new Map<string, { width: number; height: number }>();

/**
 * 公式最终占几行正文（1~3）的缓存：key 与自然尺寸相同。
 *
 * 视口外的块由 CM 按 `estimatedHeight` 估高，多估几行滚动条就会跳；
 * 量过一次之后把真实行数记下来，后续同一条公式在视口外也能估准。
 */
const mathLinesCache = new Map<string, number>();

/** 缓存条目上限：公式缓存本来就小，超了整表清掉即可。 */
const MATH_CACHE_LIMIT = 200;

/** 内存统计用：公式缩放相关缓存条目数。 */
export function mathScaleCacheSize(): number {
    return mathScaleCache.size + mathNaturalSizeCache.size + mathLinesCache.size;
}

/**
 * 写缓存。条目太多时整表清空 —— 长文档里公式多、宽度又各不相同，
 * 不做上限的话缓存会无限增长；公式缓存重建成本很低，清空无所谓。
 *
 * @param cache - 目标缓存
 * @param key - 缓存 key
 * @param value - 缓存值
 */
function putMathCache<T>(cache: Map<string, T>, key: string, value: T): void {
    if (cache.size > MATH_CACHE_LIMIT) cache.clear();
    cache.set(key, value);
}

/**
 * 正文的字号（px）。
 *
 * `.cm-content` 的 font-size 就是 `.cm-content` 那条规则算出来的
 * `--livewritemd-editor-font-size × --livewritemd-font-scale`，这里照抄一遍 ——
 * 只用在「连正文行都还没有」的首次构建里给行高兜底。
 *
 * @returns 正文字号（px），两个变量都读不到时按主题默认的 14px
 */
function contentFontSizePx(): number {
    const root = getComputedStyle(document.documentElement);
    const base = Number.parseFloat(root.getPropertyValue('--livewritemd-editor-font-size'));
    const scale = Number.parseFloat(root.getPropertyValue('--livewritemd-font-scale'));
    return Number.isFinite(base) ? base * (Number.isFinite(scale) ? scale : 1) : 14;
}

/**
 * 正文的行高（px）。
 *
 * 三级来源，越靠前越准：
 * 1. 页面上已经有正文行 —— 量它的计算行高（行高是用户可配的，量出来的最准）；
 * 2. 还没有（视图**首次构建**时一行都没有）—— 按 CSS 里用的同一个变量现算：
 *    `--livewritemd-line-height` 是 `1.7em` 这种带 em 的写法时乘上正文字号，
 *    写成 `22px` 时直接用；
 * 3. 变量也读不到 —— 字号 × 1.7，即主题里那个兜底值。
 *
 * @returns 行高（px）
 */
function mathLineHeightPx(): number {
    const line = document.querySelector('#editor .cm-line');
    if (line) {
        const measured = Number.parseFloat(getComputedStyle(line).lineHeight);
        if (Number.isFinite(measured) && measured > 0) return measured;
    }
    const raw = getComputedStyle(document.documentElement)
        .getPropertyValue('--livewritemd-line-height')
        .trim();
    const value = Number.parseFloat(raw);
    if (Number.isFinite(value) && value > 0) {
        return raw.endsWith('px') ? value : value * contentFontSizePx();
    }
    return contentFontSizePx() * 1.7;
}

/**
 * 块级公式的高度预算（px）= 最大行数 × 正文行高。
 *
 * 用途：**视口外的高度估算**（`estimatedHeight`），以及主编辑器里算缩放
 * 可用高度（要再扣掉上下边框 / 内边距，见 fitMathToBox）。真实高度并不等于
 * 它 —— CSS 里外框是 `height: auto`，只在 1 行和 3 行之间夹一个范围。
 *
 * 导图节点 / 幻灯片块不能用它：那边的字号、行高由节点 / 块容器决定
 * （幻灯片会按块覆盖 `--livewritemd-editor-font-size`），要用真实盒宽高量。
 *
 * **别拿它去写行内 style 的高度**：首次构建时 `.cm-line` 还不存在，
 * 行高只能猜，猜错的值会被 CM 连同 DOM 一起缓存住（widget.eq 为真时 DOM
 * 复用、toDOM 不再跑），框就会一直比正文矮/高一截。
 *
 * @returns 高度预算（px）
 */
function mathBlockMaxHeightPx(): number {
    return MATH_BLOCK_MAX_LINES * mathLineHeightPx();
}

/**
 * 缩放缓存的 key：可用宽度 + 高度预算 + 基准字号 + 公式源码。
 *
 * 比例本身 = min(1, 高度预算 / 自然高, 可用宽 / 自然宽)，都随基准字号等比
 * 变化时结果不变；但不同容器的行高倍率、可用宽度可能不同（同一高度预算对应
 * 不同基准字号），把基准字号一起放进 key，避免不同模式之间串用比例。
 *
 * @param availW - 外框内容区宽度（px）
 * @param availH - 高度预算（px；最大行数 × 行高 − 上下装饰）
 * @param baseFont - 公式所在上下文的基准字号（px）
 * @param tex - 公式源码
 * @returns 缓存 key
 */
function mathScaleKey(availW: number, availH: number, baseFont: number, tex: string): string {
    return `${Math.round(availW)}|${Math.round(availH)}|${Math.round(baseFont * 10)}|${tex}`;
}

/**
 * 自然尺寸缓存的 key：只跟基准字号与公式源码有关，和容器可用尺寸无关。
 *
 * @param baseFont - 量自然尺寸时的基准字号（px）
 * @param tex - 公式源码
 * @returns 缓存 key
 */
function mathNaturalKey(baseFont: number, tex: string): string {
    return `${Math.round(baseFont * 10)}|${tex}`;
}

// =============================================================================
// 可用宽度：公式不只要装进 3 行的高度预算，还不能超出正文 / 节点的左右边界
// =============================================================================

/**
 * 公式外框内容区的可用宽度（px）。
 *
 * **不能读外框自己的 `clientWidth`**：外框是 `width: fit-content`（按公式收紧
 * 成一张卡片），缩放之后它会跟着公式一起变窄；再拿它当上限，下一轮
 * ResizeObserver 回调就会把「已经缩过的宽度」当成容器上限，形成越缩越小的
 * 反馈。必须读**外层容器**能给的宽度。三类容器的口径：
 *
 * - 导图节点按内容量尺寸，只能守 CSS 上限 `.lwm-node-math { max-width: 30em }`
 *   （展开态 none = 不限）；
 * - 快速卡片是定宽的，直接用卡片宽度；
 * - 主编辑器 / 幻灯片的父级是 `.cm-line`，它的内容盒宽度稳定，而且已经
 *   扣掉了列表缩进的 padding —— 直接用它的宽度。
 *
 * @param box - 公式外框 `.cm-md-math-block`
 * @param boxStyle - 外框的计算样式（调用方已经取过，避免重复读）
 * @returns 公式内容区的可用宽度（px）
 */
function mathAvailableWidth(box: HTMLElement, boxStyle: CSSStyleDeclaration): number {
    const padX =
        (Number.parseFloat(boxStyle.paddingLeft) || 0) +
        (Number.parseFloat(boxStyle.paddingRight) || 0);
    const borderX =
        (Number.parseFloat(boxStyle.borderLeftWidth) || 0) +
        (Number.parseFloat(boxStyle.borderRightWidth) || 0);

    // 外框自身的内容区宽度（clientWidth 含 padding、不含边框）
    const own = box.clientWidth - padX;

    const node = box.closest<HTMLElement>('.lwm-node');
    if (node) {
        // 导图节点是**按内容量尺寸**的（`.lwm-node` 是 width: max-content），
        // 节点当前有多宽就意味着公式自然有多宽 —— 拿它当上限会让「节点跟着
        // 公式长宽」失效。真正该守的是节点的 CSS 上限：
        // `.lwm-node-math { max-width: 30em }`；展开态是 none，不限制宽度。
        const style = getComputedStyle(node);
        // 只认计算后的 px（em 会先解析成 px）；`none` / 百分比一律当「不限宽」，
        // 否则 parseFloat('100%') 会得到 100，把节点误判成只能放 100px。
        const rawMax = style.maxWidth;
        const max = rawMax.endsWith('px') ? Number.parseFloat(rawMax) : NaN;
        if (!Number.isFinite(max) || max <= 0) return Infinity;
        // `.lwm-node` 是 border-box，max-width 管的是边框盒；
        // 公式能用的只是它的内容盒（节点本身的边框 / 内边距也要扣掉）
        const nodeChrome =
            (Number.parseFloat(style.borderLeftWidth) || 0) +
            (Number.parseFloat(style.borderRightWidth) || 0) +
            (Number.parseFloat(style.paddingLeft) || 0) +
            (Number.parseFloat(style.paddingRight) || 0);
        return Math.max(0, max - nodeChrome - borderX - padX);
    }

    // 快速卡片是定宽的，卡片宽度就是硬上限（卡片不会跟着内容长）
    const card = box.closest<HTMLElement>('.lwm-qcard');
    if (card) {
        const style = getComputedStyle(card);
        const containerPad =
            (Number.parseFloat(style.paddingLeft) || 0) +
            (Number.parseFloat(style.paddingRight) || 0);
        const width = card.clientWidth - containerPad;
        if (width > 0) return Math.max(0, width - borderX - padX);
    }

    // 主编辑器 / 幻灯片：父级 `.cm-line` 是块级元素，宽度由正文列决定，
    // 不随公式缩放变化；扣掉它自己的左右 padding 就是公式能用的宽度。
    const parent = box.parentElement;
    if (parent) {
        const style = getComputedStyle(parent);
        const parentPadX =
            (Number.parseFloat(style.paddingLeft) || 0) +
            (Number.parseFloat(style.paddingRight) || 0);
        const parentWidth = parent.clientWidth - parentPadX;
        if (parentWidth > 0) return Math.max(0, parentWidth - borderX - padX);
    }

    // 父级还没布局（首次构建）才退回外框自己的宽度
    return Math.max(0, own);
}

/**
 * 本帧内量到的正文宽度。
 *
 * 一次滚动可能同时重建好几条公式，每条都去读 `clientWidth` 会反复强制
 * 布局。同一帧里正文宽度不会变，读一次、下一帧作废即可。
 */
let liveWidthMemo: { content: HTMLElement; width: number } | null = null;
let liveWidthMemoScheduled = false;

/**
 * 主编辑器里公式外框内容区的可用宽度（px）。
 *
 * 块级公式的父级是一条 `.cm-line`，宽度由正文列（带 `max-width`）决定。
 * 外框还没进 DOM 时也能算出来，所以缓存命中时第一帧就能按左右边界缩好。
 *
 * **必须和 mathAvailableWidth 用同一口径**（量 `.cm-line` 内容盒再扣外框
 * 装饰），否则首帧和挂载后的 key 对不上，缓存永远不命中。
 *
 * @param view - 当前编辑器视图
 * @returns 公式内容区的可用宽度（px）
 */
function liveMathAvailableWidth(view: EditorView): number {
    const content = view.contentDOM as HTMLElement;
    if (liveWidthMemo?.content === content) return liveWidthMemo.width;

    // 外框自己的左右边框 + 内边距
    const chrome = MATH_BLOCK_BORDER_PX * 2 + MATH_BLOCK_PAD_X_EM * contentFontSizePx() * 2;
    let width = 0;

    // 优先量一条真实正文行：挂载后量的是「父级 `.cm-line` 内容盒 − 外框装饰」，
    // 同一口径缓存 key 才对得上。
    const line = content.querySelector<HTMLElement>('.cm-line');
    if (line && line.clientWidth > 0) {
        const lineStyle = getComputedStyle(line);
        const linePadX =
            (Number.parseFloat(lineStyle.paddingLeft) || 0) +
            (Number.parseFloat(lineStyle.paddingRight) || 0);
        width = Math.max(0, line.clientWidth - linePadX - chrome);
    }

    // 首次构建时一行正文都还没有：退回 `.cm-content` 的内容盒宽度
    if (width <= 0) {
        const style = getComputedStyle(content);
        const padX =
            (Number.parseFloat(style.paddingLeft) || 0) +
            (Number.parseFloat(style.paddingRight) || 0);
        width = Math.max(0, content.clientWidth - padX - chrome);
    }

    liveWidthMemo = { content, width };
    if (!liveWidthMemoScheduled) {
        liveWidthMemoScheduled = true;
        requestAnimationFrame(() => {
            liveWidthMemoScheduled = false;
            liveWidthMemo = null;
        });
    }
    return width;
}

/**
 * 量出外框能提供给公式的三样东西：可用宽度、行高、高度预算。
 *
 * 宽度口径见 mathAvailableWidth（导图 / 卡片要按外层容器封顶）；
 * 行高从外框自己的计算样式读（幻灯片会覆盖 `--livewritemd-line-height`）；
 * 高度预算 = 最大行数 × 行高 − 上下内边距 / 边框。
 *
 * @param box - 公式外框
 * @returns 可用宽度 / 行高 / 高度预算（px）与上下装饰占位
 */
function mathBoxMetrics(box: HTMLElement): {
    width: number;
    lineHeight: number;
    maxHeight: number;
    chromeY: number;
} {
    const style = getComputedStyle(box);
    const fontSize = Number.parseFloat(style.fontSize);
    const lineHeight =
        Number.parseFloat(style.lineHeight) ||
        (Number.isFinite(fontSize) && fontSize > 0 ? fontSize * 1.7 : mathLineHeightPx());
    // 外框上下真正会吃掉的尺寸：内边距 + 边框（左右那部分由 mathAvailableWidth 扣）
    const chromeY =
        (Number.parseFloat(style.paddingTop) || 0) +
        (Number.parseFloat(style.paddingBottom) || 0) +
        (Number.parseFloat(style.borderTopWidth) || 0) +
        (Number.parseFloat(style.borderBottomWidth) || 0);
    return {
        width: mathAvailableWidth(box, style),
        lineHeight,
        maxHeight: Math.max(0, MATH_BLOCK_MAX_LINES * lineHeight - chromeY),
        chromeY,
    };
}

/**
 * 按「只缩不放」的口径算最终字号倍率。
 *
 * - 首选倍率是 1（KaTeX 自身 1.21 倍已经让公式比正文略大）；
 * - 超宽按宽度缩，超高（超过 3 行预算）按高度缩；
 * - 两者都不越界时保持原样 —— 单行公式不再被强行放大到 3 行。
 *
 * @param availW - 可用宽度（px；≤0 表示量不到，不限制宽度）
 * @param availH - 高度预算（px）
 * @param naturalW - 首选字号下的自然宽度（px）
 * @param naturalH - 首选字号下的自然高度（px）
 * @returns 相对基准字号的字号倍率
 */
function fitMathScale(
    availW: number,
    availH: number,
    naturalW: number,
    naturalH: number
): number {
    return Math.min(
        MATH_BLOCK_PREFERRED_SCALE,
        availW > 0 ? availW / naturalW : Infinity,
        availH > 0 ? availH / naturalH : Infinity
    );
}

/**
 * 按实际显示高度反推「占几行」。
 *
 * 容差见 MATH_LINE_TOLERANCE；结果夹在 1~3 行之间，既给 estimatedHeight 用，
 * 也用来判断视觉节奏。这里取**最接近的整数**而不是向上取整：外框高度本身
 * 是 auto（可以是 1.7 行、2.2 行这种小数），四舍五入才最贴近眼睛看到的高度，
 * 视口外用 estimatedHeight 估高时也不会系统性地多算半行。
 *
 * @param height - 公式显示高度 + 上下装饰（px）
 * @param lineHeight - 正文行高（px）
 * @returns 1~3 行
 */
function mathLinesFor(height: number, lineHeight: number): number {
    if (!(lineHeight > 0)) return MATH_BLOCK_MIN_LINES;
    const raw = Math.round(height / lineHeight - MATH_LINE_TOLERANCE);
    return Math.min(MATH_BLOCK_MAX_LINES, Math.max(MATH_BLOCK_MIN_LINES, raw));
}

/**
 * 把缩放比例写成 font-size。
 *
 * KaTeX 的尺寸全是 em，放大字号就是等比放大；布局尺寸也会跟着变，
 * 导图节点 / 幻灯片块按内容量尺寸时才能量到缩放后的真实大小
 *（用 transform 只改绘制，墨迹会超出盒子被裁掉）。
 *
 * @param inner - 包着 KaTeX 输出的缩放层
 * @param scale - 相对基准字号的倍数
 */
function applyMathScale(inner: HTMLElement, scale: number): void {
    inner.style.fontSize = `${scale.toFixed(4)}em`;
}

// =============================================================================
// 尺寸变化后重新适配
// =============================================================================

/** 公式外框的自适应状态：尺寸变化时按记住的自然尺寸重算比例。 */
interface MathFitState {
    /** 公式源码（重新写缓存时用） */
    tex: string;
    /** 量自然尺寸时的基准字号（px） */
    baseFont: number;
    /** 缩放前的公式宽高（布局像素） */
    naturalWidth: number;
    naturalHeight: number;
    /** 当前套用的比例（相对基准字号的倍数） */
    scale: number;
}

/** key 是公式外框 `.cm-md-math-block`。 */
const mathFitStates = new WeakMap<HTMLElement, MathFitState>();

/** key 是公式外框；widget 销毁时断开，避免观察器挂在已移除的 DOM 上。 */
const mathResizeObservers = new WeakMap<HTMLElement, ResizeObserver>();

/**
 * 按外框当前尺寸重新计算缩放比例。
 *
 * 为什么需要：比例是按「可用宽高 / 自然尺寸」一次算出来写进 font-size 的，
 * 窗口 / 侧栏变宽变窄、行高设置变化时它不会自己跟着改。不重算的话，
 * 公式会按旧宽度缩着 —— 编辑器变窄后就被左右裁掉；反过来变宽后它又
 * 一直缩着，白白浪费空间。
 *
 * @param box - 公式外框
 * @param inner - 缩放层
 */
function refitMathBox(box: HTMLElement, inner: HTMLElement): void {
    const state = mathFitStates.get(box);
    if (!state || !inner.isConnected || box.clientHeight <= 0) return;

    const style = getComputedStyle(box);
    const baseFont = Number.parseFloat(style.fontSize) || state.baseFont;
    // 基准字号变了（换字号设置 / 换容器），自然尺寸按比例跟随
    const ratio = baseFont / state.baseFont;
    const naturalWidth = state.naturalWidth * ratio;
    const naturalHeight = state.naturalHeight * ratio;
    if (naturalWidth <= 0 || naturalHeight <= 0) return;

    const { width, lineHeight, maxHeight, chromeY } = mathBoxMetrics(box);
    if (maxHeight <= 0) return;
    const scale = fitMathScale(width, maxHeight, naturalWidth, naturalHeight);
    if (!Number.isFinite(scale) || scale <= 0) return;

    // 先把按新基准字号折算过的尺寸写回状态：即使倍率没变（比如字号与行高
    // 同比例变化），下一次回调也不能在已经折算过的尺寸上再乘一遍 ratio。
    state.baseFont = baseFont;
    state.naturalWidth = naturalWidth;
    state.naturalHeight = naturalHeight;
    putMathCache(
        mathLinesCache,
        mathNaturalKey(baseFont, state.tex),
        mathLinesFor(naturalHeight * scale + chromeY, lineHeight)
    );

    // 观察器会因为「自己改了公式尺寸」再次触发；比例没变就直接收工
    if (Math.abs(scale - state.scale) < 0.002) return;

    state.scale = scale;
    applyMathScale(inner, scale);
    // 记进缓存：之后同一位置再渲染这条公式，首帧就能同步缩好
    putMathCache(
        mathScaleCache,
        mathScaleKey(width, maxHeight, baseFont, state.tex),
        scale
    );
}

/**
 * 记住自然尺寸，并在外框尺寸变化时自动重新适配。
 *
 * 同一个外框只挂一个观察器；重复调用只更新状态（比如基准字号变了）。
 *
 * @param box - 公式外框
 * @param inner - 缩放层
 * @param tex - 公式源码
 * @param baseFont - 量自然尺寸时的基准字号
 * @param naturalWidth - 缩放前的公式宽度（布局像素）
 * @param naturalHeight - 缩放前的公式高度（布局像素）
 * @param scale - 当前套用的比例
 */
function attachMathAutofit(
    box: HTMLElement,
    inner: HTMLElement,
    tex: string,
    baseFont: number,
    naturalWidth: number,
    naturalHeight: number,
    scale: number
): void {
    const previous = mathFitStates.get(box);
    const state: MathFitState = previous ?? {
        tex,
        baseFont,
        naturalWidth,
        naturalHeight,
        scale,
    };
    state.tex = tex;
    state.baseFont = baseFont;
    state.naturalWidth = naturalWidth;
    state.naturalHeight = naturalHeight;
    state.scale = scale;
    mathFitStates.set(box, state);

    if (previous || typeof ResizeObserver === 'undefined' || mathResizeObservers.has(box)) {
        return;
    }
    const observer = new ResizeObserver(() => refitMathBox(box, inner));
    observer.observe(box);
    mathResizeObservers.set(box, observer);
}

/**
 * 把公式放进外框：**只缩不放**，高度超过 3 行才往下缩。
 *
 * 和旧实现（填满固定 3 行）的区别：
 * - 单行小公式保持首选字号，外框用 `height: auto` 收紧到一行左右，
 *   渲染后不再上下各空一行；
 * - 高公式 / 超宽公式才按可用宽高缩小，最多占 3 行；
 * - 缩放用 font-size 而不是 transform：KaTeX 尺寸全是 em，字号缩放会
 *   改变布局尺寸，导图节点 / 幻灯片块按内容 `max-content` 量宽高时才能
 *   量到最终大小（transform 只改绘制，墨迹会超出盒子被裁掉）。
 *
 * 可用尺寸分两套口径：
 * - **主编辑器（live）**：行高来自全局 `--livewritemd-line-height`，宽度就是
 *   正文内容区宽度，缓存命中时首帧就是缩放好的（滚动重建不闪）；
 * - **mini-CM（导图节点 / 幻灯片块 / 快速卡片）**：字号与行高由所在容器
 *   决定（幻灯片按块覆盖 `--livewritemd-editor-font-size`），只能在挂进
 *   DOM 后从外框的真实盒宽高量。统一用布局像素（clientWidth / offsetWidth），
 *   导图外层的 transform、幻灯片页面的 CSS zoom 都不影响这些值。
 *
 * @param inner - 包着 KaTeX 输出的缩放层
 * @param tex - 公式源码（当缓存 key 用）
 * @param displayOnly - 是否处于导图 / 幻灯片这类只读显示态 mini-CM
 * @param view - 当前编辑器视图（主编辑器算正文宽度用）
 */
function fitMathToBox(
    inner: HTMLElement,
    tex: string,
    displayOnly: boolean,
    view: EditorView
): void {
    // 缩放层必须挂在外框里：box 也是之后 ResizeObserver 观察的对象
    const box = inner.parentElement;
    if (!box) return;

    /**
     * 量到自然尺寸后算倍率 / 行数、写缓存并立刻套用。
     *
     * @param availW - 可用宽度（px；≤0 表示量不到，不限制宽度）
     * @param lineHeight - 正文行高（px）
     * @param maxHeight - 高度预算（px）
     * @param baseFont - 基准字号（px）
     * @param naturalW - 首选字号下的自然宽度（px）
     * @param naturalH - 首选字号下的自然高度（px）
     * @param chromeY - 外框上下内边距 + 边框（px）
     */
    const measureAndApply = (
        availW: number,
        lineHeight: number,
        maxHeight: number,
        baseFont: number,
        naturalW: number,
        naturalH: number,
        chromeY: number
    ): void => {
        if (maxHeight <= 0 || naturalW <= 0 || naturalH <= 0) return;
        // 只缩不放：超宽按宽缩，超过 3 行按高缩，否则保持首选字号
        const scale = fitMathScale(availW, maxHeight, naturalW, naturalH);
        if (!Number.isFinite(scale) || scale <= 0) return;

        putMathCache(mathScaleCache, mathScaleKey(availW, maxHeight, baseFont, tex), scale);
        putMathCache(mathNaturalSizeCache, mathNaturalKey(baseFont, tex), {
            width: naturalW,
            height: naturalH,
        });
        putMathCache(
            mathLinesCache,
            mathNaturalKey(baseFont, tex),
            mathLinesFor(naturalH * scale + chromeY, lineHeight)
        );
        applyMathScale(inner, scale);
        attachMathAutofit(box, inner, tex, baseFont, naturalW, naturalH, scale);
    };

    if (displayOnly) {
        // 导图节点 / 幻灯片块 / 快速卡片：等挂进 DOM 之后，从外框真实盒尺寸量。
        // 首帧量不到也无所谓 —— 外框高度是内容撑出来的，下一帧会修正。
        requestAnimationFrame(() => {
            if (!inner.isConnected || box.clientHeight <= 0) return;
            // 基准字号是缩放前内容继承到的字号（box 自己不会被缩放）
            const style = getComputedStyle(box);
            const baseFont = Number.parseFloat(style.fontSize) || contentFontSizePx();
            const { width, lineHeight, maxHeight, chromeY } = mathBoxMetrics(box);
            if (maxHeight <= 0) return;
            const cached = mathScaleCache.get(
                mathScaleKey(width, maxHeight, baseFont, tex)
            );
            if (cached !== undefined) {
                applyMathScale(inner, cached);
                const natural = mathNaturalSizeCache.get(mathNaturalKey(baseFont, tex));
                if (natural) {
                    attachMathAutofit(
                        box,
                        inner,
                        tex,
                        baseFont,
                        natural.width,
                        natural.height,
                        cached
                    );
                }
                return;
            }
            // 用 offsetWidth/offsetHeight（布局像素）而不是 rect：rect 会被导图的
            // transform 和幻灯片的 zoom 放大，和可用宽高不是一个坐标空间
            measureAndApply(
                width,
                lineHeight,
                maxHeight,
                baseFont,
                inner.offsetWidth,
                inner.offsetHeight,
                chromeY
            );
        });
        return;
    }

    // 主编辑器：高度预算 = 3 行 − 上下边框 / 内边距；
    // 可用宽度 = 正文内容区宽 − 左右边框 / 内边距
    const lineHeight = mathLineHeightPx();
    const chromeY = 2 * (MATH_BLOCK_PAD_Y_PX + MATH_BLOCK_BORDER_PX);
    const maxHeight = Math.max(0, mathBlockMaxHeightPx() - chromeY);
    const availW = liveMathAvailableWidth(view);
    const baseFont = contentFontSizePx();
    const cached = mathScaleCache.get(mathScaleKey(availW, maxHeight, baseFont, tex));
    if (cached !== undefined) {
        // 缓存命中：同步套用，首帧就是缩放好的
        applyMathScale(inner, cached);
        const natural = mathNaturalSizeCache.get(mathNaturalKey(baseFont, tex));
        if (natural) {
            attachMathAutofit(box, inner, tex, baseFont, natural.width, natural.height, cached);
        }
        return;
    }

    // 第一帧量不到（元素还没进 DOM）：下一帧补量。
    // 外框高度本来就是内容撑的，首帧按首选字号显示已经接近最终效果，不会像
    // 旧实现那样先占满 3 行再突然收紧。
    requestAnimationFrame(() => {
        if (!inner.isConnected) return;
        const metrics = mathBoxMetrics(box);
        // 首次构建时正文可能还没排版（宽度为 0），退回同步算的宽度
        const width = metrics.width > 0 ? metrics.width : availW;
        measureAndApply(
            width,
            metrics.lineHeight,
            metrics.maxHeight,
            baseFont,
            inner.offsetWidth,
            inner.offsetHeight,
            metrics.chromeY
        );
    });
}

/**
 * 第一次渲染时按源码猜「大概几行」，给 `estimatedHeight` 兜底。
 *
 * 不追求精确 —— 看到分式 / 根式 / 矩阵 / 多行推导就往上加一档，真正的
 * 大块（矩阵、cases、aligned 这类环境）才按 3 行算。量过一次之后会被
 * mathLinesCache 里的真实行数覆盖。
 *
 * @param tex - 公式源码（不含 `$$`）
 * @returns 1~3 行的估算
 */
function estimateMathLines(tex: string): number {
    let lines = MATH_BLOCK_MIN_LINES;
    // 矩阵 / cases / aligned 这类环境天生是多行高度
    if (/\\begin\{/.test(tex)) {
        lines = MATH_BLOCK_MAX_LINES;
    } else if (
        // 分式、根式、求和 / 积分等会把上下撑开，通常要两行
        /\\(d?frac|tfrac|sqrt|sum|prod|int|iint|iiint|oint|lim|binom|overbrace|underbrace|overline|underline|substack)/.test(
            tex
        )
    ) {
        lines = 2;
    }
    // 源码里显式的换行（aligned / 多行公式）也会加高
    const explicitBreaks = (tex.match(/\\\\/g) ?? []).length;
    if (explicitBreaks >= 2) lines = Math.max(lines, 2);
    if (explicitBreaks >= 4) lines = MATH_BLOCK_MAX_LINES;
    return Math.min(MATH_BLOCK_MAX_LINES, Math.max(MATH_BLOCK_MIN_LINES, lines));
}

/**
 * Widget that renders a block math expression ($$...$$).
 */
export class BlockMathWidget extends WidgetType {
    /**
     * @param tex - 公式源码（不含 `$$` 定界符）
     * @param sourceFrom - 公式源码在文档里的起点
     * @param sourceTo - 公式源码在文档里的终点
     */
    constructor(
        private tex: string,
        private sourceFrom: number,
        private sourceTo: number
    ) {
        super();
    }
    /**
     * 视口外的高度估算。
     *
     * 量过行数的公式按真实行数报（缓存里记着 1~3 行）；第一次见到的公式
     * 用源码粗估（含分式 / 矩阵 / 多行推导的多半更高）。视口里的公式 CM 会
     * 拿真实盒高盖掉它，所以这里只要别差得太离谱，滚动条就不会跳。
     */
    get estimatedHeight(): number {
        const key = mathNaturalKey(contentFontSizePx(), this.tex);
        const lines = mathLinesCache.get(key) ?? estimateMathLines(this.tex);
        return lines * mathLineHeightPx();
    }

    eq(other: BlockMathWidget): boolean {
        return (
            this.tex === other.tex &&
            this.sourceFrom === other.sourceFrom &&
            this.sourceTo === other.sourceTo
        );
    }

    /**
     * 让 CodeMirror 照常处理公式里的事件。
     *
     * 默认（返回 true）是「widget 里的事件编辑器一律不管」，那样点公式只会被我们
     * 自己的 mousedown 兜住；万一那一下没算准位置，用户就完全点不进去了。
     * 返回 false 之后，就算我们的计算失败，CodeMirror 也会把光标放到公式边界上，
     * 至少能进文本模式（只是光标没那么准），不会出现「点了没反应」。
     *
     * @returns 恒为 false
     */
    ignoreEvent(): boolean {
        return false;
    }

    toDOM(view: EditorView): HTMLElement {
        const div = document.createElement('div');
        div.className = 'cm-md-math-block';
        // 高度**不写行内 style**：CSS 里只有 min-height（1 行）/ max-height（3 行），
        // 真实高度由公式自己撑开。写死 px 会永久生效（widget.eq 为真时 CM 复用
        // DOM、toDOM 不再跑），而首次构建那一刻量不到行高，写下去的就是个错值。
        // 点击公式 → 光标落在点击处 → 整段公式进入文本模式
        div.addEventListener('mousedown', (event: MouseEvent) => {
            if (event.button !== 0) return;
            event.preventDefault();
            event.stopPropagation();
            placeMathCaret(view, div, this.tex, this.sourceFrom, this.sourceTo, event);
        });

        // KaTeX 的输出包一层：缩放只作用在这一层（font-size），外框负责把内容
        // 高度夹进 1~3 行的预算里
        const inner = document.createElement('div');
        inner.className = 'cm-md-math-inner';
        try {
            ensureKatexCss();
            katex.render(this.tex, inner, {
                throwOnError: false,
                displayMode: true,
                output: 'htmlAndMathml',
            });
        } catch (e) {
            console.error('[LiveWriteMD] BlockMath KaTeX render error:', e, 'tex:', this.tex);
            inner.textContent = `$$${this.tex}$$`;
        }
        div.appendChild(inner);
        // 只缩不放：保持首选字号，超宽 / 超 3 行才缩。主编辑器可直接按全局
        // 行高 / 正文宽度算，mini-CM（导图 / PPT / 卡片）要等挂进 DOM 后按
        // 所在容器的真实盒宽高量（见 fitMathToBox）。
        fitMathToBox(inner, this.tex, view.state.facet(livePreviewDisplayOnly), view);
        return div;
    }

    /**
     * 公式 DOM 被移除时断开尺寸观察器。
     *
     * ResizeObserver 会一直盯着外框；不主动断开的话，已销毁的公式 DOM
     * 还会被观察器引用着，且后台继续回调。
     *
     * @param dom - toDOM 返回的外框元素
     */
    destroy(dom: HTMLElement): void {
        mathResizeObservers.get(dom)?.disconnect();
        mathResizeObservers.delete(dom);
        mathFitStates.delete(dom);
    }
}
