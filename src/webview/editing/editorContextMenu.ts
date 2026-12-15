/**
 * LiveWriteMD 正文右键菜单模块。
 *
 * 菜单长相与键盘交互全部交给共享组件 editing/contextMenu（与幻灯片同一套
 * 紧凑设计），这里只负责按当前编辑器状态组装菜单项：
 * 头部显示「模式 · 第 N 行」，快捷行是撤销 / 重做 / 复制 / 粘贴，
 * 下面按「编辑 / 插入 / 表格 / 文稿 / 导出 / 切换模式」分组。
 *
 * 每次右键都重新构造菜单，条目随选区、当前模式、是否落在表格格子而变。
 *
 * @module webview/editing/editorContextMenu
 */

import { redo, redoDepth, undo, undoDepth } from '@codemirror/commands';
import type { EditorView } from '@codemirror/view';

import type { TableCommand } from '../codemirror/extensions/livePreview/table/tableCommands.js';
import { copyToClipboard } from '../codemirror/extensions/livePreview/state.js';
import {
    toggleBold,
    toggleInlineCode,
    toggleItalic,
    toggleStrikethrough,
} from '../codemirror/extensions/keymap.js';
import {
    createContextMenu,
    handleContextMenuKey,
    MENU_ICONS,
    type ContextMenuItem,
} from './contextMenu.js';
import { MODE_SWITCH_ITEMS } from './modeSwitchMenu.js';

// 编辑器模式联合类型集中定义在 shared/types，webview 与扩展共用一份。
import type { EditorMode as SharedEditorMode } from '../../shared/types.js';

/**
 * 支持的编辑器模式类型。
 */
export type EditorMode = SharedEditorMode;

/**
 * 正文右键菜单需要调用的外部动作。
 */
export interface EditorContextMenuActions {
    /** 取得当前正文编辑器视图；没有就返回 null（菜单少掉依赖视图的项）。 */
    getView?: () => EditorView | null;
    /** 当前是否可编辑；阅读模式只保留复制、导出与模式切换。 */
    isEditable?: () => boolean;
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
    /** 保存文稿（有回调才在「文稿」组里出现「保存文稿」）。 */
    onSave?: () => void;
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
     * 返回 true 时菜单会多出一组「表格行列」。实现方顺便把光标（或整格选区）
     * 放进点了的那一格，后面的命令就作用在它（或框选的那片）上面。
     */
    resolveTableContext?: (event: MouseEvent) => boolean;
    /** 执行一项表格操作（增删行列）。 */
    onTableCommand?: (command: TableCommand) => void;
}

/**
 * 表格那一组菜单项：动作名 → 文案。
 *
 * 导出给导图 / 幻灯片复用（三处的增删行列保持同一组文案与顺序）。
 */
export const TABLE_MENU_ITEMS: Array<{ action: TableCommand; label: string }> = [
    { action: 'row-above', label: '向上插入行' },
    { action: 'row-below', label: '向下插入行' },
    { action: 'col-left', label: '向左插入列' },
    { action: 'col-right', label: '向右插入列' },
    { action: 'delete-row', label: '删除所选行' },
    { action: 'delete-col', label: '删除所选列' },
];

/** 空 label 在共享菜单里就是一条分隔线。 */
const DIVIDER: ContextMenuItem = { label: '' };

/**
 * LiveWriteMD 正文右键菜单控制器。
 */
export class EditorContextMenu {
    /** 当前绑定的正文区域容器。 */
    private targetEl: HTMLElement | null = null;

    /** 当前打开的菜单浮层；关闭后置 null。 */
    private menuEl: HTMLDivElement | null = null;

    /**
     * 创建正文右键菜单控制器。
     *
     * @param actions - 外部动作回调
     */
    constructor(private readonly actions: EditorContextMenuActions) {
        // 菜单是每次右键临时构造的，这里只挂全局关闭监听
        document.addEventListener('click', this.handleDocumentClick, true);
        document.addEventListener('keydown', this.handleDocumentKeydown, true);
        window.addEventListener('blur', this.hide);
        window.addEventListener('resize', this.hide);
        window.addEventListener('scroll', this.handleDocumentScroll, true);
    }

