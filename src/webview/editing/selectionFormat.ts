/**
 * 选中文本格式：三态计算 + 格式开关命令。
 *
 * 这里只做「读写 EditorView」的纯逻辑，不碰 DOM 浮层（浮层见
 * selectionToolbar.ts）。主编辑器、导图节点 mini-CM、幻灯片块 mini-CM
 * 共用同一套命令 —— 它们都是 CodeMirror EditorView，选区与事务语义一致。
 *
 * ## 三态口径
 *
 * - active：选区**完整**落在某格式内（或把整段格式连标记一起选中）；
 * - mixed ：选区与某格式相交，但没有完整落在里面；
 * - off   ：选区与格式不相交。
 *
 * 块级格式（标题 / 引用 / 列表 / 任务列表）按「选区覆盖的每一行」统计：
 * 全部命中 = active，部分命中 = mixed。
 *
 * @module webview/editing/selectionFormat
 */

import {
    ChangeSet,
    EditorSelection,
    EditorState,
    Transaction,
    type ChangeSpec,
} from '@codemirror/state';
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import type { SyntaxNode } from '@lezer/common';
import { EditorView } from '@codemirror/view';
import {
    toggleBold,
    toggleInlineCode,
    toggleItalic,
    toggleStrikethrough,
} from '../codemirror/extensions/keymap.js';

// =============================================================================
// 对外类型
// =============================================================================

/** 行内格式种类。 */
export type InlineFormatKind = 'bold' | 'italic' | 'strike' | 'code' | 'math';

/** 块级格式种类。 */
export type BlockFormatKind = 'quote' | 'bullet' | 'ordered' | 'task';

/** 三态。 */
export type FormatState = 'off' | 'active' | 'mixed';

/** 工具栏刷新一次需要的全部状态。 */
export interface SelectionFormatContext {
    /** 选中字符数（不复制选区全文：大文档全选时省掉一次字符串拷贝）。 */
    chars: number;
    /** 选区覆盖的行数。 */
    lines: number;
    /** 当前编辑器是否只读。 */
    readOnly: boolean;
    /** 选区跨行（行内格式在这种选区下不可用）。 */
    multiLine: boolean;
    /** 选区位于代码块 / front matter 内（这里不做行内格式或块级改写）。 */
    inInertBlock: boolean;
    /** 行内格式三态。 */
    inline: Record<InlineFormatKind, FormatState>;
    /** 块公式 `$$ … $$` 的三态（按选区首尾行是否带 $$ 粗判）。 */
    blockMath: FormatState;
    /** 标题：当前级别（多行且不一致时为 null）与三态。 */
    heading: { level: number | null; state: FormatState };
    /** 块级格式三态。 */
    block: Record<BlockFormatKind, FormatState>;
    /** 选区是否完整落在链接文字内。 */
    inLink: boolean;
    /** 链接 URL（没有链接时为 null）。 */
    linkUrl: string | null;
}

// =============================================================================
// 基础工具
// =============================================================================

/** 选区覆盖的行信息（行首偏移 + 文本）。 */
interface LineInfo {
    from: number;
    to: number;
    text: string;
}

/**
 * 选区实际覆盖的末行。
 *
 * 选区恰好停在下一行行首时（`to === lineAt(to).from`，常见于三击整行 /
 * Ctrl+A / 拖到行尾外），那一下是行尾换行，不该算成「跨行」——
 * 否则导图节点的 Ctrl+A（文档末尾还有哨兵换行）会把行内按钮全禁掉。
 */
function lastCoveredLine(state: EditorState, from: number, to: number) {
    const safeTo = Math.min(to, state.doc.length);
    const end =
        safeTo > from && state.doc.lineAt(safeTo).from === safeTo
            ? safeTo - 1
            : safeTo;
    return state.doc.lineAt(Math.max(from, end));
}

/**
 * 取选区覆盖的所有行（含首尾只选了一半的行）。
 *
 * @param state - 编辑器状态
 * @returns 按行号升序排列的行信息
 */
function selectedLineInfos(state: EditorState): LineInfo[] {
    const { from, to } = state.selection.main;
    const first = state.doc.lineAt(Math.min(from, state.doc.length));
    const last = lastCoveredLine(state, from, to);
    const infos: LineInfo[] = [];
    for (let number = first.number; number <= last.number; number += 1) {
        const line = state.doc.line(number);
        infos.push({ from: line.from, to: line.to, text: line.text });
    }
    return infos;
}

/**
 * 取一段位置上「够用」的语法树。
 *
 * 不整篇 parse：让解析器推进到选区所在行的**下一行行尾**即可。
 * 多解析一行是因为 Setext 标题的下划线在标题的下一行 —— 只看当前行
 * 行尾时，语法树里还只有 Paragraph，认不出「下划线标题」。
 */
