/** 以当前编辑器的字体为准，批量量出行内源码的缩放和末尾补偿。 */
import type { EditorState } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import type { SyntaxNode } from '@lezer/common';
import { settingsState } from '../../../../settings/settingsState.js';
import { MeasureBatch, type InlineMeasurePart } from '../decor/layoutMetrics.js';
import {
    INLINE_CODE_FONT_EM,
    INLINE_CODE_FONT_FALLBACK,
    INLINE_CODE_PADDING_PX,
} from '../decor/stylesText.js';

const INLINE_MARKS = new Map([
    ['StrongEmphasis', 'EmphasisMark'],
    ['Emphasis', 'EmphasisMark'],
    ['Strikethrough', 'StrikethroughMark'],
    ['InlineCode', 'CodeMark'],
]);

export function isInlineFormatNode(name: string): boolean {
    return INLINE_MARKS.has(name);
}

export interface OpenElementInfo {
    node: SyntaxNode;
    from: number;
    to: number;
    contentFrom: number;
    contentTo: number;
    marks: Array<{ from: number; to: number }>;
}

export function describeOpenElement(node: SyntaxNode): OpenElementInfo | null {
    const markName = INLINE_MARKS.get(node.name);
    if (!markName) return null;
    const marks = node.getChildren(markName).map(({ from, to }) => ({ from, to }));
    if (marks.length < 2) return null;
    return {
        node,
        from: node.from,
        to: node.to,
        contentFrom: marks[0].to,
        contentTo: marks[marks.length - 1].from,
        marks,
    };
}

export function openElementOnLine(info: OpenElementInfo, from: number, to: number): OpenElementInfo {
    return {
        ...info,
        from: Math.max(info.from, from),
        to: Math.min(info.to, to),
        contentFrom: Math.max(info.contentFrom, from),
        contentTo: Math.min(info.contentTo, to),
        marks: info.marks.filter((mark) => mark.from >= from && mark.to <= to),
    };
}

export interface InlineLayout {
    fontCss: string;
    fontGeneration: string;
    rowCss: string;
    width: number;
    wrapping: boolean;
    boldWeight: string;
    italicStyle: string;
    codeSize: string;
    codeWeight: string;
    codeFamily: string;
    numberedMarkerWidths?: number[];
    listIndentWidth?: number;
    quotedList?: boolean;
}

let loadedFontsRevision = 0;
let observeFonts = true;

export function readInlineLayout(view: EditorView | undefined, pos: number): InlineLayout {
    if (observeFonts) {
        document.fonts?.addEventListener('loadingdone', () => { loadedFontsRevision++; });
        observeFonts = false;
    }
    const content = view?.contentDOM ?? document.body;
    let row: HTMLElement | null | undefined;
    try {
        // 插件更新期间 DOM 可能仍是旧文档。没有对应行时，先使用本编辑器的正文样式。
        const node = view?.domAtPos(pos).node;
        const element = node instanceof Element ? node : node?.parentElement;
        row = element?.closest<HTMLElement>('.cm-line');
    } catch {
        row = null;
    }
    const style = getComputedStyle(row ?? content);
    const readVar = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
    const fontCss = [
        `font-family:${style.fontFamily || 'monospace'}`,
        `font-size:${style.fontSize || '14px'}`,
        `font-weight:${style.fontWeight || '400'}`,
        `font-style:${style.fontStyle || 'normal'}`,
        `font-stretch:${style.fontStretch}`,
        `font-kerning:${style.fontKerning}`,
        `font-variant-ligatures:${style.fontVariantLigatures}`,
        `font-feature-settings:${style.fontFeatureSettings}`,
        `font-variation-settings:${style.fontVariationSettings}`,
        `font-optical-sizing:${style.fontOpticalSizing}`,
        `letter-spacing:${style.letterSpacing}`,
        `text-transform:${style.textTransform}`,
        `line-height:${style.lineHeight}`,
    ].join(';');
    // computed width 已经是布局像素，画布刚缩放时也不依赖 CM 上一帧的 scaleX。
    const inset = [style.paddingLeft, style.paddingRight, style.borderLeftWidth, style.borderRightWidth]
        .reduce((sum, value) => sum + (Number.parseFloat(value) || 0), 0);
    const wrapping = content.classList.contains('cm-lineWrapping');
    let width = 0;
    if (row && wrapping) {
        width = Number.parseFloat(style.width);
        if (!Number.isFinite(width)) width = row.getBoundingClientRect().width / (view?.scaleX || 1) - inset;
        else if (style.boxSizing === 'border-box') width -= inset;
    }
    // 行内格式的折行探针也需要复刻编号盒的宽度，包括标题和列表。
    const numberedMarkerWidths = row && wrapping
        ? Array.from(row.querySelectorAll('.cm-md-number-prefix'), (marker) =>
            Number.parseFloat(getComputedStyle(marker).width))
        : undefined;
    const listIndent = row && wrapping ? row.querySelector('.cm-md-indent-space') : null;
    const listIndentWidth = listIndent ? Number.parseFloat(getComputedStyle(listIndent).width) : undefined;
    return {
        fontCss,
        // 中文字体设置复用同一个 @font-face 别名，computed font-family 不会跟着变。
        fontGeneration: `${loadedFontsRevision}:${settingsState.getString('fontFamilyChinese')}`,
        rowCss: `${fontCss};white-space:${style.whiteSpace};word-break:${style.wordBreak};` +
            `overflow-wrap:${style.overflowWrap};text-indent:${style.textIndent};` +
            `text-align:${style.textAlign};direction:${style.direction};tab-size:${style.tabSize}`,
        width,
        wrapping,
        boldWeight: readVar('--livewritemd-bold-weight', 'inherit'),
        italicStyle: readVar('--livewritemd-italic-style', 'normal'),
        codeSize: readVar('--livewritemd-inline-code-scale', `${INLINE_CODE_FONT_EM}em`),
        codeWeight: readVar('--livewritemd-font-weight', '400'),
        codeFamily: readVar('--vscode-editor-font-family', INLINE_CODE_FONT_FALLBACK),
        numberedMarkerWidths,
        listIndentWidth,
        quotedList: !!row?.querySelector('.cm-md-list-quote-prefix'),
    };
}

