/**
 * Webview → 扩展的消息分发（从 editorProvider.ts 拆出）。
 *
 * handleWebviewMessage 是 resolveCustomTextEditor 里 onDidReceiveMessage
 * 的唯一去处：每个 case 对应一种 webview 消息。拆成自由函数后第一个参数
 * 是 provider 实例（需要它的 context / editorModeMap / 命令包装）。
 *
 * @module extension/editor/providerMessages
 */

import * as fs from 'fs';
import * as vscode from 'vscode';
import * as path from 'path';
import type {
    OutlineWidthChangeMessage,
    FontScaleChangeMessage,
    EditorActionMessage,
    SearchHistoryChangeMessage,
    ReadingPositionChangeMessage,
    ViewStateChangeMessage,
    SlidesFullscreenMessage,
    SlidesExportPdfMessage,
    UpdateSettingMessage,
    WebviewToExtensionMessage,
    EditorMode,
} from '../../shared/types.js';
import { MESSAGE_TYPES } from '../../shared/messageTypes.js';
import { Logger } from '../logger.js';
import { ConfigManager } from './configManager.js';
import { exportMarkdownAsHtml } from '../export/htmlExporter.js';
import { exportMarkdownAsPdf } from '../export/pdfExporter.js';
import { exportSlidesAsPdf } from '../export/slidesPdfExporter.js';
import { handleSaveImage } from '../assets/imageSaveHandler.js';
import { saveMindmapExport } from '../export/mindmapExport.js';
import { resolveFileLinkTarget } from '../assets/fileLinkResolver.js';
import { getSavedSearchHistory, saveSearchHistory } from '../searchHistoryStore.js';
import {
    getReadingPosition,
    saveReadingPosition,
} from '../readingPositionStore.js';
import { getViewState, saveViewState } from '../viewStateStore.js';
import { normalizeReadingPosition } from '../../shared/readingPosition.js';
import { normalizeViewState } from '../../shared/viewState.js';
import { getThemeType } from './themeType.js';
import { openSlidesPresentation } from './slidesPresentation.js';
import type { LiveWriteMdEditorProvider } from './editorProvider.js';

/**
 * 澶х翰闈㈡澘瀹藉害鍦ㄦ墿灞曞叏灞€瀛樺偍涓殑閿悕銆? * 鐢ㄤ簬鍦?VS Code 閲嶅惎鍚庢仮澶嶇敤鎴蜂笂涓€娆¤皟鏁寸殑瀹藉害銆? */
const OUTLINE_PANEL_WIDTH_STORAGE_KEY = 'liveWriteMd.outlineWidth';

/**
 * 澶х翰闈㈡澘瀹藉害鐨勯粯璁ゅ€笺€? * 褰撳瓨鍌ㄧ己澶辨垨鍊奸潪娉曟椂浣跨敤銆? */
const DEFAULT_OUTLINE_PANEL_WIDTH = 280;

/**
 * 把 1-based 的文件链接范围转换为 VS Code 可用的 Range。
 *
 * @param selection - 文件链接解析得到的行列范围
 * @returns VS Code Range；未提供范围时返回 undefined
 */
function createSelectionRange(selection: {
    startLine: number;
    startColumn: number;
    endLine: number;
    endColumn: number;
} | null): vscode.Range | undefined {
    if (!selection) {
        return undefined;
    }

    return new vscode.Range(
        Math.max(0, selection.startLine - 1),
        Math.max(0, selection.startColumn - 1),
        Math.max(0, selection.endLine - 1),
        Math.max(0, selection.endColumn - 1)
    );
}

/**
 * 浠庢墿灞曞叏灞€瀛樺偍涓鍙栧ぇ绾查潰鏉垮搴︺€? *
 * @param context - 鎵╁睍涓婁笅鏂囷紝鐢ㄤ簬璁块棶 workspaceState
 * @returns 澶х翰闈㈡澘瀹藉害锛屽崟浣嶄负鍍忕礌
 */