function treeAround(state: EditorState, to: number) {
    const line = state.doc.lineAt(Math.max(0, Math.min(to, state.doc.length)));
    const upto =
        line.number < state.doc.lines
            ? state.doc.line(line.number + 1).to
            : line.to;
    return ensureSyntaxTree(state, upto, 30) ?? syntaxTree(state);
}

/**
 * 从语法节点向上找第一个指定名称的祖先。
 */
function climbToNode(start: SyntaxNode | null, name: string): SyntaxNode | null {
    for (let node = start; node; node = node.parent) {
        if (node.name === name) return node;
    }
    return null;
}

/**
 * 取格式节点的首尾标记子节点。
 */
function extractMarkPair(
    node: SyntaxNode,
    markName: string
): { open: SyntaxNode; close: SyntaxNode } | null {
    let open: SyntaxNode | null = node.firstChild;
    while (open && open.name !== markName) open = open.nextSibling;
    let close: SyntaxNode | null = node.lastChild;
    while (close && close.name !== markName) close = close.prevSibling;
    if (!open || !close || open === close || open.to > close.from) return null;
    return { open, close };
}

/** 行内格式的语法树定义。 */
const INLINE_NODE_DEFS = {
    bold: { nodeName: 'StrongEmphasis', markName: 'EmphasisMark', marker: '**' },
    italic: { nodeName: 'Emphasis', markName: 'EmphasisMark', marker: '*' },
    strike: { nodeName: 'Strikethrough', markName: 'StrikethroughMark', marker: '~~' },
    code: { nodeName: 'InlineCode', markName: 'CodeMark', marker: '`' },
} as const;

/** 三态里最宽松的「相交」判断。 */
function intersects(node: SyntaxNode, from: number, to: number): boolean {
    return node.to > from && node.from < to;
}

/**
 * 收集与选区相交的指定类型语法节点。
 *
 * tree.iterate 会把区间内的祖先节点一并 enter，所以选区从节点中间开始时
 * 也能拿到那个格式节点（这正是「只选中加粗词的一部分」的场景）。
 */
function collectNodes(
    state: EditorState,
    tree: ReturnType<typeof treeAround>,
    from: number,
    to: number,
    name: string
): SyntaxNode[] {
    const nodes: SyntaxNode[] = [];
    const start = Math.max(0, from - 1);
    const end = Math.min(state.doc.length, to + 1);
    tree.iterate({
        from: start,
        to: end,
        enter: (ref) => {
            if (ref.name === name) nodes.push(ref.node);
        },
    });
    return nodes;
}

/**
 * 行内格式三态。
 */
function inlineFormatState(
    state: EditorState,
    tree: ReturnType<typeof treeAround>,
    from: number,
    to: number,
    def: { nodeName: string; markName: string }
): FormatState {
    const nodes = collectNodes(state, tree, from, to, def.nodeName);
    let hit = false;
    let covered = false;
    for (const node of nodes) {
        if (!intersects(node, from, to)) continue;
        hit = true;
        const marks = extractMarkPair(node, def.markName);
        if (!marks) continue;
        // 完整落在内容区（不含标记），或把整个格式节点连标记一起选中
        const insideContent = from >= marks.open.to && to <= marks.close.from;
        const wholeNode = from <= node.from && to >= node.to;
        if (insideContent || wholeNode) covered = true;
    }
    if (!hit) return 'off';
    return covered ? 'active' : 'mixed';
}

// =============================================================================
// 行内公式（`$…$` 不在语法树里，按行文本扫）
// =============================================================================

/** 行内公式区间（绝对偏移，end 不含）。 */
interface MathSpan {
    start: number;
    end: number;
}

/**
 * 扫描一行里的 `$…$` 区间。
 *
 * 跳过转义 `\$` 与块公式的 `$$`；没配对的孤立 `$` 直接忽略。
 */
function collectMathSpans(text: string, lineFrom: number): MathSpan[] {
    const spans: MathSpan[] = [];
    let index = 0;
    while (index < text.length) {
        if (text[index] === '\\') {
            index += 2;
            continue;
        }
        if (text[index] !== '$') {
            index += 1;
            continue;
        }
        // `$$` 是块公式标记，不参与行内配对
        if (text[index + 1] === '$') {
            index += 2;
            continue;
        }
        let close = index + 1;
        let found = -1;
        while (close < text.length) {
            if (text[close] === '\\') {
                close += 2;
                continue;
            }
            if (text[close] === '$') {
                if (text[close + 1] === '$') {
                    close += 2;
                    continue;
                }
                found = close;
                break;
            }
            close += 1;
        }
        if (found < 0) break;
        spans.push({ start: lineFrom + index, end: lineFrom + found + 1 });
        index = found + 1;
    }
    return spans;
}