function renderedStyle(name: string, layout: InlineLayout): string {
    if (name === 'StrongEmphasis') return `font-weight:${layout.boldWeight};line-height:1`;
    if (name === 'Emphasis') return `font-style:${layout.italicStyle};line-height:1`;
    if (name === 'InlineCode') {
        return `font-family:${layout.codeFamily};font-size:${layout.codeSize};` +
            `font-weight:${layout.codeWeight};line-height:1;padding:0 ${INLINE_CODE_PADDING_PX}px`;
    }
    return 'line-height:1';
}

/** 按语法树保留嵌套渲染样式，并跳过渲染态真正移除的定界符。 */
export function renderedInlineParts(
    state: EditorState,
    parent: SyntaxNode,
    from: number,
    to: number,
    layout: InlineLayout,
    includeWidgetBuffers = false
): InlineMeasurePart[] {
    const parts: InlineMeasurePart[] = [];
    let cursor = from;
    if (includeWidgetBuffers && layout.listIndentWidth !== undefined) {
        const line = state.doc.lineAt(from);
        const leading = /^[ \t]+/.exec(line.text)?.[0];
        if (from === line.from && leading && leading.length <= to - from) {
            // 列表的源码空格在真实行内由定宽盒占位。探针也用相同宽度，复现编号前的留白。
            parts.push({ text: leading, style: `display:inline-block;height:0;overflow:hidden;width:${layout.listIndentWidth}px` });
            cursor = from + leading.length;
        }
    }
    const pushText = (end: number) => {
        if (cursor < end) {
            const text = state.doc.sliceString(cursor, end);
            parts.push(includeWidgetBuffers ? { text, sourceFrom: cursor } : { text });
        }
    };
    const visit = (node: SyntaxNode): void => {
        if (node.to <= from || node.from >= to) return;
        if (includeWidgetBuffers && layout.quotedList && node.name === 'QuoteMark') {
            pushText(Math.max(from, node.from));
            const gap = Number(state.doc.sliceString(node.to, node.to + 1) === ' ');
            cursor = Math.max(cursor, Math.min(to, node.to + gap));
            return;
        }
        const isHeadingMark = node.name === 'HeaderMark' && node.parent?.name.startsWith('ATXHeading');
        if (includeWidgetBuffers && layout.numberedMarkerWidths?.length &&
            (node.name === 'ListMark' || isHeadingMark)) {
            const isClosingMark = isHeadingMark && node.parent?.getChild('HeaderMark')?.from !== node.from;
            const width = layout.numberedMarkerWidths[isClosingMark ? 1 : 0];
            if (Number.isFinite(width)) {
                pushText(Math.max(from, node.from));
                parts.push({ text: state.doc.sliceString(node.from, node.to),
                    style: `display:inline-block;white-space:pre;text-indent:0;width:${width}px` });
                cursor = Math.max(cursor, Math.min(to, node.to));
                return;
            }
        }
        const info = describeOpenElement(node);
        const linkMarks = node.name === 'Link' ? node.getChildren('LinkMark') : [];
        if (info || linkMarks.length >= 4) {
            pushText(Math.max(from, node.from));
            const innerFrom = Math.max(from, info?.contentFrom ?? linkMarks[0].to);
            const innerTo = Math.min(to, info?.contentTo ?? linkMarks[1].from);
            if (innerFrom < innerTo) {
                const inner = renderedInlineParts(state, node, innerFrom, innerTo, layout, includeWidgetBuffers);
                if (includeWidgetBuffers && from <= node.from) parts.push({ widgetBuffer: true });
                parts.push(info ? { style: renderedStyle(node.name, layout), parts: inner } : { parts: inner });
                if (includeWidgetBuffers && node.to <= to) parts.push({ widgetBuffer: true });
            }
            cursor = Math.max(cursor, Math.min(to, node.to));
            return;
        }
        for (let child = node.childAfter(from); child && child.from < to; child = child.nextSibling) {
            visit(child);
        }
    };
    for (let child = parent.childAfter(from); child && child.from < to; child = child.nextSibling) {
        visit(child);
    }
    pushText(to);
    return parts;
}

