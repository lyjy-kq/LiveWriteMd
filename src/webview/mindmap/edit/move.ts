/**
 * 导图 Markdown 回写（从 markdownEdit.ts 拆出）：§6.4 拖拽移动：moveNode + 各类型变换辅助。
 *
 * 全部是纯函数：输入 markdown 全文与节点信息，返回编辑结果。
 *
 * @module webview/mindmap/edit/move
 */

import { isMediaKind } from './rename.js';
import { EditResult, findNodeByUid, rangeOf } from './shared.js';
import { buildMindMapTree, normalizeNestedListIndent } from '../treeBuilder.js';
import type { MindMapNodeKind, MindMapTreeNode } from '../types.js';


/**
 * 可拖动 / 可整体移动的节点类型。
 *
 * root（文件名）与 meta（front matter）不是正文块，不能挪；
 * 其余都是文档里真实存在的块（含段落 / 引用 —— 段落没有子节点，
 * 但作为**块**可以被搬到任意位置，落到段落上时目标节点会被升级成列表项）。
 */
export function isMovableKind(kind: MindMapNodeKind): boolean {
    return (
        kind === 'heading' ||
        kind === 'list' ||
        kind === 'para' ||
        kind === 'quote' ||
        isMediaKind(kind)
    );
}


/**
 * §6.4 拖拽移动（单节点入口，保留给探针 / 外部调用）。
 *
 * @param dragUid 被拖节点 uid
 * @param newParentUid 新父 uid（root / heading / list / para）
 * @param anchorUid 新位置的前一个兄弟 uid（优先）；没有时用 nextUid
 * @param nextUid 新位置的后一个兄弟 uid（anchorUid 为空时使用）
 */
export function moveNode(options: {
    markdown: string;
    tree: MindMapTreeNode;
    dragUid: string;
    newParentUid: string;
    anchorUid: string | null;
    nextUid: string | null;
}): EditResult {
    return moveNodes({
        markdown: options.markdown,
        tree: options.tree,
        dragUids: [options.dragUid],
        newParentUid: options.newParentUid,
        anchorUid: options.anchorUid,
        nextUid: options.nextUid,
    });
}


/** 挪动后落到文档里的一个块（形态 / 缩进已按落点语境转好）。 */
interface MoveBlock {
    /** 原始行区间（用于从文档里剪掉）。 */
    fromLine: number;
    toLine: number;
    /** 块内行（已转好形态与缩进）。 */
    lines: string[];
    /** 转换后的最终类型：空行分隔 / 列表紧挨按它判断。 */
    kind: MindMapNodeKind;
}


/**
 * §6.4 拖拽移动（多节点整体移动）。
 *
 * 多选拖动时整批节点按**文档顺序**搬走：先算好每个块在落点语境下的
 * 形态，再从文档里逆序剪掉所有块，最后在（修正过行号的）插入点依次
 * 放回。组内顺序保持文档序，块之间按类型补空行（列表项紧挨、其余空行）。
 *
 * 段落 / 引用也能拖：它们是普通块，按落点缩进整体平移即可；
 * 落到**段落节点上**（成为它的子节点）时，Markdown 里段落没有子节点，
 * 先把目标段落原地升级成列表项（与 addChildNode 的约定完全一致），
 * 再把搬来的块缩进到它的内容列。
 */