/**
 * 行内公式三态：只看选区所在的那一行。
 */
function inlineMathState(
    state: EditorState,
    from: number,
    to: number,
    multiLine: boolean
): FormatState {
    if (multiLine) return 'off';
    const line = state.doc.lineAt(from);
    const spans = collectMathSpans(line.text, line.from);
    let hit = false;
    let covered = false;
    for (const span of spans) {
        if (span.end <= from || span.start >= to) continue;
        hit = true;
        const contentFrom = span.start + 1;
        const contentTo = span.end - 1;
        if (
            (from >= contentFrom && to <= contentTo) ||
            (from <= span.start && to >= span.end)
        ) {
            covered = true;
        }
    }
    if (!hit) return 'off';
    return covered ? 'active' : 'mixed';
}

// =============================================================================
// 链接
// =============================================================================

/** 链接信息。 */
export interface LinkInfo {
    node: SyntaxNode;
    labelFrom: number;
    labelTo: number;
    url: string;
    urlFrom: number;
    urlTo: number;
}

/**
 * 取选区所在的链接（选区两端必须落在同一个 Link 节点里）。
 */
export function linkAt(
    state: EditorState,
    tree: ReturnType<typeof treeAround>,
    from: number,
    to: number
): LinkInfo | null {
    const startNode = climbToNode(tree.resolveInner(from, 1), 'Link');
    const endNode = climbToNode(tree.resolveInner(to, -1), 'Link');
    if (!startNode || startNode !== endNode) return null;
    const marks = startNode.getChildren('LinkMark');
    if (marks.length < 4) return null;
    const urlNode = startNode.getChild('URL');
    const urlFrom = urlNode ? urlNode.from : marks[2].to;
    const urlTo = urlNode ? urlNode.to : marks[3].from;
    return {
        node: startNode,
        labelFrom: marks[0].to,
        labelTo: marks[1].from,
        url: state.sliceDoc(urlFrom, urlTo),
        urlFrom,
        urlTo,
    };
}

// =============================================================================
// 状态计算
// =============================================================================

/** 代码块祖先判定。 */
function inCodeBlockAt(
    tree: ReturnType<typeof treeAround>,
    pos: number
): boolean {
    for (const side of [1, 0, -1] as const) {
        let node: SyntaxNode | null = tree.resolveInner(pos, side);
        while (node) {
            if (node.name === 'FencedCode' || node.name === 'CodeBlock') {
                return true;
            }
            node = node.parent;
        }
    }
    return false;
}

/**
 * 选区是否落在 front matter 里。
 *
 * Front matter 不是 markdown 语法的一部分，Lezer 不会给它一个节点，
 * 按「文档第一行是 ---，往下找到闭合 ---」做文本判断。
 */
function inFrontmatter(state: EditorState, from: number, to: number): boolean {
    if (state.doc.line(1).text.trim() !== '---') return false;
    const firstLine = state.doc.lineAt(from).number;
    // 只在前 500 行里找闭合标记：正常 front matter 不会太长，
    // 也避免「文档开头恰好有个 --- 但根本没有 front matter」时扫全文
    const limit = Math.min(state.doc.lines, 500);
    for (let number = 2; number <= limit; number += 1) {
        const text = state.doc.line(number).text.trim();
        if (text === '---' || text === '...') {
            return firstLine <= number;
        }
    }
    return false;
}

/** ATX 标题级别；不是标题返回 null。 */
function headingLevel(text: string): number | null {
    const match = /^\s{0,3}(#{1,6})(?:\s+|$)/.exec(text);
    return match ? match[1].length : null;
}

/** 块级行匹配规则。 */
const BLOCK_TESTS: Record<BlockFormatKind, (text: string) => boolean> = {
    quote: (text) => /^\s*>\s?/.test(text),
    // 任务列表也算列表项，但「无序列表」按钮只认不带 checkbox 的项
    bullet: (text) => /^\s*[-*+]\s+(?!\[[ xX]\]\s)/.test(text),
    ordered: (text) => /^\s*\d+[.)]\s+/.test(text),
    task: (text) => /^\s*[-*+]\s+\[[ xX]\](\s+|$)/.test(text),
};

/**
 * 按行统计块级格式三态。
 */
