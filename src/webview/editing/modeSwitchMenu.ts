/**
 * 「切换模式」二级菜单（一级菜单行 + 悬停展开的模式列表）。
 *
 * 正文 / 导图 / 幻灯片三套右键菜单的 DOM 与样式各不相同，所以这里只提供
 * 一个独立的一级菜单行，三边共用同一份行为：
 *
 * - 一级行显示「切换模式 ›」，悬停（或点击）在右侧弹出完整模式列表；
 *   贴窗口右边缘时自动翻到左侧，贴底边时向上收；
 * - 列表里当前模式打勾，点击当前模式只收菜单、不重复切换；
 * - 选中后回调宿主的 onSelect。三个宿主最终都发同一条
 *   `editorAction: setMode`，和编辑器标题栏的模式按钮 / 命令走同一条
 *   链路（扩展侧 provider.setEditorMode：同步 editorModeMap、
 *   rememberLastMode 与 setContext，再回发 editorMode 让 webview 应用）。
 *
 * 样式一次注入、三边共用；类名统一用 lwm-mode-switch-*，不依赖宿主菜单
 * 的类名。因为有两套宿主样式是「.xxx button」这种后代选择器，列表项的
 * 规则特意写到两段类选择器，避免被宿主的 button 规则盖掉。
 *
 * @module webview/editing/modeSwitchMenu
 */

import type { EditorMode } from '../../shared/types.js';

/**
 * 模式列表：顺序与编辑器标题栏一致（三个文本模式在前，两个整页模式在后）。
 */
export const MODE_SWITCH_ITEMS: ReadonlyArray<{ mode: EditorMode; label: string }> = [
    { mode: 'live', label: '实时预览' },
    { mode: 'viewer', label: '阅读' },
    { mode: 'source', label: '源码' },
    { mode: 'mindmap', label: '思维导图' },
    { mode: 'slides', label: '幻灯片' },
];

/** 构造参数。 */
export interface ModeSwitchSubmenuOptions {
    /** 当前模式（打开浮层时给对应项打勾）。 */
    getCurrentMode: () => EditorMode | null;
    /** 用户选中一个模式；宿主负责收起自己的右键菜单再转发切换请求。 */
    onSelect: (mode: EditorMode) => void;
}

/** 构造结果。 */
export interface ModeSwitchSubmenu {
    /** 一级菜单行（挂进宿主的右键菜单）。 */
    readonly root: HTMLElement;
    /** 收起子菜单（宿主菜单关闭 / 重新打开时调用）。 */
    close: () => void;
}

/** 共用样式的 style 标签 id（只注入一次）。 */
const STYLE_ID = 'livewritemd-mode-switch-menu-style';

/**
 * 注入共用样式。
 */
