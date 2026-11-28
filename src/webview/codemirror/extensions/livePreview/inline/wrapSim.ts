import { appendInlineMeasureParts, type InlineMeasurePart } from '../decor/layoutMetrics.js';
import type { InlineLayout } from './openScale.js';

interface Fragment {
    left: number;
    right: number;
    top: number;
    height: number;
}

export interface WrapRead {
    height: number;
    segments: Fragment[][];
    textFragments: Map<number, TextFragment[]>;
}

interface TextFragment {
    from: number;
    width: number;
}

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** 从浏览器已经排好的文本中反查换行点，按字素切分以免拆开组合字符。 */
function lineStartOffsets(range: Range, text: Text, lineCount: number): number[] {
    const starts = [0];
    if (lineCount <= 1) return starts;
    const offsets = Array.from(graphemes.segment(text.data), ({ index }) => index);
    offsets.push(text.length);
    let start = 0;
    for (let line = 0; line < lineCount - 1; line++) {
        let low = start + 1;
        let high = offsets.length - 1;
        // 给范围逐渐加字，最后一个仍留在本行的字就是这段的末尾。
        while (low < high) {
            const middle = Math.ceil((low + high) / 2);
            range.setEnd(text, offsets[middle]);
            if (range.getClientRects().length <= line + 1) low = middle;
            else high = middle - 1;
        }
        if (low >= offsets.length - 1) return [];
        starts.push(offsets[low]);
        start = low;
    }
    return starts;
}

function measureTextFragments(
    element: Element,
    fragments: Fragment[],
    sourceOffsets: Map<Text, number>,
    top: number
): TextFragment[] {
    const starts = fragments.map(() => Number.POSITIVE_INFINITY);
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    for (let text = walker.nextNode() as Text | null; text; text = walker.nextNode() as Text | null) {
        const sourceFrom = sourceOffsets.get(text);
        if (sourceFrom === undefined) continue;
        range.selectNodeContents(text);
        const rects = Array.from(range.getClientRects());
        if (!rects.length) continue;
        const offsets = lineStartOffsets(range, text, rects.length);
        if (offsets.length !== rects.length) return [];
        rects.forEach((rect, index) => {
            // 同一视觉行内可混排字号不同的文字。用片段中心匹配所在行。
            const center = rect.top - top + rect.height / 2;
            let closest = 0;
            let distance = Number.POSITIVE_INFINITY;
            fragments.forEach((fragment, row) => {
                const gap = Math.abs(center - fragment.top - fragment.height / 2);
                if (gap < distance) {
                    closest = row;
                    distance = gap;
                }
            });
            starts[closest] = Math.min(starts[closest], sourceFrom + offsets[index]);
        });
    }
    if (starts.some((start, index) => !Number.isFinite(start) || (index > 0 && start <= starts[index - 1]))) return [];
    return fragments.map((fragment, index) => ({ from: starts[index], width: fragment.right - fragment.left }));
}

/** 批量排完整的逻辑行，记录每段在各个视觉行里的位置。 */
export class WrapSim {
    private readonly host = document.createElement('div');
    private readonly rows: Array<{ row: HTMLElement; trackText?: number[]; sourceOffsets: Map<Text, number> }> = [];

    constructor() {
        this.host.style.cssText = 'position:absolute;left:-9999px;top:0;visibility:hidden;pointer-events:none;contain:layout style';
        this.host.setAttribute('aria-hidden', 'true');
    }

    add(layout: InlineLayout, segments: InlineMeasurePart[][], trackText?: number[]): number {
        const row = document.createElement('div');
        row.style.cssText = `${layout.rowCss};box-sizing:content-box;width:${layout.width}px;padding:0;border:0`;
        const sourceOffsets = new Map<Text, number>();
        appendInlineMeasureParts(row, segments.map((parts) => ({ parts })), trackText?.length ? sourceOffsets : undefined);
        this.host.appendChild(row);
        this.rows.push({ row, trackText, sourceOffsets });
        return this.rows.length - 1;
    }

    flush(): WrapRead[] {
        if (this.rows.length === 0) return [];
        document.body.appendChild(this.host);
        try {
            return this.rows.map(({ row, trackText, sourceOffsets }) => {
                const bounds = row.getBoundingClientRect();
                const segments = Array.from(row.children, (segment) =>
                    Array.from(segment.getClientRects(), (rect) => ({
                        left: rect.left - bounds.left,
                        right: rect.right - bounds.left,
                        top: rect.top - bounds.top,
                        height: rect.height,
                    })).filter((rect) => rect.right !== rect.left)
                );
                const textFragments = new Map<number, TextFragment[]>();
                for (const index of trackText ?? []) {
                    if (segments[index].length) {
                        textFragments.set(index, measureTextFragments(row.children[index], segments[index], sourceOffsets, bounds.top));
                    }
                }
                return { height: bounds.height, segments, textFragments };
            });
        } finally {
            this.host.remove();
            this.rows.length = 0;
            this.host.replaceChildren();
        }
    }
}
