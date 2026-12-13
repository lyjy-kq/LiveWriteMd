/**
 * LiveWriteMD 正文右键菜单模块。
 *
 * 这个模块只负责 Webview 中 Markdown 正文区域的自定义右键菜单，
 * 不处理大纲、标题栏或其它辅助 UI 的菜单逻辑。
 */

import type { TableCommand } from '../codemirror/extensions/livePreview/table/tableCommands.js';
import {
    createModeSwitchSubmenu,
    type ModeSwitchSubmenu,
} from './modeSwitchMenu.js';

// 编辑器模式联合类型集中定义在 shared/types，webview 与扩展共用一份。
import type { EditorMode as SharedEditorMode } from '../../shared/types.js';

/**
 * 支持的编辑器模式类型。
 */
export type EditorMode = SharedEditorMode;

/**
 * 菜单里所有可能的动作名（各种命令 + 表格增删行列）。
 *
 * 模式切换现在作为菜单顶部的「切换模式」一级菜单（悬停展开），
 * 点击后走宿主注入的 onSwitchMode，与编辑器标题栏的模式按钮同一条链路。
 */
type MenuAction =
    | 'insert-image'
    | 'format-markdown-layout'
    | 'collapse-code-blocks'
    | 'expand-code-blocks'
    | 'export-as-html'
    | 'export-as-pdf'
    | 'download-remote-images'
    | TableCommand;

/**
 * 判断一个动作名是不是表格操作。
 *
 * @param action - 菜单动作名
 * @returns 是表格操作时返回 true
 */
function isTableCommand(action: MenuAction): action is TableCommand {
    return TABLE_MENU_ITEMS.some((item) => item.action === action);
}

/**
 * 正文右键菜单需要调用的外部动作。
 */
export interface EditorContextMenuActions {
    /** 触发插入图片操作。 */
    onInsertImage: () => void;
    /** 有选区时整理选中的行，否则整理整篇 Markdown。 */
    onFormatLayout?: () => void;
    canFormatLayout?: () => boolean;
    /** 收起文中所有代码块（每个只保留前 3 行）。 */
    onCollapseAllCodeBlocks?: () => void;
    /** 展开文中所有代码块（含块内结构折叠）。 */
    onExpandAllCodeBlocks?: () => void;
    /** 触发导出 HTML 操作。 */
    onExportAsHtml: () => void;
    /** 触发导出 PDF 操作。 */
    onExportAsPdf: () => void;
    /** 触发下载正文网络图片到本地操作。 */
    onDownloadRemoteImages: () => void;
    /**
     * 切换编辑器模式。
     *
     * 宿主在这里发 `editorAction: setMode` —— 和编辑器标题栏的模式按钮
     * 走同一个入口（扩展侧 provider.setEditorMode），模式状态不会两边各存一份。
     */
    onSwitchMode?: (mode: EditorMode) => void;
    /** 当前模式（「切换模式」列表里给对应项打勾）。 */
    getCurrentMode?: () => EditorMode | null;
    /**
     * 右键位置是不是落在表格单元格里。
     *
     * 返回 true 时菜单会多出一组「表格增删行列」。实现方顺便把光标（或整格选区）
     * 放进点了的那一格，后面的命令就作用在它（或框选的那片）上面。
     */
    resolveTableContext?: (event: MouseEvent) => boolean;
    /** 执行一项表格操作（增删行列）。 */
    onTableCommand?: (command: TableCommand) => void;
}

/**
 * 表格那一组菜单项：动作名 → 文案。
 *
 * 导出给导图复用（导图节点里的表格右键菜单与 live 模式保持一致）。
 */
export const TABLE_MENU_ITEMS: Array<{ action: TableCommand; label: string }> = [
    { action: 'row-above', label: '向上插入行' },
    { action: 'row-below', label: '向下插入行' },
    { action: 'col-left', label: '向左插入列' },
    { action: 'col-right', label: '向右插入列' },
    { action: 'delete-row', label: '删除所选行' },
    { action: 'delete-col', label: '删除所选列' },
];

/**
 * LiveWriteMD 正文右键菜单控制器。
 */
export class EditorContextMenu {
    /** 菜单根节点。 */
    private readonly menuEl: HTMLDivElement;

    /** 当前绑定的正文区域容器。 */
    private targetEl: HTMLElement | null = null;

    /** 当前是否显示菜单。 */
    private isOpen = false;

    /** 表格那一组菜单项（单元格上右键才显示）。 */
    private readonly tableGroup: HTMLDivElement;

