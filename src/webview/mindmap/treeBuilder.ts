/**
 * Markdown -> 导图树构建器（设计文档 §4）。
 *
 * 规则：
 * - 虚拟根 = 文件名；H1-H6 为骨（含 setext 标题），跳级挂到最近的更浅标题；
 * - 列表项为叶（嵌套列表 -> 子节点），有序/无序保留在 _listOrdered；
 * - 段落作为标题/列表项的 para 子节点，超过 50 字符截断显示、全文入 note；
 * - 代码块 / 图片独占段 / 表格进导图（媒体节点）；front matter 作为根节点
 *   固定首位的 meta 子节点进导图（任务 14）；引用块 / 数学块 / HTML 块 /
 *   分隔线不进导图；行内公式、行内代码等保留在节点文本里；
 * - 子节点顺序 = 源文档行号顺序；uid 为路径式（"0/2/1"）。
 *
 * 解析与编辑器同源：复用 tunedMarkdownLanguage（setext 最小长度修正）并追加
 * GFM 扩展（表格 / 任务列表 / 删除线），保证代码块里的假标题假列表被天然排除。
 */

import { GFM } from '@lezer/markdown';
import type { SyntaxNode } from '@lezer/common';
import { tunedMarkdownLanguage } from '../codemirror/extensions/markdownParser.js';
import { collectAtxHeadingNumbers } from '../codemirror/extensions/livePreview/headingPrefixes.js';
import { collectDashListNumbers } from '../codemirror/extensions/livePreview/listPrefixes.js';
import { maskQuickCardLines } from './edit/staging.js';
import type {
    MindMapNodeKind,
    MindMapTreeNode,
    NodeLineRange,
} from './types.js';

/** 段落截断阈值（字符数，按 code point 计）。 */
const PARA_TRUNCATE_LENGTH = 50;

/**
 * 导图用 markdown 解析器：编辑器同款 tuned parser + GFM（表格识别后才能跳过表格）。
 */
const mindmapParser = tunedMarkdownLanguage.parser.configure([GFM]);

/** 构建期内部节点（额外携带自身行区间，finalize 时折算进 _lineRange）。 */
interface BuildNode {
    kind: MindMapNodeKind;
    text: string;
    note?: string;
    headingLevel?: number;
    headingNumber?: string;
    listOrdered?: boolean;
    listNumber?: string;
    /** 代码块节点的语言标识。 */
    language?: string;
    /** 图片节点地址 / 替代文本。 */
    imageUrl?: string;
    imageAlt?: string;
    /** 自身内容起始行（0-based）。 */
    ownFromLine: number;
    /** 自身内容结束行（0-based，含）。 */
    ownToLine: number;
    children: BuildNode[];
}

/**
 * 由 Markdown 全文构建导图树。
 *
 * @param markdown 源文档全文
 * @param fileName 文件名（不含扩展名），用作虚拟根文本
 * @returns simple-mind-map 树数据
 */