/** 单击嵌套格式时，外层格式仍然渲染，字号和字重也会继续继承。 */
export function withInlineAncestors(
    info: OpenElementInfo,
    layout: InlineLayout,
    parts: InlineMeasurePart[]
): InlineMeasurePart[] {
    for (let parent = info.node.parent; parent; parent = parent.parent) {
        if (isInlineFormatNode(parent.name)) {
            parts = [{ style: renderedStyle(parent.name, layout), parts }];
        }
    }
    return parts;
}

export interface OpenScale {
    scale: number;
    letterSpacing: number;
    delimiterScale: number;
    marginRight: number;
    keepOnOneLine?: boolean;
    boxWidth?: number;
    visualFragments?: Array<{ length: number; scale: OpenScale }>;
}

export const DEFAULT_OPEN_SCALE: OpenScale = {
    scale: 1, letterSpacing: 0, delimiterScale: 1, marginRight: 0,
};

export function openScaleStyle(info: OpenElementInfo, result: OpenScale): string {
    const tail = !info.marks.some((mark) => mark.to === info.to) && result.marginRight
        ? `;margin-right:${result.marginRight.toFixed(4)}px` : '';
    const whiteSpace = result.keepOnOneLine || result.boxWidth !== undefined ? ';white-space:pre' : '';
    const box = result.boxWidth === undefined ? '' :
        `;display:inline-block;box-sizing:border-box;vertical-align:baseline;width:${result.boxWidth.toFixed(4)}px`;
    return `font-size:${result.scale.toFixed(4)}em;letter-spacing:${result.letterSpacing.toFixed(3)}px${tail}${whiteSpace}${box}`;
}

/** 尾差只加在末尾标记上，避免多行或嵌套装饰把同一个补偿应用多次。 */
export function openDelimiterStyle(result: OpenScale, isLast: boolean): string {
    const size = result.delimiterScale === 1 ? '' : `font-size:${result.delimiterScale.toFixed(4)}em;`;
    return size + (isLast && result.marginRight ? `margin-right:${result.marginRight.toFixed(4)}px` : '');
}

export function openInlinePart(state: EditorState, info: OpenElementInfo, result: OpenScale): InlineMeasurePart {
    const parts: InlineMeasurePart[] = [];
    let cursor = info.from;
    for (const mark of info.marks) {
        if (cursor < mark.from) parts.push({ text: state.doc.sliceString(cursor, mark.from) });
        parts.push({
            text: state.doc.sliceString(mark.from, mark.to),
            style: openDelimiterStyle(result, mark.to === info.to) || 'color:inherit',
        });
        cursor = mark.to;
    }
    if (cursor < info.to) parts.push({ text: state.doc.sliceString(cursor, info.to) });
    return { style: `${openScaleStyle(info, result)};line-height:1`, parts };
}

const MIN_OPEN_SCALE = 0.55;
const MAX_LETTER_SPACING = 1.5;
const OPEN_SCALES = Array.from({ length: 19 }, (_, index) => 1 - index * 0.025);
const openScaleCache = new Map<string, OpenScale>();

