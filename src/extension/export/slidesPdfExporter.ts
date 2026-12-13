/** 逐页幻灯片 PDF：复用独立放映 bundle，避免另写一套排版。 */

import { randomBytes } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as vscode from 'vscode';
import { slidesAudienceText } from '../../shared/slidesAudience.js';
import { Logger } from '../logger.js';
import { ConfigManager } from '../editor/configManager.js';
import { getThemeType } from '../editor/themeType.js';
import {
    getEditorFontWeightCss,
    getEditorLineHeightCss,
} from '../editor/webviewContent.js';
import { getInlineStyles } from '../editor/webviewStyles.js';
import { findBrowserExecutable } from './pdfExporter.js';
import { printReadyHtml } from './chromiumPrint.js';

function countPdfPages(buffer: Buffer): number {
    // Chromium 输出的 PDF 页对象通常是未压缩的 `/Type /Page`。这里只
    // 作为导出后的完整性检查，不参与排版。
    const text = buffer.toString('latin1');
    return (text.match(/\/Type\s*\/Page\b/g) ?? []).length;
}

function safeBaseName(title: string): string {
    return title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').trim() || 'slides';
}

/**
 * 导出当前演示为 N 页 16:9 PDF。
 *
 * content 由 Webview 传入，已经去掉讲稿和快速卡片；不传时从当前
 * TextDocument 读取后再做同一层过滤，供命令面板入口使用。
 */
export async function exportSlidesAsPdf(
    extensionUri: vscode.Uri,
    document: vscode.TextDocument,
    content?: string,
    titleOverride?: string
): Promise<void> {
    const browser = findBrowserExecutable();
    if (!browser) {
        void vscode.window.showWarningMessage(
            'LiveWriteMD 导出幻灯片 PDF 需要本机安装 Edge、Chrome 或 Chromium。'
        );
        return;
    }

    const base = path.parse(document.fileName);
    const title = titleOverride || base.name;
    const target = await vscode.window.showSaveDialog({
        saveLabel: '导出幻灯片 PDF',
        filters: { PDF: ['pdf'] },
        defaultUri: vscode.Uri.file(
            path.join(base.dir, `${safeBaseName(title)}.slides.pdf`)
        ),
    });
    if (!target) return;

    let tempHtml = '';
    let tempPdf = '';
    let tempProfile = '';
    try {
        const bundle = vscode.Uri.joinPath(
            extensionUri,
            'dist',
            'slidesPresentation.js'
        );
        await fs.access(bundle.fsPath);
        const nonce = randomBytes(16).toString('base64');
        const clean = slidesAudienceText(
            typeof content === 'string' ? content : document.getText()
        );
        const fontFamily = vscode.workspace
            .getConfiguration('editor', document.uri)
            .get<string>('fontFamily');
        const snapshot = JSON.stringify({
            content: clean,
            title,
            startLine: null,
            fontSize: 28,
            fontFamily,
            documentBaseUri: pathToFileURL(base.dir + path.sep).href,
            settings: ConfigManager.getAllSettings(),
            theme: getThemeType(),
            printMode: true,
        }).replace(/</g, '\\u003c');
        const lineHeight = getEditorLineHeightCss();
        tempHtml = path.join(base.dir, `.${base.name}.slides-${Date.now()}.html`);
        tempPdf = path.join(base.dir, `.${base.name}.slides-${Date.now()}.pdf`);
        tempProfile = await fs.mkdtemp(
            path.join(os.tmpdir(), 'livewritemd-slides-print-')
        );
        await fs.writeFile(
            tempHtml,
            `<!doctype html>
<html lang="zh-CN">
<head>
    <meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src file: https: http: data: blob:; font-src data:;">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${title.replace(/[<>&]/g, '')}</title>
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
</html>`,
            'utf8'
        );

        await vscode.window.withProgress(
            {
                location: vscode.ProgressLocation.Notification,
                title: `LiveWriteMD: 正在导出 ${title} 幻灯片 PDF…`,
            },
            async () => {
                await printReadyHtml(browser, tempHtml, tempPdf, tempProfile);
                if (!(await fs.stat(tempPdf).catch(() => null))) {
                    throw new Error('浏览器没有生成 PDF 文件');
                }
                const buffer = await fs.readFile(tempPdf);
                const pages = countPdfPages(buffer);
                if (pages < 1) throw new Error('PDF 中没有可识别的幻灯片页面');
                // 只有完整生成后才覆盖用户选择的目标，取消 / 失败不会
                // 损坏已有文件。
                await fs.copyFile(tempPdf, target.fsPath);
                Logger.info(
                    `幻灯片 PDF 已导出: ${target.fsPath} (${pages} 页)`
                );
                const action = await vscode.window.showInformationMessage(
                    `LiveWriteMD: 已导出 ${pages} 页幻灯片 PDF`,
                    '打开 PDF'
                );
                if (action === '打开 PDF') {
                    await vscode.env.openExternal(target);
                }
            }
        );
    } catch (error) {
        Logger.error(
            '幻灯片 PDF 导出失败',
            error instanceof Error ? error : new Error(String(error))
        );
        void vscode.window.showErrorMessage(
            `LiveWriteMD: 幻灯片 PDF 导出失败：${
                error instanceof Error ? error.message : String(error)
            }`
        );
    } finally {
        await Promise.all(
            [tempHtml, tempPdf]
                .filter(Boolean)
                .map((file) => fs.rm(file, { force: true }).catch(() => undefined))
        );
        if (tempProfile) {
            await fs
                .rm(tempProfile, { recursive: true, force: true })
                .catch(() => undefined);
        }
    }
}
