/**
 * 导图 Markdown 回写（从 markdownEdit.ts 拆出）：§6.1 节点源码编辑。
 *
 * 全部是纯函数：输入 markdown 全文与节点信息，返回编辑结果。
 *
 * @module webview/mindmap/edit/rename
 */

import { EditResult, findNodeByUid, rangeOf } from './shared.js';
import type { MindMapTreeNode, NodeLineRange } from '../types.js';


/**
 * §6.1 回写节点编辑后的 Markdown。
 *
 * - heading / list：保留用户输入的结构标记，只补回父级缩进
 * - setext：标题级别未变时保留原下划线写法，否则按编辑后的源码替换
 * - para：整段区间替换
 * - root：不允许编辑（原样返回）
 */
export function renameNode(
    markdown: string,
    tree: MindMapTreeNode,
    uid: string,
    newText: string
): EditResult {
    const found = findNodeByUid(tree, uid);
    if (!found || found.node.data._kind === 'root') return { text: markdown };
    const lines = markdown.split('\n');
    const node = found.node;
    const { fromLine, toLine } = rangeOf(node);
    // 节点编辑里的首尾空行是块边界。正文缩进及行尾硬换行空格仍随内容写回。
    const trimmed = newText.replace(/^(?:[ \t]*\r?\n)+|(?:\r?\n[ \t]*)+$/g, '');

    if (node.data._kind === 'heading' || node.data._kind === 'list') {
        // _lineRange 包含整棵子树；这里只替换自身，不能覆盖子节点源码。
        const self = (node.data._selfLineRange as NodeLineRange | undefined) ?? {
            fromLine,
            toLine,
        };
        const firstLine = lines[self.fromLine] ?? '';
        const originalIndent = /^[ \t]*/.exec(firstLine)?.[0] ?? '';
        const contentLines = trimmed.split('\n');

        if (node.data._kind === 'heading') {
            // 显示文档把 setext 统一为 ATX。只改文字时保留源文件写法；
            // 删除 #、更改级别或改成列表时，旧下划线也要一起移除。
            const underline = lines[self.fromLine + 1] ?? '';
            const isSetext =
                !/^[ \t]*#{1,6}(?:[ \t]|$)/.test(firstLine) &&
                self.toLine > self.fromLine &&
                /^[ \t]*(?:=+|-+)[ \t]*$/.test(underline);
            const heading = /^(#{1,6})(?:[ \t]+(.*)|$)/.exec(contentLines[0] ?? '');
            if (isSetext && heading && heading[1].length === Number(node.data._headingLevel)) {
                contentLines[0] = (heading[2] ?? '').replace(/[ \t]+#+[ \t]*$/, '');
                // 下划线已有原缩进，先移除，再由下面统一补回。
                contentLines.splice(1, 0, underline.slice(originalIndent.length));
            }
        }

        // 编辑文档已含列表 marker、任务标记和续行相对缩进。
        // 以用户输入为准，不能再剥掉新 marker 并套回旧格式。
        const replacement = contentLines.map((line) =>
            line.trim() === '' ? '' : originalIndent + line
        );
        lines.splice(self.fromLine, self.toLine - self.fromLine + 1, ...replacement);
        return { text: lines.join('\n') };
    }

    // 其他节点同样编辑完整源码；补回显示时移除的父级缩进。
    const originalIndent = /^[ \t]*/.exec(lines[fromLine] ?? '')?.[0] ?? '';
    const replacement = trimmed.split('\n').map((line) =>
        line.trim() === '' ? '' : originalIndent + line
    );
    lines.splice(fromLine, toLine - fromLine + 1, ...replacement);
    return { text: lines.join('\n') };
}


/** 是否媒体节点（code / table / image / math / mermaid / html）：叶位置、可删可拖可编辑源码。 */
export function isMediaKind(kind: string): boolean {
    return (
        kind === 'code' ||
        kind === 'table' ||
        kind === 'image' ||
        kind === 'math' ||
        kind === 'mermaid' ||
        kind === 'html'
    );
}
