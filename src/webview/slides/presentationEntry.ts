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
}

const payload = document.getElementById('presentation-data');
const host = document.getElementById('slides');
if (payload?.textContent && host) {
    const data = JSON.parse(payload.textContent) as PresentationData;
    payload.remove();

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
    app.setActive(true, data.startLine);
}
