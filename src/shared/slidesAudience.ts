/**
 * 幻灯片观众内容过滤。
 *
 * 放映窗口、打印稿和 PDF 都不应该携带作者旁注。这里只在全文上按行
 * 打洞，保留行号与换行数量，后续分页、源行定位和版式注释仍能复用同一
 * 套坐标。围栏代码里的同名文本是正文，必须原样保留。
 */

/** 被过滤掉的作者内容种类。 */
export type SlidesHiddenKind = 'card' | 'notes';

export interface SlidesAuthorRange {
    kind: SlidesHiddenKind;
    /** 0-based，包含首尾行。 */
    fromLine: number;
    toLine: number;
}

interface FenceState {
    char: string;
    length: number;
}

/** 起始围栏：最多 3 个空格 + 至少 3 个反引号或波浪线。 */
function openingFence(line: string): FenceState | null {
    const match = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (!match) return null;
    const marker = match[1];
    const info = match[2] ?? '';
    if (marker.startsWith('`') && info.includes('`')) return null;
    return { char: marker[0], length: marker.length };
}

/** 收尾围栏必须同字符且不短于起始围栏。 */
function closingFence(line: string, fence: FenceState): boolean {
    const match = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(line);
    if (!match) return false;
    return match[1][0] === fence.char && match[1].length >= fence.length;
}

/** 找出讲稿与快速卡片覆盖的行范围；结果按开始行排序。 */
export function collectSlidesAuthorRanges(markdown: string): SlidesAuthorRange[] {
    const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
    const ranges: SlidesAuthorRange[] = [];
    let fence: FenceState | null = null;
    let cardStart = -1;
    let noteStart = -1;

    for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i] ?? '';
        if (cardStart >= 0) {
            // 卡片正文不参与围栏和讲稿识别，行首 >>> 无条件收尾。
            if (line.trimEnd() === '>>>' && line.startsWith('>>>')) {
                ranges.push({ kind: 'card', fromLine: cardStart, toLine: i });
                cardStart = -1;
            }
            continue;
        }
        if (noteStart >= 0) {
            if (line.includes('-->')) {
                ranges.push({ kind: 'notes', fromLine: noteStart, toLine: i });
                noteStart = -1;
            }
            continue;
        }
        if (fence) {
            if (closingFence(line, fence)) fence = null;
            continue;
        }
        const nextFence = openingFence(line);
        if (nextFence) {
            fence = nextFence;
            continue;
        }
        if (line.trimEnd() === '<<<' && line.startsWith('<<<')) {
            cardStart = i;
            continue;
        }
        // 只认独立的讲稿注释。正文里顺手提到 notes 不应被脱敏。
        if (/^\s*<!--\s*notes\s*:/i.test(line)) {
            if (line.includes('-->')) {
                ranges.push({ kind: 'notes', fromLine: i, toLine: i });
            } else {
                noteStart = i;
            }
        }
    }

    // 未闭合的卡片 / 讲稿只过滤到文末。作者在编辑途中的半成品也不该
    // 被观众看到；分页层仍会保留原始行号。
    if (cardStart >= 0) {
        ranges.push({ kind: 'card', fromLine: cardStart, toLine: lines.length - 1 });
    }
    if (noteStart >= 0) {
        ranges.push({ kind: 'notes', fromLine: noteStart, toLine: lines.length - 1 });
    }
    return ranges.sort((a, b) => a.fromLine - b.fromLine);
}

/**
 * 生成可交给观众窗口的 Markdown。
 *
 * 每一行都保留为空格，行数不变。这样从当前页启动放映时，同一个源行
 * 编号仍能命中同一页；合法版式注释不在过滤范围内。
 */
export function slidesAudienceText(markdown: string): string {
    const normalized = markdown.replace(/\r\n?/g, '\n');
    const lines = normalized.split('\n');
    for (const range of collectSlidesAuthorRanges(normalized)) {
        for (let line = range.fromLine; line <= range.toLine; line += 1) {
            lines[line] = '';
        }
    }
    return lines.join('\n');
}
