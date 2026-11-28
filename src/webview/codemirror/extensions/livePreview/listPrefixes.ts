import { Facet, type EditorState, type Range } from '@codemirror/state';
import { Decoration } from '@codemirror/view';
import type { SyntaxNode, Tree } from '@lezer/common';
import { blockquoteLevelDecos, numberedPrefixDeco } from './decor/decorations.js';
import { measureTextIn, type MeasureEnv } from './measure/textMeasure.js';
import { isForcedSourceRange } from './state.js';
import type { ILineRange } from './types.js';

/** 导图节点或幻灯片片段沿用原文编号，键是小编辑器内从零开始的行号。 */
export const listNumbersByLine = Facet.define<ReadonlyMap<number, string>, ReadonlyMap<number, string> | undefined>({
    combine: (values) => values[0],
});

export function isNumberedDashItem(item: SyntaxNode, markerText: string): boolean {
    return markerText === '-' && !item.getChild('Task');
}

/** 普通续行属于列表项自己的段落，包括以粗体或链接开头的行。 */
export function listContinuationItem(node: SyntaxNode): SyntaxNode | null {
    for (let parent: SyntaxNode | null = node; parent; parent = parent.parent) {
        if (parent.name === 'Paragraph' || parent.name === 'Task') {
            return parent.parent?.name === 'ListItem' ? parent.parent : null;
        }
        if (parent.name === 'ListItem') return null;
    }
    return null;
}

function scanDashLists(tree: Tree, read: (from: number, to: number) => string) {
    const numbers = new Map<number, string>();
    const groups = new Map<number, number[]>();
    tree.iterate({
        enter: (ref) => {
            if (ref.name !== 'BulletList') {
                // Markdown 列表只会嵌在文档、引用和其他列表项里面。
                return ref.name === 'Document' || ref.name === 'Blockquote' ||
                    ref.name === 'OrderedList' || ref.name === 'ListItem';
            }
            // 每一个 BulletList 都是独立的兄弟组，包括任意一级嵌套的子列表。
            let ordinal = 0;
            const members: number[] = [];
            for (let item = ref.node.firstChild; item; item = item.nextSibling) {
                if (item.name !== 'ListItem') continue;
                const mark = item.getChild('ListMark');
                if (!mark || !isNumberedDashItem(item, read(mark.from, mark.to))) continue;
                numbers.set(mark.from, `${++ordinal}.`);
                members.push(mark.from);
            }
            if (members.length > 0) groups.set(ref.from, members);
        },
    });
    return { numbers, groups };
}

export function collectDashListNumbers(tree: Tree, read: (from: number, to: number) => string): Map<number, string> {
    return scanDashLists(tree, read).numbers;
}

const listsByTree = new WeakMap<Tree, ReturnType<typeof scanDashLists>>();
const widthsByTree = new WeakMap<Tree, {
    font: string;
    overrides: ReadonlyMap<number, string> | undefined;
    groups: Map<number, number>;
}>();

export function showListMarkerSource(state: EditorState, from: number, to: number): boolean {
    const selection = state.selection.main;
    const line = state.doc.lineAt(from);
    return isForcedSourceRange(state, from, to) || (selection.from <= line.to && line.from <= selection.to);
}

export interface DashListPrefixes {
    numberAt: (markerFrom: number) => string | undefined;
    groupWidth: (listFrom: number) => number | undefined;
    quotedLines: Set<number>;
}

export function collectDashListPrefixes(
    state: EditorState,
    tree: Tree,
    range: ILineRange,
    decos: Range<Decoration>[],
    env: MeasureEnv | null
): DashListPrefixes {
    let lists = listsByTree.get(tree);
    if (!lists) {
        lists = scanDashLists(tree, (from, to) => state.doc.sliceString(from, to));
        listsByTree.set(tree, lists);
    }
    const { numbers, groups } = lists;
    const overrides = state.facet(listNumbersByLine);
    const numberAt = (markerFrom: number) => {
        const number = numbers.get(markerFrom);
        if (!number || !overrides) return number;
        return overrides.get(state.doc.lineAt(markerFrom).number - 1) ?? number;
    };
    const font = env ? `${env.weight} ${env.size}px ${env.family}` : '';
    const savedWidths = env ? widthsByTree.get(tree) : undefined;
    const widths = savedWidths?.font === font && savedWidths.overrides === overrides
        ? savedWidths.groups : new Map<number, number>();
    // 光标切换不会改变组宽。字体或继承的编号发生变化时再从组内成员重算。
    if (env && widths !== savedWidths?.groups) widthsByTree.set(tree, { font, overrides, groups: widths });
    const labelWidths = new Map<string, number>();
    const weight = env?.weight ?? '400';
    const labelWidth = (label: string): number => {
        let width = labelWidths.get(label);
        if (width === undefined) {
            width = measureTextIn(env, label, weight);
            labelWidths.set(label, width);
        }
        return width;
    };
    const groupWidth = (listFrom: number): number | undefined => {
        const members = groups.get(listFrom);
        if (!members) return undefined;
        let width = widths.get(listFrom);
        if (width !== undefined) return width;
        width = labelWidth('-');
        for (const from of members) {
            const label = numberAt(from);
            if (label) width = Math.max(width, labelWidth(label));
        }
        width = Math.ceil(width * 64) / 64;
        widths.set(listFrom, width);
        return width;
    };
    const quotedLines = new Set<number>();
    tree.iterate({
        from: range.from,
        to: range.to,
        enter: (ref) => {
            if (ref.name !== 'ListMark') return;
            const number = numberAt(ref.from);
            if (number === undefined) return;
            const showSource = showListMarkerSource(state, ref.from, ref.to);
            const line = state.doc.lineAt(ref.from);
            const beforeMarker = state.doc.sliceString(line.from, ref.from);
            if (/^[ \t]*(?:>[ \t]*)+$/.test(beforeMarker)) {
                // 引用竖线和内容缩进在两态都保留。编辑时把 > 放进已有的引用左内边距。
                const quoteDepth = Math.min(5, beforeMarker.split('>').length - 1);
                const quoteMarkEnd = beforeMarker.lastIndexOf('>') + 1;
                const gap = Number(beforeMarker[quoteMarkEnd] === ' ');
                const quoteClass = showSource ? 'cm-md-list-quote-prefix is-source' : 'cm-md-list-quote-prefix';
                decos.push(blockquoteLevelDecos[quoteDepth - 1].range(line.from));
                decos.push(Decoration.mark({ class: quoteClass }).range(line.from, line.from + quoteMarkEnd + gap));
                quotedLines.add(line.from);
            }
            const list = ref.node.parent?.parent;
            const width = list ? groupWidth(list.from) : undefined;
            decos.push(numberedPrefixDeco('list', number, showSource, width).range(ref.from, ref.to));
        },
    });
    return { numberAt, groupWidth, quotedLines };
}
