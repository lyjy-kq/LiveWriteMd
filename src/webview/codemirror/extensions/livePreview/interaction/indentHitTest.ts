import { countColumn } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';

/** 行首缩进用定宽盒显示，源码可能是空格、Tab 或两者混合。 */
export function indentSpace(view: EditorView, element: Element) {
    const from = view.posAtDOM(element);
    const line = view.state.doc.lineAt(from);
    const indent = /^[ \t]+/.exec(line.text)?.[0];
    if (from !== line.from || !indent) return null;
    const tabSize = view.state.tabSize;
    const columns = countColumn(indent, tabSize);
    return {
        from,
        to: from + indent.length,
        fractionAt: (pos: number) => countColumn(indent, tabSize, pos - from) / columns,
    };
}

/** 缩进盒没有文字高度，鼠标命中按可见宽度换算到实际空白字符。 */
export function indentPosAtCoords(view: EditorView, clientX: number, clientY: number): number | null {
    const row = view.contentDOM.ownerDocument.elementFromPoint(clientX, clientY)?.closest('.cm-line');
    if (!row || !view.contentDOM.contains(row)) return null;
    const element = row.querySelector('.cm-md-indent-space');
    if (!element) return null;
    const box = element.getBoundingClientRect();
    if (box.width <= 0 || clientX < box.left || clientX > box.right) return null;
    const rowBox = row.getBoundingClientRect();
    const lineHeight = Number.parseFloat(getComputedStyle(row).lineHeight) * view.scaleY;
    if (lineHeight > 0 && clientY >= rowBox.top + lineHeight) return null;
    const indent = indentSpace(view, element);
    if (!indent) return null;

    const fraction = (clientX - box.left) / box.width;
    for (let pos = indent.from; pos < indent.to; pos++) {
        if (fraction < (indent.fractionAt(pos) + indent.fractionAt(pos + 1)) / 2) return pos;
    }
    return indent.to;
}
