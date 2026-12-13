/**
 * 代码块外壳装饰（两遍共用）：逐行底色 / 圆角 / 缩进色带 / 复制按钮 /
 * 折叠按钮 / 收起提示条。
 *
 * 为什么单独抽出来：同一套东西要在两个互斥的地方产出 ——
 * - 普通渲染态：treeDecorations 的主遍历；
 * - 光标进入代码块后：focusMarks（主遍历会整棵跳过聚焦块）。
 *
 * 两边各抄一份的旧写法已经在「进编辑态时背景 / 圆角 / 复制按钮闪一下」
 * 上出过一次问题；现在只保留这一份，新增按钮也只需要改这里。
 *
 * @module webview/codemirror/extensions/livePreview/decor/codeBlockChrome
 */

import { Decoration } from '@codemirror/view';
import { indentUnit } from '@codemirror/language';
import type { EditorState } from '@codemirror/state';
import type { SyntaxNode } from '@lezer/common';
import {
    createCodeBlockHangingIndentStyle,
    createCodeBlockIndentStyle,
    CODE_BLOCK_LINE_SEPARATOR_STYLE,
    getCodeBlockIndentInfo,
} from '../measure/codeIndent.js';
import { extractFencedCodeContent, extractFencedCodeLanguage } from '../measure/sourceParse.js';
import { codeFoldOffsetOf, codeFoldStore } from '../state.js';
import { getCodeBlockFoldInfo } from './codeFold.js';
import { hideDeco, srcMarkActiveDeco } from './decorations.js';
import { CodeBlockCopyWidget } from '../widgets/simpleWidgets.js';
import {
    CodeBlockFoldToggleWidget,
    CodeBlockMoreBarWidget,
    CodeFoldToggleWidget,
} from '../widgets/codeFoldWidgets.js';

/** 代码块装饰收集的可选项。 */
export interface CodeBlockChromeOptions {
    /**
     * 围栏 ``` 与语言名的处理方式：
     * - `hide`（默认）：渲染态压 0 宽藏起来；
     * - `reveal`：聚焦态原样露出来，方便直接改。
     */
    fenceMarks?: 'hide' | 'reveal';
}

/**
 * 往 decos 里写入一个代码块的全部外壳装饰。
 *
 * @param state - 编辑器状态
 * @param decos - 待写入的装饰数组
 * @param node - FencedCode 语法节点（mermaid 不进来）
 * @param options - 可选行为
 */
