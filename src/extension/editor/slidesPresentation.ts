/** 用本机浏览器启动独立全屏放映，绕开 VS Code Webview 的边界。 */

import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as vscode from 'vscode';
import type { SlidesFullscreenMessage } from '../../shared/types.js';
import { findBrowserExecutable } from '../export/pdfExporter.js';
import { Logger } from '../logger.js';
import { ConfigManager } from './configManager.js';
import { getThemeType } from './themeType.js';
import { getEditorFontWeightCss, getEditorLineHeightCss } from './webviewContent.js';
import { getInlineStyles } from './webviewStyles.js';

const presentingPanels = new WeakSet<vscode.WebviewPanel>();

export async function openSlidesPresentation(
    extensionUri: vscode.Uri,
    document: vscode.TextDocument,
    panel: vscode.WebviewPanel,
    request: SlidesFullscreenMessage
): Promise<void> {
    if (presentingPanels.has(panel)) return;
    const browser = findBrowserExecutable();
    if (!browser) {
        void vscode.window.showWarningMessage('LiveWriteMD 全屏放映需要本机安装 Edge、Chrome 或 Chromium。');
        return;
    }

    presentingPanels.add(panel);
    let sessionDir: string | undefined;
    const closeController = new AbortController();
    const disposeListener = panel.onDidDispose(() => closeController.abort());
    try {
        const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'livewritemd-slides-'));
        sessionDir = directory;
        const htmlPath = path.join(directory, 'presentation.html');
        const nonce = randomBytes(16).toString('base64');
        const bundle = vscode.Uri.joinPath(extensionUri, 'dist', 'slidesPresentation.js');
        await fs.access(bundle.fsPath);
        const fontFamily = vscode.workspace.getConfiguration('editor', document.uri)
            .get<string>('fontFamily');
        const snapshot = JSON.stringify({
            // 只消费 Webview 清理后的观众快照。宿主缺少快照时宁可不放映，
            // 也不能退回读取原始全文，否则讲稿与快速卡片会泄露到放映窗口。
            content: typeof request.content === 'string' ? request.content : '',
            title: path.parse(document.fileName).name,
            startLine: Number.isSafeInteger(request.startLine) ? request.startLine : null,
            fontSize: Number.isFinite(request.fontSize) && request.fontSize > 0 ? request.fontSize : 14,
            fontFamily,
            documentBaseUri: pathToFileURL(path.dirname(document.uri.fsPath) + path.sep).href,
            settings: ConfigManager.getAllSettings(),
            theme: getThemeType(),
        }).replace(/</g, '\\u003c');
        const lineHeight = getEditorLineHeightCss();

        // 单个经典脚本可以从 file:// 加载，放映页不需要开放本地端口。
        // Markdown 只作为 JSON 载入，页面仅允许运行带随机 nonce 的打包脚本。
        await fs.writeFile(htmlPath, `<!doctype html>
<html lang="zh-CN">
<head>
    <meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src file: https: http: data: blob:; font-src data:;">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>LiveWriteMD 全屏放映</title>
    <style>
        ${getInlineStyles()}
        :root {
            --livewritemd-font-weight: ${getEditorFontWeightCss()};
            --livewritemd-line-height: ${lineHeight};
            --livewritemd-line-height-base: ${lineHeight};
            --vscode-editor-background: #151515;
            --vscode-editor-foreground: #f2f2f2;
            --vscode-foreground: #f2f2f2;
            --vscode-descriptionForeground: #bdbdbd;
        }
    </style>
</head>
<body>
    <div id="slides"></div>
    <script type="application/json" id="presentation-data">${snapshot}</script>
    <script nonce="${nonce}" src="${pathToFileURL(bundle.fsPath).href}"></script>
</body>
</html>`, 'utf8');

        if (closeController.signal.aborted) return;
        // 独立配置目录让浏览器启动新窗口并执行全屏参数，即使用户已打开浏览器。
        await new Promise<void>((resolve, reject) => {
            const child = spawn(browser, [
                '--start-fullscreen',
                '--no-first-run',
                '--no-default-browser-check',
                '--disable-background-mode',
                `--user-data-dir=${path.join(directory, 'profile')}`,
                pathToFileURL(htmlPath).href,
            ], { stdio: 'ignore', signal: closeController.signal });
            // 关闭文档会终止放映。等浏览器进程退出后再清理窗口专用目录。
            child.on('error', (error) => {
                if (!closeController.signal.aborted) reject(error);
            });
            child.once('close', (code) => {
                if (code && !closeController.signal.aborted) {
                    reject(new Error(`浏览器退出码 ${code}`));
                } else {
                    resolve();
                }
            });
        });
    } catch (error) {
        Logger.error('启动全屏放映失败', error instanceof Error ? error : new Error(String(error)));
        void vscode.window.showErrorMessage('LiveWriteMD 无法打开全屏放映窗口，请查看扩展输出。');
    } finally {
        disposeListener.dispose();
        presentingPanels.delete(panel);
        if (sessionDir) {
            // 仅清理 mkdtemp 返回的本次会话目录，包含快照和浏览器配置。
            await fs.rm(sessionDir, { recursive: true, force: true, maxRetries: 3 })
                .catch((error) => Logger.warn(`清理全屏放映目录失败：${String(error)}`));
        }
    }
}