export function buildMindMapTree(markdown: string, fileName: string): MindMapTreeNode {
    // CRLF → LF：CRLF 文档每行尾巴带 \r，GFM 表格分隔行（`| --- |`）
    // 末尾多出这个字符就认不出表格，整段塌成普通段落（数学块判定同理）。
    // \r\n → \n 行数不变，下游 markdownEdit 按行号回写原文仍然对得上。
    const raw = (markdown.length > 0 ? markdown : '').replace(/\r\n/g, '\n');
    // 先修正「缩进不够」的嵌套列表，再解析（见 normalizeNestedListIndent）。
    // 注意后续所有文本切片都用修正后的 doc：行数不变、只有行首空白变了，
    // 行号映射仍然有效；显示侧 dedentListSource 会把补出来的缩进去掉。
    // 快速卡片（`<<<` … `>>>`）不是导图节点：解析前把卡片占用的行清空。
    // 行数不变，卡片行以外的源码一个字符都不动，所以节点行号、
    // 文本切片、回写逻辑全部照旧；卡片内容也不会和相邻段落并成一块。
    const doc = maskQuickCardLines(normalizeNestedListIndent(raw));
    const tree = mindmapParser.parse(doc);
    const listNumbers = collectDashListNumbers(tree, (from, to) => doc.slice(from, to));
    const lines = collectLineStarts(doc);
    const lineOf = (pos: number): number => positionToLine(lines, pos);

    const root: BuildNode = {
        kind: 'root',
        text: fileName || '未命名',
        ownFromLine: 0,
        ownToLine: Math.max(0, lines.length - 1),
        children: [],
    };

    // 标题栈：栈顶是当前块内容归属的最近标题
    const headingStack: Array<{ level: number; node: BuildNode }> = [];

    const frontMatterEndLine = detectFrontMatterEndLine(doc);
    const headingNumbers = collectAtxHeadingNumbers(
        tree, (from, to) => doc.slice(from, to), lines[frontMatterEndLine + 1] ?? doc.length
    );

    /** 当前块级内容的挂载点：有标题挂标题，否则挂虚拟根。 */
    const currentParent = (): BuildNode =>
        headingStack.length > 0 ? headingStack[headingStack.length - 1].node : root;

    const documentNode = tree.topNode;
    const topBlocks: SyntaxNode[] = [];
    for (let b = documentNode.firstChild; b; b = b.nextSibling) {
        topBlocks.push(b);
    }
    /** tuned parser 把 3+ 短横线的 setext 下划线误判成「段落 + 分隔线」，
     *  这里记录哪些 Paragraph 应提升为二级标题、哪些 HorizontalRule 要跳过。 */
    const promotedParagraphs = new Set<SyntaxNode>();
    const underlineHrNodes = new Set<SyntaxNode>();
    for (let i = 0; i + 1 < topBlocks.length; i++) {
        const para = topBlocks[i];
        const hr = topBlocks[i + 1];
        if (
            para.name === 'Paragraph' &&
            hr.name === 'HorizontalRule' &&
            // setext：文字行与下划线行之间没有空行，只隔一个换行
            hr.from - para.to === 1
        ) {
            const underlineText = doc.slice(hr.from, hr.to);
            const dashes = Array.from(underlineText).filter((ch) => ch === '-').length;
            // 与项目 StrictSetextParser 的最小长度一致（2 个字符）
            if (dashes >= 2) {
                promotedParagraphs.add(para);
                underlineHrNodes.add(hr);
            }
        }
    }

    /**
     * 标题续行：标题块（ATX / setext / 被提升的 setext 段落）**下一行紧挨着**
     * 的普通段落，并回标题节点。
     *
     * 这样导图里一个标题节点可以按 Enter 在格子里换行（提交后 md 是
     * `## 标题` + 紧跟的正文行），重建时仍是同一个节点，而不是冒出一个
     * 独立的 para 子节点。注意只认「中间没有空行」的段落 —— 空行是用户
     * 明确分隔段落的信号，这时仍然是两个节点。
     */
    const headingContinuationParagraphs = new Set<SyntaxNode>();
    const headingExtraEndLine = new Map<SyntaxNode, number>();
    /** 标题块自身的结束行与「下一候选块」下标。 */
    const headingBlockInfo = (
        index: number
    ): { endLine: number; nextIndex: number } | null => {
        const block = topBlocks[index];
        if (!block) return null;
        if (
            block.name.startsWith('ATXHeading') ||
            block.name === 'SetextHeading1' ||
            block.name === 'SetextHeading2'
        ) {
            return { endLine: lineOf(block.to - 1), nextIndex: index + 1 };
        }
        if (block.name === 'Paragraph' && promotedParagraphs.has(block)) {
            // 提升的 setext：标题块 = 文字行 + 下划线行（下划线是下一个块）
            const hr = topBlocks[index + 1];
            if (!hr || !underlineHrNodes.has(hr)) return null;
            return { endLine: lineOf(hr.to - 1), nextIndex: index + 2 };
        }
        return null;
    };
    topBlocks.forEach((block, index) => {
        const info = headingBlockInfo(index);
        if (!info) return;
        const next = topBlocks[info.nextIndex];
        if (!next || next.name !== 'Paragraph') return;
        if (promotedParagraphs.has(next) || underlineHrNodes.has(next)) return;
        // 有空行就不合并（段落起点必须正好在标题块结束的下一行）
        if (lineOf(next.from) !== info.endLine + 1) return;
        headingContinuationParagraphs.add(next);
        headingExtraEndLine.set(block, lineOf(next.to - 1));
    });

    topBlocks.forEach((node) => visitTopLevelBlock(node));

    // front matter → 根节点固定首位的 meta 子节点（任务 14）：
    // 无 front matter（detectFrontMatterEndLine 返回 -1）时不产生该节点。
    // 注意它会占据 uid 0/0，其余根子节点的路径式 uid 顺次后移
    if (frontMatterEndLine >= 0) {
        root.children.unshift({
            kind: 'meta',
            text: '元数据',
            ownFromLine: 0,
            ownToLine: frontMatterEndLine,
            children: [],
        });
    }

    /** 处理文档顶层块。 */
    function visitTopLevelBlock(node: SyntaxNode): void {
        // 被提升为 setext 二级标题的下划线行跳过
        if (underlineHrNodes.has(node)) return;
        // front matter 范围内的 hr/paragraph 全部跳过
        if (lineOf(node.from) <= frontMatterEndLine) return;

        if (node.name === 'ATXHeading1' ||
            node.name === 'ATXHeading2' ||
            node.name === 'ATXHeading3' ||
            node.name === 'ATXHeading4' ||
            node.name === 'ATXHeading5' ||
            node.name === 'ATXHeading6') {
            pushHeading(node, Number(node.name.slice(-1)));
            return;
        }
        if (node.name === 'SetextHeading1' || node.name === 'SetextHeading2') {
            // setext 节点跨两行（文字行 + 下划线行），文字取第一行
            pushHeading(node, node.name === 'SetextHeading1' ? 1 : 2);
            return;
        }
        // 标题后面紧挨着的续行段落：已经并进标题节点的自身区间，跳过
        if (node.name === 'Paragraph' && headingContinuationParagraphs.has(node)) {
            return;
        }
        // tuned parser 漏判的 3+ 短横线 setext 二级标题（见上面的提升逻辑）
        if (node.name === 'Paragraph' && promotedParagraphs.has(node)) {
            pushHeadingFromText(
                doc.slice(node.from, node.to).trim(),
                lineOf(node.from),
                headingExtraEndLine.get(node) ?? lineOf(node.to),
                2
            );
            return;
        }
        if (node.name === 'BulletList' || node.name === 'OrderedList') {
            appendListItems(node, currentParent(), node.name === 'OrderedList');
            return;
        }
        // 媒体节点：代码块 / mermaid / 表格进导图（设计文档 §6 + 迭代 N1）
        if (node.name === 'FencedCode' || node.name === 'CodeBlock') {
            // mermaid 围栏单独成一类（显示态渲染图，而不是代码文本）。
            // info 行可能带标题 / 宽度（`mermaid 流程图 {width=50%}`），
            // 只取第一个空白分隔的 token 判语言 —— 与 live 的
            // extractFencedCodeLanguage 保持一致，否则调过宽度后节点会
            // 变成普通代码块，mermaid 又「不渲染」了。
            const info = node.getChildren('CodeInfo')[0];
            const lang = info
                ? doc.slice(info.from, info.to).trim().split(/\s+/)[0].toLowerCase()
                : '';
            appendMediaBlock(node, currentParent(), lang === 'mermaid' ? 'mermaid' : 'code');
            return;
        }
        if (node.name === 'Table') {
            appendMediaBlock(node, currentParent(), 'table');
            return;
        }
        if (node.name === 'Paragraph') {
            // 整段都是 $$ 数学块：作为 math 媒体节点进导图（迭代 N1）
            if (isDisplayMathParagraph(doc, node)) {
                appendMediaBlock(node, currentParent(), 'math');
                return;
            }
            appendParagraphIfUseful(node, currentParent());
            return;
        }
        // HTML 块（README 常见的 `<p align="center">…</p>`、徽章图片行等）：
        // 作为 html 媒体节点进导图。渲染仍交给 live 的 HTML 块 widget，
        // 节点格子只是把同一段源码喂给 mini-CM。
        if (node.name === 'HTMLBlock' && isUsefulHtmlBlock(doc.slice(node.from, node.to))) {
            appendMediaBlock(node, currentParent(), 'html');
            return;
        }
        // 引用块（相连的 > 行整体是一个 Blockquote 节点）→ quote 叶节点
        if (node.name === 'Blockquote') {
            appendQuoteBlock(node, currentParent());
            return;
        }
        // 纯注释 HTML / HorizontalRule 等非树内容：直接跳过
    }

    /**
     * 引用块 → quote 叶节点。
     *
     * 相连的 `>` 行在 CommonMark 里本来就是一个 Blockquote 节点，所以
     * 「多行合一」不用自己做；节点显示/编辑都按整段源码（含 `>` 标记）
     * 喂给 mini-CM，渲染样式与 live 完全一致。
     */
    function appendQuoteBlock(node: SyntaxNode, parent: BuildNode): void {
        const fromLine = lineOf(node.from);
        const toLine = lineOf(node.to - 1);
        const src = doc.slice(node.from, node.to);
        // 摘要文字：第一行去掉 > 标记后的内容（占位节点用）
        const firstLine = (src.split('\n')[0] ?? '').replace(/^\s*>+\s?/, '').trim();
        parent.children.push({
            kind: 'quote',
            text: firstLine || `引用 · ${toLine - fromLine + 1} 行`,
            note: src,
            ownFromLine: fromLine,
            ownToLine: toLine,
            children: [],
        });
    }

    /**
     * 代码块 / 表格 / 数学块 / mermaid → 媒体节点
     * （摘要文本 + 行区间，渲染时按行区间从源文档取内容）。
     */
    function appendMediaBlock(
        node: SyntaxNode,
        parent: BuildNode,
        kind: 'code' | 'table' | 'math' | 'mermaid' | 'html'
    ): void {
        const fromLine = lineOf(node.from);
        const toLine = lineOf(node.to - 1);
        const src = doc.slice(node.from, node.to);
        let language: string | undefined;
        let text: string;
        if (kind === 'code' || kind === 'mermaid') {
            // fenced 代码块的语言在 CodeInfo 子节点上；缩进代码块没有语言
            const info = node.getChildren('CodeInfo')[0];
            language = info ? doc.slice(info.from, info.to).trim() || undefined : undefined;
            const contentLines =
                node.name === 'FencedCode'
                    ? Math.max(0, toLine - fromLine - 1)
                    : toLine - fromLine + 1;
            text =
                kind === 'mermaid'
                    ? `mermaid 图 · ${contentLines} 行`
                    : `${language || '代码'} · ${contentLines} 行`;
        } else if (kind === 'math') {
            text = `数学 · ${toLine - fromLine + 1} 行`;
        } else if (kind === 'html') {
            // HTML 块的摘要：剥掉标签后的可见文字（占位节点只显示摘要），
            // 纯图片块没有文字就退回「HTML · N 行」。
            const plain = src
                .replace(/<[^>]*>/g, ' ')
                .replace(/&nbsp;/gi, ' ')
                .replace(/\s+/g, ' ')
                .trim();
            text = plain
                ? plain.slice(0, PARA_TRUNCATE_LENGTH)
                : `HTML · ${toLine - fromLine + 1} 行`;
        } else {
            // 表格：表头 + 分隔行 + 数据行；摘要给「行 × 列」
            const tableLines = src.split('\n').filter((line) => line.trim() !== '');
            const dataRows = Math.max(0, tableLines.length - 2);
            const cols = (tableLines[0] ?? '')
                .split('|')
                .filter((cell) => cell.trim() !== '').length;
            text = `表格 ${dataRows} 行 × ${cols} 列`;
        }
        parent.children.push({
            kind,
            text,
            language,
            // note 放源码全文（悬浮提示）；编辑初值另按 _lineRange 从源文档取
            note: src,
            ownFromLine: fromLine,
            ownToLine: toLine,
            children: [],
        });
    }

    /** 压入一个标题节点，按层级维护标题栈。 */
    function pushHeading(node: SyntaxNode, level: number): void {
        // 标题节点自身的结束行要带上「紧挨着的续行段落」（headingExtraEndLine）：
        // 用户在导图里按 Enter 在标题格子里换行后，md 是「# 标题」+ 下一行正文，
        // 重建时必须仍是同一个标题节点，续行也属于它的 _selfLineRange。
        pushHeadingFromText(
            extractHeadingText(doc, node),
            lineOf(node.from),
            headingExtraEndLine.get(node) ?? lineOf(node.to - 1),
            level,
            headingNumbers.get(node.from)
        );
    }

    /** 以显式文本与行区间压入标题节点。 */
    function pushHeadingFromText(
        text: string,
        fromLine: number,
        toLine: number,
        level: number,
        headingNumber?: string
    ): void {
        while (
            headingStack.length > 0 &&
            headingStack[headingStack.length - 1].level >= level
        ) {
            headingStack.pop();
        }
        const parent = currentParent();
        const heading: BuildNode = {
            kind: 'heading',
            text,
            headingLevel: level,
            headingNumber,
            ownFromLine: fromLine,
            ownToLine: toLine,
            children: [],
        };
        parent.children.push(heading);
        headingStack.push({ level, node: heading });
    }

    /** 递归把一个 List 下的 ListItem 转成列表节点，挂到 parent。 */
    function appendListItems(
        listNode: SyntaxNode,
        parent: BuildNode,
        ordered: boolean
    ): void {
        let item = listNode.firstChild;
        while (item) {
            if (item.name === 'ListItem') {
                parent.children.push(buildListItem(item, ordered));
            }
            item = item.nextSibling;
        }
    }

    /** 单个 ListItem -> 列表节点（首段为自身文字，嵌套列表/后续段落为子节点）。 */
    function buildListItem(itemNode: SyntaxNode, ordered: boolean): BuildNode {
        const node: BuildNode = {
            kind: 'list',
            text: '',
            listOrdered: ordered,
            listNumber: listNumbers.get(itemNode.from),
            ownFromLine: lineOf(itemNode.from),
            ownToLine: lineOf(itemNode.from),
            children: [],
        };
        let firstContent: SyntaxNode | null = null;
        let child = itemNode.firstChild;
        while (child) {
            // 任务列表项的行内内容包在 Task 节点里（不一定有 Paragraph）
            if (child.name === 'Paragraph' || child.name === 'Task') {
                if (!firstContent) {
                    firstContent = child;
                    node.text = extractListItemText(doc, child);
                    node.ownToLine = lineOf(child.to - 1);
                } else if (
                    child.name === 'Paragraph' &&
                    isDisplayMathParagraph(doc, child)
                ) {
                    // 列表项里的显示公式（`- 项` 后接 `$$…$$`）：作为 math 子节点。
                    // 以前这里只会走 appendParagraphIfUseful，而它见到 `$$` 开头
                    // 直接 return —— 用户新加的公式节点就这么「消失」了。
                    appendMediaBlock(child, node, 'math');
                } else {
                    // 列表项里的后续段落 -> para 子节点（保持源顺序）
                    appendParagraphIfUseful(child, node);
                }
            } else if (child.name === 'BulletList' || child.name === 'OrderedList') {
                appendListItems(child, node, child.name === 'OrderedList');
            } else if (child.name === 'FencedCode' || child.name === 'CodeBlock') {
                // 列表项内的代码块 → 该列表节点的 code 子节点（mermaid 单独成类）
                // info 只取第一个 token（理由同上：宽度/标题修饰不改变语言）
                const info = child.getChildren('CodeInfo')[0];
                const lang = info
                    ? doc.slice(info.from, info.to).trim().split(/\s+/)[0].toLowerCase()
                    : '';
                appendMediaBlock(child, node, lang === 'mermaid' ? 'mermaid' : 'code');
            } else if (child.name === 'Table') {
                appendMediaBlock(child, node, 'table');
            } else if (
                child.name === 'HTMLBlock' &&
                isUsefulHtmlBlock(doc.slice(child.from, child.to))
            ) {
                // 列表项里的 HTML 块同样作为 html 媒体子节点
                appendMediaBlock(child, node, 'html');
            } else if (child.name === 'Blockquote') {
                // 列表项里的引用块 → quote 子节点（行区间带列表缩进，
                // 显示侧 dedentNodeSource 会去掉）
                appendQuoteBlock(child, node);
            }
            child = child.nextSibling;
        }
        // 兜底：极端情况下没有 Paragraph 子节点
        if (!firstContent) {
            node.text = '';
        }
        return node;
    }

    /** 段落有可用文字时作为 para 节点挂到 parent。 */
    function appendParagraphIfUseful(paraNode: SyntaxNode, parent: BuildNode): void {
        const raw = doc.slice(paraNode.from, paraNode.to);
        const text = raw.replace(/\s+$/, '');
        if (!text.trim()) return;
        // $$ 数学块（含跨行的裸段落写法）不进导图
        if (text.trimStart().startsWith('$$')) return;
        // 纯图片段落 → image 媒体节点（取第一张图；多图段落其余图不进导图）
        if (stripInlineImages(text).trim().length === 0) {
            const imageMatch = /!\[([^\]]*)\]\(\s*([^)\s]+)[^)]*\)/.exec(text);
            if (!imageMatch) return;
            parent.children.push({
                kind: 'image',
                text: imageMatch[1] || '图片',
                imageUrl: imageMatch[2],
                imageAlt: imageMatch[1],
                note: text.trim(),
                ownFromLine: lineOf(paraNode.from),
                ownToLine: lineOf(paraNode.to - 1),
                children: [],
            });
            return;
        }

        const fullText = text.trim();
        const chars = Array.from(fullText);

        // 节点不再按字数截断：显示侧由「节点尺寸上限」（max-width + line-clamp）
        // 统一截断并加省略号，note 保留全文用于悬浮提示与编辑初值。
        parent.children.push({
            kind: 'para',
            text: fullText,
            note: chars.length > PARA_TRUNCATE_LENGTH ? fullText : undefined,
            ownFromLine: lineOf(paraNode.from),
            ownToLine: lineOf(paraNode.to - 1),
            children: [],
        });
    }

    return finalize(root);
}

