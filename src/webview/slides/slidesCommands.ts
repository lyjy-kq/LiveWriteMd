/**
 * 幻灯片结构命令。
 *
 * 工具栏的“改版式 / 换页 / 编辑讲稿”最终都只是对 Markdown 做一次最小
 * 行编辑。这里先算出候选全文和回写锚点，SlidesApp 统一经隐藏 CM 的
 * 差异 dispatch 提交，所以每个命令都自然成为一步文档撤销。
 */

import type { Deck, LayoutKind, SlideBlock, SlidePage } from './slidesModel.js';
import { notesForPage } from './slidesNavigation.js';

export interface SlideCommandResult {
    text: string;
    /** 提交后应尽量回去的源行。 */
    anchorLine: number;
    summary: string;
}

export interface SlideCommandError {
    error: string;
}

function slideOfPage(deck: Deck, page: SlidePage) {
    return page.logicalIndex >= 0 ? deck.logical[page.logicalIndex] : undefined;
}

/** 指令的插入点：有标题时放标题后，无标题时放首个正文块前。 */
function directiveInsertLine(
    slide: NonNullable<ReturnType<typeof slideOfPage>>
): number | null {
    if (slide.heading) return slide.heading.toLine + 1;
    return slide.blocks[0]?.fromLine ?? null;
}

/** 在局部行数组里补出前后空行，避免注释和正文粘成同一个块。 */
function insertComment(
    lines: string[],
    index: number,
    comment: string
): number {
    const block = [comment, ''];
    if (index > 0 && lines[index - 1]?.trim() !== '') block.unshift('');
    lines.splice(index, 0, ...block);
    return index + block.findIndex((line) => line === comment);
}

/**
 * 替换当前逻辑页的版式指令。
 *
 * next = auto 时删除有效指令。若这一页没有标题，指令同时承担“从前文
 * 分页”的作用，改为裸 `---` 以保留换页，而不是把两页悄悄合并。
 */
export function setSlideLayout(
    deck: Deck,
    page: SlidePage,
    next: LayoutKind | 'auto'
): SlideCommandResult | SlideCommandError {
    const slide = slideOfPage(deck, page);
    if (!slide) return { error: '封面没有可编辑的版式指令' };
    const lines = deck.fullText.split('\n');
    const existing = slide.layoutDirectiveLine;
    const anchor = slide.heading?.fromLine ?? slide.blocks[0]?.fromLine ?? 0;

    if (next === 'auto') {
        if (existing === undefined) return { error: '当前页已经是自动版式' };
        if (slide.heading) {
            lines.splice(existing, 1);
        } else {
            // 无标题页的首条指令就是它与上一页的硬边界；删掉后补一个
            // 普通分隔线，保留作者已经看到的换页结果。
            lines[existing] = '---';
        }
        return {
            text: lines.join('\n'),
            anchorLine: anchor,
            summary: `已恢复自动版式 · 第 ${anchor + 1} 行`,
        };
    }

    const comment = `<!-- layout: ${next} -->`;
    if (existing !== undefined) {
        lines[existing] = comment;
        return {
            text: lines.join('\n'),
            anchorLine: anchor,
            summary: `已改为 ${next} · 第 ${anchor + 1} 行`,
        };
    }

    const insertAt = directiveInsertLine(slide);
    if (insertAt === null) return { error: '这一页没有可定位的内容' };
    const commentLine = insertComment(lines, insertAt, comment);
    return {
        text: lines.join('\n'),
        anchorLine: anchor + (commentLine < anchor ? 1 : 0),
        summary: `已添加版式 ${next} · 第 ${commentLine + 1} 行`,
    };
}

/**
 * 在当前页首个正文块前插入手动分页。
 *
 * 分隔线两侧必须有空行，否则 Markdown 会把它当成 Setext 标题下划线。
 * 标题页即使没有正文也不插，避免产生只有标题的孤立空页。
 */
export function breakBeforePage(
    deck: Deck,
    page: SlidePage,
    first: SlideBlock | undefined = page.blocks[0]
): SlideCommandResult | SlideCommandError {
    if (!first) return { error: '这一页没有可拆分的正文块' };
    const lines = deck.fullText.split('\n');
    const insert = [''];
    if (lines[first.fromLine - 1]?.trim() !== '') insert.push('');
    insert.push('---', '');
    if (lines[first.fromLine]?.trim() === '') insert.pop();
    lines.splice(first.fromLine, 0, ...insert);
    return {
        text: lines.join('\n'),
        anchorLine: first.fromLine + insert.length,
        summary: `已在第 ${first.fromLine + 1} 行前换页`,
    };
}

/**
 * 按物理页删除。只取实际展示的源行，跨页代码围栏、重复表头、快速卡片都不在删除范围内。
 * 同一标题可有多个硬分页段，每一段又可能有多张自动续页。
 */