export function moveNodes(options: {
    markdown: string;
    tree: MindMapTreeNode;
    /** 被拖节点 uid（≥1，按任意顺序给都行，内部按文档顺序排）。 */
    dragUids: string[];
    newParentUid: string;
    anchorUid: string | null;
    nextUid: string | null;
}): EditResult {
    const { markdown, tree, dragUids, newParentUid, anchorUid, nextUid } = options;
    const parentFound = findNodeByUid(tree, newParentUid);
    if (!parentFound) return { text: markdown };
    const parentNode = parentFound.node;
    const parentKind = parentNode.data._kind;
    // 能当落点父节点的类型：root / 标题 / 列表 / 段落（段落会被升级成列表项）
    if (
        parentKind !== 'root' &&
        parentKind !== 'heading' &&
        parentKind !== 'list' &&
        parentKind !== 'para'
    ) {
        return { text: markdown };
    }

    // —— 收集被拖节点 ——
    // 去掉 root / meta / 不存在的；祖先与后代同时给出时只留祖先（后代的
    // 行区间已经包含在祖先里，重复剪会撕坏文档）。
    const foundNodes: MindMapTreeNode[] = [];
    for (const uid of dragUids) {
        const found = findNodeByUid(tree, uid);
        if (!found || !found.parent) continue;
        if (!isMovableKind(found.node.data._kind)) continue;
        foundNodes.push(found.node);
    }
    if (foundNodes.length === 0) return { text: markdown };
    const dragNodes = foundNodes.filter(
        (node) =>
            !foundNodes.some(
                (other) =>
                    other !== node && node.data.uid.startsWith(`${other.data.uid}/`)
            )
    );
    if (dragNodes.length === 0) return { text: markdown };
    const dragUidSet = new Set(dragNodes.map((node) => node.data.uid));
    // 落点父节点不能落在被拖子树内部（含等于被拖节点本身）
    if (
        dragNodes.some(
            (node) =>
                newParentUid === node.data.uid ||
                newParentUid.startsWith(`${node.data.uid}/`)
        )
    ) {
        return { text: markdown };
    }

    const lines = markdown.split('\n');
    // 缩进参照用归一化文本（行数不变）：拖动落点与增删节点必须按同一套
    // 列表层级计算，否则缩进不足的嵌套列表会把块甩出父项。
    const normalizedLines = normalizeNestedListIndent(markdown).split('\n');

    // 段落当父节点：先原地升级成列表项（只改行首、行数不变，后面所有
    // 按行号算的区间 / 插入点继续有效）。
    const promoteParent = parentKind === 'para';
    const parentRange = promoteParent ? rangeOf(parentNode) : null;
    if (promoteParent) {
        promoteParagraphToList(
            lines,
            parentNode.data._selfLineRange ?? rangeOf(parentNode)
        );
    }
    const parentAsList = parentKind === 'list' || promoteParent;
    // 子块要缩进到的列：列表父 / 升级后的段落父都用内容列，其余顶格
    const parentIndent = parentAsList
        ? listContentColumn(
              (promoteParent
                  ? lines[parentRange!.fromLine]
                  : normalizedLines[rangeOf(parentNode).fromLine]) ?? '-'
          )
        : 0;
    // listMarkerForDrop 认列表行：升级后的段落父要把「补过 marker 的那一
    // 行」替换进归一化文本，否则它算不出正确的内容列。
    const markerLines = promoteParent ? [...normalizedLines] : normalizedLines;
    if (promoteParent) {
        markerLines[parentRange!.fromLine] = lines[parentRange!.fromLine] ?? '';
    }

    const anchorNode = anchorUid
        ? findNodeByUid(tree, anchorUid)?.node ?? null
        : null;
    const gapNextNode = nextUid
        ? findNodeByUid(tree, nextUid)?.node ?? null
        : null;

    // —— 生成块（按原文档行号顺序）——
    const blocks: MoveBlock[] = dragNodes
        .map((dragNode) => {
            const range = rangeOf(dragNode);
            const built = buildMoveBlock({
                lines,
                normalizedLines,
                markerLines,
                dragNode,
                parentNode,
                parentAsList,
                parentIndent,
                anchorNode,
                gapNextNode,
            });
            return {
                fromLine: range.fromLine,
                toLine: range.toLine,
                lines: built.lines,
                kind: built.kind,
            };
        })
        .sort((a, b) => a.fromLine - b.fromLine);

    // —— 插入点（旧文档坐标）——
    let insertAt: number;
    if (anchorUid) {
        const anchor = findNodeByUid(tree, anchorUid);
        if (!anchor) return { text: markdown };
        insertAt = rangeOf(anchor.node).toLine + 1;
    } else if (nextUid) {
        const next = findNodeByUid(tree, nextUid);
        if (!next) return { text: markdown };
        insertAt = rangeOf(next.node).fromLine;
    } else {
        // 落到父节点上 = 追加为最后一个子节点。
        const otherChildren = parentNode.children.filter(
            (child) => !dragUidSet.has(child.data.uid)
        );
        const lastChild = otherChildren[otherChildren.length - 1];
        const allNonHeadingBlocks = blocks.every((block) => block.kind !== 'heading');
        if (
            allNonHeadingBlocks &&
            (parentKind === 'heading' || parentKind === 'root')
        ) {
            // 标题 / 根节点下的**非标题块**只能落在「自身内容之后、第一个
            // 子标题之前」：插到整节末尾会被 Markdown 解析成最后一个子标题
            // 的子节点（用户看到「拖到标题下却跑进更深层」）。这里锚到
            // 最后一个非标题子块之后；没有就退到第一个子标题之前。
            const nonHeadingChildren = otherChildren.filter(
                (child) => child.data._kind !== 'heading'
            );
            const lastNonHeading = nonHeadingChildren[nonHeadingChildren.length - 1];
            if (lastNonHeading?.data._lineRange) {
                insertAt = lastNonHeading.data._lineRange.toLine + 1;
            } else if (parentKind === 'heading') {
                // 用自身内容区间而不是 fromLine+1：标题续行也是自身内容
                const self = parentNode.data._selfLineRange ?? rangeOf(parentNode);
                insertAt = self.toLine + 1;
            } else {
                const firstHeading = parentNode.children.find(
                    (child) =>
                        child.data._kind === 'heading' && !!child.data._lineRange
                );
                insertAt = firstHeading?.data._lineRange?.fromLine ?? lines.length;
            }
        } else if (lastChild?.data._lineRange) {
            insertAt = lastChild.data._lineRange.toLine + 1;
        } else if (parentKind === 'root') {
            insertAt = lines.length;
        } else {
            // 用自身内容区间而不是 fromLine+1：标题续行 / 列表项多行首段
            // 都是节点自身的内容，插进中间会把它们劈开。
            const self = parentNode.data._selfLineRange ?? rangeOf(parentNode);
            insertAt = self.toLine + 1;
        }
    }

    // —— 剪掉所有被拖块（逆序），同步修正插入点 ——
    for (let i = blocks.length - 1; i >= 0; i -= 1) {
        const block = blocks[i];
        const count = block.toLine - block.fromLine + 1;
        lines.splice(block.fromLine, count);
        // 被剪掉的块整个位于插入点之前时才需要前移插入点；
        // 「插在自己原位置附近」时 fromLine === insertAt，保持不动。
        if (block.fromLine < insertAt) insertAt -= count;
    }
    insertAt = Math.max(0, Math.min(insertAt, lines.length));

    // —— 依次放回 ——
    // 空行规则：目标块是列表项且相邻行也是列表行 → 紧挨（同一列表链）；
    // 其余情况（标题 / 段落 / 引用 / 媒体）一律空行分隔。少一个空行，
    // 相邻段落会被并成一段、列表项会吞掉后面的正文（懒续行）。
    const insert: string[] = [];
    let lastLine = insertAt > 0 ? lines[insertAt - 1] ?? '' : '';
    for (const block of blocks) {
        if (needsBlankBeside(block.kind, lastLine)) insert.push('');
        insert.push(...block.lines);
        lastLine = block.lines[block.lines.length - 1] ?? lastLine;
    }
    const nextLine = insertAt < lines.length ? lines[insertAt] ?? '' : '';
    if (needsBlankBeside(blocks[blocks.length - 1].kind, nextLine)) {
        insert.push('');
    }
    lines.splice(insertAt, 0, ...insert);
    // 剪切/插入边界可能叠出多个空行，最多保留一个
    return { text: lines.join('\n').replace(/\n{3,}/g, '\n\n') };
}


