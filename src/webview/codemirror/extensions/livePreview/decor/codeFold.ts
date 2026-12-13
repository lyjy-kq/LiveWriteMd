/**
 * 代码块折叠：整块收起 + 块内结构化折叠的「纯逻辑」部分。
 *
 * ## 两种折叠
 *
 * 1. **整块收起**：代码块只保留前 {@link CODE_FOLD_KEEP_LINES} 行内容，
 *    其余内容与结束围栏一起隐藏。入口是围栏行右上角的小箭头。
 * 2. **结构化折叠**：按 `{ ... }` / `[ ... ]` 配对，或 Python / YAML 那种
 *    `xxx:` 后面缩进一级的写法，把函数体、if / for / class 体收起来。
 *    入口是这行代码末尾的小箭头（悬停才显形）。
 *
 * ## 状态为什么按「源文档行号」共享
 *
 * 实时 / 阅读 / 源码共用同一个主编辑器，但导图模式每个节点是独立的
 * mini-CM。折叠状态如果挂在某个 EditorView 上，切到导图就整份丢失，
 * 节点里也没法展开。因此状态统一放在 `state.ts` 的 `codeFoldStore`，
 * 以**源文档 1-based 行号**为 key：
 * - 主编辑器挂 `codeFoldLineOffset = 0`；
 * - 导图节点挂自己的源行偏移，把局部行号换算成源文档行号；
 * - 主编辑器（`codeFoldDocMapper`）负责文档变化后的行号映射。
 *
 * ## 为什么不用 CodeMirror 自带的 foldable()
 *
 * 围栏代码块在 Markdown 语法树里是嵌套解析出来的，`foldable()` 只对
 * 已经加载过对应语言的代码块有效，Go / Rust / C++ / Shell 这些没有
 * foldNodeProp 的语言就完全折不了。这里改成按源码文本做启发式判断：
 * 各语言表现一致、不依赖懒加载时机，也避免把「折叠」和语法解析是否
 * 完成绑定在一起。
 *
 * ## 隐藏方式
 *
 * 隐藏区间必须由 block 装饰（StateField 那一遍）产出，不能只靠 CSS
 * `display:none` —— 那样 CodeMirror 量不到行高，点击落点与选区都会错位。
 * 本模块只负责算「哪些行要藏、每个折叠按钮对应哪一段」，
 * 具体装饰在 treeDecorations / codeBlockChrome 里生成。
 *
 * @module webview/codemirror/extensions/livePreview/decor/codeFold
 */

import { StateField, type EditorState, type Text } from '@codemirror/state';
import type { SyntaxNode } from '@lezer/common';
import { syntaxTree } from '@codemirror/language';
import { EditorView, ViewPlugin } from '@codemirror/view';
import {
    codeFoldOffsetOf,
    codeFoldStore,
    foldToggleEffect,
    mapCodeFoldState,
    notifyCodeFoldStoreChanged,
} from '../state.js';

/** 整块收起时保留的内容行数（不含围栏行）。 */
export const CODE_FOLD_KEEP_LINES = 3;

/** 一个结构化折叠的候选（位置都是当前编辑器的局部坐标）。 */
export interface CodeFoldRange {
    /** 折叠起始行行首（按钮所在行）。 */
    lineFrom: number;
    /** 折叠起始行行号（局部，1-based）。 */
    lineNumber: number;
    /** 被隐藏的最后一行行尾。 */
    endTo: number;
    /** 被隐藏的最后一行行号（局部，1-based）。 */
    endLineNumber: number;
    /** 隐藏的行数。 */
    hiddenLines: number;
}

/** 一个代码块当前的折叠全貌，供渲染两遍（普通 / 聚焦）共用。 */
export interface CodeBlockFoldInfo {
    /** 围栏首行行号（局部）。 */
    startLineNumber: number;
    /** 结束围栏行号（局部）。 */
    endLineNumber: number;
    /** 源文档里的围栏行号（绝对，1-based）；null = 该实例不参与折叠。 */
    fenceLineNumber: number | null;
    /** 源文档里的结束围栏行号（绝对，1-based）。 */
    endFenceLineNumber: number | null;
    /** 内容行数（不含首尾围栏）。 */
    contentCount: number;
    /** 内容行是否超过保留行数（有东西可收）。 */
    collapsible: boolean;
    /** 当前是否处于整块收起态。 */
    collapsed: boolean;
    /** 收起时被隐藏的内容行数（不含结束围栏）。 */
    collapsedHiddenLines: number;
    /** 当前可见的最后一行行号（收起时是第 3 行内容，否则是结束围栏）。 */
    visibleEndLineNumber: number;
    /** 被隐藏的行号集合（两种折叠合并后的结果，局部行号）。 */
    hiddenLineNumbers: Set<number>;
    /** 被隐藏的整行区间，交给 block 装饰产出「块级替换」。 */
    hiddenRanges: Array<{ from: number; to: number }>;
    /** 结构化折叠候选（收起态为空：整块都收起来了，没必要再给内部箭头）。 */
    folds: CodeFoldRange[];
}

