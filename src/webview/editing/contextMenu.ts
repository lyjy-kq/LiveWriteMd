/**
 * 幻灯片（PPT 模式）舞台右键菜单。
 *
 * 这里只负责菜单的「长相」和键盘/鼠标交互：分组、图标、勾选态、
 * 二级菜单、贴边翻转。菜单里每一项要做什么由 SlidesApp 组装时用
 * `run` 回调注入，模块本身不认识文档、页面或编辑器实例。
 *
 * 设计口径：
 * - 行是「图标 + 文案 + 右侧提示」，勾选态占用最右侧固定列，
 *   这样切换勾选时文字不会左右跳；
 * - 鼠标悬停与键盘高亮共用 `is-active`，← → ↑ ↓ / Enter / Esc
 *   都能操作（见 handleContextMenuKey）；
 * - 按下菜单时阻止默认焦点转移：块编辑器失焦会立刻提交并重建，
 *   右键菜单点下去之前不能先把 mini-CM 的选区弄丢；
 * - 菜单挂在宿主容器里（放映时是 #slides 本身），原生全屏下依然可见。
 *
 * @module webview/editing/contextMenu
 */

export interface ContextMenuItem {
    label: string;
    icon?: string;
    shortcut?: string;
    checked?: boolean;
    disabled?: boolean;
    danger?: boolean;
    run?: () => void;
    children?: ContextMenuItem[];
}