/**
 * 后处理：路径式 uid、展开标志、子树行区间，转成对外树类型。
 */
function finalize(root: BuildNode): MindMapTreeNode {
    const convert = (node: BuildNode, uid: string): MindMapTreeNode => {
        let toLine = node.ownToLine;
        const children = node.children.map((child, index) => {
            const converted = convert(child, `${uid}/${index}`);
            if (converted.data._lineRange) {
                toLine = Math.max(toLine, converted.data._lineRange.toLine);
            }
            return converted;
        });

        const payload: MindMapTreeNode['data'] = {
            text: node.text,
            expand: true,
            uid,
            _kind: node.kind,
        };
        if (node.note !== undefined) payload.note = node.note;
        if (node.headingLevel !== undefined) payload._headingLevel = node.headingLevel;
        if (node.headingNumber !== undefined) payload._headingNumber = node.headingNumber;
        if (node.listOrdered !== undefined) payload._listOrdered = node.listOrdered;
        if (node.listNumber !== undefined) payload._listNumber = node.listNumber;
        if (node.language !== undefined) payload._language = node.language;
        if (node.imageUrl !== undefined) payload._imageUrl = node.imageUrl;
        if (node.imageAlt !== undefined) payload._imageAlt = node.imageAlt;
        if (node.kind !== 'root') {
            const range: NodeLineRange = { fromLine: node.ownFromLine, toLine };
            payload._lineRange = range;
            // 自身内容区间：不吸收子节点。列表项渲染/改名只认这个，
            // 否则父节点会把嵌套子列表的源码一起画进自己的格子里。
            payload._selfLineRange = {
                fromLine: node.ownFromLine,
                toLine: node.ownToLine,
            };
        }
        return { data: payload, children };
    };
    return convert(root, '0');
}