/** 按 `#` 起注释的语言；其余语言只认 `//` 与 `/* *\/`。 */
const HASH_COMMENT_LANGUAGES = new Set([
    'python', 'py', 'py3',
    'ruby', 'rb',
    'shell', 'bash', 'sh', 'zsh', 'ksh',
    'yaml', 'yml',
    'toml',
    'powershell', 'ps1', 'psm1', 'pwsh',
    'perl',
    'r',
    'dockerfile', 'docker',
    'makefile', 'make',
]);

/** 代码块内容行（去掉首尾围栏）的轻量信息。 */
interface CodeLine {
    number: number;
    from: number;
    to: number;
    text: string;
    trimmed: string;
    /** Tab 按 tabSize 展开后的缩进列数。 */
    indent: number;
}

/**
 * 结构分析结果按「文档 Text」缓存。
 *
 * 折叠结构只由代码文本决定，与编辑器状态无关；Text 是不可变值，
 * 文档一改就换新对象，WeakMap 自动回收旧缓存。
 */
const structureCache = new WeakMap<
    Text,
    Map<number, { tabSize: number; folds: CodeFoldRange[] }>
>();

/** 读取围栏代码块的语言名（info 字符串第一段，小写）。 */
function codeBlockLanguage(state: EditorState, node: SyntaxNode): string {
    const info = node.getChild('CodeInfo');
    if (!info) return '';
    return state.doc
        .sliceString(info.from, info.to)
        .trim()
        .split(/\s+/)[0]
        .toLowerCase();
}

/** 把一行文字的行首空白换算成视觉列数（Tab 按 tab stop 展开）。 */
function indentColumns(text: string, tabSize: number): number {
    let columns = 0;
    for (const ch of text) {
        if (ch === ' ') columns++;
        else if (ch === '\t') columns += tabSize - (columns % tabSize);
        else break;
    }
    return columns;
}

/** 收集代码块内容行（不含围栏）的全部轻量信息。 */
function collectCodeLines(
    doc: Text,
    startLineNumber: number,
    endLineNumber: number,
    tabSize: number
): CodeLine[] {
    const lines: CodeLine[] = [];
    // 首尾两行是围栏，只扫中间
    for (let n = startLineNumber + 1; n < endLineNumber; n++) {
        const line = doc.line(n);
        lines.push({
            number: n,
            from: line.from,
            to: line.to,
            text: line.text,
            trimmed: line.text.trim(),
            indent: indentColumns(line.text, tabSize),
        });
    }
    return lines;
}

/**
 * 扫描 `{ ... }` / `[ ... ]` 配对，产出折叠候选。
 *
 * 只认花括号与方括号：圆括号折太多（函数调用的参数列表、条件表达式）
 * 会把代码块塞满小箭头。字符串与注释里的括号不算数，否则
 * `const s = "}"` 这种行会把整块提前收掉。
 *
 * @param lines - 代码块内容行
 * @param hashComments - 该语言是否用 `#` 起注释
 * @returns 折叠候选（未去重）
 */