/**
 * 生成单个节点在落点语境下的块。
 *
 * 不改变文档，只返回「该块应该长什么样」。多节点移动时每个节点都走这里，
 * 因此组内可以混类型（标题转列表、列表转标题各走各的）。
 */
function buildMoveBlock(options: {
    lines: string[];
    normalizedLines: string[];
    /** 归一化文本（段落父节点那一行已换成升级后的行）。 */
    markerLines: string[];
    dragNode: MindMapTreeNode;
    parentNode: MindMapTreeNode;
    parentAsList: boolean;
    parentIndent: number;
    anchorNode: MindMapTreeNode | null;
    gapNextNode: MindMapTreeNode | null;
}): { lines: string[]; kind: MindMapNodeKind } {
    const { lines, normalizedLines, markerLines, dragNode, parentNode } = options;
    const { parentAsList, parentIndent, anchorNode, gapNextNode } = options;
    const range = rangeOf(dragNode);
    const dragKind = dragNode.data._kind;
    const mediaDrag = isMediaKind(dragKind);
    const anchorKind = anchorNode?.data._kind ?? null;
    const gapNextKind = gapNextNode?.data._kind ?? null;

    // —— 跨链类型转换判定（迭代 N2：列表项 ↔ 标题互转）——
    // 落点语境决定类型：标题落到列表链上（列表节点上 / 纯列表间隙）→ 转成
    // 列表项；列表项落到纯标题间隙 → 转成同级标题。混合锚点（一边标题一边
    // 列表）不转换，保持原类型。
    let convertTo: 'heading' | 'list' | null = null;
    if (dragKind === 'heading') {
        if (parentAsList) {
            convertTo = 'list';
        } else if (
            (anchorKind === 'list' || gapNextKind === 'list') &&
            anchorKind !== 'heading' &&
            gapNextKind !== 'heading'
        ) {
            convertTo = 'list';
        }
    } else if (dragKind === 'list') {
        if (
            (anchorKind === 'heading' || gapNextKind === 'heading') &&
            anchorKind !== 'list' &&
            gapNextKind !== 'list'
        ) {
            convertTo = 'heading';
        }
    }
    const effectiveKind: MindMapNodeKind = convertTo ?? dragKind;
    const rawBlock = lines.slice(range.fromLine, range.toLine + 1);

    if (mediaDrag) {
        // 媒体节点（code/table/image/html/math/mermaid）：整段行区间搬运；
        // 落到列表上下文时整块缩进到内容列，否则 CommonMark 认为它已脱出列表。
        return {
            lines: parentAsList ? shiftBlockToIndent(rawBlock, parentIndent) : rawBlock,
            kind: effectiveKind,
        };
    }
    if (convertTo === 'list') {
        // 标题块 → 列表块：整棵标题子树转换成嵌套列表，缩进/标记随落点。
        const { indent, marker } = listMarkerForDrop(
            markerLines,
            anchorNode,
            gapNextNode,
            parentNode
        );
        return {
            lines: transformHeadingBlockToList(rawBlock, indent, marker),
            kind: effectiveKind,
        };
    }
    if (convertTo === 'heading') {
        // 列表块 → 标题块：首行剥列表标记改成标题行（层级随标题兄弟），
        // 其余行 dedent 到顶格（作为标题章节下的顶层内容）
        const siblingLevel =
            (anchorKind === 'heading'
                ? anchorNode?.data._headingLevel
                : gapNextNode?.data._headingLevel) ?? 1;
        return {
            lines: transformListBlockToHeading(rawBlock, siblingLevel),
            kind: effectiveKind,
        };
    }
    if (dragKind === 'heading') {
        const newLevel =
            parentNode.data._kind === 'root'
                ? 1
                : (parentNode.data._headingLevel ?? 1) + 1;
        const oldLevel = dragNode.data._headingLevel ?? 1;
        return {
            lines: transformHeadingBlock(rawBlock, oldLevel, newLevel),
            kind: effectiveKind,
        };
    }
    // 列表项 / 段落 / 引用：按目标上下文的缩进整体平移（同类型不变形）。
    const sourceIndent = listIndentOf(normalizedLines[range.fromLine] ?? '');
    return {
        lines: reindentLines(rawBlock, parentIndent - sourceIndent),
        kind: effectiveKind,
    };
}