    /**
     * 绑定到指定正文区域。
     *
     * @param targetEl - Markdown 正文区域容器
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
     */
    public destroy(): void {
        this.attach(null);
        this.hide();
        document.removeEventListener('click', this.handleDocumentClick, true);
        document.removeEventListener('keydown', this.handleDocumentKeydown, true);
        window.removeEventListener('blur', this.hide);
        window.removeEventListener('resize', this.hide);
        window.removeEventListener('scroll', this.handleDocumentScroll, true);
    }

    /** 当前编辑器视图（菜单动作执行时都重新取，避免拿到已销毁的旧实例）。 */
    private getView(): EditorView | null {
        return this.actions.getView?.() ?? null;
    }

    /** 当前选区文本；没有选区返回空串。 */
    private selectedText(view: EditorView): string {
        const { from, to } = view.state.selection.main;
        return from === to ? '' : view.state.sliceDoc(from, to);
    }

    /**
     * 复制选区到系统剪贴板（经宿主 relay，与选中文字工具栏同一条链路）。
     */
    private copySelection(): void {
        const view = this.getView();
        const text = view ? this.selectedText(view) : '';
        if (text) void copyToClipboard(text);
    }

    /** 剪切：先复制再删掉选区（一步撤销由编辑器历史管理）。 */
    private cutSelection(): void {
        const view = this.getView();
        if (!view) return;
        const { from, to, empty } = view.state.selection.main;
        if (empty) return;
        void copyToClipboard(view.state.sliceDoc(from, to));
        view.dispatch({ changes: { from, to }, selection: { anchor: from } });
    }

    /**
     * 粘贴：读系统剪贴板后替换选区。
     *
     * 直接走 navigator.clipboard：webview 已由宿主授予剪贴板权限，
     * 异步返回后再取一次当前视图，等剪贴板期间视图换了也不会写进旧实例。
     */
    private async pasteIntoView(): Promise<void> {
        let text = '';
        try {
            text = await navigator.clipboard.readText();
        } catch {
            // 剪贴板被拒绝：静默放弃，菜单已经关了
            return;
        }
        const view = this.getView();
        if (!view || !text) return;
        view.dispatch(view.state.replaceSelection(text));
    }

    /** 按当前模式取头部文案；未知模式退回「正文」。 */
    private modeLabel(): string {
        const mode = this.actions.getCurrentMode?.() ?? null;
        return MODE_SWITCH_ITEMS.find((item) => item.mode === mode)?.label ?? '正文';
    }

