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
// 块级公式：固定 3 行高 + 等比缩放到框内（上下 + 左右）
// =============================================================================

/**
 * 块级公式外框占几行正文。
 *
 * 源码里的块级公式是 `$$` / 内容 / `$$` 三行，框高也取 3 行，渲染前后占的高度
 * 一致，光标在源码态和渲染态之间切换时下面的内容不会上下跳。
 */
const MATH_BLOCK_LINES = 3;

/**
 * 公式缩放比例缓存：key 是「可用宽 + 可用高 + 基准字号 + 公式源码」（见 mathScaleKey）。
 *
 * 量自然尺寸必须等元素挂进 DOM（toDOM 里量不到），所以第一次渲染是
 * 「先按原样挂上、下一帧量完再缩」。存下来之后，主编辑器里同一个公式再渲染
 * 就可以同步套缓存，首帧就是缩好的，不会闪；mini-CM 在下一帧按真实盒宽高查缓存。
 */
const mathScaleCache = new Map<string, number>();

/**
 * 公式的自然尺寸缓存：key 是「基准字号 + 公式源码」（见 mathNaturalKey）。
 *
 * 缩放比例 = 可用尺寸 / 自然尺寸，保存比例的同时把自然宽高一并存下来：
 * 命中比例缓存时就不用再量，ResizeObserver 重新适配时也能拿到基准尺寸。
 */
const mathNaturalSizeCache = new Map<string, { width: number; height: number }>();

/** 缓存条目上限：公式缓存本来就小，超了整表清掉即可。 */
const MATH_CACHE_LIMIT = 200;