function linesState(infos: LineInfo[], test: (text: string) => boolean): FormatState {
    const nonBlank = infos.filter((line) => line.text.trim() !== '');
    if (nonBlank.length === 0) return 'off';
    const matches = nonBlank.filter((line) => test(line.text)).length;
    if (matches === 0) return 'off';
    return matches === nonBlank.length ? 'active' : 'mixed';
}

/**
 * 块公式三态：选区首行带 `$$`、末行以 `$$` 结尾就算激活。
 *
 * 只看选区覆盖的行，不去全篇配对围栏 —— 工具栏每次选字都要刷新，
 * 大文档里扫全文不划算；选区只盖住公式内容时按钮不亮，但点击行为
 * 仍然正确（已有块公式会被拆掉）。
 */
function blockMathState(first: LineInfo, last: LineInfo): FormatState {
    const open = /^\s*\$\$/.test(first.text);
    const close = /\$\$\s*$/.test(last.text);
    if (open && close) return 'active';
    if (open || close) return 'mixed';
    return 'off';
}

/**
 * 计算工具栏需要的全部状态。
 *
 * @param view - 当前编辑器视图
 * @returns 选中文本的格式上下文
 */
export function getSelectionFormatContext(view: EditorView): SelectionFormatContext {
    const state = view.state;
    const selection = state.selection.main;
    const from = selection.from;
    const to = selection.to;
    const tree = treeAround(state, to);
    const firstLine = state.doc.lineAt(from);
    const lastLine = lastCoveredLine(state, from, to);
    const multiLine = firstLine.number !== lastLine.number;
    const infos = selectedLineInfos(state);
    // 行内格式的有效终点：末尾那一下换行不属于文字内容
    const inlineTo =
        to > from && state.doc.lineAt(Math.min(to, state.doc.length)).from === to
            ? to - 1
            : to;
    const readOnly =
        !state.facet(EditorView.editable) || state.facet(EditorState.readOnly);

    const headingLevels = infos
        .filter((line) => line.text.trim() !== '')
        .map((line) => headingLevel(line.text));
    const headings = headingLevels.filter((level) => level !== null) as number[];
    let headingState: FormatState = 'off';
    let headingCurrent: number | null = null;
    if (headings.length > 0) {
        if (headings.length < headingLevels.length) {
            headingState = 'mixed';
        } else if (headings.every((level) => level === headings[0])) {
            headingState = 'active';
            headingCurrent = headings[0];
        } else {
            headingState = 'mixed';
        }
    }

    const link = linkAt(state, tree, from, inlineTo);
    // 跨行选区下所有行内按钮都禁用，不必再为每种格式遍历一遍语法树
    const inline = multiLine
        ? { bold: 'off', italic: 'off', strike: 'off', code: 'off', math: 'off' } as const
        : {
              bold: inlineFormatState(state, tree, from, inlineTo, INLINE_NODE_DEFS.bold),
              italic: inlineFormatState(state, tree, from, inlineTo, INLINE_NODE_DEFS.italic),
              strike: inlineFormatState(state, tree, from, inlineTo, INLINE_NODE_DEFS.strike),
              code: inlineFormatState(state, tree, from, inlineTo, INLINE_NODE_DEFS.code),
              math: inlineMathState(state, from, inlineTo, multiLine),
          };

    return {
        chars: Math.max(0, inlineTo - from),
        lines: infos.length,
        readOnly,
        multiLine,
        inInertBlock:
            inCodeBlockAt(tree, from) ||
            inCodeBlockAt(tree, Math.max(0, inlineTo - 1)) ||
            inFrontmatter(state, from, to),
        inline,
        blockMath: blockMathState(infos[0], infos[infos.length - 1]),
        heading: { level: headingCurrent, state: headingState },
        block: {
            quote: linesState(infos, BLOCK_TESTS.quote),
            bullet: linesState(infos, BLOCK_TESTS.bullet),
            ordered: linesState(infos, BLOCK_TESTS.ordered),
            task: linesState(infos, BLOCK_TESTS.task),
        },
        inLink: link !== null,
        linkUrl: link?.url ?? null,
    };
}

// =============================================================================
// 行内格式命令
// =============================================================================

/**
 * 切换 `$…$` 行内公式。
 *
 * 有选区：命中公式 → 去掉两侧 `$`；没命中 → 给选区两侧加 `$`。
 * 空选区：插入一对 `$`，光标停在中间（与加粗等快捷键手感一致）。
 */