/** 整块平移到目标缩进（按块首行的当前缩进算差值，列表→列表不叠加缩进）。 */
function shiftBlockToIndent(block: string[], indent: number): string[] {
    const firstContent = block.find((line) => line.trim() !== '') ?? '';
    return reindentLines(block, indent - listIndentOf(firstContent));
}


/** 行首是列表标记（`- ` / `* ` / `+ ` / `1. ` …）。 */
function isListLikeLine(line: string): boolean {
    return /^\s*(?:[-*+]|\d{1,9}[.)])(?:\s+|$)/.test(line);
}


/**
 * 在邻行旁边插入某种块时，要不要补一个空行。
 *
 * - 邻行已经是空行 → 不用补；
 * - 块是列表项、邻行也是列表行 → 紧挨（同一列表链，补空行会变成 loose list）；
 * - 其余一律补空行（防止相邻段落并成一段、列表项吞掉后面的正文）。
 */
function needsBlankBeside(kind: MindMapNodeKind, neighborLine: string): boolean {
    if (neighborLine.trim() === '') return false;
    if (kind === 'list' && isListLikeLine(neighborLine)) return false;
    return true;
}


/** 插入标题块，按需补空行分隔。 */
export function insertHeadingAtEnd(lines: string[], level: number, text: string): void {
    insertHeadingAt(lines, lines.length, level, text);
}