export function collectCodeBlockChrome(
    state: EditorState,
    decos: Array<ReturnType<Decoration['range']>>,
    node: SyntaxNode,
    options: CodeBlockChromeOptions = {}
): void {
    const startLine = state.doc.lineAt(node.from);
    const endLine = state.doc.lineAt(node.to);
    const info = getCodeBlockFoldInfo(state, node);
    const foldOffset = codeFoldOffsetOf(state) ?? 0;

    // 缩进色带的单位宽度：默认 indentUnit = 2 空格；配成 Tab 时一个单位宽 = tabSize。
    const unitText = state.facet(indentUnit);
    const indentUnitColumns =
        unitText.charCodeAt(0) === 9
            ? state.tabSize * unitText.length
            : unitText.length;

    // 逐行底色 / 圆角 / 缩进色带：只覆盖当前可见的行（折叠藏起来的行不装饰，
    // 否则 line 装饰会落进 block 替换区间里）
    for (let ln = startLine.number; ln <= info.visibleEndLineNumber; ln++) {
        if (info.hiddenLineNumbers.has(ln)) continue;
        const line = state.doc.line(ln);
        const classes = ['cm-md-codeblock'];
        const attributes: Record<string, string> = {};

        if (ln === startLine.number) classes.push('cm-md-codeblock-first');
        // 底部边线与圆角挂在最后一行；收起态下由下面的「折叠 N 行」横条收边
        if (!info.collapsed && ln === info.visibleEndLineNumber) {
            classes.push('cm-md-codeblock-last');
        }

        if (ln > startLine.number && ln < endLine.number) {
            // 首/末行是围栏 ``` 行，不铺缩进色带
            const indentColumns = getCodeBlockIndentInfo(
                line.text,
                state.tabSize
            ).columns;
            classes.push('cm-md-codeblock-indent');
            // 续行 = 源码缩进 + 一级；多出的一级不铺彩虹色带
            const hangingColumns = indentColumns + indentUnitColumns;
            const styleParts = [
                createCodeBlockIndentStyle(
                    indentColumns,
                    indentUnitColumns,
                    hangingColumns
                ),
            ];
            const hanging = createCodeBlockHangingIndentStyle(hangingColumns);
            if (hanging) styleParts.push(hanging);
            // 收起时最后一行与下方的横条直接相接，不画行间分隔线
            if (!info.collapsed || ln !== info.visibleEndLineNumber) {
                styleParts.push(CODE_BLOCK_LINE_SEPARATOR_STYLE);
            }
            attributes.style = styleParts.join('; ');
        }
        decos.push(
            Decoration.line({
                class: classes.join(' '),
                attributes,
            }).range(line.from)
        );
    }

    // 复制按钮：语言名就是按钮文案
    const codeContent = extractFencedCodeContent(node, state);
    if (codeContent !== null) {
        decos.push(
            Decoration.widget({
                widget: new CodeBlockCopyWidget(
                    codeContent,
                    extractFencedCodeLanguage(node, state)
                ),
                side: 1,
            }).range(startLine.to)
        );
    }

    // 围栏行右上角的「整块收起 / 展开」按钮：内容不超过保留行数就不给
    if (info.collapsible && info.fenceLineNumber !== null && info.endFenceLineNumber !== null) {
        decos.push(
            Decoration.widget({
                widget: new CodeBlockFoldToggleWidget(
                    info.collapsed,
                    info.fenceLineNumber,
                    info.endFenceLineNumber
                ),
                side: 1,
            }).range(startLine.to)
        );
    }

    if (!info.collapsed) {
        // 展开态：每条函数 / if / for / class 的代码行末尾挂一个小箭头
        for (const fold of info.folds) {
            // 被别的折叠藏起来的行不需要箭头
            if (info.hiddenLineNumbers.has(fold.lineNumber)) continue;
            const line = state.doc.line(fold.lineNumber);
            const keyLineNumber = foldOffset + fold.lineNumber;
            const folded = codeFoldStore.folded.has(keyLineNumber);
            decos.push(
                Decoration.widget({
                    widget: new CodeFoldToggleWidget(
                        keyLineNumber,
                        foldOffset + fold.endLineNumber,
                        folded,
                        fold.hiddenLines
                    ),
                    side: 1,
                }).range(line.to)
            );
        }
    }

    const fenceMarks = options.fenceMarks ?? 'hide';
    const decorateMark = fenceMarks === 'reveal' ? srcMarkActiveDeco : hideDeco;
    for (const mark of [
        ...node.getChildren('CodeMark'),
        ...node.getChildren('CodeInfo'),
    ]) {
        if (mark.from < mark.to) {
            decos.push(decorateMark.range(mark.from, mark.to));
        }
    }
}

/**
 * 代码块的 block 装饰（只能由 StateField 那一遍产出）。
 *
 * - 展开态有结构折叠：隐藏区间用普通 block replace 藏起来；
 * - 整块收起：隐藏区间替换成一条「折叠 N 行」横条（块级 widget），
 *   横条自己负责底部圆角与点击展开，不会和代码文字抢位置。
 *
 * @param state - 编辑器状态
 * @param node - FencedCode 语法节点
 * @returns 可直接 push 进 block 装饰数组的 Decoration
 */
export function codeBlockBlockDecorations(
    state: EditorState,
    node: SyntaxNode
): Array<ReturnType<Decoration['range']>> {
    const info = getCodeBlockFoldInfo(state, node);
    if (info.hiddenRanges.length === 0) return [];

    if (
        info.collapsed &&
        info.fenceLineNumber !== null &&
        info.endFenceLineNumber !== null
    ) {
        // 收起态隐藏区一定是一个连续整段（内容第 4 行 → 结束围栏）
        return info.hiddenRanges.map((range) =>
            Decoration.replace({
                block: true,
                widget: new CodeBlockMoreBarWidget(
                    info.collapsedHiddenLines,
                    info.fenceLineNumber!,
                    info.endFenceLineNumber!
                ),
            }).range(range.from, range.to)
        );
    }

    // 结构折叠：普通块级隐藏，行尾的「N 行」箭头负责提示
    return info.hiddenRanges.map((range) =>
        Decoration.replace({ block: true }).range(range.from, range.to)
    );
}