export function toggleInlineMath(view: EditorView): boolean {
    if (!view.state.facet(EditorView.editable) || view.composing) return false;
    const state = view.state;
    const selection = state.selection.main;
    const from = selection.from;
    const to = selection.to;

    if (from === to) {
        view.dispatch({
            changes: { from, insert: '$$' },
            selection: EditorSelection.cursor(from + 1),
            annotations: Transaction.userEvent.of('input.format'),
        });
        return true;
    }

    const first = state.doc.lineAt(from);
    const last = state.doc.lineAt(to);
    // 行内公式不能跨行：跨行选区交给块公式按钮
    if (first.number !== last.number) return false;

    const spans = collectMathSpans(first.text, first.from);
    const hit = spans.find(
        (span) => span.start < to && span.end > from
    );
    if (hit) {
        // 命中：去掉两侧 `$`，选区落到剩余文字上
        const changes: ChangeSpec[] = [
            { from: hit.start, to: hit.start + 1 },
            { from: hit.end - 1, to: hit.end },
        ];
        const changeSet = ChangeSet.of(changes, state.doc.length);
        const anchor = changeSet.mapPos(hit.start + 1, -1);
        const head = changeSet.mapPos(hit.end - 1, 1);
        view.dispatch({
            changes,
            selection: EditorSelection.range(anchor, head),
            annotations: Transaction.userEvent.of('input.format'),
        });
        return true;
    }

    view.dispatch({
        changes: [
            { from, insert: '$' },
            { from: to, insert: '$' },
        ],
        selection: EditorSelection.range(from + 1, to + 1),
        annotations: Transaction.userEvent.of('input.format'),
    });
    return true;
}

/**
 * 把行内格式的选区收到「纯文字」范围。
 *
 * 选区终点恰好落在行首时（Ctrl+A / 三击整行 / 拖到行尾外），那一下是
 * 行尾换行 —— 导图节点的文档末尾还有哨兵换行，直接套 `**` 会得到
 * `**正文\n**` 这种把换行包进格式的坏结果。收窄只派发一个选区事务，
 * 不进撤销栈；返回 false 表示选区里只剩换行，没有可格式化的文字。
 */
function clampInlineSelection(view: EditorView): boolean {
    const state = view.state;
    const selection = state.selection.main;
    if (selection.empty) return true;
    const to = selection.to;
    if (
        to > selection.from &&
        state.doc.lineAt(Math.min(to, state.doc.length)).from === to
    ) {
        const clampedTo = to - 1;
        if (clampedTo <= selection.from) return false;
        view.dispatch({
            selection: EditorSelection.single(selection.from, clampedTo),
        });
    }
    return true;
}

/**
 * 执行一个行内格式开关。
 *
 * @param view - 编辑器视图
 * @param kind - 格式种类
 * @returns 是否执行成功
 */
export function applyInlineFormat(view: EditorView, kind: InlineFormatKind): boolean {
    if (!clampInlineSelection(view)) return false;
    switch (kind) {
        case 'bold':
            return toggleBold(view);
        case 'italic':
            return toggleItalic(view);
        case 'strike':
            return toggleStrikethrough(view);
        case 'code':
            return toggleInlineCode(view);
        case 'math':
            return toggleInlineMath(view);
        default:
            return false;
    }
}

// =============================================================================
// 块级格式命令
// =============================================================================

/** 带缩进 / 引用前缀的行首信息。 */
const QUOTE_PREFIX = /^(\s*)>\s?/;
/** 列表标记（无序 / 有序），不含 checkbox。 */
const LIST_PREFIX = /^(\s*)([-*+]|\d+[.)])(\s+)/;
/** 任务列表：在列表标记之后多一个 `[ ]`。 */
const TASK_PREFIX = /^(\s*)([-*+]|\d+[.)])(\s+)(\[[ xX]\]\s+)/;

/** 判断当前是否只读。 */
function isReadOnly(state: EditorState): boolean {
    return !state.facet(EditorView.editable) || state.facet(EditorState.readOnly);
}

/** 统一把改文档的事务派发出去。 */
function dispatchChanges(view: EditorView, changes: ChangeSpec[]): void {
    if (changes.length === 0) return;
    view.dispatch({
        changes,
        annotations: Transaction.userEvent.of('input.format'),
    });
}

/**
 * 设置当前行标题级别（0 = 正文）。
 *
 * P0 只作用于选区起始行：跨行选区时工具栏会把标题按钮禁用。
 * Setext 标题（下划线式）在设置级别时统一转成 ATX，并删掉下划线行。
 */
