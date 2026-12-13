/**
 * 文件视图状态（持久化到 workspaceState）。
 *
 * 和阅读位置一样按「文档 URI」记录在项目里；关闭项目再打开同一个文件时
 * 恢复成关闭时的样子。所有字段都是可选的部分更新：
 *
 * - `foldedLines`：实时 / 阅读模式里收起的标题章节 / 列表子项（源文档 1-based 行号）；
 * - `codeCollapsed` / `codeFolded`：代码块整块收起与块内结构折叠（源行号）；
 * - `mindmapCollapsed` / `mindmapKnown` / `mindmapExpanded`：导图节点展开状态
 *   （按 uid，`known` 用来避免重新按默认层级自动收起用户展开过的节点）。
 *
 * 行号统一用源文档 1-based：主编辑器与导图 / 幻灯片 mini-CM 看到的是同一套坐标。
 *
 * @module shared/viewState
 */

/** 一个文件的持久化视图状态。 */
export interface PersistentViewState {
    /** 收起的行（源文档 1-based）：标题章节 + 列表子项。 */
    foldedLines?: number[];
    /** 整块收起的代码块围栏行号（源文档 1-based）。 */
    codeCollapsed?: number[];
    /** 代码块结构折叠：[起始行号, 被隐藏的末行行号]（源文档 1-based）。 */
    codeFolded?: Array<[number, number]>;
    /** 导图里用户收起过的节点 uid。 */
    mindmapCollapsed?: string[];
    /** 导图里出现过的节点 uid。 */
    mindmapKnown?: string[];
    /** 导图里「展开到最大行数」的节点 uid。 */
    mindmapExpanded?: string[];
}

/** 单个数组字段的上限，防止损坏数据 / 极端文档把 workspaceState 撑爆。 */
const MAX_LINES = 5000;
const MAX_UIDS = 5000;

/** 归一化一组行号：正整数、去重、升序、截断。 */
function normalizeLines(raw: unknown): number[] | undefined {
    if (!Array.isArray(raw)) return undefined;
    const values = new Set<number>();
    for (const item of raw) {
        const line = Number(item);
        if (Number.isFinite(line) && line >= 1) {
            values.add(Math.floor(line));
            if (values.size >= MAX_LINES) break;
        }
    }
    return Array.from(values).sort((a, b) => a - b);
}

/** 归一化一组 uid：非空字符串、去重。 */
function normalizeUids(raw: unknown): string[] | undefined {
    if (!Array.isArray(raw)) return undefined;
    const values = new Set<string>();
    for (const item of raw) {
        if (typeof item === 'string' && item.length > 0) {
            values.add(item);
            if (values.size >= MAX_UIDS) break;
        }
    }
    return Array.from(values).sort();
}

/** 归一化代码块结构折叠：必须是 [起始, 末行] 且末行大于起始。 */
function normalizeFoldedRanges(raw: unknown): Array<[number, number]> | undefined {
    if (!Array.isArray(raw)) return undefined;
    const values = new Map<number, number>();
    for (const item of raw) {
        if (!Array.isArray(item) || item.length < 2) continue;
        const from = Number(item[0]);
        const to = Number(item[1]);
        if (!Number.isFinite(from) || !Number.isFinite(to)) continue;
        const fromLine = Math.max(1, Math.floor(from));
        const toLine = Math.floor(to);
        if (toLine > fromLine) values.set(fromLine, toLine);
        if (values.size >= MAX_LINES) break;
    }
    return Array.from(values.entries()).sort((a, b) => a[0] - b[0]);
}

/**
 * 把任意来源的数据归一化成合法的视图状态。
 *
 * 只保留**明确出现过**的字段：消息层用它做部分更新（例如这次导图没打开，
 * 就不覆盖上次保存的导图展开状态）。
 *
 * @param raw - 待校验的数据
 * @returns 归一化结果；一个有效字段都没有时返回 null
 */
export function normalizeViewState(raw: unknown): PersistentViewState | null {
    if (!raw || typeof raw !== 'object') return null;
    const value = raw as Record<string, unknown>;
    const result: PersistentViewState = {};
    let hasField = false;

    if ('foldedLines' in value) {
        const lines = normalizeLines(value.foldedLines);
        if (lines) {
            result.foldedLines = lines;
            hasField = true;
        }
    }
    if ('codeCollapsed' in value) {
        const lines = normalizeLines(value.codeCollapsed);
        if (lines) {
            result.codeCollapsed = lines;
            hasField = true;
        }
    }
    if ('codeFolded' in value) {
        const ranges = normalizeFoldedRanges(value.codeFolded);
        if (ranges) {
            result.codeFolded = ranges;
            hasField = true;
        }
    }
    if ('mindmapCollapsed' in value) {
        const uids = normalizeUids(value.mindmapCollapsed);
        if (uids) {
            result.mindmapCollapsed = uids;
            hasField = true;
        }
    }
    if ('mindmapKnown' in value) {
        const uids = normalizeUids(value.mindmapKnown);
        if (uids) {
            result.mindmapKnown = uids;
            hasField = true;
        }
    }
    if ('mindmapExpanded' in value) {
        const uids = normalizeUids(value.mindmapExpanded);
        if (uids) {
            result.mindmapExpanded = uids;
            hasField = true;
        }
    }

    return hasField ? result : null;
}