    /**
     * 组装菜单项。
     *
     * @param view - 打开菜单时的编辑器视图（取线号 / 选区与禁用态）
     * @param inTable - 右键是否落在表格格子
     */
    private buildItems(view: EditorView | null, inTable: boolean): ContextMenuItem[] {
        const hasSelection = !!view && !view.state.selection.main.empty;
        const canEdit = this.actions.isEditable?.() ?? true;
        const items: ContextMenuItem[] = [];

        // 表格格子上右键时，行列命令是当前最相关的动作，紧跟快捷行放置。
        if (inTable) {
            items.push(
                {
                    label: '表格行列',
                    icon: MENU_ICONS.table,
                    children: TABLE_MENU_ITEMS.map(({ action, label }) => ({
                        label,
                        danger: action.startsWith('delete'),
                        run: () => this.actions.onTableCommand?.(action),
                    })),
                },
                DIVIDER
            );
        }

        // 编辑组：剪切 / 复制 / 粘贴 / 全选 / 格式
        items.push(
            {
                label: '剪切',
                icon: MENU_ICONS.cut,
                shortcut: 'Ctrl+X',
                disabled: !canEdit || !hasSelection,
                run: () => this.cutSelection(),
            },
            {
                label: '复制',
                icon: MENU_ICONS.copy,
                shortcut: 'Ctrl+C',
                disabled: !hasSelection,
                run: () => this.copySelection(),
            },
            {
                label: '粘贴',
                icon: MENU_ICONS.paste,
                shortcut: 'Ctrl+V',
                disabled: !canEdit,
                run: () => void this.pasteIntoView(),
            },
            {
                label: '全选',
                shortcut: 'Ctrl+A',
                run: () => {
                    const current = this.getView();
                    if (!current) return;
                    current.dispatch({
                        selection: { anchor: 0, head: current.state.doc.length },
                    });
                    current.focus();
                },
            },
            {
                label: '格式',
                icon: MENU_ICONS.bold,
                disabled: !canEdit,
                children: [
                    { label: '加粗', icon: MENU_ICONS.bold, shortcut: 'Ctrl+B', disabled: !view || !canEdit,
                        run: () => { const v = this.getView(); if (v) toggleBold(v); } },
                    { label: '斜体', icon: MENU_ICONS.italic, shortcut: 'Ctrl+I', disabled: !view || !canEdit,
                        run: () => { const v = this.getView(); if (v) toggleItalic(v); } },
                    { label: '删除线', icon: MENU_ICONS.strike, disabled: !view || !canEdit,
                        run: () => { const v = this.getView(); if (v) toggleStrikethrough(v); } },
                    { label: '行内代码', icon: MENU_ICONS.inlineCode, disabled: !view || !canEdit,
                        run: () => { const v = this.getView(); if (v) toggleInlineCode(v); } },
                ],
            },
            DIVIDER
        );

        // 插入组
        items.push(
            {
                label: '插入图片',
                icon: MENU_ICONS.image,
                disabled: !canEdit,
                run: () => this.actions.onInsertImage(),
            },
            DIVIDER
        );

        // 文稿组：排版 / 代码块 / 下载图片 / 保存
        const docItems: ContextMenuItem[] = [];
        if (this.actions.onFormatLayout) {
            docItems.push({
                label: '整理 Markdown 排版',
                icon: MENU_ICONS.layout,
                disabled: !(this.actions.canFormatLayout?.() ?? true),
                run: () => this.actions.onFormatLayout?.(),
            });
        }
        const codeChildren: ContextMenuItem[] = [];
        if (this.actions.onCollapseAllCodeBlocks) {
            codeChildren.push({
                label: '收起全部代码块',
                icon: MENU_ICONS.collapse,
                run: () => this.actions.onCollapseAllCodeBlocks?.(),
            });
        }
        if (this.actions.onExpandAllCodeBlocks) {
            codeChildren.push({
                label: '展开全部代码块',
                icon: MENU_ICONS.expand,
                run: () => this.actions.onExpandAllCodeBlocks?.(),
            });
        }
        if (codeChildren.length) {
            docItems.push({ label: '代码块', icon: MENU_ICONS.code, children: codeChildren });
        }
        docItems.push({
            label: '下载网络图片到本地',
            icon: MENU_ICONS.download,
            run: () => this.actions.onDownloadRemoteImages(),
        });
        if (this.actions.onSave) {
            docItems.push({
                label: '保存文稿',
                icon: MENU_ICONS.save,
                shortcut: 'Ctrl+S',
                run: () => this.actions.onSave?.(),
            });
        }
        items.push(...docItems, DIVIDER);

        // 导出子菜单
        items.push({
            label: '导出',
            icon: MENU_ICONS.export,
            children: [
                { label: '导出 HTML', icon: MENU_ICONS.html, run: () => this.actions.onExportAsHtml() },
                { label: '导出 PDF', icon: MENU_ICONS.pdf, run: () => this.actions.onExportAsPdf() },
            ],
        });

        // 底部：切换模式（当前模式打勾）
        if (this.actions.onSwitchMode) {
            const current = this.actions.getCurrentMode?.() ?? null;
            items.push(DIVIDER, {
                label: '切换模式',
                icon: MENU_ICONS.mode,
                children: MODE_SWITCH_ITEMS.map(({ mode, label }) => ({
                    label,
                    checked: mode === current,
                    run: () => {
                        if (mode === current) return;
                        this.actions.onSwitchMode?.(mode);
                    },
                })),
            });
        }
        return items;
    }