export function applyHeading(view: EditorView, level: number): void {
    if (isReadOnly(view.state)) return;
    const state = view.state;
    const line = state.doc.lineAt(state.selection.main.from);
    // 光标落在 Setext 下划线 / 分隔线上时不做标题转换（否则会得到 "## ---"）
    if (/^\s*(-{2,}|={2,})\s*$/.test(line.text)) return;
    const tree = treeAround(state, line.to);
    const setext =
        climbToNode(tree.resolveInner(line.from, 1), 'SetextHeading1') ??
        climbToNode(tree.resolveInner(line.from, 1), 'SetextHeading2');
    // 文本兜底：自定义 Setext 解析器下 `---` 偶尔仍被当成分隔线，
    // 语法树里只有 Paragraph；下一行是下划线时照样按 Setext 处理
    const nextLine =
        line.number < state.doc.lines ? state.doc.line(line.number + 1) : null;
    const nextIsUnderline =
        nextLine !== null && /^\s*(-{2,}|={2,})\s*$/.test(nextLine.text);

    // 只有光标在标题文字那一行时才按 Setext 处理；落在下划线行上就按普通行走
    const setextOnThisLine =
        setext !== null && state.doc.lineAt(setext.from).number === line.number;
    if (setextOnThisLine || (!setext && nextIsUnderline)) {
        const underline = setextOnThisLine
            ? state.doc.lineAt(setext!.to)
            : nextLine!;
        const underlineIsRule =
            underline.number > line.number &&
            /^\s*(-{2,}|={2,})\s*$/.test(underline.text);
        const changes: ChangeSpec[] = [];
        const indent = /^\s*/.exec(line.text)![0];
        if (level > 0) {
            changes.push({
                from: line.from + indent.length,
                insert: `${'#'.repeat(Math.min(6, level))} `,
            });
        }
        if (underlineIsRule) {
            changes.push({
                from: underline.from,
                to: Math.min(state.doc.length, underline.to + 1),
            });
        }
        dispatchChanges(view, changes);
        return;
    }

    const match = /^(\s*)(#{1,6})([ \t]+|$)/.exec(line.text);
    const indent = match ? match[1] : /^\s*/.exec(line.text)![0];

    if (level <= 0) {
        if (!match) return;
        dispatchChanges(view, [
            {
                from: line.from + match[1].length,
                to: line.from + match[0].length,
            },
        ]);
        return;
    }

    const marker = `${'#'.repeat(Math.min(6, level))} `;
    dispatchChanges(view, [
        match
            ? {
                  from: line.from + match[1].length,
                  to: line.from + match[0].length,
                  insert: marker,
              }
            : { from: line.from + indent.length, insert: marker },
    ]);
}

/**
 * 切换块级行前缀（引用 / 无序列表 / 有序列表 / 任务列表）。
 *
 * 「全部命中」时移除前缀；否则给所有非空行统一加上前缀。一次 dispatch，
 * 进入撤销栈算一步。
 */
export function toggleLinePrefix(
    view: EditorView,
    kind: BlockFormatKind
): void {
    if (isReadOnly(view.state)) return;
    const infos = selectedLineInfos(view.state).filter(
        (line) => line.text.trim() !== ''
    );
    if (infos.length === 0) return;
    const all = infos.every((line) => BLOCK_TESTS[kind](line.text));
    const changes: ChangeSpec[] = [];

    for (const line of infos) {
        if (kind === 'quote') {
            const match = QUOTE_PREFIX.exec(line.text);
            if (all) {
                if (match) {
                    changes.push({
                        from: line.from,
                        to: line.from + match[0].length,
                    });
                }
            } else {
                const indent = /^\s*/.exec(line.text)![0];
                changes.push({
                    from: line.from + indent.length,
                    insert: '> ',
                });
            }
            continue;
        }

        const list = LIST_PREFIX.exec(line.text);
        const task = TASK_PREFIX.exec(line.text);
        const indent = list ? list[1] : /^\s*/.exec(line.text)![0];
        // 加标记时替换到「列表标记 + 空格」为止；任务项要连 checkbox 一起替换
        const markerEnd = line.from + (task ? task[0].length : list ? list[0].length : indent.length);

        if (all) {
            if (kind === 'task') {
                if (task) {
                    // 关任务列表：只去掉 checkbox，保留列表圆点
                    changes.push({
                        from: line.from + (task[1] + task[2] + task[3]).length,
                        to: line.from + task[0].length,
                    });
                }
            } else if (list) {
                // 关列表：去掉 marker 与它后面的空格，保留缩进
                changes.push({
                    from: line.from + indent.length,
                    to: line.from + list[0].length,
                });
            }
            continue;
        }

        const marker =
            kind === 'bullet'
                ? '- '
                : kind === 'ordered'
                  ? `${changes.length + 1}. `
                  : '- [ ] ';
        changes.push({
            from: line.from + indent.length,
            to: markerEnd,
            insert: marker,
        });
    }

    dispatchChanges(view, changes);
}

/**
 * 切换代码块（围栏）。
 *
 * 选区已在围栏内 → 去掉首尾两整行围栏；否则把选区覆盖的整行包进
 * ``` 围栏里。代码块是块级操作，执行后工具栏会收起。
 */
export function toggleCodeBlock(view: EditorView): void {
    if (isReadOnly(view.state)) return;
    const state = view.state;
    const selection = state.selection.main;
    const tree = treeAround(state, selection.to);
    const fence = climbToNode(tree.resolveInner(selection.from, 1), 'FencedCode');

    if (fence) {
        const openLine = state.doc.lineAt(fence.from);
        const closeLine = state.doc.lineAt(Math.max(fence.from, fence.to - 1));
        const removeLine = (line: { from: number; to: number }): ChangeSpec => ({
            from: line.from,
            // 连行尾换行一起删，避免留下空行
            to: Math.min(state.doc.length, line.to + 1),
        });
        dispatchChanges(
            view,
            closeLine.number === openLine.number
                ? [removeLine(openLine)]
                : [removeLine(openLine), removeLine(closeLine)]
        );
        return;
    }

    const first = state.doc.lineAt(selection.from);
    const last = state.doc.lineAt(selection.to);
    dispatchChanges(view, [
        { from: first.from, insert: '```\n' },
        { from: last.to, insert: '\n```' },
    ]);
}

/**
 * 在当前行后插入一条分隔线。
 */
export function insertDivider(view: EditorView): void {
    if (isReadOnly(view.state)) return;
    const state = view.state;
    const line = state.doc.lineAt(state.selection.main.head);
    if (line.text.trim() === '') {
        dispatchChanges(view, [{ from: line.from, to: line.to, insert: '---' }]);
        return;
    }
    dispatchChanges(view, [{ from: line.to, insert: '\n\n---\n' }]);
}

/**
 * 去掉选区里的行内 Markdown 标记，保留纯文字。
 *
 * 图片保持原样（清格式不该把图删掉），链接只保留文字，任务列表的
 * checkbox / 标题前缀等块级结构不动。
 */
export function clearInlineFormat(view: EditorView): void {
    if (isReadOnly(view.state)) return;
    if (!clampInlineSelection(view)) return;
    const state = view.state;
    const selection = state.selection.main;
    if (selection.empty) return;
    const source = state.sliceDoc(selection.from, selection.to);
    const stripped = stripInlineMarkup(source);
    if (stripped === source) return;
    view.dispatch({
        changes: { from: selection.from, to: selection.to, insert: stripped },
        selection: EditorSelection.range(
            selection.from,
            selection.from + stripped.length
        ),
        annotations: Transaction.userEvent.of('input.format'),
    });
}

/**
 * 行内标记剥离规则。
 */
function stripInlineMarkup(text: string): string {
    let out = text;
    // 行内代码先处理，避免里面的 * / _ 被当成强调
    out = out.replace(/`+([^`\n]*?)`+/g, '$1');
    // 链接：只留文字；图片（前面带 !）跳过
    out = out.replace(/(?<!!)\[([^\]\n]*)\]\([^)\n]*\)/g, '$1');
    out = out.replace(/~~([^~\n]+?)~~/g, '$1');
    out = out.replace(/\*\*([^*\n]+?)\*\*/g, '$1');
    out = out.replace(/__([^_\n]+?)__/g, '$1');
    out = out.replace(/\*([^*\n]+?)\*/g, '$1');
    out = out.replace(
        /(^|[^A-Za-z0-9_])_([^_\n]+?)_(?![A-Za-z0-9_])/g,
        '$1$2'
    );
    out = out.replace(/\$([^$\n]+?)\$/g, '$1');
    return out;
}

/**
 * 切换块公式 `$$ … $$`。
 *
 * 单行 `$$x$$` 与跨行块都认：命中就去掉两侧 `$$`，否则把选区包成块公式
 * （开始 / 结束标记各占一行，与 live 预览的块公式口径一致）。
 */
export function toggleBlockMath(view: EditorView): void {
    if (isReadOnly(view.state)) return;
    const state = view.state;
    const selection = state.selection.main;
    const first = state.doc.lineAt(selection.from);
    const last = state.doc.lineAt(selection.to);
    const openMatch = /^(\s*)\$\$/.exec(first.text);
    const closeMatch = /\$\$\s*$/.exec(last.text);

    if (openMatch && closeMatch) {
        const openFrom = first.from + openMatch[0].length - 2;
        // 用匹配起点，别用「行长 - 2」：闭合 $$ 后面可能还有空白
        const closeFrom = last.from + closeMatch.index;
        // 独占一行的 `$$` 围栏连整行一起删（否则会留下两条空行）；
        // 单行 `$$x$$` 只删两侧标记
        const openLineOnly = first.text.trim() === '$$';
        const closeLineOnly = last.text.trim() === '$$';
        const changes: ChangeSpec[] =
            openFrom === closeFrom
                ? [{ from: openFrom, to: openFrom + 2 }]
                : [
                      openLineOnly
                          ? {
                                from: first.from,
                                to: Math.min(state.doc.length, first.to + 1),
                            }
                          : { from: openFrom, to: openFrom + 2 },
                      closeLineOnly
                          ? {
                                from: last.from,
                                to: Math.min(state.doc.length, last.to + 1),
                            }
                          : { from: closeFrom, to: closeFrom + 2 },
                  ];
        // 删除整行时用户选区可能落在被删范围内：统一选中剩余内容
        const innerFrom = openLineOnly ? first.from : openFrom;
        const innerTo = closeLineOnly ? last.from : closeFrom;
        const changeSet = ChangeSet.of(changes, state.doc.length);
        const anchor = changeSet.mapPos(innerFrom, 1);
        const head = changeSet.mapPos(innerTo, -1);
        view.dispatch({
            changes,
            selection: EditorSelection.range(anchor, head),
            annotations: Transaction.userEvent.of('input.format'),
        });
        return;
    }

    if (selection.empty) {
        view.dispatch({
            changes: { from: selection.from, insert: '$$\n\n$$' },
            selection: EditorSelection.cursor(selection.from + 3),
            annotations: Transaction.userEvent.of('input.format'),
        });
        return;
    }

    // 块公式必须独占行：在选区覆盖的**整行**外侧加围栏，
    // 不能贴着选区边界插（那会变成 `前文$$\n…` 的坏语法）
    view.dispatch({
        changes: [
            { from: first.from, insert: '$$\n' },
            { from: last.to, insert: '\n$$' },
        ],
        selection: EditorSelection.range(
            selection.from + 3,
            selection.to + 3
        ),
        annotations: Transaction.userEvent.of('input.format'),
    });
}

// =============================================================================
// 链接命令
// =============================================================================

/**
 * 给选区加链接 / 修改已有链接 / 移除链接。
 *
 * @param view - 编辑器视图
 * @param from - 打开链接输入框时捕获的选区起点
 * @param to - 捕获的选区终点
 * @param url - 目标地址；空串 = 移除链接
 */
export function applyLink(
    view: EditorView,
    from: number,
    to: number,
    url: string
): void {
    if (isReadOnly(view.state)) return;
    if (!clampInlineSelection(view)) return;
    const state = view.state;
    // 用命令执行时的最新选区兜底：链接输入框打开期间文档没变，
    // 但选区可能被收窄过（行尾换行不算链接文字）
    const clampedFrom = Math.max(0, Math.min(from, state.doc.length));
    const rawTo = Math.max(clampedFrom, Math.min(to, state.doc.length));
    const clampedTo =
        rawTo > clampedFrom &&
        state.doc.lineAt(rawTo).from === rawTo
            ? rawTo - 1
            : rawTo;
    const tree = treeAround(state, clampedTo);
    const existing = linkAt(state, tree, clampedFrom, clampedTo);
    const trimmed = url.trim();

    if (existing) {
        if (!trimmed) {
            // 移除：整段链接换成它的文字
            const label = state.sliceDoc(existing.labelFrom, existing.labelTo);
            view.dispatch({
                changes: {
                    from: existing.node.from,
                    to: existing.node.to,
                    insert: label,
                },
                selection: EditorSelection.range(
                    existing.node.from,
                    existing.node.from + label.length
                ),
                annotations: Transaction.userEvent.of('input.format'),
            });
            return;
        }
        // 修改 URL
        if (existing.url !== trimmed) {
            view.dispatch({
                changes: {
                    from: existing.urlFrom,
                    to: existing.urlTo,
                    insert: trimmed,
                },
                annotations: Transaction.userEvent.of('input.format'),
            });
        }
        return;
    }

    if (!trimmed || clampedFrom === clampedTo) return;
    const text = state.sliceDoc(clampedFrom, clampedTo);
    const escaped = text.replace(/([\[\]\\])/g, '\\$1');
    view.dispatch({
        changes: {
            from: clampedFrom,
            to: clampedTo,
            insert: `[${escaped}](${trimmed})`,
        },
        selection: EditorSelection.range(
            clampedFrom + 1,
            clampedFrom + 1 + escaped.length
        ),
        annotations: Transaction.userEvent.of('input.format'),
    });
}

/**
 * 移除选区所在的链接（没有链接时什么也不做）。
 */
export function removeLinkAt(view: EditorView, from: number, to: number): void {
    applyLink(view, from, to, '');
}
