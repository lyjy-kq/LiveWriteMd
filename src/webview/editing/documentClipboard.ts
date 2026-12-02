/**
 * 文档复制路径辅助。
 *
 * 默认复制行为保持纯净（Ctrl+C 只复制选中文字本身）；只有用户主动点击
 * 浮动工具条里的「高级复制」时，才在首行拼上当前文件相对项目根目录的路径。
 * 路径由扩展宿主在 INIT 时下发，webview 只负责在复制入口统一拼接。
 *
 * @module webview/editing/documentClipboard
 */

import { ctx } from '../host/webviewContext.js';

/**
 * 取得规范化后的文档相对路径（统一使用 `/`）。
 *
 * 扩展侧可能传来 Windows 反斜杠，剪贴板里统一成正斜杠更方便跨平台阅读。
 */
export function getDocumentRelativePath(): string {
    return ctx.documentRelativePath.replace(/\\/g, '/').trim();
}

/**
 * 给复制文本加上指定路径首行（主编辑器与独立导图面板共用）。
 *
 * 空文本 / 空路径原样返回；如果用户复制的内容本身已经以同一路径开头，
 * 不再重复添加，避免“复制后再复制”叠出两行路径。
 */
export function withPathPrefix(text: string, path: string): string {
    const documentPath = path.replace(/\\/g, '/').trim();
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
 * 给复制文本加上当前文档路径首行。
 */
export function withDocumentPath(text: string): string {
    return withPathPrefix(text, getDocumentRelativePath());
}