/** 统一的 16px 线性图标；调用方只传路径，尺寸和描边由菜单样式控制。 */
const icon = (path: string): string =>
    `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;

export const MENU_ICONS = {
    undo: icon('M9 5 4 10l5 5M4 10h11a5 5 0 0 1 0 10h-3'),
    redo: icon('m15 5 5 5-5 5m5-5H9a5 5 0 0 0 0 10h3'),
    copy: icon('M9 9h11v12H9zM15 6V3H4v12h2'),
    cut: icon('M4 4l16 16M9 9a2.5 2.5 0 1 0-3.5 3.5A2.5 2.5 0 0 0 9 9Zm6 6a2.5 2.5 0 1 0 3.5 3.5A2.5 2.5 0 0 0 15 15Z'),
    paste: icon('M9 5h6v3H9zM6 6h2m8 0h2v14H6V6m3 6h6m-6 4h6'),
    edit: icon('M4 16 16 4l4 4L8 20H4zM13 7l4 4'),
    trash: icon('M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7'),
    plus: icon('M12 5v14M5 12h14'),
    child: icon('M6 5v9a3 3 0 0 0 3 3h5m-3-3 3 3-3 3'),
    sibling: icon('M5 6h14M5 18h14M9 6v12m6-12v12'),
    table: icon('M3 5h18v14H3zM3 10h18M3 15h18M10 10v9'),
    image: icon('M3 4h18v16H3zM3 16l5-5 4 4 3-3 6 6M8.5 8.5h.01'),
    code: icon('m8 7-5 5 5 5m8-10 5 5-5 5M14 4l-4 16'),
    bold: icon('M7 4h6a4 4 0 0 1 0 8H7zm0 8h7a4 4 0 0 1 0 8H7z'),
    italic: icon('M10 4h8M6 20h8M14 4 10 20'),
    strike: icon('M4 12h16M8 7c1-2 3-3 5-3 3 0 5 1 5 3M7 17c1 2 3 3 5 3 3 0 5-1 5-3'),
    inlineCode: icon('m8 8-4 4 4 4m8-8 4 4-4 4M14 5l-4 14'),
    link: icon('M10 13a4 4 0 0 0 6 .5l2-2a4 4 0 0 0-6-6l-1 1M14 11a4 4 0 0 0-6-.5l-2 2a4 4 0 0 0 6 6l1-1'),
    save: icon('M4 3h12l4 4v14H4zM8 3v6h8V3M8 21v-7h8v7'),
    search: icon('M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15Zm5.5-2 5 5'),
    fit: icon('M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5'),
    expand: icon('M8 3H3v5m13-5h5v5m0 13v-5m-5 5H3v-5M8 12h8'),
    collapse: icon('M8 3v5H3m13-5v5h5m0 13v-5h-5M8 21v-5H3'),
    export: icon('M12 4v10m0 0 4-4m-4 4-4-4M5 18h14'),
    png: icon('M4 5h16v14H4zM7 15l3-4 2 2 2-3 3 5'),
    svg: icon('M4 5h16v14H4zM7 15c2-5 4 4 6-1s3 3 4-1'),
    pdf: icon('M6 3h8l4 4v14H6zM14 3v4h4M9 12h6m-6 3h4'),
    source: icon('m8 7-5 5 5 5m8-10 5 5-5 5M14 4l-4 16'),
    mode: icon('m12 3 9 5-9 5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5'),
    layout: icon('M3.5 4.5h17v15h-17zM3.5 9.5h17M9.5 9.5v10'),
    check: icon('M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17Zm-4 8.5 2.5 2.5L16.5 9'),
    play: icon('m9 6 9 6-9 6z'),
    html: icon('m8 7-5 5 5 5m8-10 5 5-5 5M14 4l-4 16'),
    download: icon('M12 3v12m0 0 4-4m-4 4-4-4M5 19h14'),
    book: icon('M4 5a3 3 0 0 1 3-2h13v16H7a3 3 0 0 0-3 2zM4 19V5'),
    center: icon('M12 3v18M3 12h18M12 12l-3-3m3 3 3-3m-3 3-3 3m3-3 3 3'),
} as const;

let stylesInstalled = false;

function installStyles(): void {
    if (stylesInstalled) return;
    stylesInstalled = true;
    const style = document.createElement('style');
    style.textContent = `
        /* 正文、导图、幻灯片共用一套紧凑右键菜单；颜色全部取自当前 VS Code 主题。 */
        .lwm-popmenu, .lwm-popmenu-panel {
            position: fixed;
            z-index: 10030;
            display: flex;
            flex-direction: column;
            gap: 2px;
            box-sizing: border-box;
            width: min(242px, calc(100vw - 12px));
            user-select: none;
            scrollbar-width: thin;
            max-height: calc(100vh - 12px);
            padding: 5px;
            overflow-y: auto;
            border: 1px solid var(--vscode-menu-border, var(--vscode-widget-border, rgba(120, 120, 120, 0.34)));
            border-radius: 10px;
            background: var(--vscode-menu-background, var(--vscode-editorWidget-background, var(--vscode-editor-background, #252526)));
            color: var(--vscode-menu-foreground, var(--vscode-foreground, var(--vscode-editor-foreground, #d4d4d4)));
            box-shadow: 0 16px 44px rgba(0, 0, 0, 0.34), 0 2px 8px rgba(0, 0, 0, 0.18);
            font-family: var(--vscode-font-family, "Segoe UI", system-ui, sans-serif);
            font-size: 13px;
            line-height: 1.35;
        }
        .lwm-popmenu-panel { width: min(184px, calc(100vw - 12px)); }
        .lwm-popmenu-panel { overscroll-behavior: contain; }
        .lwm-popmenu-head {
            display: flex;
            align-items: center;
            gap: 1px;
            padding: 2px 2px 6px 8px;
            margin-bottom: 3px;
            border-bottom: 1px solid var(--vscode-menu-separatorBackground, #8884);
        }
        .lwm-popmenu-head strong {
            min-width: 0;
            margin-right: auto;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
            font-size: 12px;
            font-weight: 500;
            font-variant-numeric: tabular-nums;
            opacity: .78;
        }
        .lwm-popmenu-head button {
            flex: 0 1 29px;
            display: grid;
            place-items: center;
            height: 28px;
            padding: 0;
            border: none;
            border-radius: 6px;
            background: transparent;
            color: inherit;
        }
        .lwm-popmenu-head button:disabled { opacity: .32; }
        .lwm-popmenu-head button svg {
            width: 16px;
            height: 16px;
            fill: none;
            stroke: currentColor;
            stroke-width: 1.7;
            stroke-linecap: round;
            stroke-linejoin: round;
        }
        .lwm-popmenu-row {
            display: grid;
            grid-template-columns: 16px minmax(0, 1fr) auto 12px;
            align-items: center;
            gap: 8px;
            box-sizing: border-box;
            width: 100%;
            min-height: 30px;
            padding: 4px 8px;
            border: none;
            border-radius: 6px;
            background: transparent;
            color: inherit;
            font: inherit;
            text-align: left;
            white-space: nowrap;
            cursor: default;
            user-select: none;
        }
        .lwm-popmenu-head button:enabled:hover,
        .lwm-popmenu-head button.is-active,
        .lwm-popmenu-row:enabled:hover,
        .lwm-popmenu-row.is-active,
        .lwm-popmenu-row.is-open {
            background: var(--vscode-menu-selectionBackground, rgba(128, 128, 128, 0.2));
            color: var(--vscode-menu-selectionForeground, inherit);
        }
        .lwm-popmenu-head button:enabled, .lwm-popmenu-row:enabled { cursor: pointer; }
        .lwm-popmenu-row.lwm-popmenu-danger {
            color: var(--vscode-errorForeground, #ef7779);
        }
        .lwm-popmenu-row.lwm-popmenu-danger:is(:hover, .is-active) {
            background: color-mix(in srgb, currentColor 13%, transparent);
        }
        .lwm-popmenu-icon {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            width: 16px;
            height: 16px;
            opacity: 0.82;
        }
        .lwm-popmenu-icon svg {
            width: 16px;
            height: 16px;
            fill: none;
            stroke: currentColor;
            stroke-width: 1.6;
            stroke-linecap: round;
            stroke-linejoin: round;
        }
        .lwm-popmenu-label {
            overflow: hidden;
            text-overflow: ellipsis;
        }
        .lwm-popmenu-key {
            opacity: .68;
            font-size: 11px;
            letter-spacing: 0.02em;
        }
        .lwm-popmenu-mark {
            color: inherit;
            font-size: 11px;
            font-weight: 700;
            text-align: center;
            visibility: hidden;
        }
        .lwm-popmenu-row.is-checked .lwm-popmenu-mark {
            visibility: visible;
        }
        .lwm-popmenu-arrow {
            opacity: .68;
            font-size: 12px;
            text-align: center;
        }
        .lwm-popmenu-sep {
            flex: 0 0 auto;
            height: 1px;
            margin: 4px 6px;
            background: var(--vscode-menu-separatorBackground, rgba(128, 128, 128, 0.24));
        }
        .lwm-popmenu-row:disabled { opacity: .42; }
        .lwm-popmenu-panel .lwm-popmenu-row:not(:has(svg)) { grid-template-columns: 0 minmax(0, 1fr) auto 12px; }
        .lwm-popmenu .slides-icon { width: 16px; height: 16px; }
        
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
    `;
    document.head.appendChild(style);
}

interface ContextMenuOptions {
    host: HTMLElement;
    x: number;
    y: number;
    pageLabel: string;
    quick: ContextMenuItem[];
    items: ContextMenuItem[];
    close: () => void;
}

/** 浮层独立按视口定位，菜单过长时只滚动面板内部。 */
function position(panel: HTMLElement, left: number, top: number): void {
    const rect = panel.getBoundingClientRect();
    panel.style.left = `${Math.max(6, Math.min(left, innerWidth - rect.width - 6))}px`;
    panel.style.top = `${Math.max(6, Math.min(top, innerHeight - rect.height - 6))}px`;
}

function closePanel(menu: HTMLElement): void {
    const parent = menu.querySelector<HTMLButtonElement>('.is-open');
    if (!parent) return;
    parent.classList.remove('is-open');
    parent.setAttribute('aria-expanded', 'false');
    menu.querySelector('.lwm-popmenu-panel')?.remove();
}

function setActiveRow(menu: HTMLElement, row: HTMLButtonElement, keyboard = false): void {
    menu.querySelector('.is-active')?.classList.remove('is-active');
    row.classList.add('is-active');
    if (keyboard) row.scrollIntoView({ block: 'nearest' });
}

export function createContextMenu(options: ContextMenuOptions): HTMLDivElement {
    installStyles();
    const menu = document.createElement('div');
    menu.className = 'lwm-popmenu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', options.pageLabel);
    const head = document.createElement('div');
    head.className = 'lwm-popmenu-head';
    const title = document.createElement('strong');
    title.textContent = options.pageLabel;
    head.appendChild(title);
    menu.appendChild(head);

    function openPanel(row: HTMLButtonElement, children: ContextMenuItem[]): void {
        if (row.classList.contains('is-open')) return;
        closePanel(menu);
        row.classList.add('is-open');
        row.setAttribute('aria-expanded', 'true');
        const panel = document.createElement('div');
        panel.className = 'lwm-popmenu-panel';
        panel.setAttribute('role', 'menu');
        panel.setAttribute('aria-label', row.getAttribute('aria-label')!);
        for (const item of children) addItem(panel, item);
        menu.appendChild(panel);
        const rect = row.getBoundingClientRect();
        const width = panel.offsetWidth;
        const left = rect.right + 4 + width <= innerWidth - 6
            ? rect.right + 4 : rect.left - width - 4;
        position(panel, left, rect.top - 6);
    }

    function addItem(parent: HTMLElement, item: ContextMenuItem): void {
        if (!item.label) {
            const sep = document.createElement('div');
            sep.className = 'lwm-popmenu-sep';
            sep.setAttribute('role', 'separator');
            parent.appendChild(sep);
            return;
        }
        const row = document.createElement('button');
        row.type = 'button';
        row.tabIndex = -1;
        row.disabled = !!item.disabled;
        row.setAttribute('aria-label', item.label);
        row.setAttribute('role', item.checked === undefined ? 'menuitem' : 'menuitemcheckbox');
        if (item.checked !== undefined) row.setAttribute('aria-checked', String(item.checked));
        if (parent === head) {
            row.title = item.shortcut ? `${item.label}（${item.shortcut}）` : item.label;
            row.innerHTML = item.icon ?? '';
        } else {
            row.className = 'lwm-popmenu-row';
            row.classList.toggle('is-checked', !!item.checked);
            row.classList.toggle('lwm-popmenu-danger', !!item.danger);
            // 图标只取内置 SVG，文案和快捷键始终按文本插入。
            row.innerHTML = `<span class="lwm-popmenu-icon">${item.icon ?? ''}</span>
                <span class="lwm-popmenu-label"></span><span class="lwm-popmenu-key"></span>` +
                (item.children ? '<span class="lwm-popmenu-arrow">›</span>' :
                    '<span class="lwm-popmenu-mark">✓</span>');
            row.querySelector('.lwm-popmenu-label')!.textContent = item.label;
            row.querySelector('.lwm-popmenu-key')!.textContent = item.shortcut ?? '';
        }
        if (item.children) {
            row.setAttribute('aria-haspopup', 'menu');
            row.setAttribute('aria-expanded', 'false');
        }
        row.addEventListener('mouseenter', () => {
            if (row.disabled) return;
            setActiveRow(menu, row);
            if (item.children) openPanel(row, item.children);
            else if (parent === menu || parent === head) closePanel(menu);
        });
        row.addEventListener('click', event => {
            event.stopPropagation();
            if (item.children) {
                openPanel(row, item.children);
                return;
            }
            options.close();
            item.run?.();
        });
        parent.appendChild(row);
    }

    for (const item of options.quick) addItem(head, item);
    for (const item of options.items) addItem(menu, item);
    // 不抢走 mini-CM 焦点，避免在剪切或表格命令执行前触发失焦提交。
    menu.addEventListener('pointerdown', event => {
        if ((event.target as Element).closest('button')) event.preventDefault();
        event.stopPropagation();
    });
    menu.addEventListener('scroll', () => closePanel(menu));
    options.host.appendChild(menu);
    position(menu, options.x, options.y);
    return menu;
}

/** 焦点留在原编辑器，方向键由宿主捕获后转发给菜单。 */
export function handleContextMenuKey(menu: HTMLElement, event: KeyboardEvent): boolean {
    const key = event.key;
    const panel = menu.querySelector<HTMLElement>('.lwm-popmenu-panel');
    const parent = menu.querySelector<HTMLButtonElement>('.is-open');
    if (key === 'Escape' || key === 'ArrowLeft') {
        if (!panel || !parent) return false;
        closePanel(menu);
        setActiveRow(menu, parent, true);
        return true;
    }
    const scope = panel ?? menu;
    const rows = Array.from(scope.querySelectorAll<HTMLButtonElement>('button:enabled'));
    if (!rows.length) return false;
    const current = rows.findIndex(row => row.classList.contains('is-active'));
    if (key === 'Home' || key === 'End' || key === 'ArrowDown' || key === 'ArrowUp') {
        const next = key === 'Home' ? 0 : key === 'End' ? rows.length - 1 :
            key === 'ArrowDown' ? (current + 1) % rows.length :
            (current <= 0 ? rows.length : current) - 1;
        setActiveRow(menu, rows[next], true);
        return true;
    }
    if (key !== 'Enter' && key !== ' ' && key !== 'ArrowRight') return false;
    const row = rows[current];
    if (!row || (key === 'ArrowRight' && !row.hasAttribute('aria-haspopup'))) return true;
    row.click();
    const first = menu.querySelector<HTMLButtonElement>('.lwm-popmenu-panel button:enabled');
    if (first) setActiveRow(menu, first, true);
    return true;
}
