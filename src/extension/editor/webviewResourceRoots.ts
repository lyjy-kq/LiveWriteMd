/**
 * Webview 本地资源根目录计算。
 *
 * 背景：custom editor / 导图面板只把「文档所在目录」放进 localResourceRoots 时，
 * `../_assets/0121/01.jpg` 这种向上跳一层的相对图片会被 Webview 的资源访问限制
 * 拦掉，页面上只剩 alt 文本兜底。这里按 VS Code 内置 Markdown 预览的做法补上
 * 工作区根目录，并把文档父目录也一并放开，覆盖「`_assets` 放在章节同级」的库结构。
 *
 * @module extension/editor/webviewResourceRoots
 */

import * as vscode from 'vscode';

/**
 * 计算某个文档对应 Webview 可加载的本地资源根目录。
 *
 * - 扩展 `dist`：脚本与样式；
 * - 文档目录：同目录图片、`assets/` 子目录；
 * - 文档父目录：`../_assets` 这类同级资源目录（本需求的核心场景）；
 * - 工作区根目录：文档在多层子目录里时，`../../` 仍能落到工作区内。
 *
 * @param documentUri 当前 Markdown 文档 URI
 * @param extensionUri 扩展根目录 URI
 * @returns 去重后的资源根目录列表
 */
export function getWebviewResourceRoots(
    documentUri: vscode.Uri,
    extensionUri: vscode.Uri
): vscode.Uri[] {
    // 用 URI 相对路径而不是 fsPath：远程 / WSL 工作区也能保留原 scheme。
    const documentDir = vscode.Uri.joinPath(documentUri, '..');
    const roots = [
        vscode.Uri.joinPath(extensionUri, 'dist'),
        documentDir,
    ];

    // 文档直接在盘符 / 根目录下时没有可用的父目录（joinPath 会得到 `/`），跳过。
    const parentDir = vscode.Uri.joinPath(documentDir, '..');
    if (parentDir.path !== documentDir.path && parentDir.path !== '/') {
        roots.push(parentDir);
    }

    // 文档在工作区里时再放开整个工作区，深层相对路径也能命中。
    const workspaceFolder = vscode.workspace.getWorkspaceFolder(documentUri);
    if (workspaceFolder) {
        roots.push(workspaceFolder.uri);
    }

    // localResourceRoots 重复不会报错，但去重后日志更干净。
    const seen = new Set<string>();
    return roots.filter((uri) => {
        const key = uri.toString();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    });
}
