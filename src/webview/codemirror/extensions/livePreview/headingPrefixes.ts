import { Facet, type EditorState, type Range } from '@codemirror/state';
import { Decoration } from '@codemirror/view';
import type { Tree } from '@lezer/common';
import { parseNumbering } from '../../../outline/numberingParse.js';
import { renderChineseNumber } from '../../../outline/numberingRender.js';
import { hideDeco, numberedPrefixDeco, srcMarkActiveDeco } from './decor/decorations.js';
import { isForcedSourceRange } from './state.js';
import type { ILineRange } from './types.js';

/** 独立的小编辑器沿用父文档的编号，null 用于导图虚拟根等合成标题。 */
export const headingNumberOverride = Facet.define<string | null, string | null | undefined>({
    combine: (values) => values[0],
});

export function collectAtxHeadingNumbers(
    tree: Tree,
    slice: (from: number, to: number) => string,
    from = 0
): Map<number, string> {
    const numbers = new Map<number, string>();
    let chapter = 0;
    let section = 0;
    let subsection = 0;
    for (let heading = tree.topNode.firstChild; heading; heading = heading.nextSibling) {
        if (heading.from < from || !/^ATXHeading[1-3]$/.test(heading.name)) continue;
        const marks = heading.getChildren('HeaderMark');
        if (marks.length === 0) continue;
        const text = slice(marks[0].to, marks[1]?.from ?? heading.to).trim();
        if (!text) continue;

        let number: string;
        if (heading.name === 'ATXHeading1') {
            chapter++;
            section = 0;
            subsection = 0;
            number = `${chapter <= 9999 ? renderChineseNumber(chapter) : chapter}.`;
        } else if (heading.name === 'ATXHeading2') {
            section++;
            subsection = 0;
            number = `${section}.`;
        } else {
            // 跳过二级标题时，三级标题挂在隐含的第一节下面。
            section ||= 1;
            number = `${section}.${++subsection}`;
        }

        const existing = parseNumbering(text)?.format;
        const alreadyNumbered = existing && (existing.open || existing.close ||
            existing.segments.length > 1 || existing.segments[0] === 'arabic' ||
            existing.segments[0] === 'fullwidth');
        // 作者写在源码里的编号属于标题正文，保留它并省去展示编号。
        numbers.set(heading.from, alreadyNumbered ? '' : number);
    }
    return numbers;
}

const numbersByTree = new WeakMap<Tree, ReadonlyMap<number, string>>();

export function collectHeadingPrefixes(
    state: EditorState,
    tree: Tree,
    range: ILineRange,
    focusedRange: ILineRange,
    decos: Range<Decoration>[]
): void {
    const override = state.facet(headingNumberOverride);
    let numbers = numbersByTree.get(tree);
    if (override === undefined && !numbers) {
        numbers = collectAtxHeadingNumbers(tree, (from, to) => state.doc.sliceString(from, to));
        numbersByTree.set(tree, numbers);
    }
    const selection = state.selection.main;
    tree.iterate({
        from: range.from,
        to: range.to,
        enter: (ref) => {
            if (!ref.name.startsWith('ATXHeading')) return;
            const marks = ref.node.getChildren('HeaderMark');
            const opening = marks[0];
            if (!opening) return false;
            const overlapsFocus = ref.from < focusedRange.to && focusedRange.from < ref.to;
            const showSource = overlapsFocus && (isForcedSourceRange(state, ref.from, ref.to) ||
                selection.from <= ref.to && selection.to >= ref.from);
            const number = override === undefined ? numbers?.get(ref.from) :
                state.doc.lineAt(ref.from).number === 1 ? override ?? undefined : undefined;

            for (const mark of marks) {
                if (number !== undefined) {
                    // 编号交给 CSS 显示，真实的 # 仍然可以定位、编辑和复制。
                    // 可选的结尾 # 也保留原宽，避免它在软换行边缘撑出新的一行。
                    const label = mark === opening ? number : '';
                    decos.push(numberedPrefixDeco('heading', label, showSource).range(mark.from, mark.to));
                    continue;
                }
                const hasGap = state.doc.sliceString(mark.to, mark.to + 1) === ' ';
                const end = mark.to + Number(hasGap);
                decos.push((showSource ? srcMarkActiveDeco : hideDeco).range(mark.from, end));
            }
            return false;
        },
    });
}
