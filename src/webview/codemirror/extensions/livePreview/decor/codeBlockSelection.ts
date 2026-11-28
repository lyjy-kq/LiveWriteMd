import { Prec } from '@codemirror/state';
import { Direction, EditorView, layer, RectangleMarker, ViewPlugin, type ViewUpdate } from '@codemirror/view';
import { indentSpace } from '../interaction/indentHitTest.js';

const widgetSelector = [
    '.cm-md-math-inline', '.cm-md-math-block', '.cm-md-mermaid-wrapper',
    '.cm-md-frontmatter', '.cm-md-image-wrapper', '.cm-md-details',
].join(',');

interface Span {
    left: number;
    right: number;
}

/** 测量选中文字的真实横向范围，但用视觉行的高度画背景，避免不同字号把高亮切碎。 */
function selectionMarkers(view: EditorView): RectangleMarker[] {
    const ranges = view.state.selection.ranges.filter((range) => !range.empty);
    if (ranges.length === 0) return [];

    const scroll = view.scrollDOM.getBoundingClientRect();
    const baseLeft = scroll.left - view.scrollDOM.scrollLeft * view.scaleX +
        (view.textDirection === Direction.RTL ? scroll.width - view.scrollDOM.clientWidth * view.scaleX : 0);
    const baseTop = scroll.top - view.scrollDOM.scrollTop * view.scaleY;
    const markers: RectangleMarker[] = [];
    const domRange = view.contentDOM.ownerDocument.createRange();
    for (const row of view.contentDOM.querySelectorAll<HTMLElement>('.cm-line')) {
        const from = view.posAtDOM(row);
        const to = view.posAtDOM(row, row.childNodes.length);
        const selected = ranges.filter((range) => range.from < to && range.to > from);
        if (selected.length === 0) continue;

        const box = row.getBoundingClientRect();
        const style = getComputedStyle(row);
        const px = (value: string) => (Number.parseFloat(value) || 0) * view.scaleY;
        const top = box.top + px(style.paddingTop) + px(style.borderTopWidth);
        const bottom = box.bottom - px(style.paddingBottom) - px(style.borderBottomWidth);
        if (bottom <= top) continue;
        const lineHeight = px(style.lineHeight) || view.defaultLineHeight * view.scaleY;
        if (lineHeight <= 0) continue;
        const bands: Span[][] = Array.from({ length: Math.max(1, Math.round((bottom - top) / lineHeight)) }, () => []);
        const addSpan = (left: number, right: number, center: number) => {
            if (right <= left) return;
            const band = Math.max(0, Math.min(bands.length - 1, Math.floor((center - top) / lineHeight)));
            bands[band].push({ left, right });
        };

        const readChild = (child: Node): void => {
            if (child instanceof Element) {
                if (child.matches(widgetSelector)) return;
                if (child.matches('.cm-md-indent-space, .cm-md-number-prefix, .cm-tab')) {
                    const indent = child.matches('.cm-md-indent-space') ? indentSpace(view, child) : null;
                    const start = indent?.from ?? view.posAtDOM(child);
                    const end = indent?.to ?? (child.matches('.cm-tab') ? start + 1 : view.posAtDOM(child, child.childNodes.length));
                    if (end <= start) return;
                    const rect = child.getBoundingClientRect();
                    const fractionAt = indent?.fractionAt ?? ((pos: number) => (pos - start) / (end - start));
                    for (const range of selected) {
                        const left = Math.max(start, range.from);
                        const right = Math.min(end, range.to);
                        if (left < right) addSpan(rect.left + rect.width * fractionAt(left),
                            rect.left + rect.width * fractionAt(right), rect.top + rect.height / 2);
                    }
                    return;
                }
                child.childNodes.forEach(readChild);
            } else if (child instanceof Text && child.length > 0) {
                const start = view.posAtDOM(child);
                const end = view.posAtDOM(child, child.length);
                if (end - start !== child.length) return;
                for (const range of selected) {
                    const left = Math.max(start, range.from);
                    const right = Math.min(end, range.to);
                    if (left >= right) continue;
                    domRange.setStart(child, left - start);
                    domRange.setEnd(child, right - start);
                    for (const rect of domRange.getClientRects()) {
                        addSpan(rect.left, rect.right, rect.top + rect.height / 2);
                    }
                }
            }
        };
        row.childNodes.forEach(readChild);

        bands.forEach((spans, band) => {
            // 相邻字形、数字盒及前导空白画成同一个矩形，保留不连续的选区。
            spans.sort((left, right) => left.left - right.left);
            const merged: Span[] = [];
            for (const span of spans) {
                const previous = merged[merged.length - 1];
                if (previous && span.left <= previous.right + 0.5) previous.right = Math.max(previous.right, span.right);
                else merged.push(span);
            }
            const y = top + band * lineHeight;
            const height = band === bands.length - 1 ? bottom - y : lineHeight;
            for (const span of merged) {
                markers.push(new RectangleMarker('cm-lwm-selection', span.left - baseLeft,
                    y - baseTop, span.right - span.left, height));
            }
        });
    }
    return markers;
}

class WidgetSelection {
    private frame = 0;

    constructor(view: EditorView) {
        this.refresh(view);
    }

    update(update: ViewUpdate): void {
        if (update.docChanged || update.selectionSet || update.viewportChanged) this.refresh(update.view);
    }

    private refresh(view: EditorView): void {
        cancelAnimationFrame(this.frame);
        this.frame = requestAnimationFrame(() => {
            const ranges = view.state.selection.ranges;
            for (const widget of view.contentDOM.querySelectorAll(widgetSelector)) {
                const position = view.posAtDOM(widget);
                widget.classList.toggle('cm-widget-selected', ranges.some((range) =>
                    position >= range.from && position < range.to));
            }
        });
    }

    destroy(): void {
        cancelAnimationFrame(this.frame);
    }
}

export const codeBlockSelectionPlugin = [
    layer({
        above: true,
        class: 'cm-lwm-selection-layer',
        markers: selectionMarkers,
        update: (update) => update.docChanged || update.selectionSet || update.viewportChanged,
    }),
    ViewPlugin.fromClass(WidgetSelection),
    Prec.highest(EditorView.theme({
        // 保留 CodeMirror 光标层，只替换其默认选区矩形和浏览器原生高亮。
        '.cm-selectionLayer': { display: 'none !important' },
        '.cm-line::selection, .cm-line ::selection': { backgroundColor: 'transparent !important' },
        '.cm-lwm-selection-layer': { pointerEvents: 'none' },
    })),
];