function scanBracketFolds(lines: CodeLine[], hashComments: boolean): CodeFoldRange[] {
    const folds: CodeFoldRange[] = [];
    /** 还没闭合的括号（按出现顺序压栈）。 */
    const stack: Array<{ lineIndex: number; close: '}' | ']' }> = [];
    let inBlockComment = false;
    let quote: string | null = null;

    for (let index = 0; index < lines.length; index++) {
        const text = lines[index].text;
        for (let i = 0; i < text.length; i++) {
            const ch = text[i];

            if (inBlockComment) {
                if (ch === '*' && text[i + 1] === '/') {
                    inBlockComment = false;
                    i++;
                }
                continue;
            }
            if (quote) {
                if (ch === '\\') {
                    i++;
                } else if (ch === quote) {
                    quote = null;
                }
                continue;
            }
            if (ch === '/' && text[i + 1] === '/') break;
            if (ch === '/' && text[i + 1] === '*') {
                inBlockComment = true;
                i++;
                continue;
            }
            if (hashComments && ch === '#') break;
            if (ch === '"' || ch === "'" || ch === '`') {
                quote = ch;
                continue;
            }

            if (ch === '{' || ch === '[') {
                stack.push({ lineIndex: index, close: ch === '{' ? '}' : ']' });
            } else if (ch === '}' || ch === ']') {
                const open = stack[stack.length - 1];
                if (!open || open.close !== ch) continue;
                stack.pop();
                const opener = lines[open.lineIndex];
                // 结束行本身保持可见，只收中间的行
                const endIndex = index - 1;
                if (endIndex <= open.lineIndex) continue;
                const endLine = lines[endIndex];
                folds.push({
                    lineFrom: opener.from,
                    lineNumber: opener.number,
                    endTo: endLine.to,
                    endLineNumber: endLine.number,
                    hiddenLines: endIndex - open.lineIndex,
                });
            }
        }
        // 行内字符串到这里就该结束了（跨行模板字符串极少见，宁可少折）
        quote = null;
    }

    return folds;
}

/**
 * 扫描「行尾冒号 + 下一行缩进更深」的块（Python / YAML / TOML 等）。
 *
 * @param lines - 代码块内容行
 * @returns 折叠候选（未去重）
 */
function scanIndentFolds(lines: CodeLine[]): CodeFoldRange[] {
    const folds: CodeFoldRange[] = [];

    for (let i = 0; i < lines.length - 1; i++) {
        const line = lines[i];
        // 冒号必须是这一行最后一个实义字符；`::`（C++ 作用域、Rust 路径）不算
        if (!line.trimmed.endsWith(':') || line.trimmed.endsWith('::')) continue;

        // 下一条非空行必须更深，才是「块」而不是同级标签
        let first = i + 1;
        while (first < lines.length && lines[first].trimmed === '') first++;
        if (first >= lines.length || lines[first].indent <= line.indent) continue;

        // 一路找到最后一条「缩进仍比当前行深」的非空行
        let end = first;
        for (let k = first; k < lines.length; k++) {
            if (lines[k].trimmed === '') continue;
            if (lines[k].indent <= line.indent) break;
            end = k;
        }
        if (end <= i) continue;

        folds.push({
            lineFrom: line.from,
            lineNumber: line.number,
            endTo: lines[end].to,
            endLineNumber: lines[end].number,
            hiddenLines: end - i,
        });
    }

    return folds;
}

/**
 * 同一个起始行只留范围最大的折叠（一行里写多个开括号时，
 * 栈会产出多个同起点候选），并按行号排序。
 */
function dedupeFolds(folds: CodeFoldRange[]): CodeFoldRange[] {
    const widest = new Map<number, CodeFoldRange>();
    for (const fold of folds) {
        const previous = widest.get(fold.lineFrom);
        if (!previous || fold.endTo > previous.endTo) widest.set(fold.lineFrom, fold);
    }
    return Array.from(widest.values()).sort((a, b) => a.lineFrom - b.lineFrom);
}

/**
 * 取某个代码块的结构化折叠候选（带缓存）。
 *
 * @param state - 编辑器状态（读 tabSize）
 * @param node - FencedCode 语法节点
 * @returns 该代码块内所有可折叠的结构
 */
export function codeFoldCandidates(state: EditorState, node: SyntaxNode): CodeFoldRange[] {
    const doc = state.doc;
    const startLine = doc.lineAt(node.from);
    const endLine = doc.lineAt(node.to);
    if (endLine.number <= startLine.number + 1) return [];

    let byBlock = structureCache.get(doc);
    if (!byBlock) {
        byBlock = new Map<number, { tabSize: number; folds: CodeFoldRange[] }>();
        structureCache.set(doc, byBlock);
    }
    const cached = byBlock.get(startLine.from);
    // tabSize 也会影响缩进列数：设置改了但文档没改时同样要重算
    if (cached && cached.tabSize === state.tabSize) return cached.folds;

    const language = codeBlockLanguage(state, node);
    const lines = collectCodeLines(doc, startLine.number, endLine.number, state.tabSize);
    const folds = dedupeFolds([
        ...scanBracketFolds(lines, HASH_COMMENT_LANGUAGES.has(language)),
        ...scanIndentFolds(lines),
    ]);
    byBlock.set(startLine.from, { tabSize: state.tabSize, folds });
    return folds;
}