    /** 「切换模式」一级菜单（悬停展开五种模式）；未提供回调时不建。 */
    private modeMenu: ModeSwitchSubmenu | null = null;

    /** 「切换模式」后面的分隔线（表格组插在它后面）。 */
    private modeSeparatorEl: HTMLDivElement | null = null;

    /** 菜单项对应的按钮集合。 */
    private readonly buttons = new Map<MenuAction, HTMLButtonElement>();

    /** 菜单样式标识。 */
    private static readonly STYLE_ID = 'livewritemd-editor-context-menu-style';

    /**
     * 创建正文右键菜单控制器。
     *
     * @param actions - 外部动作回调
     * @returns 右键菜单控制器实例
     */
    constructor(private readonly actions: EditorContextMenuActions) {
        this.installStyles();
        this.menuEl = this.createMenuElement();
        this.tableGroup = this.createTableGroup();
        // 表格那组排在「切换模式」之后、正文动作之前：
        // 在格子上右键时，用户要的增删行列仍然是紧挨着的第一组动作
        this.menuEl.insertBefore(
            this.tableGroup,
            this.modeSeparatorEl ? this.modeSeparatorEl.nextSibling : this.menuEl.firstChild
        );
        this.installGlobalDismissHandlers();
    }

    /**
     * 绑定到指定正文区域。
     *
     * @param targetEl - Markdown 正文区域容器
     * @returns void
     */
    public attach(targetEl: HTMLElement | null): void {
        if (this.targetEl) {
            this.targetEl.removeEventListener('contextmenu', this.handleContextMenu);
        }

        this.targetEl = targetEl;
        if (this.targetEl) {
            this.targetEl.addEventListener('contextmenu', this.handleContextMenu);
        }
    }

    /**
     * 销毁菜单并移除事件绑定。
     *
     * @returns void
     */
    public destroy(): void {
        this.attach(null);
        this.hide();
        this.menuEl.remove();
    }

    /**
     * 创建菜单 DOM。
     *
     * @returns 菜单 DOM 节点
     */
    private createMenuElement(): HTMLDivElement {
        const menu = document.createElement('div');
        menu.className = 'livewritemd-editor-context-menu';
        menu.setAttribute('role', 'menu');
        menu.setAttribute('aria-hidden', 'true');

        // 顶部「切换模式」一级菜单：悬停展开完整模式列表（实时/阅读/源码/导图/幻灯片）。
        // 宿主没给 onSwitchMode 时不建，菜单保持原来的样子。
        if (this.actions.onSwitchMode) {
            this.modeMenu = createModeSwitchSubmenu({
                getCurrentMode: () => this.actions.getCurrentMode?.() ?? null,
                onSelect: (mode) => {
                    // 先收菜单再切：同一模式重复点击只是一次「取消」
                    this.hide();
                    if (mode === this.actions.getCurrentMode?.()) return;
                    this.actions.onSwitchMode?.(mode);
                },
            });
            const modeSeparator = document.createElement('div');
            modeSeparator.className = 'livewritemd-editor-context-menu-separator';
            this.modeSeparatorEl = modeSeparator;
            menu.appendChild(this.modeMenu.root);
            menu.appendChild(modeSeparator);
        }

        // 正文编辑相关的动作
        const insertButton = this.createMenuButton('insert-image', '插入图片');
        const downloadButton = this.createMenuButton(
            'download-remote-images',
            '下载网络图片到本地'
        );
        const exportButton = this.createMenuButton('export-as-html', 'Export as HTML');
        const exportPdfButton = this.createMenuButton('export-as-pdf', '导出为 PDF');

        const separator = document.createElement('div');
        separator.className = 'livewritemd-editor-context-menu-separator';

        menu.appendChild(insertButton);
        if (this.actions.onFormatLayout) {
            const formatButton = this.createMenuButton('format-markdown-layout', '整理 Markdown 排版');
            menu.appendChild(formatButton);
            this.buttons.set('format-markdown-layout', formatButton);
        }
        if (this.actions.onCollapseAllCodeBlocks) {
            const collapseButton = this.createMenuButton(
                'collapse-code-blocks',
                '收起全部代码块（保留前 3 行）'
            );
            menu.appendChild(collapseButton);
            this.buttons.set('collapse-code-blocks', collapseButton);
        }
        if (this.actions.onExpandAllCodeBlocks) {
            const expandButton = this.createMenuButton(
                'expand-code-blocks',
                '展开全部代码块'
            );
            menu.appendChild(expandButton);
            this.buttons.set('expand-code-blocks', expandButton);
        }
        menu.appendChild(downloadButton);
        menu.appendChild(separator);
        menu.appendChild(exportButton);
        menu.appendChild(exportPdfButton);

        document.body.appendChild(menu);
        this.buttons.set('insert-image', insertButton);
        this.buttons.set('download-remote-images', downloadButton);
        this.buttons.set('export-as-html', exportButton);
        this.buttons.set('export-as-pdf', exportPdfButton);

        menu.addEventListener('pointerdown', (event: PointerEvent) => {
            event.stopPropagation();
        });

        menu.addEventListener('click', this.handleMenuClick);
        return menu;
    }