export function getSavedOutlinePanelWidth(context: vscode.ExtensionContext): number {
    const raw = context.workspaceState.get<number>(OUTLINE_PANEL_WIDTH_STORAGE_KEY);
    if (typeof raw !== 'number' || !Number.isFinite(raw)) {
        return DEFAULT_OUTLINE_PANEL_WIDTH;
    }
    return Math.min(480, Math.max(220, Math.round(raw)));
}

/**
 * 瑙勮寖鍖栧ぇ绾查潰鏉垮搴︼紝闃叉寮傚父鍊煎啓鍏ュ瓨鍌ㄣ€? *
 * @param width - Webview 涓婃姤鐨勫搴? * @returns 缁忚繃瑁佸壀鍚庣殑鏈夋晥瀹藉害
 */
function normalizeOutlinePanelWidth(width: number): number {
    if (!Number.isFinite(width)) {
        return DEFAULT_OUTLINE_PANEL_WIDTH;
    }
    return Math.min(480, Math.max(220, Math.round(width)));
}

/**
 * Handle messages received from the webview.
 *
 * @param message - The message from the webview
 * @param document - The text document
 * @param webviewPanel - The webview panel
 * @param state - State management callbacks
 */
export async function handleWebviewMessage(
    provider: LiveWriteMdEditorProvider,
    message: WebviewToExtensionMessage,
    document: vscode.TextDocument,
    webviewPanel: vscode.WebviewPanel,
    state: {
        isExtensionUpdating: () => boolean;
        setWebviewUpdating: (value: boolean) => void;
        setWebviewReady: (value: boolean) => void;
        setLastWebviewContent: (content: string) => void;
    }
): Promise<void> {
    Logger.debug(
        `Received message: type=${message.type}, file=${path.basename(document.uri.fsPath)}`
    );

    switch (message.type) {
        case MESSAGE_TYPES.READY: {
            Logger.info(`Webview ready for: ${document.uri.fsPath}`);
            state.setWebviewReady(true);

            // Send initial content to webview
            const initContent = document.getText();
            Logger.debug(
                `Sending INIT: contentLength=${initContent.length}, theme=${getThemeType()}`
            );
            // 复制正文时首行要带“相对项目根目录”的路径：相对哪个工作区目录
            // 由 VS Code 判断；文件不在任何工作区内时它会退回绝对路径。
            const documentRelativePath = vscode.workspace
                .asRelativePath(document.uri, false)
                .replace(/\\/g, '/');
            // Compute webview-accessible URI for document directory (for image loading).
            // 用 URI 相对路径而不是 Uri.file(fsPath)：远程工作区也能保留原 scheme，
            // 和 localResourceRoots 里的根目录保持同一套 URI。
            const docDirWebviewUri = webviewPanel.webview
                .asWebviewUri(vscode.Uri.joinPath(document.uri, '..'))
                .toString();
            const outlineWidth = getSavedOutlinePanelWidth(provider.context);
            const searchHistory = getSavedSearchHistory(provider.context);
            // 项目级阅读位置：workspaceState 天然按项目隔离；
            // 关闭「记住阅读位置」后不再下发，也不会在滚动时写入。
            const readingPosition = ConfigManager.getRememberReadingPosition()
                ? getReadingPosition(provider.context, document.uri)
                : undefined;
            // 折叠 / 导图展开状态：与阅读位置同一套项目级存储
            const viewState = getViewState(provider.context, document.uri);

            // initialMode 是 resolveCustomTextEditor 内的局部变量，本方法作用域取不到；
            // 面板创建时已把初始模式写入 editorModeMap，缺失时回落到默认模式。
            const initialMode =
                (provider.editorModeMap.get(document.uri.toString()) as EditorMode | undefined) ??
                ConfigManager.getDefaultMode();

            const initDelivered = await webviewPanel.webview.postMessage({
                type: MESSAGE_TYPES.INIT,
                content: initContent,
                theme: getThemeType(),
                documentUri: document.uri.toString(),
                documentRelativePath,
                documentBaseUri: docDirWebviewUri,
                searchHistory,
                settings: ConfigManager.getEditorSettings(),
                allSettings: ConfigManager.getAllSettings(),
                mode: initialMode,
                outlineWidth,
                readingPosition,
                viewState,
            });
            Logger.info(
                `INIT postMessage completed: delivered=${initDelivered}, mode=${initialMode}, documentBaseUri=${docDirWebviewUri}`
            );
            // 这里不枚举系统字体：枚举要 spawn PowerShell（Windows 上 1~2 秒），
            // 会和首屏渲染抢 CPU，正是「打开文件很慢」的来源。设置面板打开时
            // providerCommands.openSettings 会按需补发（结果有缓存）。
            break;
        }

        case MESSAGE_TYPES.CONTENT_CHANGE: {
            // Skip if we're in the middle of an extension-initiated update
            if (state.isExtensionUpdating()) {
                Logger.debug('Skipping CONTENT_CHANGE: extension is updating');
                return;
            }

            const contentLength = message.content?.length ?? 0;
            Logger.debug(`CONTENT_CHANGE received: contentLength=${contentLength}`);
            // 内容与文档当前值完全相同：不必再走一次整篇 WorkspaceEdit
            // （那会白白多出一步撤销）。Ctrl+S 强制写回之后，防抖里
            // 排队的那条 CONTENT_CHANGE 就会命中这里。
            if (message.content === document.getText()) {
                state.setLastWebviewContent(message.content);
                return;
            }
            state.setWebviewUpdating(true);
            // Store content BEFORE applying edit to prevent sync loop
            state.setLastWebviewContent(message.content);

            try {
                // Use WorkspaceEdit for Undo/Redo integration (REQ-F-006)
                const success = await provider.updateTextDocument(document, message.content);
                if (success) {
                    Logger.debug(
                        `Document updated successfully: ${path.basename(document.uri.fsPath)}`
                    );
                } else {
                    Logger.error(`Failed to update document: ${document.uri.fsPath}`);
                }
            } finally {
                state.setWebviewUpdating(false);
            }
            break;
        }

        case MESSAGE_TYPES.SAVE_DOCUMENT: {
            // 导图模式 Ctrl+S：强制写回 + 保存。
            // 故意**不**看 isExtensionUpdating —— 用户明确按了保存，
            // webview 手里的全文就是最终状态；内容相同则跳过覆盖，
            // 避免多出一步撤销。最后直接保存文档（等于替 VS Code 的
            // Ctrl+S 落盘，绕过 300ms 防抖的时序差）。
            const content =
                typeof message.content === 'string' ? message.content : document.getText();
            Logger.debug(`SAVE_DOCUMENT received: contentLength=${content.length}`);
            state.setLastWebviewContent(content);
            if (content !== document.getText()) {
                state.setWebviewUpdating(true);
                let updated = false;
                try {
                    updated = await provider.updateTextDocument(document, content);
                } finally {
                    state.setWebviewUpdating(false);
                }
                if (!updated) {
                    Logger.error(`SAVE_DOCUMENT: failed to update ${document.uri.fsPath}`);
                    await vscode.window.showErrorMessage(
                        'LiveWriteMD: 导图写回文档失败，请重试。'
                    );
                    return;
                }
            }
            if (document.isDirty) {
                await document.save();
            }
            break;
        }

        case MESSAGE_TYPES.ERROR:
            Logger.error(`Webview error: ${message.message}`, new Error(message.stack));
            await vscode.window.showErrorMessage(`LiveWriteMD: ${message.message}`);
            break;

        // 处理来自 Webview 的搜索/替换历史变更消息。
        case MESSAGE_TYPES.SEARCH_HISTORY_CHANGE as typeof MESSAGE_TYPES.READY: {
            const historyMsg = message as SearchHistoryChangeMessage;
            await saveSearchHistory(provider.context, historyMsg.history);
            Logger.debug('Search history saved to workspace state');
            break;
        }

        // 阅读位置：滚动停下后由 Webview 防抖上报，按当前项目落盘。
        case MESSAGE_TYPES.READING_POSITION_CHANGE as typeof MESSAGE_TYPES.READY: {
            if (!ConfigManager.getRememberReadingPosition()) {
                break;
            }
            const positionMsg = message as unknown as ReadingPositionChangeMessage;
            const position = normalizeReadingPosition(positionMsg.position);
            if (position) {
                await saveReadingPosition(provider.context, document.uri, position);
                Logger.debug(
                    `Reading position saved: ${document.uri.fsPath} line=${position.line} ratio=${position.offsetRatio}`
                );
            }
            break;
        }

        // 视图状态：标题 / 代码块折叠、导图展开状态。Webview 防抖上报，
        // 这里按当前项目与已有记录合并后落盘。
        case MESSAGE_TYPES.VIEW_STATE_CHANGE as typeof MESSAGE_TYPES.READY: {
            const viewStateMsg = message as unknown as ViewStateChangeMessage;
            const viewState = normalizeViewState(viewStateMsg.state);
            if (viewState) {
                await saveViewState(provider.context, document.uri, viewState);
                Logger.debug(
                    `View state saved: ${document.uri.fsPath} fields=${Object.keys(viewState).join(',')}`
                );
            }
            break;
        }

        // 处理来自 Webview 的大纲面板宽度更新消息。
        case MESSAGE_TYPES.OUTLINE_WIDTH_CHANGE as typeof MESSAGE_TYPES.READY: {
            const outlineMsg = message as OutlineWidthChangeMessage;
            const width = normalizeOutlinePanelWidth(outlineMsg.width);
            await provider.context.workspaceState.update(OUTLINE_PANEL_WIDTH_STORAGE_KEY, width);
            Logger.debug(`Outline panel width saved: ${width}px`);
            break;
        }

        case 'fontScaleChange' as typeof MESSAGE_TYPES.READY: {
            const scaleMsg = message as FontScaleChangeMessage;
            const clampedScale = Math.min(
                2,
                Math.max(0.5, Math.round(scaleMsg.fontScale * 100) / 100)
            );
            await vscode.workspace
                .getConfiguration('liveWriteMd')
                .update('fontScale', clampedScale, vscode.ConfigurationTarget.Global);
            Logger.debug(`Editor font scale saved: ${clampedScale}`);
            break;
        }

        case MESSAGE_TYPES.SLIDES_FULLSCREEN: {
            await openSlidesPresentation(
                provider.context.extensionUri,
                document,
                webviewPanel,
                message as SlidesFullscreenMessage
            );
            break;
        }

        case MESSAGE_TYPES.SLIDES_EXPORT_PDF: {
            const pdfMsg = message as SlidesExportPdfMessage;
            await exportSlidesAsPdf(
                provider.context.extensionUri,
                document,
                pdfMsg.content,
                pdfMsg.title
            );
            break;
        }

        // 设置面板改动 → 持久化单项设置
        case MESSAGE_TYPES.UPDATE_SETTING: {
            const settingMsg = message as UpdateSettingMessage;
            if (settingMsg.key) {
                try {
                    await ConfigManager.updateSetting(
                        settingMsg.key,
                        settingMsg.value
                    );
                    Logger.debug(
                        `Setting updated: ${settingMsg.key}=${String(settingMsg.value)}`
                    );
                } catch (err) {
                    Logger.error(
                        `Failed to persist setting ${settingMsg.key}: ${err instanceof Error ? err.message : String(err)}`
                    );
                }
            }
            break;
        }

        // 导图导出（迭代 N3）：webview 渲染好的 PNG/SVG/PDF 存盘
        case 'saveMindmapExport' as typeof MESSAGE_TYPES.READY: {
            await saveMindmapExport(
                message as unknown as Parameters<typeof saveMindmapExport>[0]
            );
            break;
        }

        // Handle clipboard write from webview (table cell copy etc.)
        case 'copyToClipboard' as typeof MESSAGE_TYPES.READY: {
            const clipMsg = message as unknown as { text: string };
            if (clipMsg.text) {
                await vscode.env.clipboard.writeText(clipMsg.text);
                Logger.debug(`Clipboard write: ${clipMsg.text.length} chars`);
            }
            break;
        }

        // Handle正文右键菜单动作
        case 'editorAction' as typeof MESSAGE_TYPES.READY: {
            const actionMsg = message as EditorActionMessage;
            if (actionMsg.action === 'insertImage') {
                await provider.insertImage();
            } else if (actionMsg.action === 'downloadRemoteImages') {
                await provider.downloadRemoteImages(document);
            } else if (actionMsg.action === 'exportAsHtml') {
                await exportMarkdownAsHtml(document.uri);
            } else if (actionMsg.action === 'exportAsPdf') {
                await exportMarkdownAsPdf(document.uri);
            } else if (actionMsg.action === 'setMode' && actionMsg.mode) {
                provider.setEditorMode(actionMsg.mode);
            }
            break;
        }

        // Handle openUrl messages (Ctrl+click links)
        case 'openUrl' as typeof MESSAGE_TYPES.READY: {
            const urlMsg = message as unknown as { url: string };
            if (urlMsg.url) {
                Logger.info(`Opening URL: ${urlMsg.url}`);
                await vscode.env.openExternal(vscode.Uri.parse(urlMsg.url));
            }
            break;
        }

        // Handle openFile messages (relative file links)
        case 'openFile' as typeof MESSAGE_TYPES.READY: {
            const fileMsg = message as unknown as { path: string };
            if (fileMsg.path) {
                const workspaceFolder = vscode.workspace.getWorkspaceFolder(document.uri);
                const resolvedTarget = resolveFileLinkTarget(
                    fileMsg.path,
                    document.uri.fsPath,
                    workspaceFolder ? [workspaceFolder.uri.fsPath] : [],
                    (candidate) => fs.existsSync(candidate)
                );
                const selection = createSelectionRange(resolvedTarget.selection);
                Logger.info(`Opening file: ${resolvedTarget.filePath}`);
                try {
                    const fileUri = vscode.Uri.file(resolvedTarget.filePath);
                    await vscode.commands.executeCommand('vscode.open', fileUri, {
                        selection,
                    });
                } catch (err) {
                    Logger.error(
                        `Failed to open file: ${resolvedTarget.filePath}`,
                        err instanceof Error ? err : new Error(String(err))
                    );
                }
            }
            break;
        }

        // Webview 回发的内存占用统计（「显示内存占用」命令的应答）
        case 'memoryStatsReport' as typeof MESSAGE_TYPES.READY: {
            const report = message as unknown as { stats: Record<string, unknown> };
            void provider.presentMemoryStats(report.stats);
            break;
        }

        // Handle webview log messages.
        case 'webviewLog' as typeof MESSAGE_TYPES.READY: {
            const logMsg = message as unknown as { level: string; msg: string };
            if (logMsg.level === 'ERROR') {
                Logger.error(`[Webview] ${logMsg.msg}`);
            } else if (logMsg.level === 'WARN') {
                Logger.warn(`[Webview] ${logMsg.msg}`);
            } else {
                Logger.debug(`[Webview] [${logMsg.level}] ${logMsg.msg}`);
            }
            break;
        }

        // Handle reload content request (re-read file from disk)
        case MESSAGE_TYPES.RELOAD_CONTENT as typeof MESSAGE_TYPES.READY: {
            Logger.info('Reload content requested from Webview');
            // 先执行 revert，再把最新的文档内容回推给 Webview。
            // onDidChangeTextDocument 会先触发，所以这里直接重新发送当前内容。
            try {
                await vscode.commands.executeCommand('workbench.action.files.revert');
            } catch {
                // 忽略 revert 失败，继续把当前 TextDocument 内容同步给 Webview。
            }
            await webviewPanel.webview.postMessage({
                type: MESSAGE_TYPES.UPDATE,
                content: document.getText(),
            });
            break;
        }

        // Handle image save from webview (drag & drop / clipboard paste)
        case MESSAGE_TYPES.SAVE_IMAGE as typeof MESSAGE_TYPES.READY: {
            const saveMsg = message as unknown as { data: string; fileName: string };
            if (saveMsg.data && saveMsg.fileName) {
                await handleSaveImage(
                    saveMsg.data,
                    saveMsg.fileName,
                    document.uri,
                    webviewPanel.webview
                );
            }
            break;
        }

        default:
            // Unknown message type - log for debugging
            Logger.info(`Unknown message type received: ${(message as { type: string }).type}`);
            break;
    }
}