/**
 * 把一个「行号集合」压成连续的整行区间。
 *
 * @param doc - 文档
 * @param lineNumbers - 要隐藏的行号集合
 * @returns 按文档顺序排列的整行区间
 */
function collapseToRanges(
    doc: Text,
    lineNumbers: Set<number>
): Array<{ from: number; to: number }> {
    const sorted = Array.from(lineNumbers).sort((a, b) => a - b);
    const ranges: Array<{ from: number; to: number }> = [];
    let runStart = 0;
    let previous = 0;

    for (const number of sorted) {
        if (number < 1 || number > doc.lines) continue;
        if (runStart !== 0 && number === previous + 1) {
            previous = number;
            continue;
        }
        if (runStart !== 0) {
            ranges.push({ from: doc.line(runStart).from, to: doc.line(previous).to });
        }
        runStart = number;
        previous = number;
    }
    if (runStart !== 0) {
        ranges.push({ from: doc.line(runStart).from, to: doc.line(previous).to });
    }
    return ranges;
}

/**
 * 汇总一个代码块当前的折叠状态。
 *
 * @param state - 编辑器状态（共享折叠状态 + 源行偏移从这里读）
 * @param node - FencedCode 语法节点
 * @returns 渲染两遍共用的折叠信息
 */
export function getCodeBlockFoldInfo(state: EditorState, node: SyntaxNode): CodeBlockFoldInfo {
    const doc = state.doc;
    const startLine = doc.lineAt(node.from);
    const endLine = doc.lineAt(node.to);
    const contentCount = Math.max(0, endLine.number - startLine.number - 1);
    const collapsible = contentCount > CODE_FOLD_KEEP_LINES;
    const offset = codeFoldOffsetOf(state);

    // 没有源行偏移 = 这个实例不参与代码折叠（快捷卡片等）
    if (offset === null) {
        return {
            startLineNumber: startLine.number,
            endLineNumber: endLine.number,
            fenceLineNumber: null,
            endFenceLineNumber: null,
            contentCount,
            collapsible: false,
            collapsed: false,
            collapsedHiddenLines: 0,
            visibleEndLineNumber: endLine.number,
            hiddenLineNumbers: new Set<number>(),
            hiddenRanges: [],
            folds: [],
        };
    }

    const fenceLineNumber = startLine.number + offset;
    const endFenceLineNumber = endLine.number + offset;
    const collapsed = collapsible && codeFoldStore.collapsed.has(fenceLineNumber);
    const hiddenLineNumbers = new Set<number>();
    /** 收起态下可见的最后一行（第 3 行内容）。 */
    const keepEndLineNumber = startLine.number + CODE_FOLD_KEEP_LINES;

    if (collapsed) {
        // 内容第 4 行开始全藏，结束围栏也一起藏（尾部由「折叠 N 行」按钮收边）
        for (let n = keepEndLineNumber + 1; n <= endLine.number; n++) {
            hiddenLineNumbers.add(n);
        }
    } else {
        // 结构折叠：共享状态按源行号存，这里换算回本地行号
        for (const fold of codeFoldCandidates(state, node)) {
            const endAbs = codeFoldStore.folded.get(offset + fold.lineNumber);
            if (endAbs === undefined) continue;
            // 结束围栏本身要留着，最多藏到结束围栏前一行
            const endLocal = Math.min(endAbs - offset, endLine.number - 1);
            if (endLocal <= fold.lineNumber) continue;
            for (let n = fold.lineNumber + 1; n <= endLocal; n++) {
                hiddenLineNumbers.add(n);
            }
        }
    }

    return {
        startLineNumber: startLine.number,
        endLineNumber: endLine.number,
        fenceLineNumber,
        endFenceLineNumber,
        contentCount,
        collapsible,
        collapsed,
        collapsedHiddenLines: collapsed ? contentCount - CODE_FOLD_KEEP_LINES : 0,
        visibleEndLineNumber: collapsed ? keepEndLineNumber : endLine.number,
        hiddenLineNumbers,
        hiddenRanges: collapseToRanges(doc, hiddenLineNumbers),
        folds: collapsed ? [] : codeFoldCandidates(state, node),
    };
}

/**
 * 当前代码块需要「块级替换」的隐藏区间（block 装饰用）。
 *
 * @param state - 编辑器状态
 * @param node - FencedCode 语法节点
 * @returns 按文档顺序排列的整行区间；没有折叠时为空数组
 */
export function codeBlockHiddenRanges(
    state: EditorState,
    node: SyntaxNode
): Array<{ from: number; to: number }> {
    return getCodeBlockFoldInfo(state, node).hiddenRanges;
}