    /**
     * 创建「表格」那一组菜单项（默认隐藏，在单元格上右键时才显示）。
     *
     * 动作名和 TableCommand 一一对应，点击统一走 handleMenuClick。
     *
     * @returns 这一组的容器节点
     */
    private createTableGroup(): HTMLDivElement {
        const group = document.createElement('div');
        group.className = 'livewritemd-editor-context-menu-group';
        group.dataset.group = 'table';
        group.style.display = 'none';

        for (const item of TABLE_MENU_ITEMS) {
            const button = this.createMenuButton(item.action, item.label);
            group.appendChild(button);
            this.buttons.set(item.action, button);
        }
        const separator = document.createElement('div');
        separator.className = 'livewritemd-editor-context-menu-separator';
        group.appendChild(separator);
        return group;
    }

    /**
     * 安装右键菜单样式。
     *
     * @returns void
     */
    private installStyles(): void {
        if (document.getElementById(EditorContextMenu.STYLE_ID)) {
            return;
        }

        const style = document.createElement('style');
        style.id = EditorContextMenu.STYLE_ID;
        style.textContent = `
            .livewritemd-editor-context-menu {
                position: fixed;
                z-index: 9999;
                display: none;
                min-width: 180px;
                padding: 6px;
                border-radius: 10px;
                border: 1px solid var(--vscode-menu-border, var(--vscode-panel-border, rgba(127, 127, 127, 0.3)));
                background: var(--vscode-menu-background, var(--vscode-sideBar-background, #252526));
                color: var(--vscode-menu-foreground, var(--vscode-foreground, #d4d4d4));
                box-shadow: 0 10px 30px rgba(0, 0, 0, 0.28);
                backdrop-filter: none;
            }

            .livewritemd-editor-context-menu[aria-hidden='true'] {
                pointer-events: none;
            }

            .livewritemd-editor-context-menu-item {
                width: 100%;
                display: flex;
                align-items: center;
                justify-content: flex-start;
                gap: 8px;
                padding: 6px 10px;
                border: none;
                border-radius: 6px;
                background: transparent;
                color: inherit;
                font: inherit;
                text-align: left;
                cursor: pointer;
                line-height: 1.4;
            }

            .livewritemd-editor-context-menu-item:hover:not(:disabled) {
                background: var(--vscode-menu-selectionBackground, rgba(127, 127, 127, 0.18));
                color: var(--vscode-menu-selectionForeground, var(--vscode-foreground, #d4d4d4));
            }

            .livewritemd-editor-context-menu-item:disabled {
                opacity: 0.45;
                cursor: default;
            }

            .livewritemd-editor-context-menu-item[data-active='true'] {
                font-weight: 600;
            }

            .livewritemd-editor-context-menu-separator {
                height: 1px;
                margin: 4px 6px;
                background: var(--vscode-menu-separatorBackground, rgba(127, 127, 127, 0.18));
            }
        `;
        document.head.appendChild(style);
    }

    /**
     * 创建菜单按钮。
     *
     * @param action - 按钮动作标识
     * @param label - 按钮显示文本
     * @returns 菜单按钮节点
     */
    private createMenuButton(action: MenuAction, label: string): HTMLButtonElement {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'livewritemd-editor-context-menu-item';
        button.dataset.action = action;
        button.setAttribute('role', 'menuitem');
        button.textContent = label;
        return button;
    }

    /**
     * 安装全局关闭逻辑。
     *
     * @returns void
     */
    private installGlobalDismissHandlers(): void {
        document.addEventListener('click', this.handleDocumentClick, true);
        document.addEventListener('keydown', this.handleDocumentKeydown, true);
        window.addEventListener('blur', this.hide);
        window.addEventListener('resize', this.hide);
        window.addEventListener('scroll', this.hide, true);
    }

