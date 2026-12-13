/**
 * 幻灯片模式样式（注入 webview document）。
 *
 * 分两层：
 * - #slides 外壳：工具栏 / 画布区 / 缩略图栏，跟随 VS Code 的界面配色；
 * - .slide-page 16:9 页面：deck 自己的纸 / 墨 / 靛主题、版式与块编辑器修正。
 *
 * 注意：本文件是 CSS 模板字符串，注释里禁止写反引号（会提前截断模板）。
 *
 * @module webview/slides/slidesStyles
 */

import { TOKEN_COLOR_DEFS } from '../codemirror/extensions/livePreview/decor/tokenColors.js';

const FONT_STACK =
    'var(--livewritemd-editor-font-family, "Segoe UI", "Microsoft YaHei", "PingFang SC", system-ui, sans-serif)';

/** 生成某个明暗档的 token 变量表，供 deck 主题作用域覆盖。 */
function tokenVars(mode: 'light' | 'dark'): string {
    return TOKEN_COLOR_DEFS.map(
        (def) => `--lwm-tok-${def.name}: ${def[mode]};`
    ).join(' ');
}

const SLIDES_CSS = `
/* =================================================================
 * 外壳：工具栏 / 画布 / 缩略图栏
 * ================================================================= */
#slides {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    background: var(--vscode-editor-background);
    color: var(--vscode-editor-foreground);
    font-family: var(--vscode-font-family, "Segoe UI", system-ui, sans-serif);
}
#slides[hidden] { display: none !important; }

.slides-toolbar {
    flex: 0 0 auto;
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 3px;
    padding: 5px 12px;
    border-bottom: 1px solid var(--vscode-panel-border, rgba(128, 128, 128, 0.22));
    background: var(--vscode-editor-background);
    font-size: 12px;
    user-select: none;
    /* 下拉菜单是工具栏的子元素。这里不能出现滚动容器，否则菜单会被
       横向滚动区域连同纵向溢出一起裁掉，看起来像点击无效。 */
    overflow: visible;
    position: relative;
    z-index: 32;
    --slides-ui-hover: var(--vscode-toolbar-hoverBackground, rgba(128,128,128,.16));
    --slides-ui-focus: var(--vscode-focusBorder, #3984d9);
}
.slides-toolbar button {
    font: inherit;
    color: inherit;
    background: transparent;
    border: 0;
    border-radius: 6px;
    height: 28px;
    padding: 0 8px;
    cursor: pointer;
    flex: 0 0 auto;
}
.slides-toolbar button:hover, .slides-toolbar button[aria-expanded="true"] {
    background: var(--slides-ui-hover);
}
.slides-toolbar :is(button, input):focus-visible {
    outline: 1px solid var(--slides-ui-focus);
    outline-offset: 1px;
}
.slides-divider {
    width: 1px;
    height: 15px;
    margin: 0 6px;
    background: var(--vscode-panel-border, rgba(128,128,128,.3));
}
.slides-toolbar button[data-action="fullscreen"] {
    background: var(--vscode-button-background, #236ac8);
    color: var(--vscode-button-foreground, white);
    width: 34px;
}
.slides-toolbar button[data-action="fullscreen"]:hover {
    background: var(--vscode-button-hoverBackground, #305fb4);
}
.slides-toolbar .slides-icon-button {
    position: relative;
    width: 28px;
    min-width: 28px;
    padding: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
}
.slides-icon {
    width: 18px;
    height: 18px;
    display: block;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.7;
    stroke-linecap: round;
    stroke-linejoin: round;
    vector-effect: non-scaling-stroke;
}
.slides-toolbar .slides-icon-button[data-count]:not([data-count=""])::after {
    content: attr(data-count);
    position: absolute;
    top: -4px;
    right: -4px;
    min-width: 13px;
    height: 13px;
    padding: 0 3px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-radius: 999px;
    background: var(--vscode-badge-background, var(--vscode-focusBorder, #007acc));
    color: var(--vscode-badge-foreground, #fff);
    font-size: 9px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
}
.slides-toolbar .slides-pageinfo {
    box-sizing: border-box;
    width: 38px;
    min-width: 38px;
    height: 25px;
    padding: 1px 4px;
    border: 0;
    border-radius: 5px;
    background: color-mix(in srgb, var(--vscode-editor-foreground) 8%, transparent);
    color: var(--vscode-input-foreground, var(--vscode-foreground));
    font: inherit;
    font-variant-numeric: tabular-nums;
    text-align: center;
}
.slides-page-control {
    display: inline-flex;
    align-items: center;
    gap: 7px;
}
.slides-page-total {
    min-width: 26px;
    color: var(--vscode-descriptionForeground);
    font-variant-numeric: tabular-nums;
}
.slides-toolbar .slides-layout {
    display: none;
}
.slides-toolbar .slides-spacer { flex: 1 1 12px; }
.slides-toolbar .slides-status {
    max-width: 220px;
    overflow: hidden;
    color: var(--vscode-descriptionForeground);
    white-space: nowrap;
    text-overflow: ellipsis;
}
.slides-menu-note {
    max-width: 240px;
    padding: 5px 9px;
    color: var(--vscode-descriptionForeground);
    font-size: 11px;
    line-height: 1.4;
}

/* 总览：覆盖舞台的静态摘要层，不创建任何 mini-CM。 */
.slides-overview {
    position: absolute;
    inset: 0;
    z-index: 40;
    display: flex;
    align-items: stretch;
    justify-content: center;
    padding: 24px;
    background: color-mix(in srgb, var(--vscode-editor-background) 82%, transparent);
    backdrop-filter: blur(7px);
}
.slides-overview-panel {
    display: flex;
    flex-direction: column;
    width: min(1100px, 100%);
    min-height: 0;
    border: 1px solid var(--vscode-widget-border, rgba(128,128,128,.35));
    border-radius: 12px;
    background: var(--vscode-editorWidget-background, #252526);
    box-shadow: 0 20px 60px rgba(0, 0, 0, 0.4);
}
.slides-overview-head {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 12px 14px;
    border-bottom: 1px solid var(--vscode-panel-border, rgba(128,128,128,.22));
}
.slides-overview-head strong { font-size: 14px; }
.slides-overview-head input {
    flex: 1 1 auto;
    min-width: 140px;
    padding: 5px 8px;
    border: 1px solid var(--vscode-input-border, rgba(128,128,128,.4));
    border-radius: 5px;
    background: var(--vscode-input-background, transparent);
    color: var(--vscode-input-foreground, var(--vscode-foreground));
    font: inherit;
}
.slides-overview-head button,
.slides-rehearsal button {
    font: inherit;
    color: var(--vscode-button-secondaryForeground, var(--vscode-foreground));
    background: var(--vscode-button-secondaryBackground, transparent);
    border: 1px solid var(--vscode-panel-border, rgba(128,128,128,.35));
    border-radius: 5px;
    padding: 4px 9px;
    cursor: pointer;
}
.slides-overview-count {
    color: var(--vscode-descriptionForeground);
    font-variant-numeric: tabular-nums;
}
.slides-overview-list {
    flex: 1 1 auto;
    min-height: 0;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(250px, 1fr));
    gap: 10px;
    overflow: auto;
    padding: 12px;
}
.slides-overview-card {
    display: grid;
    grid-template-columns: 30px 1fr;
    gap: 8px;
    min-height: 104px;
    padding: 10px;
    border: 1px solid var(--vscode-panel-border, rgba(128,128,128,.3));
    border-radius: 8px;
    background: var(--vscode-sideBar-background, rgba(128,128,128,.05));
    color: inherit;
    text-align: left;
    cursor: pointer;
}
.slides-overview-card:hover,
.slides-overview-card.active {
    border-color: var(--vscode-focusBorder, #007acc);
    background: var(--vscode-list-hoverBackground, rgba(128,128,128,.12));
}
.slides-overview-no {
    color: var(--vscode-descriptionForeground);
    font-size: 20px;
    font-variant-numeric: tabular-nums;
}
.slides-overview-body {
    display: flex;
    flex-direction: column;
    gap: 5px;
    min-width: 0;
}
.slides-overview-body strong {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.slides-overview-body > span {
    display: -webkit-box;
    overflow: hidden;
    color: var(--vscode-descriptionForeground);
    font-size: 11px;
    line-height: 1.45;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
}
.slides-overview-body small {
    color: var(--vscode-descriptionForeground);
    font-size: 10px;
}
.slides-overview-warn {
    color: var(--vscode-editorWarning-foreground, #d7ba7d) !important;
}

/* 排练条：不遮挡舞台中央，讲稿过长时自身滚动。 */
.slides-rehearsal {
    position: absolute;
    right: 18px;
    bottom: 18px;
    z-index: 35;
    width: min(360px, calc(100% - 36px));
    max-height: min(520px, calc(100% - 36px));
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 12px;
    overflow: auto;
    border: 1px solid var(--vscode-widget-border, rgba(128,128,128,.35));
    border-radius: 10px;
    background: var(--vscode-editorWidget-background, #252526);
    box-shadow: 0 12px 36px rgba(0, 0, 0, 0.35);
    font-size: 12px;
}
.slides-rehearsal-head {
    display: flex;
    align-items: center;
    gap: 7px;
}
.slides-rehearsal-head strong { margin-right: auto; }
.slides-rehearsal-head span {
    color: var(--vscode-focusBorder, #007acc);
    font-variant-numeric: tabular-nums;
    font-size: 15px;
}
.slides-rehearsal-page {
    color: var(--vscode-descriptionForeground);
    font-size: 11px;
}
.slides-rehearsal-notes {
    min-height: 80px;
    max-height: 220px;
    overflow: auto;
    padding: 9px;
    border-left: 3px solid var(--vscode-focusBorder, #007acc);
    border-radius: 3px;
    background: var(--vscode-textCodeBlock-background, rgba(128,128,128,.08));
    line-height: 1.6;
    white-space: normal;
}
.slides-rehearsal textarea {
    min-height: 120px;
    resize: vertical;
    padding: 8px;
    border: 1px solid var(--vscode-input-border, rgba(128,128,128,.4));
    border-radius: 5px;
    background: var(--vscode-input-background, transparent);
    color: var(--vscode-input-foreground, var(--vscode-foreground));
    font: inherit;
    line-height: 1.55;
}
.slides-rehearsal-actions { display: flex; gap: 6px; }
.slides-rehearsal-next {
    display: flex;
    flex-direction: column;
    gap: 3px;
    padding-top: 8px;
    border-top: 1px solid var(--vscode-panel-border, rgba(128,128,128,.22));
}
.slides-rehearsal-next span,
.slides-rehearsal-next small { color: var(--vscode-descriptionForeground); }

/* 放映黑屏：连工具栏一起隐藏，画面全黑且不抢输入。 */
#slides.slides-blackout { background: #000; }
#slides.slides-blackout .slides-stage-wrap,
#slides.slides-blackout .slides-toolbar { visibility: hidden; }

.slides-stage-wrap {
    flex: 1 1 auto;
    min-height: 0;
    /* 快速卡片栏的定位上下文：栏挂在舞台区（工具栏下方），
       不会压住顶部工具栏，也不会被 .slides-stage 的 scale 带走 */
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 14px;
    /* 同上：只裁剪，不当滚动容器，聚焦内容时不会被滚走 */
    overflow: clip;
    background: var(--vscode-editor-background);
}
.slides-stage-box { position: relative; flex: 0 0 auto; }
/* 缩放包装层：1280×720 设计画布；所有已渲染页面都绝对定位叠在里面，
   当前页 visibility:visible，预加载页 hidden（布局照常，mini-CM 能量高）。 */
.slides-stage {
    position: relative;
    width: 1280px;
    height: 720px;
    transform-origin: top left;
}

/* 主题下拉：按钮 + 浮层菜单（绝对定位在工具栏下方） */
.slides-menu {
    position: relative;
    display: inline-flex;
    gap: 3px;
    flex: 0 0 auto;
}
.slides-theme-popover {
    position: absolute;
    right: 0;
    top: calc(100% + 6px);
    z-index: 120;
    min-width: 180px;
    max-height: min(70vh, 520px);
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 4px;
    border: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.35));
    border-radius: 9px;
    background: var(--vscode-editorWidget-background, #252526);
    box-shadow: 0 6px 24px rgba(0, 0, 0, 0.2);
}
.slides-layout-popover { min-width: 210px; }
.slides-type-popover { min-width: 178px; }
.slides-theme-popover[hidden] { display: none; }
.slides-theme-popover button {
    text-align: left;
    border: 1px solid transparent;
    background: transparent;
    color: inherit;
    padding: 4px 10px;
    height: 30px;
    border-radius: 4px;
}
.slides-theme-popover button:hover {
    background: var(--vscode-toolbar-hoverBackground, rgba(128, 128, 128, 0.16));
}
.slides-theme-popover button.active {
    background: color-mix(in srgb, var(--slides-ui-focus) 15%, transparent);
    font-weight: 600;
}
.slides-theme-popover button.active::after {
    content: '✓';
    float: right;
    margin-left: 10px;
}
.slides-deck-theme-popover [data-theme]::before {
    content: '';
    display: inline-block;
    width: 10px;
    height: 10px;
    margin-right: 9px;
    border: 1px solid rgba(128,128,128,.5);
    border-radius: 50%;
    vertical-align: -2px;
    background: var(--swatch, linear-gradient(90deg, #fcfaf5 50%, #171d27 50%));
}
.slides-deck-theme-popover [data-theme="paper"] { --swatch: #fcfaf5; }
.slides-deck-theme-popover [data-theme="ink"] { --swatch: #171d27; }
.slides-deck-theme-popover [data-theme="indigo"] { --swatch: #b6c6ec; }

/* 表格右键菜单（增删行列）：贴指针放的 body 级浮层。
   菜单顶部固定有「切换模式」一级菜单；落在表格格子上时再多一组增删行列
   （见 SlidesApp.onStageContextMenu）。z-index 要压过放映态的 1000。 */
.slides-context-menu {
    position: fixed;
    z-index: 2000;
    min-width: 160px;
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 6px;
    border: 1px solid var(--vscode-menu-border, var(--vscode-widget-border, rgba(128, 128, 128, 0.35)));
    border-radius: 8px;
    background: var(--vscode-menu-background, var(--vscode-editorWidget-background, #252526));
    color: var(--vscode-menu-foreground, var(--vscode-foreground));
    box-shadow: 0 10px 30px rgba(0, 0, 0, 0.32);
    font-family: var(--vscode-font-family, "Segoe UI", system-ui, sans-serif);
    font-size: 12px;
}
.slides-context-menu button {
    width: 100%;
    padding: 6px 10px;
    border: none;
    border-radius: 5px;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
}
.slides-context-menu button:hover {
    background: var(--vscode-menu-selectionBackground, rgba(128, 128, 128, 0.18));
    color: var(--vscode-menu-selectionForeground, var(--vscode-foreground));
}
/* 「切换模式」与下面表格项之间的分隔线 */
.slides-context-menu .slides-context-sep {
    height: 1px;
    margin: 4px 2px;
    background: var(--vscode-menu-separatorBackground, rgba(128, 128, 128, 0.25));
}

/* 放映态：画布铺满视口，工具栏仅在鼠标移到画面底部时出现。 */
#slides.slides-presenting {
    position: fixed;
    inset: 0;
    z-index: 1000;
}
#slides.slides-presenting .slides-toolbar {
    position: absolute;
    left: 50%;
    bottom: 18px;
    transform: translateX(-50%);
    z-index: 3;
    padding: 4px 14px;
    border: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.4));
    border-radius: 999px;
    box-shadow: 0 6px 22px rgba(0, 0, 0, 0.35);
    background: color-mix(in srgb, var(--vscode-editor-background) 90%, transparent);
    opacity: 0;
    transition: opacity 0.16s ease;
}
#slides.slides-presenting .slides-toolbar:hover,
#slides.slides-presenting .slides-toolbar:focus-within {
    opacity: 1;
}
#slides.slides-presenting .slides-layout,
#slides.slides-presenting .slides-divider,
#slides.slides-presenting .slides-spacer,
#slides.slides-presenting .slides-status { display: none; }
#slides.slides-presenting [data-action="overview"],
#slides.slides-presenting [data-action="layout"],
#slides.slides-presenting [data-action="check"],
#slides.slides-presenting [data-action="theme"],
#slides.slides-presenting [data-action="frame"],
#slides.slides-presenting [data-action="typography"],
#slides.slides-presenting [data-action="rehearsal"],
#slides.slides-presenting [data-action="fullscreen-start"],
#slides.slides-presenting [data-action="export-pdf"],
#slides.slides-presenting [data-action="rebuild"] { display: none; }
#slides.slides-presenting .slides-stage-wrap { padding: 0; }
#slides.slides-presenting .slide-block:hover,
#slides.slides-presenting .slide-block:focus-within { outline: none; }
#slides.slides-presenting .slide-block { cursor: default; }
/* 放映时工具栏贴在底部，主题菜单得向上展开，否则会掉出屏幕 */
#slides.slides-presenting .slides-theme-popover {
    top: auto;
    bottom: calc(100% + 6px);
}

.slides-empty {
    color: var(--vscode-descriptionForeground);
    font-size: 13px;
    padding: 24px;
}

/* 测量宿主：离屏、设计像素宽，不受画布缩放影响 */
.slides-measure {
    position: fixed;
    left: -30000px;
    top: 0;
    width: 1136px;
    visibility: hidden;
    pointer-events: none;
}

/* =================================================================
 * 16:9 页面
 * ================================================================= */
.slide-page {
    position: absolute;
    top: 0;
    left: 0;
    transform-origin: top left;
    width: 1280px;
    height: 720px;
    box-sizing: border-box;
    padding: 56px 72px;
    display: flex;
    flex-direction: column;
    /*
     * 布局隔离：所有页面叠在同一个 .slides-stage 里，以前当前页里一次
     * 强制布局（fitPageElement 读 offsetHeight）会把所有缓存页的脏布局
     * 一起算出来，翻页越久缓存页越多、越翻越卡。contain: layout 让每页
     * 成为独立的布局容器，只排自己；paint 顺带把绘制范围锁在页内。
     * 页面尺寸固定 1280×720、绝对定位，隔离不会改变任何外在几何。
     */
    contain: layout paint style;
    /*
     * 用 clip 而不是 hidden：hidden 的盒子仍然是「可滚动容器」，
     * 聚焦页面里的 mini-CM 时浏览器 / CM 的 scrollIntoView 可以把
     * 页面元素本身滚走（内容溢出时尤其容易触发），表现为「点了这里、
     * 光标却跑到别处」。clip 只裁剪，不产生滚动容器。
     */
    overflow: clip;
    font-family: ${FONT_STACK};
    background: var(--deck-bg);
    color: var(--deck-fg);
    box-shadow: 0 10px 40px rgba(0, 0, 0, 0.22);
    --livewritemd-editor-font-size: 28px;
    /*
     * 不要在这里重新声明 --livewritemd-editor-font-family：
     * FONT_STACK 本身就是 var(--livewritemd-editor-font-family, …)，
     * 把同一个变量再定义成自己会形成 CSS 循环，声明失效后 mini-CM 会
     * 退回 --vscode-editor-font-family（Consolas），而 live / 导图用的是
     * 根节点上的用户字体设置 —— 字宽不同，列表缩进位置就会对不上。
     * 这里直接继承根变量；没设置字体时由 font-family: FONT_STACK 的
     * deck 兜底字体接管。
     */
    --livewritemd-font-scale: 1;
    /* 行高 / 行内代码缩放继承 live 的用户设置（与 map 节点同一套），
       不再写死 1.5em / 0.9，否则同一段文字在两种视图里排版不同。 */
    --livewritemd-media-width: 100%;
    --livewritemd-media-center-align: left;
}
.slides-measure {
    /* 字体族同样继承根设置，不要在测量层再自引用一遍（见 .slide-page） */
    --livewritemd-font-scale: 1;
    /* 行高 / 行内代码缩放继承 live 的用户设置（与 map 节点同一套），
       不再写死 1.5em / 0.9，否则同一段文字在两种视图里排版不同。 */
    --livewritemd-media-width: 100%;
    --livewritemd-media-center-align: left;
}
/* 标题、强调、图表共用主题色。排版相关规则同时作用于离屏测量和画布。 */
#slides :is(.slide-page, .slides-measure) {
    --livewritemd-body-color-light: var(--deck-fg);
    --livewritemd-body-color-dark: var(--deck-fg);
    --livewritemd-heading-weight-1: 600;
    --livewritemd-heading-weight: 600;
    --livewritemd-bold-weight: 600;
    --livewritemd-bold-color: color-mix(in srgb, var(--deck-accent) 82%, var(--deck-fg));
    --livewritemd-italic-color: var(--deck-link);
    --livewritemd-bullet-color: var(--deck-accent);
    --livewritemd-link-color: var(--deck-link);
    --livewritemd-quote-border-color: var(--deck-accent);
    --livewritemd-quote-text-color: color-mix(in srgb, var(--deck-fg) 84%, var(--deck-muted));
    --livewritemd-table-border-color: var(--deck-border);
    --livewritemd-table-header-background: color-mix(in srgb, var(--deck-accent) 9%, var(--deck-bg));
    --livewritemd-table-stripe-background: color-mix(in srgb, var(--deck-fg) 3%, var(--deck-bg));
    --livewritemd-table-selected-background: var(--deck-selection);
}
#slides .slide-block .cm-editor { font-family: ${FONT_STACK}; color: var(--deck-fg); }
#slides.slides-projection-type :is(.slide-page, .slides-measure) {
    --livewritemd-line-height: 1.5em;
    --livewritemd-line-height-base: 1.5em;
}
#slides .slide-block .cm-md-heading {
    color: var(--deck-fg);
    font-weight: 600;
    line-height: 1.32;
    letter-spacing: -0.015em;
    text-wrap: balance;
}
#slides .slide-title-block .cm-md-heading,
#slides.slides-projection-type .slide-block .cm-md-heading { font-size: 1em; }
#slides .slide-title-block .cm-content { line-height: 1.32em; }
#slides .slide-title-block .cm-line { padding-inline: 0; }
#slides .slide-block .cm-md-heading-prefix:not(.is-source) { color: var(--deck-accent); }
#slides .slide-block .cm-md-heading .cm-md-bold { color: inherit; }
#slides .slide-block :is(.cm-md-link, .cm-md-file-link) {
    text-decoration-thickness: 1px;
    text-decoration-color: color-mix(in srgb, currentColor 42%, transparent);
    text-underline-offset: 0.17em;
}
#slides .slide-block .cm-md-indent { background-image: none !important; }
#slides .slide-block .cm-md-tcell {
    border-inline-color: transparent;
    font-variant-numeric: tabular-nums;
}
#slides .slide-block .cm-md-table-header .cm-md-tcell {
    color: var(--deck-fg);
    border-top-color: color-mix(in srgb, var(--deck-accent) 48%, var(--deck-bg));
}
#slides.slides-presenting :is(.cm-md-preview-actions, .cm-md-codeblock-copy) {
    visibility: hidden !important;
}
.slide-page * { box-sizing: border-box; }
.slide-page .cm-editor { background: transparent; }
.slide-page .cm-editor.cm-focused { outline: none; }
/* 内容排版跟随 live / map 节点：cm-content 的 8px 上下内边距、cm-line 的
   4px 左右内边距、行高与字重都直接继承 live 的那一套，幻灯片只覆盖字号、
   页面宽度和 deck 主题。以前这里把 padding 压成 0 / 2px，行高又改成 1.5，
   所以看起来和 map 节点不一致。 */
.slide-page .cm-content { color: inherit; }
.slide-page .cm-scroller { overflow: visible; }
/*
 * 块编辑器的排版宽度必须锁在块内。
 *
 * overflow: visible 会让表格行 / 长代码把自己的 min-content 宽度顶到
 * .cm-scroller 上：一张按正文宽度分好列的表会把 editor 撑到 1700+px，
 * 然后整块被 fitPageElement 等比缩小（字变得很小），而表格列宽其实
 * 完全可以按幻灯片可用宽度重新分配。给 editor / scroller / content
 * 都加上宽度上限，availableWidth(view) 才能拿到块宽度，表格会按它
 * 重新分列；长代码仍由 fitPageElement 的宽度兜底缩放。
 */
.slide-page .cm-editor,
.slides-measure .cm-editor {
    width: 100%;
    max-width: 100%;
}
.slide-page .cm-scroller,
.slides-measure .cm-scroller {
    width: 100%;
    max-width: 100%;
    min-width: 0;
}
.slide-page .cm-content,
.slides-measure .cm-content {
    min-width: 0;
    max-width: 100%;
}
.slide-page .cm-gutters { display: none; }

/*
 * 页面装饰（设置 / 工具栏「边框」）。
 * 画在 padding 留白里，绝对定位不参与 flex 排版，pointer-events:none
 * 保证点空白处不会挡住块的点击编辑。颜色取自 deck 的强调色，透明度
 * 压得很低 —— 目标是「有质感」而不是「加了个框」。
 */
.slide-page.frame-rule::after {
    content: '';
    position: absolute;
    inset: 24px;
    border: 1px solid color-mix(in srgb, var(--deck-fg) 14%, transparent);
    border-radius: 3px;
    pointer-events: none;
}
.slide-page.frame-corners::after {
    content: '';
    position: absolute;
    inset: 22px;
    pointer-events: none;
    --frame-line: color-mix(in srgb, var(--deck-accent) 38%, transparent);
    /* 四角各一条横 + 一条竖，八个渐变叠出 L 形角标 */
    background:
        linear-gradient(var(--frame-line), var(--frame-line)) left top / 30px 1.5px no-repeat,
        linear-gradient(var(--frame-line), var(--frame-line)) left top / 1.5px 30px no-repeat,
        linear-gradient(var(--frame-line), var(--frame-line)) right top / 30px 1.5px no-repeat,
        linear-gradient(var(--frame-line), var(--frame-line)) right top / 1.5px 30px no-repeat,
        linear-gradient(var(--frame-line), var(--frame-line)) left bottom / 30px 1.5px no-repeat,
        linear-gradient(var(--frame-line), var(--frame-line)) left bottom / 1.5px 30px no-repeat,
        linear-gradient(var(--frame-line), var(--frame-line)) right bottom / 30px 1.5px no-repeat,
        linear-gradient(var(--frame-line), var(--frame-line)) right bottom / 1.5px 30px no-repeat;
}

.slide-page .lwm-node-display,
.slides-measure .lwm-node-display {
    width: 100%;
    user-select: text;
    -webkit-user-select: text;
    text-align: left;
}
/* 哨兵行必须压 0 高，否则每个块都会多出一整行 */
.slide-page .lwm-sentinel-line,
.slides-measure .lwm-sentinel-line {
    font-size: 0 !important;
    line-height: 0 !important;
    padding: 0 !important;
    height: 0 !important;
    overflow: hidden !important;
}
/*
 * 列表圆点跟随正文字号缩放。
 *
 * live 里圆点是固定 12px 的 SVG（相对 14px 正文约 0.86em），到幻灯片 30px
 * 正文下就只剩 0.4em —— 看起来是「一个几乎看不见的小黑点」，和 live 的
 * 实心圆点明显不一致。这里把盒子改成 0.86em（与 live 的 12/14 同比例），
 * SVG 撑满盒子；垂直方向用 translateY(6px - 50%) 把「圆心」钉回原来的
 * 位置（top 锚的是盒子顶边，盒子变大后不补偿会整体下移）。
 * 只作用于幻灯片 / 幻灯片测量层，主编辑器与导图节点不受影响。
 */
.slide-page .cm-md-bullet-dot,
.slides-measure .cm-md-bullet-dot {
    width: 0.86em;
    height: 0.86em;
    transform: translateY(-50%);
}
.slide-page .cm-md-bullet-dot svg,
.slides-measure .cm-md-bullet-dot svg {
    width: 100%;
    height: 100%;
    display: block;
}
/* 单图块居中；mermaid 白底交给 deck 背景 */
.slide-block.kind-image { --livewritemd-media-center-align: center; }
/*
 * 图片在正文里默认只占 75% 宽（编辑器里的缩放按钮可调）。幻灯片是
 * 按页排版，半栏再打七五折会小得看不清：双栏 / 整页媒体页里让图片
 * 铺满可用宽度，高度由渲染后的等比缩放兜底。
 */
.slide-two-col .col .cm-md-image-wrapper,
.slide-page.layout-media .cm-md-image-wrapper { max-width: 100%; }
.slide-block.kind-mermaid .cm-md-mermaid-wrapper { background: transparent !important; }
/*
 * 图片宽度由 fitImageWidths 按页面实际剩余高度计算。变量只写在图片自己的 wrapper
 * 上，所以同页的 mermaid 仍然按满宽渲染。
 */
.slide-block .cm-md-image-wrapper {
    max-width: min(100%, var(--lwm-slide-image-width, 100%)) !important;
}
/* 控件不遮住图例，鼠标移入或键盘聚焦时恢复。 */
.slide-block :is(.cm-md-image-wrapper, .cm-md-mermaid-wrapper):not(:hover, :focus-within) .cm-md-preview-actions {
    opacity: 0;
    pointer-events: none;
}
/*
 * mermaid 仍按页面版式铺满可用宽度：图表缩得太小会看不清节点文字，
 * 放不下时交给整页缩放兜底。
 */
.slide-block .cm-md-mermaid-wrapper {
    max-width: 100% !important;
}

/* border-box：嵌套节点的左内边距不能把块撑出页面宽度 */
.slide-block { position: relative; border-radius: 4px; min-width: 0; box-sizing: border-box; }
.slide-block-cm { width: 100%; }
.slide-block:hover {
    outline: 1px solid color-mix(in srgb, var(--deck-accent) 20%, transparent);
    outline-offset: 4px;
}
/* 超高块拆出来的只读片段：不给可编辑的 hover 提示 */
.slide-block-static:hover { outline: none; }
.slide-block:focus-within {
    outline: 1px solid var(--deck-accent);
    outline-offset: 6px;
}
.slide-block .cm-editor { width: 100%; }
/*
 * 代码块的长行在块内横向滚动，**不参与整页等比缩放**。
 * 以前靠 fitPageElement 按 scrollWidth 把整页缩小来「塞下」长行：
 * 一两行超长代码就会把整页压到 0.4，代码字号小到看不清，页面下半截
 * 还空着。这里用 .slide-block.kind-code 的更高优先级把 scroller 的
 * 横向滚动固定住（覆盖 .slide-page .cm-scroller 的 overflow: visible），
 * 配合 fitPageElement 跳过代码块的 scrollWidth。
 */
.slide-block.kind-code .cm-scroller {
    overflow-x: auto;
    overflow-y: hidden;
}

.slide-header { position: relative; flex: 0 0 auto; margin-bottom: 20px; }
/* 字号以 slidesModel 的 titleFontSize 为准，这里只是 CSS 兜底 */
.slide-title-block { --livewritemd-editor-font-size: 30px; }
.slide-cont-badge {
    position: absolute;
    top: 22px;
    right: 72px;
    pointer-events: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 25px;
    height: 20px;
    padding: 0 7px;
    background: color-mix(in srgb, var(--deck-accent) 9%, var(--deck-bg));
    border-radius: 5px;
    color: var(--deck-accent);
    font-size: 13px;
    font-weight: 500;
    line-height: 1;
    letter-spacing: 0.08em;
}
.frame-rule .slide-cont-badge { top: 30px; }
.layout-image-split .slide-cont-badge { right: calc(50% + 56px); }
.slide-page:has(.overflow-badge) .slide-cont-badge { display: none; }
/* 短线与上下留白合计 34px，与分页器预留高度一致。 */
.title-rule {
    width: 48px;
    height: 3px;
    border-radius: 3px;
    background: var(--deck-accent);
    margin-top: 11px;
}
.slide-body {
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 16px;
}
.slide-two-col {
    flex: 1 1 auto;
    min-height: 0;
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 32px;
    align-content: center;
}
.slide-two-col .col {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 16px;
    justify-content: center;
}
/* 列表分栏：两列从同一基线开始，条目多时顶对齐更像一张清单 */
.slide-list-col { align-content: start; align-items: start; }
.slide-list-col .col { justify-content: flex-start; }
.slide-list-col .slide-block { width: 100%; }
.slide-list-col .col + .col { position: relative; }
.slide-list-col .col + .col::before {
    content: '';
    position: absolute;
    left: -16px;
    inset-block: 6px;
    width: 1px;
    background: var(--deck-border);
    pointer-events: none;
}

/* 图案浮在实际留白内，不参与装页、选区和点击命中。两侧淡出，避免矩形切边。 */
.slide-end-pattern {
    position: absolute;
    left: 72px;
    color: var(--deck-muted);
    opacity: .8;
    pointer-events: none;
    user-select: none;
    overflow: clip;
    mask-image: linear-gradient(90deg, transparent, #000 13%, #000 88%, transparent);
    print-color-adjust: exact;
}
.slide-end-pattern svg { display: block; }
.slide-end-pattern path { vector-effect: non-scaling-stroke; }

/* 页眉仅使用上方 56px 留白，避开细线框、半幅图片和溢出提示。 */
.slide-running-head {
    position: absolute;
    left: 72px;
    right: 117px;
    top: 21px;
    display: flex;
    align-items: center;
    color: var(--deck-muted);
    font-size: 14px;
    line-height: 20px;
    letter-spacing: 0.025em;
    pointer-events: none;
    user-select: none;
}
.frame-rule .slide-running-head { top: 29px; }
.slide-page:has(.overflow-badge) .slide-running-head { right: 180px; }
.slide-page.layout-image-split .slide-running-head { right: calc(50% + 100px); }
#slides.slides-hide-running-head .slide-running-head,
.slide-running-head:empty { display: none; }
.slide-running-head span {
    position: relative;
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}
.slide-running-head span + span { padding-left: 28px; }
.slide-running-head span + span::before {
    content: '';
    position: absolute;
    left: 10px;
    top: 7px;
    width: 6px;
    height: 6px;
    border-top: 1.5px solid var(--deck-muted);
    border-right: 1.5px solid var(--deck-muted);
    transform: rotate(45deg);
    opacity: 0.65;
}
/* 优先给末级标题留出可读宽度，较长的上级标题先省略。 */
.slide-running-head span:last-child {
    flex-shrink: 0.35;
    color: color-mix(in srgb, var(--deck-accent) 70%, var(--deck-muted));
    font-weight: 500;
}
.slide-running-head span:last-child:not(:first-child) { max-width: 60%; }
.slide-footer {
    position: absolute;
    left: 72px;
    right: 72px;
    bottom: 21px;
    line-height: 18px;
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    color: var(--deck-muted);
    font-size: 14px;
    letter-spacing: 0.02em;
    /*
     * 页脚横跨整条内容宽度，盖在页面底部留白上。内容超出页面时，
     * 块会一直画进这块留白（页面只在外边框处裁切），于是页脚整条
     * 成了「看得见文字、点下去没反应」的死区 —— 表现就是「点的位置
     * 和光标位置对不上」。页脚只是装饰，必须让点击穿透到下面的块。
     */
    pointer-events: none;
}
.slide-footer-title {
    max-width: 70%;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
}
.slide-page-no {
    font-size: 14px;
    /* 等宽数字：翻页时页码不左右跳动 */
    font-variant-numeric: tabular-nums;
    color: var(--deck-page);
}
.frame-rule .slide-footer { bottom: 30px; }
.slide-page-no strong { color: var(--deck-fg); font-weight: 600; }
.slide-page-no::before {
    content: '';
    display: inline-block;
    width: 80px;
    height: 2px;
    margin-right: 14px;
    vertical-align: middle;
    background: linear-gradient(to right, var(--deck-accent) var(--slide-progress), var(--deck-border) 0);
}
.layout-image-split .slide-footer { right: calc(50% + 56px); }
.layout-image-split .slide-footer-title { max-width: 55%; }
.overflow-badge {
    position: absolute;
    right: 22px;
    top: 18px;
    padding: 4px 9px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--deck-accent) 14%, transparent);
    color: var(--deck-accent);
    font-size: 13px;
    /* 纯提示：内容溢到页角时别让角标挡住下面的文字点击 */
    pointer-events: none;
}

/* 章节页 */
.layout-section { justify-content: center; padding-inline: 108px; }
.section-kicker {
    display: flex;
    align-items: center;
    gap: 16px;
    color: var(--deck-accent);
    font-size: 17px;
    font-weight: 600;
    letter-spacing: 0.1em;
    margin-bottom: 24px;
}
.section-kicker::before {
    content: '';
    width: 46px;
    height: 3px;
    background: currentColor;
}
.section-inner { width: 92%; }
.slide-page > :is(.cover-inner, .section-inner, .statement-inner, .fact-inner, .end-inner) {
    flex: none;
    min-width: 0;
}

/* 金句页：一句话居中大字，标题降级成 kicker */
.layout-statement {
    justify-content: center;
    align-items: center;
    text-align: center;
    padding: 56px 160px;
}
.statement-inner { width: 100%; }
.statement-kicker {
    color: var(--deck-accent);
    font-size: 20px;
    font-weight: 500;
    letter-spacing: 0.16em;
    margin-bottom: 28px;
}
.layout-statement .slide-block { --livewritemd-line-height: 1.38em; --livewritemd-font-weight: 600; }
.layout-statement .cm-line, .layout-fact .cm-line { text-wrap: balance; }
/* .lwm-node-display 默认左对齐，金句 / 大数字页要压回居中 */
.layout-statement .lwm-node-display,
.layout-statement .cm-line,
.layout-fact .lwm-node-display,
.layout-fact .cm-line { text-align: center; }

/* 大数字页：整段 96px 加粗居中，点任意位置整段编辑 */
.layout-fact {
    justify-content: center;
    align-items: center;
    text-align: center;
    padding: 56px 160px;
}
.fact-inner { width: 100%; }
.layout-fact .slide-block { --livewritemd-line-height: 1.12em; --livewritemd-font-weight: 700; }
#slides .layout-fact .slide-block .cm-content { color: var(--deck-accent); font-variant-numeric: tabular-nums; }

/* 半幅图保留图例和坐标轴，右栏按原图比例居中，多张图依次排列。 */
.layout-image-split { padding: 0; }
.layout-image-split .slide-two-col {
    gap: 0;
    align-content: stretch;
    grid-template-rows: minmax(0, 1fr);
}
.layout-image-split .slide-two-col .col { justify-content: center; }
.layout-image-split .col-text { padding: 64px 56px 64px 72px; }
.layout-image-split .col-media {
    padding: 56px 44px;
    background: color-mix(in srgb, var(--deck-accent) 5%, var(--deck-bg));
}

/* 结束页：只有大标题 + 一行署名 */
.layout-end {
    justify-content: center;
    align-items: center;
    text-align: center;
}
.end-inner { display: flex; flex-direction: column; align-items: center; max-width: 100%; }
.end-title::after {
    content: '';
    display: block;
    width: 52px;
    height: 3px;
    margin: 26px auto 0;
    background: var(--deck-accent);
}
.end-title {
    font-size: 60px;
    font-weight: 600;
    letter-spacing: -0.01em;
}
.end-sub {
    margin-top: 22px;
    font-size: 18px;
    color: var(--deck-muted);
    letter-spacing: 0.06em;
}

/* 封面 */
.layout-cover {
    justify-content: center;
    align-items: flex-start;
    padding-left: 108px;
    background: linear-gradient(110deg, var(--deck-bg) 45%, var(--deck-cover-2));
}
/* 封面与章节的同心弧线只占右侧，中心留给标题。 */
.slide-page:is(.layout-cover, .layout-section)::before {
    content: '';
    position: absolute;
    z-index: -1;
    width: 700px;
    height: 700px;
    right: -414px;
    bottom: -244px;
    border-radius: 50%;
    color: color-mix(in srgb, var(--deck-accent) 17%, transparent);
    border: 1px solid currentColor;
    box-shadow: 0 0 0 48px var(--deck-bg), 0 0 0 49px currentColor,
                0 0 0 96px var(--deck-bg), 0 0 0 97px currentColor;
    opacity: .68;
    pointer-events: none;
}
.cover-inner { max-width: 950px; }
.cover-title, .cover-subtitle, .end-title, .statement-kicker {
    text-wrap: balance;
    overflow-wrap: anywhere;
}
.cover-title {
    font-size: 64px;
    line-height: 1.26;
    font-weight: 600;
    letter-spacing: -0.012em;
}
.cover-rule {
    width: 68px;
    height: 4px;
    border-radius: 4px;
    background: var(--deck-accent);
    margin: 30px 0 24px;
}
.cover-subtitle {
    font-size: 28px;
    color: var(--deck-muted);
    line-height: 1.4;
}
.cover-meta:not(:has(span)) { display: none; }
.cover-meta {
    display: flex;
    gap: 22px;
    margin-top: 34px;
    font-size: 17px;
    color: var(--deck-muted);
}

/* 投影时略微放大页码。 */
#slides.slides-projection-type .slide-footer,
#slides.slides-projection-type .slide-page-no { font-size: 15px; }

/* =================================================================
 * deck 主题（页面 + 测量宿主 + 块编辑器的文字/代码颜色）
 * ================================================================= */
/*
 * 主题 token（11 个）：
 *   bg/fg/muted/accent/cover-2  —— 页面基础
 *   surface/border/link/code-fg —— 代码、表格、链接
 *   selection/page              —— 选中背景、页码
 *
 * 兼容层把 live 渲染管线里写死的 --vscode-* 映射到 deck token，
 * 这样 tokenColors / 表格 / 行内代码一行都不用改就跟着主题走。
 * color-mix 只在兼容层用，方便以后换 token 值时自动协调。
 */
.deck-paper {
    --deck-bg: #fcfaf5; --deck-fg: #252a30; --deck-muted: #706d69;
    --deck-accent: #b34724; --deck-cover-2: #f3eadc;
    --deck-surface: #f2eee6; --deck-border: #e0dbd2;
    --deck-link: #9a3412; --deck-code-fg: #1f2328;
    --deck-selection: rgba(194, 65, 12, 0.18); --deck-page: #7a7f86;

    --vscode-editor-background: var(--deck-bg);
    --vscode-editor-foreground: var(--deck-fg);
    --vscode-editorCursor-foreground: var(--deck-accent);
    --vscode-textCodeBlock-background: var(--deck-surface);
    --vscode-textPreformat-background: color-mix(in srgb, var(--deck-surface) 88%, var(--deck-border));
    --vscode-textPreformat-foreground: var(--deck-code-fg);
    --vscode-textLink-foreground: var(--deck-link);
    --vscode-textLink-activeForeground: var(--deck-link);
    --vscode-textBlockQuote-border: var(--deck-border);
    ${tokenVars('light')}
}
.deck-indigo {
    --deck-bg: #f4f6fc; --deck-fg: #202b48; --deck-muted: #616c87;
    --deck-accent: #086e82; --deck-cover-2: #e0e8fb;
    --deck-surface: #e9edf8; --deck-border: #d5dceb;
    --deck-link: #0e7490; --deck-code-fg: #1c2340;
    --deck-selection: rgba(14, 116, 144, 0.18); --deck-page: #5d6684;

    --vscode-editor-background: var(--deck-bg);
    --vscode-editor-foreground: var(--deck-fg);
    --vscode-editorCursor-foreground: var(--deck-accent);
    --vscode-textCodeBlock-background: var(--deck-surface);
    --vscode-textPreformat-background: color-mix(in srgb, var(--deck-surface) 88%, var(--deck-border));
    --vscode-textPreformat-foreground: var(--deck-code-fg);
    --vscode-textLink-foreground: var(--deck-link);
    --vscode-textLink-activeForeground: var(--deck-link);
    --vscode-textBlockQuote-border: var(--deck-border);
    ${tokenVars('light')}
}
.deck-ink {
    --deck-bg: #171d27; --deck-fg: #e3e9f1; --deck-muted: #9aa8ba;
    --deck-accent: #8dbbff; --deck-cover-2: #212d41;
    --deck-surface: #222d3d; --deck-border: #354253;
    --deck-link: #9db8ff; --deck-code-fg: #e6e8eb;
    --deck-selection: rgba(122, 162, 255, 0.25); --deck-page: #8d94a0;

    --vscode-editor-background: var(--deck-bg);
    --vscode-editor-foreground: var(--deck-fg);
    --vscode-editorCursor-foreground: var(--deck-accent);
    --vscode-textCodeBlock-background: var(--deck-surface);
    --vscode-textPreformat-background: color-mix(in srgb, var(--deck-surface) 88%, var(--deck-border));
    --vscode-textPreformat-foreground: var(--deck-code-fg);
    --vscode-textLink-foreground: var(--deck-link);
    --vscode-textLink-activeForeground: var(--deck-link);
    --vscode-textBlockQuote-border: var(--deck-border);
    ${tokenVars('dark')}
}

/* 选中背景也走 deck 配色，避免在纸色页面上出现一块深色高亮 */
.slide-page ::selection {
    background: var(--deck-selection);
}
`;

/** 幂等注入幻灯片样式。 */
export function ensureSlidesCss(): void {
    const id = 'lwm-slides-style';
    if (document.getElementById(id)) return;
    const style = document.createElement('style');
    style.id = id;
    style.textContent = SLIDES_CSS;
    document.head.appendChild(style);
}