/** 在指定行位置插入标题，保证与上下内容之间有空行。 */
export function insertHeadingAt(
    lines: string[],
    at: number,
    level: number,
    text: string
): void {
    const block = ['#'.repeat(level) + ' ' + text];
    const result = insertBlockLines(lines, at, block, true, lines.join('\n'));
    lines.length = 0;
    lines.push(...result);
}


/** 插入列表项；insideList=true 时与上层列表紧挨，不强制空行。 */
export function insertListItem(
    lines: string[],
    at: number,
    indent: number,
    ordered: boolean,
    text: string,
    blankBefore: boolean
): void {
    const marker = ordered ? '1. ' : '- ';
    const block = [' '.repeat(indent) + marker + text];
    const result = insertBlockLines(lines, at, block, blankBefore, lines.join('\n'));
    lines.length = 0;
    lines.push(...result);
}


/**
 * 把整块行插入指定位置，按需在块前后补空行，避免标题 / 列表与正文粘连。
 */
export function insertBlockLines(
    lines: string[],
    at: number,
    block: string[],
    blankSeparated: boolean,
    _original: string
): string[] {
    const next = [...lines];
    const insert: string[] = [];
    if (blankSeparated && at > 0 && (next[at - 1] ?? '').trim() !== '') {
        insert.push('');
    }
    insert.push(...block);
    if (blankSeparated && at < next.length && (next[at] ?? '').trim() !== '') {
        insert.push('');
    }
    next.splice(at, 0, ...insert);
    return next;
}


/** 取列表行的前导缩进空格数。 */
export function listIndentOf(line: string): number {
    const match = /^(\s*)/.exec(line);
    return match ? match[1].replace(/\t/g, '    ').length : 0;
}


/**
 * 列表行内容列的位置（前导缩进 + marker + marker 后空白）。
 *
 * 子列表必须缩进到这一列才能被 CommonMark 识别为嵌套：
 * 无序列表 marker 宽 2（`- `），有序列表宽 3+（`1. `），
 * 统一按「缩进 +2」会让有序列表的子项退化成同级列表。
 */
export function listContentColumn(line: string): number {
    const match = /^(\s*(?:[-*+]|\d+[.)])\s+)/.exec(line);
    return match ? match[1].replace(/\t/g, '    ').length : listIndentOf(line) + 2;
}


/**
 * 把段落节点原地升级成列表项（段落要加子节点时用）。
 *
 * Markdown 里段落没有「子节点」这种结构：想让一段普通文字成为分支，
 * 只能把它变成列表项。转换保持文字内容与位置不变，只补 `- ` 前缀，
 * 续行缩进到 marker 之后（内容列），这样多行段落仍属于同一个列表项。
 *
 * @param lines - 可变的全文行数组（原地替换该段落的行）
 * @param range - 段落自身行区间（`_selfLineRange`，不含子节点）
 * @returns 新列表项的内容列缩进（子节点按这个缩进插入）
 */