export function openScaleCacheSize(): number {
    return openScaleCache.size;
}

export interface OpenScaleInput {
    info: OpenElementInfo;
    layout: InlineLayout;
    targetWidth?: number;
}

export function computeOpenScales(state: EditorState, inputs: OpenScaleInput[]): OpenScale[] {
    const batch = new MeasureBatch();
    const results = inputs.map(() => DEFAULT_OPEN_SCALE);
    const jobs = inputs.flatMap(({ info, layout, targetWidth }, index) => {
        const source = state.doc.sliceString(info.from, info.to);
        if (!source || info.contentFrom >= info.contentTo) return [];
        const rendered = {
            style: renderedStyle(info.node.name, layout),
            parts: renderedInlineParts(state, info.node, info.contentFrom, info.contentTo, layout),
        };
        const underRow = (part: InlineMeasurePart) => [{
            style: layout.fontCss,
            parts: withInlineAncestors(info, layout, [part]),
        }];
        const targetParts = underRow(rendered);
        const key = JSON.stringify([layout.fontGeneration, source, targetParts, targetWidth,
            info.marks.map((mark) => [mark.from - info.from, mark.to - info.from])]);
        const cached = openScaleCache.get(key);
        if (cached) {
            results[index] = cached;
            return [];
        }
        const targetProbe = targetWidth === undefined ? batch.add(targetParts) : undefined;
        const codeSize = Number.parseFloat(layout.codeSize);
        const maxScale = info.node.name === 'InlineCode' && layout.codeSize.endsWith('em') && codeSize > 0
            ? codeSize : 1;
        const scales = [...new Set([maxScale, ...OPEN_SCALES.filter((scale) => scale < maxScale)])];
        const measure = (result: OpenScale, queue: MeasureBatch) =>
            queue.add(underRow(openInlinePart(state, info, result)));
        const candidates = [
            ...scales.map((scale) => ({ ...DEFAULT_OPEN_SCALE, scale })),
            ...[0.75, 0.5, 0.25, 0.1].map((delimiterScale) => ({
                ...DEFAULT_OPEN_SCALE, scale: Math.min(maxScale, MIN_OPEN_SCALE), delimiterScale,
            })),
        ].map((result) => ({ result, probe: measure(result, batch) }));
        return [{ index, key, targetProbe, targetWidth, candidates, measure, charCount: [...source].length, code: info.node.name === 'InlineCode' }];
    });

    const widths = batch.flush();
    const verify = new MeasureBatch();
    const selected = jobs.flatMap((job) => {
        const target = job.targetProbe === undefined ? job.targetWidth ?? 0 : widths[job.targetProbe];
        if (!(target > 0)) return [];
        const withinLetterSpacing = (probe: number) => Math.abs(target - widths[probe]) <= MAX_LETTER_SPACING * job.charCount;
        let chosen = job.code ? job.candidates.find(({ probe }) => withinLetterSpacing(probe)) : undefined;
        chosen ??= job.candidates.filter(({ result }) => result.delimiterScale === 1)
            .reduce((best, next) => Math.abs(target - widths[next.probe]) < Math.abs(target - widths[best.probe]) - 0.01 ? next : best);
        // 极短的源码优先收窄定界符，避免负间距把后面的字拉到源码上。
        if (widths[chosen.probe] - target > MAX_LETTER_SPACING * job.charCount) {
            chosen = job.candidates.find(({ result, probe }) => result.delimiterScale < 1 && withinLetterSpacing(probe))
                ?? job.candidates[job.candidates.length - 1];
        }
        const spacing = (target - widths[chosen.probe]) / job.charCount;
        const result = {
            ...chosen.result,
            letterSpacing: Math.max(-MAX_LETTER_SPACING, Math.min(MAX_LETTER_SPACING, spacing)),
        };
        // 固定宽度的视觉片段由外盒占位，无需再量尾部边距。
        const probe = job.targetWidth === undefined ? job.measure(result, verify) : undefined;
        return [{ job, result, target, probe }];
    });

    // 字距应用到真实字符簇后再量一次，末尾间距只承担实际剩余的小数宽差。
    const verified = verify.flush();
    for (const { job, result, target, probe } of selected) {
        result.marginRight = probe === undefined ? 0 : target - verified[probe];
        if (openScaleCache.size >= 300) openScaleCache.clear();
        openScaleCache.set(job.key, result);
        results[job.index] = result;
    }
    return results;
}