/** 内存统计用：公式缩放相关缓存条目数。 */
export function mathScaleCacheSize(): number {
    return mathScaleCache.size + mathNaturalSizeCache.size;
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
 * 块级公式外框的高度（px）= 3 行正文。
 *
 * 两个用途：**视口外的高度估算**（`estimatedHeight`），以及主编辑器里
 * 算缩放可用高度（要再扣掉上下边框 / 内边距，见 fitMathToBox）。
 * 框的真实高度由 CSS 算（stylesChrome.ts 里 `calc(3 * var(--livewritemd-line-height))`），
 * 两边是同一条公式，所以主编辑器里算出来的和页面上量到的一致。
 *
 * 导图节点 / 幻灯片块不能用它：那边的字号、行高由节点 / 块容器决定
 * （幻灯片会按块覆盖 `--livewritemd-editor-font-size`），要用真实盒高量。
 *
 * **别拿它去写行内 style 的高度**：首次构建时 `.cm-line` 还不存在，
 * 行高只能猜（而且 `getMeasureContext()` 那时退到 body，字号是界面的 16px 而不是
 * 正文的 14px），猜出来的 68px 会被 CM 连同 DOM 一起缓存住 ——
 * widget.eq 为真时 DOM 复用、toDOM 不再跑，框就一直比正文高 8.5px，
 * 下面所有行的行号、点击落点跟着往上偏（2026-09-21 反馈）。
 *
 * @returns 外框高度（px）
 */
function mathBoxHeightPx(): number {
    return MATH_BLOCK_LINES * mathLineHeightPx();
}

/**
 * 缩放缓存的 key：可用宽度 + 可用高度 + 基准字号 + 公式源码。
 *
 * 比例本身 = min(可用高 / 自然高, 可用宽 / 自然宽)，都随基准字号等比变化时
 * 结果不变；但不同容器的行高倍率、可用宽度可能不同（同一可用高度对应不同
 * 基准字号），把基准字号一起放进 key，避免不同模式之间串用比例。
 *
 * @param availW - 外框内容区宽度（px）
 * @param availH - 外框内容区高度（px）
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
// 可用宽度：公式不只要装进 3 行高，还不能超出正文 / 节点的左右边界
// =============================================================================

/**
 * 公式外框内容区的可用宽度（px）。
 *
 * 默认直接信外框自己的 `clientWidth`：主编辑器和幻灯片里 `.cm-content`
 * 带着 `max-width`，块级 widget 撑不宽正文，量到的就是真实可用宽。
 *
 * 导图节点和快速卡片是例外：它们的 mini-CM 里 `.cm-content` 是
 * `flex-shrink: 0`，公式能把内容撑出容器，此时外框的 `clientWidth` 量到的
 * 其实是**公式自己的宽度**（永远「刚好装下」），拿它当上限就永远判不出超宽。
 * 这两类容器改读外层盒子能给的宽度：
 * - 导图节点按内容量尺寸，只能守 CSS 上限 `.lwm-node-math { max-width: 30em }`
 *   （展开态 none = 不限）；
 * - 快速卡片是定宽的，直接用它当前的宽度。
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
        // 节点当前有多宽就意味着公式自然有多宽 —— 拿它当上限会把「小公式放大
        // 填满 3 行」这条规则卡死。真正该守的是节点的 CSS 上限：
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

    // 快速卡片是定宽的，当前宽度就是硬上限（卡片不会跟着内容长）
    let limit = Infinity;
    const card = box.closest<HTMLElement>('.lwm-qcard');
    if (card) {
        const style = getComputedStyle(card);
        const containerPad =
            (Number.parseFloat(style.paddingLeft) || 0) +
            (Number.parseFloat(style.paddingRight) || 0);
        const width = card.clientWidth - containerPad;
        if (width > 0) limit = width;
    }

    return Math.max(0, Math.min(own, limit - borderX - padX));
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
 * 块级公式直接挂在 `.cm-content` 底下，宽度就是正文内容区宽度（正文带着
 * `max-width`，公式撑不宽它）。外框还没进 DOM 时也能算出来，所以缓存命中
 * 时第一帧就能按左右边界缩好。
 *
 * @param view - 当前编辑器视图
 * @returns 公式内容区的可用宽度（px）
 */
function liveMathAvailableWidth(view: EditorView): number {
    const content = view.contentDOM as HTMLElement;
    if (liveWidthMemo?.content === content) return liveWidthMemo.width;

    const style = getComputedStyle(content);
    const padX =
        (Number.parseFloat(style.paddingLeft) || 0) +
        (Number.parseFloat(style.paddingRight) || 0);
    // 外框自己的左右边框 + 内边距
    const chrome = MATH_BLOCK_BORDER_PX * 2 + MATH_BLOCK_PAD_X_EM * contentFontSizePx() * 2;
    const width = Math.max(0, content.clientWidth - padX - chrome);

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
 * 量出外框内容区的可用宽高（px）。
 *
 * 宽度口径见 mathAvailableWidth（导图 / 卡片要按外层容器封顶）；
 * 高度就是外框固定 3 行的高度，扣掉上下内边距。
 *
 * @param box - 公式外框
 * @returns 可用宽高（px）
 */
function measureMathBox(box: HTMLElement): { width: number; height: number } {
    const style = getComputedStyle(box);
    const padY =
        (Number.parseFloat(style.paddingTop) || 0) +
        (Number.parseFloat(style.paddingBottom) || 0);
    return {
        width: mathAvailableWidth(box, style),
        height: Math.max(0, box.clientHeight - padY),
    };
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
 * 公式会按旧宽度缩着 —— 编辑器变窄后就被左右裁掉。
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

    const avail = measureMathBox(box);
    if (avail.height <= 0) return;
    const scale = Math.min(
        avail.height / naturalHeight,
        avail.width > 0 ? avail.width / naturalWidth : Infinity
    );
    if (!Number.isFinite(scale) || scale <= 0) return;
    // 观察器会因为「自己改了公式尺寸」再次触发；比例没变就直接收工
    if (Math.abs(scale - state.scale) < 0.002) return;

    state.scale = scale;
    applyMathScale(inner, scale);
    // 记进缓存：之后同一位置再渲染这条公式，首帧就能同步缩好
    putMathCache(
        mathScaleCache,
        mathScaleKey(avail.width, avail.height, baseFont, state.tex),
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
 * 把公式缩放到外框里：**正好填满** 3 行，同时不超出左右边界。
 *
 * 比例 = min(可用高度 / 自然高度, 可用宽度 / 自然宽度)，不限制「只缩不放」：
 * 小公式会被放大，高公式 / 超宽公式会被缩小。取两者较小值，是因为公式
 * 既不能高过 3 行正文，也不能宽出正文列（导图里是节点盒）——早先只算了
 * 高度，一条超宽公式会被 `overflow: hidden` 从左右两边裁掉。
 *
 * **用 font-size 缩放，不用 transform**：
 * - KaTeX 的尺寸全部是 em，放大字号就是等比放大；
 * - `transform` 只改绘制不改布局。导图节点 / 幻灯片块是按内容
 *   `max-content` 量宽高的，放大后的墨迹会超出量出来的盒子、被
 *   `overflow: hidden` 裁掉（导图里就是「公式右边被切掉一截」）。
 *   字号缩放则布局尺寸一起变，量出来就是最终大小。
 *
 * 可用尺寸分两套口径：
 * - **主编辑器（live）**：行高来自全局 `--livewritemd-line-height`，宽度就是
 *   正文内容区宽度，都可以直接算出来，缓存命中时首帧就是缩好的（滚动重建不闪）；
 * - **mini-CM（导图节点 / 幻灯片块 / 快速卡片）**：字号与行高由所在容器
 *   决定（幻灯片按块覆盖 `--livewritemd-editor-font-size`），只能在挂进
 *   DOM 后从外框的真实盒宽高量。统一用布局像素（clientWidth/clientHeight /
 *   offsetWidth/offsetHeight）：导图外层的 `transform`、幻灯片页面的
 *   CSS `zoom` 都不影响这些值，量出来的比例才和实际排版一致。
 *
 * 外框内边距和边框都要扣掉（常量见 mathMetrics），公式才不会贴着边框；
 * 缩放后墨迹正好落在盒子的内容区里。
 *
 * @param inner - 包着 KaTeX 输出的缩放层
 * @param tex - 公式源码（当缓存 key 用）
 * @param displayOnly - 是否处于导图 / 幻灯片这类只读显示态 mini-CM
 * @param view - 当前编辑器视图（主编辑器算正文宽度用）
 * @returns void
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
     * 量到自然尺寸后算比例、写缓存并立刻套用。
     *
     * @param availW - 可用宽度（px；0 表示量不到，不限制宽度）
     * @param availH - 可用高度（px）
     * @param baseFont - 基准字号（px）
     * @param naturalWidth - 缩放前的自然宽度（px）
     * @param naturalHeight - 缩放前的自然高度（px）
     */
    const measureAndApply = (
        availW: number,
        availH: number,
        baseFont: number,
        naturalWidth: number,
        naturalHeight: number
    ): void => {
        if (availH <= 0 || naturalWidth <= 0 || naturalHeight <= 0) return;
        // 左右和上下谁先到边界就按谁缩
        const scale = Math.min(
            availH / naturalHeight,
            availW > 0 ? availW / naturalWidth : Infinity
        );
        if (!Number.isFinite(scale) || scale <= 0) return;
        putMathCache(mathScaleCache, mathScaleKey(availW, availH, baseFont, tex), scale);
        putMathCache(mathNaturalSizeCache, mathNaturalKey(baseFont, tex), {
            width: naturalWidth,
            height: naturalHeight,
        });
        applyMathScale(inner, scale);
        attachMathAutofit(box, inner, tex, baseFont, naturalWidth, naturalHeight, scale);
    };

    if (displayOnly) {
        // 导图节点 / 幻灯片块 / 快速卡片：等挂进 DOM 之后，从外框真实盒尺寸量。
        // 首帧量不到也无所谓 —— 外框尺寸不随缩放变化，不会推动外部布局。
        requestAnimationFrame(() => {
            if (!inner.isConnected || box.clientHeight <= 0) return;
            const avail = measureMathBox(box);
            if (avail.height <= 0) return;
            // 基准字号是缩放前内容继承到的字号（box 自己不会被缩放）
            const style = getComputedStyle(box);
            const baseFont = Number.parseFloat(style.fontSize) || contentFontSizePx();
            const cached = mathScaleCache.get(
                mathScaleKey(avail.width, avail.height, baseFont, tex)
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
                avail.width,
                avail.height,
                baseFont,
                inner.offsetWidth,
                inner.offsetHeight
            );
        });
        return;
    }

    // 主编辑器：可用高度 = 3 行 − 上下边框 / 内边距；
    // 可用宽度 = 正文内容区宽 − 左右边框 / 内边距
    const availH = mathBoxHeightPx() - 2 * (MATH_BLOCK_PAD_Y_PX + MATH_BLOCK_BORDER_PX);
    const availW = liveMathAvailableWidth(view);
    const baseFont = contentFontSizePx();
    const cached = mathScaleCache.get(mathScaleKey(availW, availH, baseFont, tex));
    if (cached !== undefined) {
        // 缓存命中：同步套用，首帧就是缩好的
        applyMathScale(inner, cached);
        const natural = mathNaturalSizeCache.get(mathNaturalKey(baseFont, tex));
        if (natural) {
            attachMathAutofit(box, inner, tex, baseFont, natural.width, natural.height, cached);
        }
        return;
    }

    // 第一帧量不到（元素还没进 DOM）：下一帧补量。
    // 外框尺寸是固定的，所以这一帧的量与不量都不会让下面的内容移位。
    requestAnimationFrame(() => {
        if (!inner.isConnected) return;
        // 首次构建时正文可能还没排版（宽度为 0），下一帧再取一次
        const width = availW > 0 ? availW : liveMathAvailableWidth(view);
        const rect = inner.getBoundingClientRect();
        measureAndApply(width, availH, baseFont, rect.width, rect.height);
    });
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
     * 高度是**固定**的 3 行，不用量也知道 —— 视口外的公式靠它估高度，
     * 估得准，滚动条才不会跳。
     *
     * 这只是个估算：视口里的公式 CM 会拿真实盒高盖掉它（见 styles.ts 上的说明）。
     */
    get estimatedHeight(): number {
        return mathBoxHeightPx();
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
        // 高度**不写行内 style**：由 styles.ts 的 `calc(3 * var(--livewritemd-line-height))` 算。
        // 这里写死一段 px 会永久生效（widget.eq 为真时 CM 复用 DOM、toDOM 不再跑），
        // 而首次构建那一刻量不到行高，写下去的就是个错值 —— 下面每一行都会跟着偏。
        // 点击公式 → 光标落在点击处 → 整段公式进入文本模式
        div.addEventListener('mousedown', (event: MouseEvent) => {
            if (event.button !== 0) return;
            event.preventDefault();
            event.stopPropagation();
            placeMathCaret(view, div, this.tex, this.sourceFrom, this.sourceTo, event);
        });

        // KaTeX 的输出包一层：缩放只作用在这一层（font-size），外框高度不受影响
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
        // 缩放填满 3 行、且不超出左右边界：主编辑器可直接按全局行高 / 正文宽度算，
        // mini-CM（导图 / PPT / 卡片）要等挂进 DOM 后按所在容器的真实盒宽高量
        //（见 fitMathToBox）。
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