export function promoteParagraphToList(
    lines: string[],
    range: { fromLine: number; toLine: number }
): number {
    const raw = lines.slice(range.fromLine, range.toLine + 1);
    if (raw.length === 0) return 0;
    // 段落可能缩进在列表项内部（续段），保留原缩进，只补 marker
    const indent = listIndentOf(raw[0]);
    const pad = ' '.repeat(indent);
    const converted = raw.map((line, index) => {
        const text = line.trim();
        if (text === '') return '';
        // 首行加 marker；续行缩到内容列（marker 宽 2）
        return index === 0 ? `${pad}- ${text}` : `${pad}  ${text}`;
    });
    lines.splice(range.fromLine, raw.length, ...converted);
    return indent + 2;
}


/** 整块统一增减缩进（delta 为负时逐行去缩进）。 */
export function reindentLines(block: string[], delta: number): string[] {
    return block.map((line) => {
        if (line.trim() === '') return line;
        if (delta >= 0) return ' '.repeat(delta) + line;
        const remove = Math.min(-delta, listIndentOf(line));
        return line.slice(remove);
    });
}


// ==================================================================
// 跨链类型转换（迭代 N2：列表项 ↔ 标题互转）
// ==================================================================

/**
 * 落点的列表形态（缩进 + 标记）：标题转列表项时用。
 *
 * - 间隙落点：跟随锚点列表项的缩进与列表类型；有序锚点递增/递减序号；
 * - 节点落点（无锚点，追加为子节点）：缩进到父列表的内容列，
 *   有序父取「现有子节点数 + 1」为序号，无序父用 `-`。
 */
export function listMarkerForDrop(
    lines: string[],
    anchorNode: MindMapTreeNode | null | undefined,
    gapNextNode: MindMapTreeNode | null | undefined,
    parentNode: MindMapTreeNode
): { indent: number; marker: string } {
    /** 解析列表行：缩进 / 标记文本 / 是否有序 / 序号。 */
    const parseListLine = (
        line: string
    ): { indent: number; markerText: string; ordered: boolean; num: number } | null => {
        const m = /^(\s*)([-*+]|(\d+)[.)])(\s+)/.exec(line);
        if (!m) return null;
        return {
            indent: m[1].replace(/\t/g, '    ').length,
            markerText: m[2],
            ordered: m[3] !== undefined,
            num: m[3] !== undefined ? Number(m[3]) : 0,
        };
    };
    // 间隙落点：优先跟前一个兄弟
    for (const sibling of [anchorNode, gapNextNode]) {
        if (!sibling?.data._lineRange) continue;
        const line = lines[sibling.data._lineRange.fromLine] ?? '';
        const parsed = parseListLine(line);
        if (!parsed) continue;
        if (!parsed.ordered) return { indent: parsed.indent, marker: parsed.markerText };
        const num = sibling === anchorNode ? parsed.num + 1 : Math.max(1, parsed.num - 1);
        return { indent: parsed.indent, marker: `${num}.` };
    }
    // 节点落点：追加为列表节点的最后一个子节点
    if (parentNode.data._lineRange) {
        const parentLine = lines[parentNode.data._lineRange.fromLine] ?? '-';
        const indent = listContentColumn(parentLine);
        const ordered = parentNode.data._listOrdered === true;
        return {
            indent,
            marker: ordered ? `${parentNode.children.length + 1}.` : '-',
        };
    }
    return { indent: 0, marker: '-' };
}


/**
 * 标题块 → 列表块（N2）。
 *
 * 按实际标题树转换整个章节：每个子标题都成为下一层列表项，跳级标题
 * 仍按父子关系缩进，不能只转换首行、把后代留成列表内部的标题。
 * 复用导图解析器识别标题，避免误改代码块、引用里的 # 和 setext 下划线。
 * 各标题下面的正文 / 列表 / 媒体原样挂到该列表项的内容列。
 */
