/**
 * 文档复制路径前缀。
 *
 * 需求：实时 / 阅读 / 源码三个文本模式下复制正文时，剪贴板内容第一行
 * 自动带上当前文件相对项目根目录的路径。路径由扩展宿主在 INIT 时下发，
 * webview 只负责在复制入口统一拼接，避免各模式各写一套。
 *
 * @module webview/editing/documentClipboard
 */

import { ctx } from '../host/webviewContext.js';

/**
 * 当前是否处于三个文本编辑模式之一。
 *
 * 导图 / 幻灯片是独立画布模式，复制节点或卡片时不应混入文档路径。
 */
export function isTextEditorMode(): boolean {
    return (
        ctx.currentEditorMode === 'live' ||
        ctx.currentEditorMode === 'viewer' ||
        ctx.currentEditorMode === 'source'
    );
}

/**
 * 取得规范化后的文档相对路径（统一使用 `/`）。
 *
 * 扩展侧可能传来 Windows 反斜杠，剪贴板里统一成正斜杠更方便跨平台阅读。
 */
export function getDocumentRelativePath(): string {
    return ctx.documentRelativePath.replace(/\\/g, '/').trim();
}

/**
 * 给复制文本加上文档路径首行。
 *
 * 空文本 / 空路径原样返回；如果用户复制的内容本身已经以同一路径开头，
 * 不再重复添加，避免“复制后再复制”叠出两行路径。
 */
export function withDocumentPath(text: string): string {
    const documentPath = getDocumentRelativePath();
    if (!documentPath || !text) return text;

    const normalizedText = text.replace(/\r\n/g, '\n');
    if (
        normalizedText === documentPath ||
        normalizedText.startsWith(`${documentPath}\n`)
    ) {
        return text;
    }

    // 统一用 \n，粘贴到 Markdown / 聊天框 / 代码编辑器都能正确识别为换行
    return `${documentPath}\n${text}`;
}

/**
 * 拦截浏览器原生 copy 事件，把正文选区改成“路径 + 原文”。
 *
 * 实时 / 源码模式的 Ctrl+C 走浏览器原生剪贴板，不经过
 * copyTextToClipboard，所以必须在这里补上首行。只在选区确实位于正文
 * 编辑器内时处理，搜索框、工具栏输入框等 UI 复制保持原样。
 */
export function installDocumentCopyPathPrefix(): void {
    document.addEventListener(
        'copy',
        (event: ClipboardEvent) => {
            if (!isTextEditorMode()) return;

            const editorHost = document.getElementById('editor');
            const selection = window.getSelection();
            if (!editorHost || !selection || selection.rangeCount === 0) return;
            if (selection.isCollapsed) return;

            const anchor = selection.anchorNode;
            if (!anchor || !editorHost.contains(anchor)) return;

            // 输入框 / 搜索面板里的复制不属于正文复制，保持浏览器默认行为
            const anchorElement =
                anchor.nodeType === Node.ELEMENT_NODE
                    ? (anchor as Element)
                    : anchor.parentElement;
            if (anchorElement?.closest('input, textarea, .cm-search, .cm-tooltip')) {
                return;
            }

            const text = selection.toString();
            const clipboard = event.clipboardData;
            if (!text || !clipboard) return;

            clipboard.setData('text/plain', withDocumentPath(text));
            event.preventDefault();
        },
        true
    );
}
