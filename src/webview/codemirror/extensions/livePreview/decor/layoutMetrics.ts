/** 用浏览器实际排版量宽，保留渲染和源码中的 span 边界。 */
export interface InlineMeasurePart {
    text?: string;
    style?: string;
    parts?: InlineMeasurePart[];
    widgetBuffer?: boolean;
    sourceFrom?: number;
}

export function appendInlineMeasureParts(
    parent: HTMLElement,
    parts: InlineMeasurePart[],
    sourceOffsets?: Map<Text, number>
): void {
    for (const part of parts) {
        if (part.widgetBuffer) {
            // 隐藏的 Markdown 标记由 CodeMirror 替换成零宽 widget。缓冲图虽不占宽，仍提供断行机会。
            const buffer = parent.ownerDocument.createElement('img');
            buffer.style.cssText = 'display:inline;width:0;height:1em;vertical-align:text-top';
            parent.appendChild(buffer);
            continue;
        }
        if (!part.style && !part.parts) {
            const text = parent.ownerDocument.createTextNode(part.text ?? '');
            parent.appendChild(text);
            if (part.sourceFrom !== undefined) sourceOffsets?.set(text, part.sourceFrom);
            continue;
        }
        const span = parent.ownerDocument.createElement('span');
        if (part.style) span.style.cssText = part.style;
        if (part.parts) appendInlineMeasureParts(span, part.parts, sourceOffsets);
        else span.textContent = part.text ?? '';
        parent.appendChild(span);
    }
}

export class MeasureBatch {
    private parts: InlineMeasurePart[][] = [];

    add(parts: InlineMeasurePart[]): number {
        return this.parts.push(parts) - 1;
    }

    flush(): number[] {
        const items = this.parts;
        this.parts = [];
        if (items.length === 0 || !document.body) return items.map(() => 0);
        const host = document.createElement('div');
        host.style.cssText = 'position:absolute;left:-9999px;top:0;visibility:hidden;pointer-events:none;contain:layout style';
        host.setAttribute('aria-hidden', 'true');
        const probes = items.map((parts) => {
            const probe = document.createElement('div');
            probe.style.cssText = 'width:max-content;white-space:pre';
            appendInlineMeasureParts(probe, parts);
            host.appendChild(probe);
            return probe;
        });
        // 先写完所有探针，再统一读布局，避免每个候选字号触发一次布局。
        document.body.appendChild(host);
        try {
            return probes.map((probe) => probe.getBoundingClientRect().width);
        } finally {
            host.remove();
        }
    }
}
