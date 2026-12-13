/**
 * 幻灯片页表查询。
 *
 * 页面显示顺序、源文顺序和双栏 DOM 顺序并不总是相同。这里统一以
 * SlidePage.sourceSpans 为准，给大纲、总览、放映和排练提供同一个定位
 * 口径，避免“标题在首页，光标在续页却跳回首页”。
 */

import type { Deck, SlideNote, SlidePage, SourceSpan } from './slidesModel.js';

/** 源行是否落在某个区间内。 */
export function spanContains(span: SourceSpan, line0: number): boolean {
    return line0 >= span.first && line0 <= span.last;
}

/**
 * 找到包含指定源行的物理页。
 *
 * 完全没有命中时落到上一条可见内容所在页；空行、快速卡片和 front
 * matter 都会走这条兜底。行在所有内容之前时返回第一张非封面页。
 */
export function findPageIndexByLine(
    pages: readonly SlidePage[],
    line0: number
): number {
    let previous = -1;
    for (let index = 0; index < pages.length; index += 1) {
        const page = pages[index];
        if (page.sourceSpans.length === 0) continue;
        if (page.sourceSpans.some((span) => spanContains(span, line0))) {
            return index;
        }
        if (page.sourceSpans[0].first <= line0) previous = index;
    }
    if (previous >= 0) return previous;
    return pages.findIndex((page) => page.layout !== 'cover');
}

/** 一页的第一个真实内容行；封面没有正文时返回 null。 */
export function firstSourceLine(page: SlidePage | undefined): number | null {
    return page?.sourceSpans[0]?.first ?? null;
}

/** 取页首之前最近的标题路径，手动换页、自动续页和分栏都按源行定位。 */
export function pageBreadcrumbs(deck: Deck, page: SlidePage, fileTitle: string): string[] {
    const line = firstSourceLine(page);
    if (line === null) return [];
    const paths = deck.headingPaths;
    let low = 0;
    let high = paths.length;
    while (low < high) {
        const mid = (low + high) >>> 1;
        if (paths[mid].line <= line) low = mid + 1;
        else high = mid;
    }
    const labels = paths[low - 1]?.labels ?? [];
    const root = deck.meta.title?.trim() || fileTitle.trim();
    // 文件名、封面标题与首个标题同名时只展示一次。
    return root && root !== labels[0] ? [root, ...labels] : labels.slice();
}

/** 页首所属章节序号；无标题文档统一落在第 0 章。 */
export function chapterIndexForPage(deck: Deck, page: SlidePage): number {
    const line = firstSourceLine(page);
    if (line === null) return 0;
    const paths = deck.headingPaths;
    let low = 0;
    let high = paths.length;
    while (low < high) {
        const mid = (low + high) >>> 1;
        if (paths[mid].line <= line) low = mid + 1;
        else high = mid;
    }
    return paths[low - 1]?.chapterIndex ?? 0;
}

/** 一页的最后内容行。 */
export function lastSourceLine(page: SlidePage | undefined): number | null {
    return page?.sourceSpans[page.sourceSpans.length - 1]?.last ?? null;
}

/** 总览用的纯文本摘要：去掉常见 Markdown 前缀，不创建编辑器。 */
export function pageSnippet(page: SlidePage, maxChars = 120): string {
    const source = page.blocks
        .map((block) => block.source)
        .join(' ')
        .replace(/```[\s\S]*?```/g, ' ')
        .replace(/!\[[^\]]*\]\([^)]*\)/g, '图片')
        .replace(/<[^>]+>/g, ' ')
        .replace(/[#>*_~`|-]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    return source.length > maxChars
        ? `${source.slice(0, Math.max(0, maxChars - 1))}…`
        : source;
}

/** 当前物理页对应的讲稿；同一硬分页段的自动续页共享讲稿。 */
export function notesForPage(deck: Deck | null, page: SlidePage): SlideNote[] {
    if (!deck || page.logicalIndex < 0) return [];
    return deck.notes.filter(
        (note) =>
            note.logicalIndex === page.logicalIndex &&
            note.segmentIndex === page.segmentIndex
    );
}

/** 讲稿纯文本；多条按源文顺序拼接。 */
export function noteTextForPage(deck: Deck | null, page: SlidePage): string {
    return notesForPage(deck, page)
        .map((note) => note.text)
        .filter(Boolean)
        .join('\n\n');
}

/** 浏览器原生 fetch 之外的唯一异步依赖：等待下一帧。 */
export function nextAnimationFrame(): Promise<void> {
    return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}