function installStyles(): void {
    if (document.getElementById(STYLE_ID)) return;

    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
        /* 一级菜单行：左边「切换模式」，右边箭头 */
        .lwm-mode-switch {
            position: relative;
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 16px;
            width: 100%;
            box-sizing: border-box;
            padding: 6px 10px;
            border-radius: 6px;
            color: inherit;
            font: inherit;
            line-height: 1.4;
            text-align: left;
            white-space: nowrap;
            cursor: default;
            user-select: none;
        }

        .lwm-mode-switch:hover,
        .lwm-mode-switch[data-open='true'] {
            background: var(--vscode-menu-selectionBackground, rgba(127, 127, 127, 0.18));
            color: var(--vscode-menu-selectionForeground, var(--vscode-menu-foreground, #d4d4d4));
        }

        .lwm-mode-switch-arrow {
            opacity: 0.6;
            font-size: 0.9em;
        }

        /* 二级浮层：fixed 定位由 JS 算，贴在屏幕右缘时翻到左边 */
        .lwm-mode-switch-panel {
            position: fixed;
            z-index: 10000;
            display: none;
            min-width: 132px;
            box-sizing: border-box;
            padding: 4px;
            border: 1px solid var(--vscode-menu-border, var(--vscode-widget-border, rgba(127, 127, 127, 0.3)));
            border-radius: 8px;
            background: var(--vscode-menu-background, var(--vscode-sideBar-background, #252526));
            color: var(--vscode-menu-foreground, var(--vscode-foreground, #d4d4d4));
            box-shadow: 0 10px 30px rgba(0, 0, 0, 0.28);
            font: inherit;
        }

        /* 两段类选择器：压过宿主菜单里的「.xxx button」规则 */
        .lwm-mode-switch-panel .lwm-mode-switch-item {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 16px;
            width: 100%;
            box-sizing: border-box;
            padding: 6px 10px;
            border: none;
            border-radius: 5px;
            background: transparent;
            color: inherit;
            font: inherit;
            line-height: 1.4;
            text-align: left;
            white-space: nowrap;
            cursor: pointer;
        }

        .lwm-mode-switch-panel .lwm-mode-switch-item:hover {
            background: var(--vscode-menu-selectionBackground, rgba(127, 127, 127, 0.18));
            color: var(--vscode-menu-selectionForeground, var(--vscode-menu-foreground, #d4d4d4));
        }

        /* 勾选列常驻占位，切模式时文字不左右跳 */
        .lwm-mode-switch-check {
            visibility: hidden;
            color: var(--vscode-focusBorder, #3794ff);
            font-weight: 600;
        }

        .lwm-mode-switch-item[data-current='true'] .lwm-mode-switch-check {
            visibility: visible;
        }
    `;
    document.head.appendChild(style);
}

/**
 * 创建「切换模式」一级菜单行（含悬停展开的二级列表）。
 *
 * @param options - 当前模式读取 + 选中回调
 * @returns 一级行 DOM 与手动收起方法
 */
export function createModeSwitchSubmenu(
    options: ModeSwitchSubmenuOptions
): ModeSwitchSubmenu {
    installStyles();

    // 一级行：用 div 而不是 button —— 点它只是想展开浮层，
    // 不该抢走 mini-CM / 正文的焦点（导图菜单的失焦提交很敏感）
    const root = document.createElement('div');
    root.className = 'lwm-mode-switch';
    root.setAttribute('role', 'menuitem');
    root.setAttribute('aria-haspopup', 'menu');
    root.setAttribute('aria-expanded', 'false');
    root.tabIndex = -1;

    const label = document.createElement('span');
    label.textContent = '切换模式';

    const arrow = document.createElement('span');
    arrow.className = 'lwm-mode-switch-arrow';
    arrow.textContent = '›';
    arrow.setAttribute('aria-hidden', 'true');

    const panel = document.createElement('div');
    panel.className = 'lwm-mode-switch-panel';
    panel.setAttribute('role', 'menu');

    /** 所有模式按钮（刷新勾选态用）。 */
    const itemButtons: HTMLButtonElement[] = [];

    for (const item of MODE_SWITCH_ITEMS) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'lwm-mode-switch-item';
        button.dataset.mode = item.mode;
        button.setAttribute('role', 'menuitemradio');
        button.setAttribute('aria-checked', 'false');

        const text = document.createElement('span');
        text.textContent = item.label;

        // 勾选标记：非当前模式留空占位（visibility 隐藏），文字列不会抖
        const check = document.createElement('span');
        check.className = 'lwm-mode-switch-check';
        check.textContent = '✓';
        check.setAttribute('aria-hidden', 'true');

        button.append(text, check);
        button.addEventListener('click', (event) => {
            // 别让点击冒到宿主菜单 / document（导图菜单在 document click 上收菜单）
            event.preventDefault();
            event.stopPropagation();
            closePanel();
            options.onSelect(item.mode);
        });
        panel.appendChild(button);
        itemButtons.push(button);
    }

    root.append(label, arrow, panel);

    /** 浮层是否展开。 */
    let open = false;
    /** 延迟收起：从一级行斜着移进浮层时，别在中途把浮层收掉。 */
    let closeTimer: number | null = null;

    /** 刷新勾选态。 */
    const refresh = (): void => {
        const current = options.getCurrentMode();
        for (const button of itemButtons) {
            const isCurrent = button.dataset.mode === current;
            button.dataset.current = isCurrent ? 'true' : 'false';
            button.setAttribute('aria-checked', isCurrent ? 'true' : 'false');
        }
    };

    /** 展开浮层并贴着一级行定位。 */
    const openPanel = (): void => {
        if (closeTimer !== null) {
            window.clearTimeout(closeTimer);
            closeTimer = null;
        }
        refresh();

        // 先显示再量尺寸：浮层宽度随标签而定
        panel.style.display = 'block';
        panel.style.visibility = 'hidden';
        const rootRect = root.getBoundingClientRect();
        const panelRect = panel.getBoundingClientRect();

        // 水平：优先贴一级行右侧；右边放不下就翻到左侧（两侧都贴边，不留缝隙）
        let x = rootRect.right;
        if (x + panelRect.width > window.innerWidth - 4) {
            x = rootRect.left - panelRect.width;
        }
        x = Math.max(4, Math.min(x, window.innerWidth - panelRect.width - 4));

        // 垂直：与一级行顶部对齐，下方放不下就贴底
        let y = rootRect.top - 4;
        if (y + panelRect.height > window.innerHeight - 4) {
            y = window.innerHeight - panelRect.height - 4;
        }
        y = Math.max(4, y);

        panel.style.left = `${Math.round(x)}px`;
        panel.style.top = `${Math.round(y)}px`;
        panel.style.visibility = 'visible';

        open = true;
        root.dataset.open = 'true';
        root.setAttribute('aria-expanded', 'true');
    };

    /** 收起浮层。 */
    const closePanel = (): void => {
        if (closeTimer !== null) {
            window.clearTimeout(closeTimer);
            closeTimer = null;
        }
        open = false;
        root.dataset.open = 'false';
        root.setAttribute('aria-expanded', 'false');
        panel.style.display = 'none';
        panel.style.visibility = 'hidden';
    };

    // 悬停展开 / 收起：浮层是一级行的子元素，从行移进浮层不会触发 pointerleave
    root.addEventListener('pointerenter', () => openPanel());
    root.addEventListener('pointerleave', () => {
        closeTimer = window.setTimeout(() => {
            closeTimer = null;
            closePanel();
        }, 120);
    });
    // 点击一级行本身 = 切换展开（浮层里的按钮会 stopPropagation，不会走到这）
    root.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (open) closePanel();
        else openPanel();
    });

    return {
        root,
        close: closePanel,
    };
}