export function deleteSlidePage(
    deck: Deck,
    pages: readonly SlidePage[],
    page: SlidePage
): SlideCommandResult | SlideCommandError {
    const slide = slideOfPage(deck, page);
    if (!slide) return { error: '封面来自文档元数据，请在原文中修改 title 和 subtitle。' };
    const siblings = pages.filter(other => other !== page && other.logicalIndex === page.logicalIndex);
    const keepSegment = siblings.some(other => other.segmentIndex === page.segmentIndex);
    const lines = deck.fullText.split('\n');
    const visible = deck.parseText.split('\n');
    const removed = new Set<number>();
    const remove = (block: { fromLine: number; toLine: number }) => {
        for (let line = block.fromLine; line <= block.toLine; line++) {
            if (lines[line] === visible[line]) removed.add(line);
        }
    };
    // 分页代码块的 toLine 计入了两行合成围栏，与 commitSyntheticCode 的回写区间一致。
    const sourceEnd = (block: SlideBlock) =>
        block.synthetic && block.kind === 'code' ? block.toLine - 2 : block.toLine;
    for (const block of page.blocks) remove({ fromLine: block.fromLine, toLine: sourceEnd(block) });
    if (!siblings.length) {
        if (slide.heading) remove(slide.heading);
        if (slide.layoutDirectiveLine !== undefined) removed.add(slide.layoutDirectiveLine);
    }
    if (!keepSegment) {
        for (const note of notesForPage(deck, page)) remove(note);
        // 删除整个硬分页段时只清理相邻的一条分页线，保留其它段的边界。
        const segment = slide.segments[page.segmentIndex];
        if (segment?.length && slide.segments.length > 1) {
            const leftIndex = Math.max(0, page.segmentIndex - 1);
            const left = slide.segments[leftIndex];
            const right = slide.segments[leftIndex + 1];
            const divider = deck.blocks.find(block =>
                block.fromLine > left[left.length - 1].toLine && block.toLine < right[0].fromLine &&
                block.kind === 'hr' && block.source.trim() === '---');
            if (divider) remove(divider);
        }
    }
    if (!removed.size) return { error: '本页没有可删除的正文。' };
    // 片段源行发生重叠时禁止误删其它页的内容。
    for (const other of siblings) {
        for (const block of other.blocks) {
            for (let line = block.fromLine; line <= sourceEnd(block); line++) {
                if (removed.has(line)) return { error: '内容与相邻页重叠，请在原文中编辑。' };
            }
        }
    }
    // 一起收掉块之间的空行，保留上一段的段尾间隔。拆分代码里的空行属于源码。
    const remaining: string[] = [];
    let anchor = -1;
    let skipGap = false;
    for (let index = 0; index < lines.length; index++) {
        if (removed.has(index)) {
            if (anchor < 0) anchor = remaining.length;
            skipGap = true;
            continue;
        }
        if (skipGap && !lines[index].trim() && index < lines.length - 1 &&
            !deck.blocks.some(block => block.fromLine < index && index < block.toLine)) continue;
        skipGap = false;
        remaining.push(lines[index]);
    }
    return {
        text: remaining.join('\n'),
        anchorLine: Math.max(0, Math.min(anchor, remaining.length - 1)),
        summary: '已删除本页，可撤销',
    };
}

/**
 * 设置当前硬分页段的讲稿。
 *
 * 多条讲稿合并后无法无损拆回原注释，因此只在零条或一条时允许编辑。
 * 空文本删除原注释；结束标记出现在正文中时拒绝写入，避免破坏注释。
 */
export function setSlideNote(
    deck: Deck,
    page: SlidePage,
    text: string
): SlideCommandResult | SlideCommandError {
    if (text.includes('-->')) {
        return { error: '讲稿不能包含 -->，否则会提前结束注释' };
    }
    const slide = slideOfPage(deck, page);
    if (!slide) return { error: '封面没有讲稿段落' };
    const notes = notesForPage(deck, page);
    if (notes.length > 1) {
        return { error: '这一段有多条讲稿，请在文本模式中分别编辑' };
    }
    const lines = deck.fullText.split('\n');
    const body = text.trim();
    if (notes.length === 1) {
        const note = notes[0];
        if (!body) {
            const removeEnd = lines[note.toLine + 1]?.trim() === ''
                ? note.toLine + 1
                : note.toLine;
            lines.splice(note.fromLine, removeEnd - note.fromLine + 1);
        } else {
            const replacement = [
                `<!-- notes: ${body.split('\n').join('\n')} -->`,
            ];
            lines.splice(note.fromLine, note.toLine - note.fromLine + 1, ...replacement);
        }
        return {
            text: lines.join('\n'),
            anchorLine: notes[0].fromLine,
            summary: body ? '讲稿已更新' : '讲稿已删除',
        };
    }
    if (!body) return { error: '这一页还没有讲稿' };
    const insertAt = directiveInsertLine(slide);
    if (insertAt === null) return { error: '这一页没有可定位的内容' };
    // 讲稿放在版式指令之后、正文之前；没有版式时就放在首个正文前。
    let line = insertAt;
    if (
        slide.layoutDirectiveLine !== undefined &&
        slide.layoutDirectiveLine >= line
    ) {
        line = slide.layoutDirectiveLine + 1;
    }
    const comment = `<!-- notes: ${body.split('\n').join('\n')} -->`;
    const commentLine = insertComment(lines, line, comment);
    return {
        text: lines.join('\n'),
        anchorLine: slide.heading?.fromLine ?? slide.blocks[0]?.fromLine ?? 0,
        summary: `讲稿已添加 · 第 ${commentLine + 1} 行`,
    };
}

/** 把源行范围转成给作者看的简短文本。 */
export function formatSourceRange(page: SlidePage): string {
    const first = page.sourceSpans[0]?.first;
    const last = page.sourceSpans[page.sourceSpans.length - 1]?.last;
    if (first === undefined || last === undefined) return '';
    return first === last ? `第 ${first + 1} 行` : `第 ${first + 1}–${last + 1} 行`;
}