    /**
     * 处理正文区域的右键菜单事件。
     *
     * @param event - 鼠标右键事件
     * @returns void
     */
    private readonly handleContextMenu = (event: MouseEvent): void => {
        if (!this.targetEl) {
            return;
        }

        const target = event.target;
        if (!(target instanceof Node) || !this.targetEl.contains(target)) {
            return;
        }

        event.preventDefault();
        event.stopPropagation();
        const formatButton = this.buttons.get('format-markdown-layout');
        if (formatButton) formatButton.disabled = !(this.actions.canFormatLayout?.() ?? true);
        // 落在表格格子上：多出一组增删行列（回调顺便把光标放进那一格 / 保留框选）
        const inTable = this.actions.resolveTableContext?.(event) ?? false;
        this.tableGroup.style.display = inTable ? '' : 'none';
        this.openAt(event.clientX, event.clientY);
    };

    /**
     * 处理文档点击关闭菜单。
     *
     * @param event - 鼠标点击事件
     * @returns void
     */
    private readonly handleDocumentClick = (event: MouseEvent): void => {
        if (!this.isOpen) {
            return;
        }

        const target = event.target;
        if (target instanceof Node && this.menuEl.contains(target)) {
            return;
        }

        this.hide();
    };

    /**
     * 处理 ESC 键关闭菜单。
     *
     * @param event - 键盘事件
     * @returns void
     */
    private readonly handleDocumentKeydown = (event: KeyboardEvent): void => {
        if (!this.isOpen) {
            return;
        }

        if (event.key === 'Escape') {
            event.preventDefault();
            this.hide();
        }
    };

    /**
     * 处理菜单项点击。
     *
     * @param event - 点击事件
     * @returns void
     */
    private readonly handleMenuClick = (event: MouseEvent): void => {
        const target = event.target;
        if (!(target instanceof HTMLElement)) {
            return;
        }

        const button = target.closest<HTMLButtonElement>('[data-action]');
        if (!button) {
            return;
        }

        const action = button.dataset.action as MenuAction | undefined;
        if (!action || button.disabled) {
            return;
        }

        this.hide();
        // 表格那一组（加/删行列）交给编辑器去改文档
        if (isTableCommand(action)) {
            this.actions.onTableCommand?.(action);
            return;
        }
        if (action === 'insert-image') {
            this.actions.onInsertImage();
            return;
        }
        if (action === 'format-markdown-layout') {
            this.actions.onFormatLayout?.();
            return;
        }

        if (action === 'collapse-code-blocks') {
            this.actions.onCollapseAllCodeBlocks?.();
            return;
        }

        if (action === 'expand-code-blocks') {
            this.actions.onExpandAllCodeBlocks?.();
            return;
        }

        if (action === 'download-remote-images') {
            this.actions.onDownloadRemoteImages();
            return;
        }

        if (action === 'export-as-html') {
            this.actions.onExportAsHtml();
            return;
        }

        if (action === 'export-as-pdf') {
            this.actions.onExportAsPdf();
            return;
        }
    };

    /**
     * 打开菜单并自动修正边界位置。
     *
     * @param clientX - 鼠标 X 坐标
     * @param clientY - 鼠标 Y 坐标
     * @returns void
     */
    private openAt(clientX: number, clientY: number): void {
        this.isOpen = true;

        // 每次打开都从「只有一级行」的状态开始，别带上上一轮的二级浮层
        this.modeMenu?.close();
        this.menuEl.style.display = 'block';
        this.menuEl.style.visibility = 'hidden';
        this.menuEl.style.left = `${Math.max(8, clientX)}px`;
        this.menuEl.style.top = `${Math.max(8, clientY)}px`;

        const rect = this.menuEl.getBoundingClientRect();
        const maxLeft = Math.max(8, window.innerWidth - rect.width - 8);
        const maxTop = Math.max(8, window.innerHeight - rect.height - 8);
        this.menuEl.style.left = `${Math.min(clientX, maxLeft)}px`;
        this.menuEl.style.top = `${Math.min(clientY, maxTop)}px`;
        this.menuEl.style.visibility = 'visible';
        this.menuEl.setAttribute('aria-hidden', 'false');
    }

    /**
     * 关闭菜单。
     *
     * @returns void
     */
    private readonly hide = (): void => {
        // 菜单本体可能还在（DOM 常驻），二级浮层必须跟着收，
        // 否则下次右键一打开就看见模式列表
        this.modeMenu?.close();
        if (!this.isOpen) {
            return;
        }

        this.isOpen = false;
        this.menuEl.style.display = 'none';
        this.menuEl.setAttribute('aria-hidden', 'true');
    };
}
