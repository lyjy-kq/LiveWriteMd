/** 独立放映窗口只加载幻灯片渲染器和文档快照。 */

import type { SettingValue } from '../../shared/settings/index.js';
import type { ThemeType } from '../../shared/types.js';
import { codeLanguages } from '../codemirror/codeLanguages.js';
import { setDocumentBaseUri } from '../codemirror/extensions/livePreview/state.js';
import { settingsState } from '../settings/settingsState.js';
import { SlidesApp } from './slidesApp.js';

interface PresentationData {
    content: string;
    title: string;
    startLine: number | null;
    fontSize: number;
    fontFamily?: string;
    documentBaseUri: string;
    settings: Record<string, SettingValue>;
    theme: ThemeType;
    printMode?: boolean;
}

const payload = document.getElementById('presentation-data');
const host = document.getElementById('slides');
if (payload?.textContent && host) {
    const data = JSON.parse(payload.textContent) as PresentationData;
    payload.remove();

    if (data.printMode) {
        document.body.classList.add('slides-print-mode');
        const style = document.createElement('style');
        style.textContent = `
            @page { size: 1280px 720px; margin: 0; }
            html, body { margin: 0; padding: 0; background: #fff; }
            body.slides-print-mode #slides {
                position: static !important;
                inset: auto !important;
                display: block !important;
                width: 1280px !important;
                height: auto !important;
                overflow: visible !important;
            }
            body.slides-print-mode .slides-toolbar,
            body.slides-print-mode .slides-measure,
            body.slides-print-mode .slides-overview,
            body.slides-print-mode .slides-rehearsal {
                display: none !important;
            }
            body.slides-print-mode .slides-stage-wrap {
                display: block !important;
                padding: 0 !important;
                overflow: visible !important;
                position: static !important;
            }
            body.slides-print-mode .slides-stage-box {
                width: 1280px !important;
                height: auto !important;
            }
            body.slides-print-mode .slides-stage {
                width: 1280px !important;
                height: auto !important;
                transform: none !important;
            }
            body.slides-print-mode .slide-page {
                position: relative !important;
                display: flex !important;
                visibility: visible !important;
                width: 1280px !important;
                height: 720px !important;
                box-shadow: none !important;
                break-after: page;
                page-break-after: always;
            }
            body.slides-print-mode .slide-page:last-child {
                break-after: auto;
                page-break-after: auto;
            }
        `;
        document.head.appendChild(style);
    }

    // 沿用 PPT 的主题、字号和图片相对路径，使用同一套测量和分页逻辑。
    document.body.dataset.theme = data.theme;
    if (data.fontFamily) {
        document.documentElement.style.setProperty('--vscode-editor-font-family', data.fontFamily);
    }
    settingsState.replaceAll(data.settings);
    setDocumentBaseUri(data.documentBaseUri);
    const app = new SlidesApp(host, {
        codeLanguages,
        onEdit: () => {},
        onSave: () => {},
        onPersistSetting: () => {},
        onExitPresentation: () => window.close(),
        presentationFontSize: data.fontSize,
    });
    app.setEditorTheme(data.theme);
    app.setDocument(data.content, data.title);
    app.setActive(true, data.printMode ? null : data.startLine);
    if (data.printMode) {
        void app.whenReady()
            .then(() => app.preparePrintOutput())
            .then(() => {
                document.documentElement.dataset.printReady = '1';
            });
    }
}