    /**
     * 打开菜单。
     *
     * @param clientX - 鼠标 X
     * @param clientY - 鼠标 Y
     * @param inTable - 右键是否落在表格格子
     */
    private openMenu(
        clientX: number,
        clientY: number,
        inTable: boolean,
        line: number | null
    ): void {
        this.hide();
        const view = this.getView();
        const pageLabel = line === null
            ? this.modeLabel()
            : `${this.modeLabel()} · 第 ${line} 行`;

        const quick: ContextMenuItem[] = [
            {
                label: '撤销',
                icon: MENU_ICONS.undo,
                disabled: !view || !(this.actions.isEditable?.() ?? true) || !undoDepth(view.state),
                run: () => { const v = this.getView(); if (v) undo(v); },
            },
            {
                label: '重做',
                icon: MENU_ICONS.redo,
                disabled: !view || !(this.actions.isEditable?.() ?? true) || !redoDepth(view.state),
                run: () => { const v = this.getView(); if (v) redo(v); },
            },
            {
                label: '复制',
                icon: MENU_ICONS.copy,
                disabled: !view || view.state.selection.main.empty,
                run: () => this.copySelection(),
            },
            {
                label: '粘贴',
                icon: MENU_ICONS.paste,
                disabled: !(this.actions.isEditable?.() ?? true),
                run: () => void this.pasteIntoView(),
            },
        ];

        this.menuEl = createContextMenu({
            host: document.body,
            x: clientX,
            y: clientY,
            pageLabel,
            quick,
            items: this.buildItems(view, inTable),
            close: () => this.hide(),
        });
    }

    /** 关闭菜单（幂等）。 */
    private readonly hide = (): void => {
        this.menuEl?.remove();
        this.menuEl = null;
    };

    /** 右键入口：阻止浏览器原生菜单，保持编辑器现有选区。 */
    private readonly handleContextMenu = (event: MouseEvent): void => {
        if (!this.targetEl) return;
        const target = event.target;
        if (!(target instanceof Node) || !this.targetEl.contains(target)) return;

        event.preventDefault();
        event.stopPropagation();
        // 表格格子优先：回调会顺便把整格（或已框选的那片）设成选区
        const inTable = this.actions.resolveTableContext?.(event) ?? false;
        // 行号取右键落点（右键不一定移动编辑器光标），拿不到才退回光标行
        const view = this.getView();
        const pos = view?.posAtCoords({ x: event.clientX, y: event.clientY }) ?? null;
        const line = view
            ? view.state.doc.lineAt(pos ?? view.state.selection.main.head).number
            : null;
        this.openMenu(event.clientX, event.clientY, inTable, line);
    };

    /** 点菜单以外的地方关闭。 */
    private readonly handleDocumentClick = (event: MouseEvent): void => {
        if (!this.menuEl) return;
        const target = event.target;
        if (target instanceof Node && this.menuEl.contains(target)) return;
        this.hide();
    };

    /** 页面滚动时关闭；菜单自己滚动（条目多）不算。 */
    private readonly handleDocumentScroll = (event: Event): void => {
        if (!this.menuEl) return;
        const target = event.target;
        if (target instanceof Node && this.menuEl.contains(target)) return;
        this.hide();
    };

    /** Esc 关菜单；方向键 / Enter / Home / End 交给共享组件。 */
    private readonly handleDocumentKeydown = (event: KeyboardEvent): void => {
        const menu = this.menuEl;
        if (!menu) return;
        if (handleContextMenuKey(menu, event)) {
            event.preventDefault();
            event.stopPropagation();
            return;
        }
        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            this.hide();
        }
    };
}