/**
 * 切换某个代码块的整块收起态（不做 dispatch，调用方负责通知重建）。
 *
 * @param fenceLineNumber - 围栏行号（源文档 1-based）
 * @param endFenceLineNumber - 结束围栏行号（源文档 1-based）
 */
export function toggleCodeBlockCollapsed(
    fenceLineNumber: number,
    endFenceLineNumber: number
): void {
    // 收起时顺手清掉块内的结构折叠，展开后是一张干净的白纸
    for (const key of Array.from(codeFoldStore.folded.keys())) {
        if (key > fenceLineNumber && key < endFenceLineNumber) {
            codeFoldStore.folded.delete(key);
        }
    }
    if (codeFoldStore.collapsed.has(fenceLineNumber)) {
        codeFoldStore.collapsed.delete(fenceLineNumber);
    } else {
        codeFoldStore.collapsed.add(fenceLineNumber);
    }
    notifyCodeFoldStoreChanged();
}

/**
 * 切换某个代码块内部的结构折叠（不做 dispatch）。
 *
 * @param keyLineNumber - 折叠起始行号（源文档 1-based）
 * @param endLineNumber - 被隐藏的末行行号（源文档 1-based）
 */
export function toggleCodeFold(
    keyLineNumber: number,
    endLineNumber: number
): void {
    if (codeFoldStore.folded.has(keyLineNumber)) {
        codeFoldStore.folded.delete(keyLineNumber);
    } else {
        codeFoldStore.folded.set(keyLineNumber, endLineNumber);
    }
    notifyCodeFoldStoreChanged();
}

/**
 * 全局收起 / 展开所有代码块。
 *
 * 「全局收起」= 每个内容超过保留行数的代码块都只留前 3 行；
 * 顺带清空所有块内结构折叠，展开时回到完整源码。
 *
 * @param state - 编辑器状态（主编辑器）
 * @param collapse - true 收起全部，false 展开全部
 */
export function toggleAllCodeBlocks(state: EditorState, collapse: boolean): void {
    const offset = codeFoldOffsetOf(state) ?? 0;
    codeFoldStore.collapsed.clear();
    codeFoldStore.folded.clear();
    if (!collapse) return;

    const doc = state.doc;
    syntaxTree(state).iterate({
        enter: (node) => {
            if (node.name !== 'FencedCode') return;
            const startLine = doc.lineAt(node.from);
            const endLine = doc.lineAt(node.to);
            // 内容行不超过保留行数的块没什么可收的，不留一个「收不起来」的按钮
            if (endLine.number - startLine.number - 1 <= CODE_FOLD_KEEP_LINES) {
                return false;
            }
            codeFoldStore.collapsed.add(startLine.number + offset);
            return false;
        },
    });
    notifyCodeFoldStoreChanged();
}

/**
 * 找某个文档位置所在的围栏代码块节点（没有则 null）。
 *
 * @param state - 编辑器状态
 * @param pos - 文档位置
 * @returns FencedCode 节点
 */
function codeFenceAt(state: EditorState, pos: number): SyntaxNode | null {
    let node: SyntaxNode | null = syntaxTree(state).resolveInner(
        Math.max(0, Math.min(pos, state.doc.length)),
        1
    );
    while (node && node.name !== 'FencedCode') node = node.parent;
    return node;
}

/**
 * 光标落在某个折叠隐藏区里时，给出一个可见的落点（围栏行行首）。
 *
 * 用于「点折叠按钮时光标恰好藏在要收起的那段里」：不挪走的话，
 * 折叠后光标不可见，继续打字会改到看不见的源码。
 *
 * @param state - 编辑器状态（调用前折叠状态已经更新）
 * @param pos - 光标位置
 * @returns 需要挪动时返回围栏行行首；光标本来就在可见行时返回 null
 */
export function codeFoldSelectionAnchor(
    state: EditorState,
    pos: number
): number | null {
    if (codeFoldOffsetOf(state) === null) return null;
    const fence = codeFenceAt(state, pos);
    if (!fence) return null;
    const info = getCodeBlockFoldInfo(state, fence);
    const inHidden = info.hiddenRanges.some(
        (range) => pos >= range.from && pos <= range.to
    );
    if (!inHidden) return null;
    return state.doc.lineAt(fence.from).from;
}

