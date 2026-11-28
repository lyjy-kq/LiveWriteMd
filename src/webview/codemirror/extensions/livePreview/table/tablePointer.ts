/**
 * 表格指针落点解析（正文 / 导图节点 / 幻灯片共用）。
 *
 * 为什么不能只靠 CodeMirror 的 `posAtCoords`：
 * - 导图节点的 mini-CM 里，表格行被 live 预览的行装饰撑高，CM 的高度缓存
 *   有时还停在装饰生效前，「y → 行」会算错行；
 * - 幻灯片整页用 CSS zoom 缩放，坐标空间和文档空间不是一回事；
 * - 表格行里还有 font-size:0 的管道线缝隙、零宽装饰 mark。
 *
 * 所以这里优先用**真实 DOM**：
 * 1. 指针下就是某个 `.cm-md-tcell` → `posAtDOM` 直接拿到格内位置（最可靠）；
 * 2. 否则找 `.cm-line`，按点击 x 与这一行各格子的左右边界取最近的一格；
 * 3. 最后才退回原生 `posAtCoords`。
 *
 * 右键菜单（正文 / 导图 / 幻灯片）和表格边缘「+」的命中都用这一套。
 *
 * @module webview/codemirror/extensions/livePreview/table/tablePointer
 */

import type { EditorView } from '@codemirror/view';
import { cellAt } from './tableCellSelection.js';
import { splitRowText } from './tableDetect.js';

/**
 * 指针下的格子元素。
 *
 * event.target 可能已经脱离 DOM（导图里占位节点被临时替换成真实 CM 时），
 * 这时按坐标重新命中一次。
 *
 * @param view - 编辑器视图
 * @param event - 鼠标事件
 * @returns 属于这个视图的格子元素；没有时返回 null
 */
function cellElementAt(view: EditorView, event: MouseEvent): HTMLElement | null {
    const target = event.target instanceof Element ? event.target : null;
    const direct = target?.closest<HTMLElement>('.cm-md-tcell') ?? null;
    if (direct && view.contentDOM.contains(direct)) return direct;
    const hit =
        document
            .elementFromPoint(event.clientX, event.clientY)
            ?.closest<HTMLElement>('.cm-md-tcell') ?? null;
    return hit && view.contentDOM.contains(hit) ? hit : null;
}

/**
 * 指针下的行元素（同样的「先 event.target、后坐标命中」策略）。
 *
 * @param view - 编辑器视图
 * @param event - 鼠标事件
 * @returns 属于这个视图的行元素；没有时返回 null
 */
function lineElementAt(view: EditorView, event: MouseEvent): HTMLElement | null {
    const target = event.target instanceof Element ? event.target : null;
    const direct = target?.closest<HTMLElement>('.cm-line') ?? null;
    if (direct && view.contentDOM.contains(direct)) return direct;
    const hit =
        document
            .elementFromPoint(event.clientX, event.clientY)
            ?.closest<HTMLElement>('.cm-line') ?? null;
    return hit && view.contentDOM.contains(hit) ? hit : null;
}

/**
 * 在一行里按点击 x 找最接近的格子起点。
 *
 * 各格子的左右边界用 `coordsAtPos` 读真实 DOM（不受高度缓存影响）；
 * 点击落在格子内部时距离为 0，落在管道线缝隙里时取最近的一格。
 *
 * @param view - 编辑器视图
 * @param linePos - 这一行的任意文档位置
 * @param x - 点击的视口 x
 * @returns 最近格子的行内起点；不是表格行时返回 null
 */
export function nearestCellPosByX(
    view: EditorView,
    linePos: number,
    x: number
): number | null {
    const line = view.state.doc.lineAt(linePos);
    const segments = splitRowText(line.text);
    if (segments.length === 0) return null;
    let best: number | null = null;
    let bestDist = Number.POSITIVE_INFINITY;
    for (const seg of segments) {
        const from = line.from + seg.from;
        const to = line.from + seg.to;
        // 格子左右边界：首字符右侧 / 末字符右侧；取不到就跳过
        const startRect = view.coordsAtPos(from, 1) ?? view.coordsAtPos(from);
        const endRect = view.coordsAtPos(to, -1) ?? view.coordsAtPos(to);
        if (!startRect) continue;
        const left = startRect.left;
        const right = endRect ? endRect.right : startRect.right;
        const dist = x < left ? left - x : x > right ? x - right : 0;
        if (dist < bestDist) {
            bestDist = dist;
            best = from;
        }
    }
    return best;
}

/**
 * 右键 / 指针落点 → 表格源码里的文档位置。
 *
 * @param view - 编辑器视图
 * @param event - contextmenu / mousedown 事件
 * @returns 文档位置；完全定位不到时返回 null
 */
export function tablePosAtEvent(view: EditorView, event: MouseEvent): number | null {
    // 1. 格子元素本体：DOM 区间就是答案，完全不走 CM 的高度缓存。
    //    先验一次 cellAt —— 点在格子边框外（但仍命中 span）时它可能是 null，
    //    那就继续用坐标路径，别把菜单解析到表格外。
    const cellEl = cellElementAt(view, event);
    if (cellEl) {
        try {
            const pos = view.posAtDOM(cellEl, 0);
            if (cellAt(view.state, pos)) return pos;
        } catch {
            /* 行正在被替换：继续走坐标 */
        }
    }

    // 2. 行元素 + 点击 x 归属到最近一格
    const lineEl = lineElementAt(view, event);
    if (lineEl) {
        try {
            const linePos = view.posAtDOM(lineEl, 0);
            return nearestCellPosByX(view, linePos, event.clientX) ?? linePos;
        } catch {
            /* 同上 */
        }
    }

    // 3. 原生坐标命中。CM 的类型是 number | null，实测高度缓存异常时会真的
    //    返回 undefined，这里统一归一成 null。
    return view.posAtCoords({ x: event.clientX, y: event.clientY }) ?? null;
}

/**
 * 右键 / 指针落点 → 所在格子区间。
 *
 * @param view - 编辑器视图
 * @param event - 鼠标事件
 * @returns 格子区间；不在表格里时返回 null
 */
export function tableCellAtEvent(
    view: EditorView,
    event: MouseEvent
): { from: number; to: number } | null {
    const pos = tablePosAtEvent(view, event);
    return pos == null ? null : cellAt(view.state, pos);
}