/**
 * 提取 ATX/setext 标题的行内 md 源码（去掉 # 前导与可选闭合 #）。
 */
function extractHeadingText(doc: string, node: SyntaxNode): string {
    if (node.name === 'SetextHeading1' || node.name === 'SetextHeading2') {
        const firstLineEnd = doc.indexOf('\n', node.from);
        return doc.slice(node.from, firstLineEnd === -1 ? node.to : firstLineEnd).trim();
    }
    // ATX：用 HeaderMark 之后的位置，避免手工数 #
    const mark = node.getChildren('HeaderMark')[0];
    const contentStart = mark ? mark.to : node.from;
    let text = doc.slice(contentStart, node.to).trim();
    // 去掉 ATX 结尾的闭合序列（"文字  ###"）
    text = text.replace(/\s+#+\s*$/, '').trim();
    return text;
}

/**
 * 列表项首段文字：保留任务标记 [ ]/[x]，仅去掉列表 marker 与缩进。
 */
function extractListItemText(doc: string, paragraph: SyntaxNode): string {
    // Paragraph 范围已在 ListMark 之后，直接取源码；跨行段落保留换行
    return doc
        .slice(paragraph.from, paragraph.to)
        .split('\n')
        .map((line) => line.trim())
        .filter((line, index) => !(index > 0 && line === ''))
        .join('\n')
        .trim();
}

/** 去掉行内图片 markdown，用于判断一个段落是否「纯图片」。 */
function stripInlineImages(text: string): string {
    // 图片后面的 `{width=50%}` 是图片自己的宽度属性，不属于「段落里的其他文字」：
    // 不剥掉的话，用户点一次 ± 写入宽度属性后，纯图片段落会被误判成
    // 普通段落 —— 节点丢掉 image 类型，图片工具栏（放大/复制/缩放）随之隐藏。
    return text
        .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
        .replace(/\{width=\d+%\}/g, '');
}

/**
 * HTML 块是否值得进导图 / 渲染成 widget。
 *
 * 只认「至少有一个可渲染标签」的块：纯注释、`<script>` / `<style>` 这类
 * 渲染结果为空的块宁可按原来的方式跳过。`<details>` 有 live 专用的折叠
 * 交互 widget，不算普通 HTML 块（避免和 details 装饰重复替换同一段）。
 */
function isUsefulHtmlBlock(raw: string): boolean {
    const text = raw.trim();
    if (!text) return false;
    if (/^<details\b/i.test(text)) return false;
    if (text.startsWith('<!--')) return false;
    if (/<(?:script|style)\b/i.test(text)) return false;
    return /<(?:p|div|center|b|strong|i|em|img|a|br|span|h[1-6]|table|ul|ol|li|blockquote|figure)\b/i.test(
        text
    );
}

/**
 * 整段是不是 $$ 数学块（迭代 N1）。
 *
 * 判定与 live 的公式收集器一致按文本特征：去掉首尾空白后
 * 以 `$$` 开头并以 `$$` 结尾（单行 `$$x$$` 与跨行 `$$...$$` 都算；
 * 裸的 `$$`（长度不足）不算，避免把未闭合的孤行误判成数学块）。
 */
function isDisplayMathParagraph(doc: string, node: SyntaxNode): boolean {
    const text = doc.slice(node.from, node.to).trim();
    return text.length > 4 && text.startsWith('$$') && text.endsWith('$$');
}

/**
 * 识别 YAML front matter 占据的行数。
 *
 * lezer 把开头的 `---` 解析成分隔线（后接段落、再一条分隔线），
 * 这里按文本特征独立判定：首行是 `---`，其后最近的 `---`/`...` 行为止。
 *
 * @returns front matter 结束行（0-based，含）；没有时返回 -1
 */
function detectFrontMatterEndLine(doc: string): number {
    if (!doc.startsWith('---')) return -1;
    const firstLineEnd = doc.indexOf('\n');
    if (firstLineEnd === -1) return -1;
    const lines = doc.split('\n');
    for (let i = 1; i < Math.min(lines.length, 200); i++) {
        const trimmed = lines[i].trim();
        if (trimmed === '---' || trimmed === '...') {
            return i;
        }
    }
    return -1;
}

/**
 * 修正「缩进不足」的嵌套列表（导图容错）。
 *
 * 背景（用户实际写法 / test/全能测试.md）：
 * ```
 * 1. 有序一级          ← 内容列是第 3 列（"1. " 占 3 格）
 *   1. 有序二级        ← 只缩进 2 格
 *     1. 有序三级      ← 缩进 4 格
 * ```
 * CommonMark 规定子列表必须缩进到父项的内容列（3 格），2 格会被当成
 * 上一项的**懒续行**：整块文字塞进同一个列表项，导图里就出现一个
 * 把子项和后续兄弟全部吞进去的大格子。用户显然是想表达嵌套，这里在
 * 解析前把「比父项内容列浅」的列表标记行补到父项内容列。
 *
 * 规则：
 * - 维护一个「打开的列表标记」栈，父项 = 前一个缩进更浅的列表标记行；
 * - 子项目标缩进 = 父项缩进 + 父项标记宽度（"- " 2 格、"1. " 3 格）；
 * - 只补不删（本来就够深的不动），因此不会破坏已写对的文档；
 * - 跳过围栏代码块与 front matter —— 里面的 `- xxx` 是内容，不是列表。
 *
 * 行数严格不变，行号 → 源文档的映射继续有效。
 *
 * @param markdown 原始全文
 * @returns 修正行首缩进后的全文（行数、行序不变）
 */
export function normalizeNestedListIndent(markdown: string): string {
    const lines = markdown.split('\n');
    /** 打开中的列表项：缩进列 + 标记宽度（含标记后的空白）。 */
    const stack: Array<{ indent: number; width: number }> = [];
    /** 围栏代码块状态（```/~~~，含闭合长度判断）。 */
    let fence: { char: string; length: number } | null = null;
    /** front matter 范围（首行 --- 到结束行），里面的 YAML 列表不动。 */
    let frontMatterEnd = -1;
    if (lines[0]?.trim() === '---') {
        for (let i = 1; i < lines.length; i += 1) {
            const t = lines[i].trim();
            if (t === '---' || t === '...') {
                frontMatterEnd = i;
                break;
            }
        }
    }

    const columnOf = (text: string): number => {
        let col = 0;
        for (const ch of text) {
            if (ch === '\t') col += 4 - (col % 4);
            else col += 1;
        }
        return col;
    };

    for (let index = 0; index < lines.length; index += 1) {
        const line = lines[index];
        if (index <= frontMatterEnd) continue;

        // —— 围栏代码块：只做开关，绝不改内容 ——
        if (fence) {
            const close = /^[ \t]*(`{3,}|~{3,})[ \t]*$/.exec(line);
            if (close && close[1][0] === fence.char && close[1].length >= fence.length) {
                fence = null;
            }
            continue;
        }
        const open = /^ {0,3}(`{3,}|~{3,})/.exec(line);
        if (open) {
            fence = { char: open[1][0], length: open[1].length };
            continue;
        }

        const match = /^([ \t]*)([-*+]|\d{1,9}[.)])([ \t]+)/.exec(line);
        if (!match) continue;
        const indent = columnOf(match[1]);
        // 标记宽度 = 标记本身 + 跟随的空白（空白按列宽算，Tab 对齐到 4）
        const markerWidth =
            match[2].length + Math.max(1, columnOf(match[3]));

        // 父项 = 最近的、缩进严格更浅的列表标记
        while (stack.length > 0 && stack[stack.length - 1].indent >= indent) {
            stack.pop();
        }
        const parent = stack[stack.length - 1];
        const required = parent ? parent.indent + parent.width : 0;
        const finalIndent = Math.max(indent, required);
        if (finalIndent !== indent) {
            // 只替换行首空白，标记与正文原样保留
            lines[index] = ' '.repeat(finalIndent) + line.slice(match[1].length);
        }
        stack.push({ indent: finalIndent, width: markerWidth });
    }
    return lines.join('\n');
}

/** 预计算每行起始偏移。 */
function collectLineStarts(doc: string): number[] {
    const starts: number[] = [0];
    for (let i = 0; i < doc.length; i++) {
        if (doc[i] === '\n') starts.push(i + 1);
    }
    return starts;
}

/** 二分把偏移换算成 0-based 行号。 */
function positionToLine(lineStarts: number[], pos: number): number {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (lineStarts[mid] <= pos) lo = mid;
        else hi = mid - 1;
    }
    return lo;
}