/**
 * 光标 / 选区进入被隐藏的代码时，自动把对应的折叠展开。
 *
 * 搜索跳转、Ctrl+End、键盘上下移动都可能把光标送进折叠区；如果不展开，
 * 用户会「看不见光标」却继续打字。点行号 / 行尾箭头不会走到这里
 * （那几个入口都 preventDefault 了 mousedown，不移动选区）。
 *
 * @param state - 编辑器状态
 * @param from - 选区起点
 * @param to - 选区终点
 * @returns 是否改动了折叠状态（调用方据此决定要不要重建装饰）
 */
export function revealCodeFoldAtSelection(
    state: EditorState,
    from: number,
    to: number
): boolean {
    const offset = codeFoldOffsetOf(state);
    if (offset === null) return false;
    if (codeFoldStore.collapsed.size === 0 && codeFoldStore.folded.size === 0) {
        return false;
    }

    // 找光标所在的围栏代码块：语法树与装饰无关，折叠着也照样能定位
    const fence = codeFenceAt(state, from);
    if (!fence) return false;

    const doc = state.doc;
    const startLine = doc.lineAt(fence.from);
    const endLine = doc.lineAt(fence.to);
    const info = getCodeBlockFoldInfo(state, fence);
    let changed = false;

    // 整块收起：选区碰到任何隐藏区间就把整块展开
    if (info.collapsed && info.fenceLineNumber !== null) {
        const hit = info.hiddenRanges.some(
            (range) => from <= range.to && to >= range.from
        );
        if (hit) {
            codeFoldStore.collapsed.delete(info.fenceLineNumber);
            changed = true;
        }
    }

    // 结构折叠：逐条判断选区是否进入了它隐藏的那几行
    for (const fold of codeFoldCandidates(state, fence)) {
        const keyAbs = offset + fold.lineNumber;
        const endAbs = codeFoldStore.folded.get(keyAbs);
        if (endAbs === undefined) continue;
        // 折叠必须在本块内容范围内（陈旧 key 自动失效）
        if (fold.lineNumber <= startLine.number || fold.lineNumber >= endLine.number) {
            continue;
        }
        const hiddenStart = doc.line(fold.lineNumber).to + 1;
        const endLocal = Math.min(endAbs - offset, endLine.number - 1);
        if (endLocal <= fold.lineNumber) continue;
        const hiddenEnd = doc.line(endLocal).to;
        if (from <= hiddenEnd && to >= hiddenStart) {
            codeFoldStore.folded.delete(keyAbs);
            changed = true;
        }
    }

    return changed;
}

// =============================================================================
// 跨编辑器同步
// =============================================================================

/**
 * 主编辑器专属：文档变化时把共享折叠状态的行号映射到新位置。
 *
 * 这个字段挂在 live preview 之外（editorCreate 的基础扩展里），源码模式下
 * 也照样工作 —— 否则在源码模式里增删几行再切回实时，折叠会落到错误的
 * 代码块上。mini-CM 不挂它：它们的文档只是节点片段。
 */
export const codeFoldDocMapper = StateField.define<null>({
    create: () => null,
    update: (value, tr) => {
        if (tr.docChanged) {
            mapCodeFoldState(tr.startState, tr.state, tr.changes);
        }
        return value;
    },
});

/** 挂了 live preview 的全部编辑器实例（主编辑器 + 导图节点）。 */
const foldSyncViews = new Set<EditorView>();

/**
 * 把每个编辑器实例登记进同步表。
 *
 * 折叠状态一变，所有实例一起重建装饰；否则在导图节点里折叠之后
 * 切回实时 / 阅读模式，主编辑器还停在旧状态。
 */
export const codeFoldSyncPlugin = ViewPlugin.fromClass(
    class {
        constructor(private readonly view: EditorView) {
            foldSyncViews.add(view);
        }

        destroy(): void {
            foldSyncViews.delete(this.view);
        }
    }
);

/**
 * 通知除 `except` 之外的所有编辑器重建折叠装饰。
 *
 * 点击折叠按钮的那个实例自己会 dispatch（可能还要顺带修选区），
 * 其余实例（隐藏的主编辑器 / 其它导图节点）在这里统一刷新。
 *
 * @param except - 已经自己处理过重建的视图
 */
export function notifyCodeFoldChanged(except?: EditorView): void {
    for (const view of Array.from(foldSyncViews)) {
        if (view === except) continue;
        try {
            // 已销毁 / 未挂载的视图 dispatch 会抛异常，直接跳过
            if (view.dom.isConnected) {
                view.dispatch({ effects: foldToggleEffect.of(null) });
            }
        } catch {
            /* 视图已销毁：忽略 */
        }
    }
}