export function transformHeadingBlockToList(
    block: string[],
    indent: number,
    marker: string
): string[] {
    if (block.length === 0) return [];
    const tree = buildMindMapTree(block.join('\n'), '移动标题');
    const headings = new Map<number, { text: string; indent: number; marker: string; setext: boolean }>();
    const step = marker.length + 1;
    const ordered = /^(\d+)([.)])$/.exec(marker);
    const collect = (node: MindMapTreeNode, itemIndent: number, itemMarker: string): void => {
        if (node.data._kind !== 'heading') return;
        const start = rangeOf(node).fromLine;
        const first = block[start] ?? '';
        const atx = /^[ \t]*#{1,6}(?:[ \t]+(.*)|$)/.exec(first);
        headings.set(start, {
            // 保留标题中的 Markdown（如 **加粗**），只去掉标题自身标记。
            text: atx
                ? (atx[1] ?? '').replace(/[ \t]+#+[ \t]*$/, '')
                : node.data.text,
            indent: itemIndent,
            marker: itemMarker,
            setext: !atx,
        });
        // 每组子标题独立从 1 开始，同级依次递增；无序列表沿用落点标记。
        // 内容列按当前序号的实际宽度计算，10. 之后也不会少缩进一格。
        let childNumber = 1;
        for (const child of node.children) {
            if (child.data._kind !== 'heading') continue;
            collect(
                child,
                itemIndent + itemMarker.length + 1,
                ordered ? `${childNumber++}${ordered[2]}` : marker
            );
        }
    };
    let number = ordered ? Number(ordered[1]) : 1;
    for (const child of tree.children) {
        if (child.data._kind !== 'heading') continue;
        collect(child, indent, ordered ? `${number++}${ordered[2]}` : marker);
    }

    const result: string[] = [];
    let contentCol = indent + step;
    for (let i = 0; i < block.length; i++) {
        const heading = headings.get(i);
        if (heading) {
            result.push(' '.repeat(heading.indent) + heading.marker + ' ' + heading.text);
            contentCol = heading.indent + heading.marker.length + 1;
            // setext 的下划线属于标题语法，不能作为列表正文留下。
            if (heading.setext) i += 1;
        } else if (i === 0 && headings.size === 0) {
            // 同级粘贴也用本函数把普通段落升级为列表项。
            result.push(' '.repeat(indent) + marker + ' ' + block[i].trimStart());
        } else {
            result.push(block[i].trim() === '' ? '' : ' '.repeat(contentCol) + block[i]);
        }
    }
    return result;
}


/**
 * 列表块 → 标题块（N2）。
 *
 * 首行剥列表标记改成标题行（层级随标题兄弟）；其余行 dedent 到顶格，
 * 作为标题章节下的顶层内容（导图重建时子列表/段落仍是该标题的子节点）。
 */
export function transformListBlockToHeading(block: string[], level: number): string[] {
    const result = [...block];
    const first = result[0] ?? '';
    const m = /^(\s*)(?:[-*+]|\d+[.)])\s+(.*)$/.exec(first);
    const text = m ? m[2] : first.trim();
    const clamped = Math.min(6, Math.max(1, level));
    result[0] = '#'.repeat(clamped) + ' ' + text;
    const contentCol = m ? listContentColumn(first) : 0;
    for (let i = 1; i < result.length; i++) {
        if (result[i].trim() === '') continue;
        const remove = Math.min(contentCol, listIndentOf(result[i]));
        result[i] = result[i].slice(remove);
    }
    return result;
}


/**
 * 移动标题块：块内所有 ATX 标题整体偏移层级，最深截断为 H6；
 * 非标题行原样返回。
 */
export function transformHeadingBlock(
    block: string[],
    oldLevel: number,
    newLevel: number
): string[] {
    const delta = newLevel - oldLevel;
    return block.map((line) => {
        const match = /^(\s*)(#{1,6})(\s+.*)$/.exec(line);
        if (!match) return line;
        const level = Math.min(6, match[2].length + delta);
        if (level <= 0) return line;
        return match[1] + '#'.repeat(level) + match[3];
    });
}
