/**
 * 选中文字浮动工具栏（Bubble Toolbar）。
 *
 * 选中一段文字后在选区上方出现的小工具条：
 * - 行内格式：加粗 / 斜体 / 删除线 / 行内代码 / 行内公式 / 块公式 / 链接；
 * - 块级格式：标题（H1–H6 / 正文）、引用、列表、任务列表、代码块、分隔线；
 * - 通用：高级复制（带文件地址）、清除格式、复制、撤销 / 重做、选中字数。
 *
 * 三处宿主共用同一个组件：
 * - 正文编辑器（live / source / viewer）；
 * - 导图节点 mini-CM（额外多「拆分为子节点 / 拆分为兄弟节点」两个常驻按钮，
 *   复用节点拆分的旧逻辑）；
 * - 幻灯片块 mini-CM。
 *
 * ## 关键交互约束
 *
 * - 按钮 `mousedown` 一律 preventDefault：点按钮不能把选区 / 焦点弄丢。
 *   唯一例外是链接输入框，它必须拿到焦点才能输入。
 * - 显示本身不产生任何文档事务，不污染撤销栈；每次格式操作只 dispatch
 *   一个事务。
 * - 选区变化防抖 80ms（拖选时不闪），滚动 / 缩放只重定位。
 * - 输入法组合期间隐藏，组合结束后恢复。
 *
 * @module webview/editing/selectionToolbar
 */

import type { EditorView } from '@codemirror/view';
import type { Text } from '@codemirror/state';
import { redo, undo } from '@codemirror/commands';
import type { EditorMode } from './editorContextMenu.js';
import {
    applyHeading,
    applyInlineFormat,
    applyLink,
    clearInlineFormat,
    getSelectionFormatContext,
    insertDivider,
    toggleBlockMath,
    toggleCodeBlock,
    toggleLinePrefix,
    type BlockFormatKind,
    type InlineFormatKind,
    type SelectionFormatContext,
} from './selectionFormat.js';

// =============================================================================
// 宿主契约
// =============================================================================

/** 工具栏当前作用的编辑器与能力。 */
export interface SelectionToolbarTarget {
    /** 实际接收格式命令的 CodeMirror 视图。 */
    view: EditorView;
    /** 当前处于哪个编辑器模式（用于提示与样式）。 */
    mode: EditorMode;
    /** 是否允许行内格式（媒体节点 / 代码块节点为 false）。 */
    allowInline: boolean;
    /** 是否允许块级格式（标题 / 引用 / 列表 / 代码块）。 */
    allowBlockOps: boolean;
    /**
     * 是否允许打开链接输入框。
     *
     * 输入框需要把焦点从编辑器挪走；导图 / 幻灯片的 mini-CM 一失焦就会
     * 提交编辑会话、选区快照也失效，所以这两种宿主关闭链接编辑。
     */
    allowLinkEditing: boolean;
    /** 「拆分」按钮是否可见（仅导图）。 */
    showSplit: boolean;
    /** 当前是否有可拆分的选区快照。 */
    canSplit: () => boolean;
    /**
     * 点击「拆分」时执行（复用 MindMapApp.splitSelection）。
     *
     * placement 决定新节点落到哪里：
     * - `child`：当前节点的子节点；
     * - `sibling`：当前节点后面的同级节点。
     */
    onSplit: (placement: 'child' | 'sibling') => void;
}

/** 构造参数。 */
export interface SelectionToolbarOptions {
    /** 解析当前应该作用在哪个编辑器上；返回 null 表示不显示。 */
    resolveTarget: () => SelectionToolbarTarget | null;
    /** 设置开关（关闭后整条工具栏不再出现）。 */
    isEnabled: () => boolean;
    /** 普通复制：只复制选中文字，不附加任何前缀。 */
    onCopy: (text: string) => void;
    /** 高级复制：在选中文字首行附加当前文件相对路径。 */
    onCopyWithPath: (text: string) => void;
}

/** 打开中的二级菜单。 */
type PopupKind = 'heading' | 'more';

/** 链接输入框打开时捕获的上下文。 */
interface LinkCapture {
    view: EditorView;
    /** 捕获时的文档对象；文档变过就放弃这次编辑。 */
    doc: Text;
    from: number;
    to: number;
}

// =============================================================================
// 图标
// =============================================================================

/**
 * 图标路径（16×16 的线性图标，全部用 currentColor）。
 *
 * 只放静态字符串，内含 HTML 是安全的；统一用 stroke 画，明暗主题下都清晰。
 */
const ICONS: Record<string, string> = {
    bold: '<path d="M4.5 2.5h3.8a3 3 0 0 1 0 6H4.5z"/><path d="M4.5 8.5h4.4a3 3 0 0 1 0 6H4.5z"/>',
    italic:
        '<path d="M10 2.5h4M2 13.5h4M9.2 2.5 6.8 13.5"/>',
    strike:
        '<path d="M11.7 4.6C11 3.3 9.8 2.6 8.1 2.6 6 2.6 4.6 3.7 4.6 5.3c0 1 .5 1.8 1.6 2.3"/>' +
        '<path d="M4.3 11.4c.8 1.3 2 2 3.7 2 2.1 0 3.5-1.1 3.5-2.7"/>' +
        '<path d="M2.5 8h11"/>',
    code: '<path d="M5.8 4.2 2 8l3.8 3.8"/><path d="M10.2 4.2 14 8l-3.8 3.8"/>',
    math: '<path d="M12.5 3H4l3.6 5L4 13h8.5"/>',
    blockmath:
        '<rect x="1.8" y="1.8" width="12.4" height="12.4" rx="2.2"/>' +
        '<path d="M10.7 4.8H6l2.2 3.1L6 11.2h4.7"/>',
    link:
        '<path d="M6.6 9.4a3 3 0 0 0 4.2 0l2.2-2.2a3 3 0 0 0-4.2-4.2L7.6 4.2"/>' +
        '<path d="M9.4 6.6a3 3 0 0 0-4.2 0L3 8.8a3 3 0 0 0 4.2 4.2l1.2-1.2"/>',
    heading: '<path d="M4 2.5v11M12 2.5v11M4 8h8"/>',
    more:
        '<circle cx="3.4" cy="8" r="1.15" fill="currentColor" stroke="none"/>' +
        '<circle cx="8" cy="8" r="1.15" fill="currentColor" stroke="none"/>' +
        '<circle cx="12.6" cy="8" r="1.15" fill="currentColor" stroke="none"/>',
    // 两个拆分图标同一套画法（两个节点 + 连线的方向），只靠方向区分：
    // 竖着 = 新节点在当前节点下面（子节点），横着 = 新节点在旁边（兄弟节点）
    split:
        '<circle cx="8" cy="4" r="2"/><circle cx="8" cy="12" r="2"/>' +
        '<path d="M8 6v4"/>',
    'split-sibling':
        '<circle cx="4" cy="8" r="2"/><circle cx="12" cy="8" r="2"/>' +
        '<path d="M6 8h4"/>',
    quote: '<path d="M3 3v10M6.5 4h7M6.5 8h7M6.5 12h4.5"/>',
    bullet:
        '<circle cx="3.1" cy="4" r="1" fill="currentColor" stroke="none"/>' +
        '<circle cx="3.1" cy="8" r="1" fill="currentColor" stroke="none"/>' +
        '<circle cx="3.1" cy="12" r="1" fill="currentColor" stroke="none"/>' +
        '<path d="M6.2 4h7.3M6.2 8h7.3M6.2 12h7.3"/>',
    ordered:
        '<path d="M3 2.5h1v4M2.4 6.5h2.2"/><path d="M2.6 9.5h2v1.2l-2 2h2"/>' +
        '<path d="M7 4h6.5M7 8h6.5M7 12h6.5"/>',
    task:
        '<rect x="2" y="6.2" width="3.6" height="3.6" rx=".8"/>' +
        '<path d="m2.8 8 1 1 1.5-1.7"/>' +
        '<path d="M7.4 3.8h7M7.4 8h7M7.4 12.2h7"/>',
    codeblock:
        '<rect x="2" y="2.2" width="12" height="11.6" rx="2"/>' +
        '<path d="m6.2 6.2-2 1.8 2 1.8M9.8 6.2l2 1.8-2 1.8"/>',
    divider: '<path d="M2.5 8h11" stroke-dasharray="2.2 2.2"/>',
    clear:
        '<path d="M3 3.5h7M6.5 3.5v9.5"/><path d="m10.2 9.8 3.6 3.6M13.8 9.8l-3.6 3.6"/>',
    copy:
        '<rect x="5.2" y="5.2" width="8" height="8" rx="1.6"/>' +
        '<path d="M10.8 5.2V3.8A1.8 1.8 0 0 0 9 2H3.8A1.8 1.8 0 0 0 2 3.8V9a1.8 1.8 0 0 0 1.8 1.8h1.4"/>',
    // 高级复制：文件页 + 复制页，一眼能看出「带上文件来源」
    'copy-path':
        '<rect x="5.6" y="4.2" width="7.4" height="8.2" rx="1.4"/>' +
        '<path d="M10.4 4.2V2.6A1.6 1.6 0 0 0 8.8 1H3.4A1.6 1.6 0 0 0 1.8 2.6v6.6a1.6 1.6 0 0 0 1.6 1.6h2.2"/>' +
        '<path d="M7.6 7h3.4M7.6 9.6h2.2"/>',
    undo: '<path d="M3.2 7.2h6.4a3.6 3.6 0 0 1 0 7.2H6.2"/><path d="m6.2 4.2-3 3 3 3"/>',
    redo: '<path d="M12.8 7.2H6.4a3.6 3.6 0 0 0 0 7.2h3.4"/><path d="m9.8 4.2 3 3-3 3"/>',
};

// =============================================================================
// 样式
// =============================================================================

/** 样式只注入一次。 */
const STYLE_ID = 'livewritemd-selection-toolbar-style';

/**
 * 工具栏样式。
 *
 * 全部走 VS Code 菜单 / 面板变量，明暗与高对比主题自动跟随；不写死颜色。
 */
function installStyles(): void {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
        .lwm-sel-toolbar {
            position: fixed;
            z-index: 10020;
            display: none;
            flex-direction: column;
            box-sizing: border-box;
            padding: 3px;
            border: 1px solid var(--vscode-menu-border, var(--vscode-widget-border, rgba(127, 127, 127, 0.32)));
            border-radius: 9px;
            background: var(--vscode-menu-background, var(--vscode-sideBar-background, #252526));
            color: var(--vscode-menu-foreground, var(--vscode-foreground, #d4d4d4));
            box-shadow: 0 8px 26px rgba(0, 0, 0, 0.3);
            font: inherit;
            user-select: none;
        }

        .lwm-sel-toolbar[data-visible='true'] {
            display: flex;
        }

        .lwm-sel-row {
            display: flex;
            align-items: center;
            gap: 1px;
        }

        .lwm-sel-btn {
            position: relative;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            width: 27px;
            height: 26px;
            padding: 0;
            border: none;
            border-radius: 5px;
            background: transparent;
            color: inherit;
            cursor: pointer;
            font: inherit;
            line-height: 1;
        }

        .lwm-sel-btn svg {
            width: 15px;
            height: 15px;
            pointer-events: none;
        }

        .lwm-sel-btn:hover:not(:disabled) {
            background: var(--vscode-menu-selectionBackground, rgba(127, 127, 127, 0.18));
            color: var(--vscode-menu-selectionForeground, inherit);
        }

        .lwm-sel-btn:disabled {
            opacity: 0.35;
            cursor: default;
        }

        .lwm-sel-btn[data-state='active'] {
            background: var(--vscode-inputOption-activeBackground, rgba(55, 148, 255, 0.24));
            color: var(--vscode-inputOption-activeForeground, var(--vscode-focusBorder, #3794ff));
        }

        .lwm-sel-btn[data-state='mixed'] {
            background: var(--vscode-menu-selectionBackground, rgba(127, 127, 127, 0.14));
            color: inherit;
        }

        .lwm-sel-btn[data-state='mixed']::after {
            content: '';
            position: absolute;
            left: 50%;
            bottom: 2px;
            width: 9px;
            height: 2px;
            border-radius: 1px;
            background: currentColor;
            opacity: 0.65;
            transform: translateX(-50%);
        }

        .lwm-sel-btn[data-popup-open='true'] {
            background: var(--vscode-menu-selectionBackground, rgba(127, 127, 127, 0.18));
        }

        .lwm-sel-caret {
            position: absolute;
            right: 1px;
            bottom: 1px;
            font-size: 7px;
            opacity: 0.7;
            pointer-events: none;
        }

        .lwm-sel-sep {
            width: 1px;
            height: 16px;
            margin: 0 3px;
            background: var(--vscode-menu-separatorBackground, rgba(127, 127, 127, 0.25));
        }

        .lwm-sel-popup {
            position: absolute;
            top: calc(100% + 6px);
            left: 0;
            display: none;
            min-width: 148px;
            box-sizing: border-box;
            padding: 4px;
            border: 1px solid var(--vscode-menu-border, var(--vscode-widget-border, rgba(127, 127, 127, 0.3)));
            border-radius: 8px;
            background: var(--vscode-menu-background, var(--vscode-sideBar-background, #252526));
            color: var(--vscode-menu-foreground, var(--vscode-foreground, #d4d4d4));
            box-shadow: 0 10px 30px rgba(0, 0, 0, 0.28);
            font: inherit;
        }

        .lwm-sel-popup[data-open='true'] {
            display: block;
        }

        .lwm-sel-menu-item {
            display: flex;
            align-items: center;
            gap: 8px;
            width: 100%;
            box-sizing: border-box;
            padding: 5px 9px;
            border: none;
            border-radius: 5px;
            background: transparent;
            color: inherit;
            font: inherit;
            line-height: 1.35;
            text-align: left;
            white-space: nowrap;
            cursor: pointer;
        }

        .lwm-sel-menu-item:hover:not(:disabled) {
            background: var(--vscode-menu-selectionBackground, rgba(127, 127, 127, 0.18));
            color: var(--vscode-menu-selectionForeground, inherit);
        }

        .lwm-sel-menu-item:disabled {
            opacity: 0.4;
            cursor: default;
        }

        .lwm-sel-menu-item svg {
            width: 14px;
            height: 14px;
            flex: none;
            opacity: 0.85;
        }

        .lwm-sel-menu-item[data-state='active'] {
            color: var(--vscode-focusBorder, #3794ff);
        }

        .lwm-sel-menu-item[data-state='mixed'] {
            color: var(--vscode-focusBorder, #3794ff);
            opacity: 0.8;
        }

        .lwm-sel-check {
            margin-left: auto;
            visibility: hidden;
            font-weight: 700;
            color: var(--vscode-focusBorder, #3794ff);
        }

        .lwm-sel-menu-item[data-state='active'] .lwm-sel-check,
        .lwm-sel-menu-item[data-state='mixed'] .lwm-sel-check {
            visibility: visible;
        }

        .lwm-sel-hint {
            margin: 2px 8px 3px;
            padding-top: 4px;
            border-top: 1px solid var(--vscode-menu-separatorBackground, rgba(127, 127, 127, 0.2));
            font-size: 0.86em;
            opacity: 0.62;
            white-space: nowrap;
        }

        .lwm-sel-linkbar {
            display: none;
            align-items: center;
            gap: 4px;
            margin-top: 4px;
            padding: 4px;
            border-top: 1px solid var(--vscode-menu-separatorBackground, rgba(127, 127, 127, 0.22));
        }

        .lwm-sel-linkbar[data-open='true'] {
            display: flex;
        }

        .lwm-sel-linkbar input {
            width: 210px;
            box-sizing: border-box;
            padding: 4px 6px;
            border: 1px solid var(--vscode-input-border, var(--vscode-widget-border, rgba(127, 127, 127, 0.4)));
            border-radius: 4px;
            background: var(--vscode-input-background, rgba(127, 127, 127, 0.1));
            color: var(--vscode-input-foreground, inherit);
            font: inherit;
            outline: none;
            /* 外层 toolbar 禁用了文本选择，输入框必须单独放开 */
            user-select: text;
        }

        .lwm-sel-linkbar input:focus {
            border-color: var(--vscode-focusBorder, #3794ff);
        }

        .lwm-sel-textbtn {
            padding: 4px 8px;
            border: none;
            border-radius: 4px;
            background: transparent;
            color: inherit;
            font: inherit;
            cursor: pointer;
            white-space: nowrap;
        }

        .lwm-sel-textbtn:hover {
            background: var(--vscode-menu-selectionBackground, rgba(127, 127, 127, 0.18));
        }

        .lwm-sel-textbtn[data-primary='true'] {
            color: var(--vscode-button-foreground, #fff);
            background: var(--vscode-button-background, #0e639c);
        }

        .lwm-sel-textbtn[data-primary='true']:hover {
            background: var(--vscode-button-hoverBackground, #1177bb);
        }
    `;
    document.head.appendChild(style);
}

// =============================================================================
// 工具栏控制器
// =============================================================================

/**
 * 选中文字浮动工具栏。
 */
export class SelectionToolbar {
    private readonly root: HTMLDivElement;
    private readonly row: HTMLDivElement;
    private readonly linkBar: HTMLDivElement;
    private readonly linkInput: HTMLInputElement;
    private readonly headingPopup: HTMLDivElement;
    private readonly morePopup: HTMLDivElement;
    private readonly hint: HTMLDivElement;

    /** 主 / 更多按钮（按动作名索引）。 */
    private readonly buttons = new Map<string, HTMLButtonElement>();
    /** 二级菜单项（按动作名索引）。 */
    private readonly menuItems = new Map<string, HTMLButtonElement>();

    /** 当前作用目标。 */
    private target: SelectionToolbarTarget | null = null;
    /** 最近一次计算出的状态。 */
    private context: SelectionFormatContext | null = null;

    /** 选区变化防抖。 */
    private refreshTimer: number | null = null;
    /** 滚动 / resize 的合并帧。 */
    private rafId: number | null = null;
    /** 当前打开的二级菜单。 */
    private openPopup: PopupKind | null = null;
    /** 悬停展开的延迟句柄。 */
    private hoverTimer: number | null = null;
    /** 鼠标移出后延迟收起二级菜单的句柄。 */
    private closeTimer: number | null = null;
    /** 链接输入框打开时冻结刷新（输入框自身会制造 selectionchange）。 */
    private linkCapture: LinkCapture | null = null;
    /** 输入法组合期间不显示。 */
    private composing = false;
    /** 是否已经显示。 */
    private visible = false;
    /**
     * 块级操作执行后要压住的选区键。
     *
     * 块级操作会 dispatch 并让 CM 映射选区，随后浏览器发一次
     * selectionchange；如果不压住，工具栏会在操作后立刻又弹出来。
     * 记下「操作后那一刻的选区」，同一选区不再显示，等用户真的
     * 换了选区（键变了）才恢复。
     */
    private suppressKey: string | null = null;

    constructor(private readonly options: SelectionToolbarOptions) {
        installStyles();

        this.root = document.createElement('div');
        this.root.className = 'lwm-sel-toolbar';
        this.root.setAttribute('role', 'toolbar');
        this.root.setAttribute('aria-label', '选中文本格式');
        this.root.setAttribute('aria-hidden', 'true');
        this.root.dataset.visible = 'false';

        this.row = document.createElement('div');
        this.row.className = 'lwm-sel-row';

        // ---- 高级复制：始终排在第一位，和普通复制明确区分 ----
        this.addButton('copy-path', '高级复制', '高级复制（首行带文件地址）');
        this.addSeparator('copy-sep');

        // ---- 行内格式 ----
        this.addButton('bold', '加粗', '加粗 (Ctrl+B)');
        this.addButton('italic', '斜体', '斜体 (Ctrl+I)');
        this.addButton('strike', '删除线', '删除线');
        this.addButton('code', '行内代码', '行内代码 (Ctrl+G)');
        this.addButton('math', '行内公式', '行内公式 $…$');
        this.addButton('blockmath', '块公式', '块公式 $$…$$');
        this.addSeparator('inline-sep');

        // ---- 链接 / 标题 ----
        this.addButton('link', '链接', '添加 / 移除链接');
        this.addButton('heading', '标题', '标题级别', true);
        this.addSeparator('link-sep');

        // ---- 导图拆分：子节点 / 兄弟节点两个常驻入口 ----
        this.addButton('split', '拆分为子节点', '把选中的文字拆到新的子节点');
        this.addButton(
            'split-sibling',
            '拆分为兄弟节点',
            '把选中的文字拆到同级的新节点'
        );
        // ---- 更多 ----
        this.addButton('more', '更多', '更多格式与操作', true);
        this.root.appendChild(this.row);

        // ---- 链接输入框 ----
        this.linkBar = document.createElement('div');
        this.linkBar.className = 'lwm-sel-linkbar';
        this.linkBar.dataset.open = 'false';
        this.linkInput = document.createElement('input');
        this.linkInput.type = 'text';
        this.linkInput.placeholder = 'https://…';
        this.linkInput.setAttribute('aria-label', '链接地址');
        this.linkInput.spellcheck = false;
        this.linkBar.appendChild(this.linkInput);
        this.linkBar.appendChild(
            this.createTextButton('link-apply', '确定', '应用链接 (Enter)', true)
        );
        this.linkBar.appendChild(
            this.createTextButton('link-remove', '移除', '移除链接')
        );
        this.linkBar.appendChild(
            this.createTextButton('link-cancel', '取消', '取消 (Esc)')
        );
        this.root.appendChild(this.linkBar);

        // ---- 标题二级菜单 ----
        this.headingPopup = this.createPopup('heading');
        this.addHeadingItem(0, '正文');
        for (let level = 1; level <= 6; level += 1) {
            this.addHeadingItem(level, `H${level}`);
        }
        this.root.appendChild(this.headingPopup);

        // ---- 更多菜单 ----
        this.morePopup = this.createPopup('more');
        this.addMenuItem('quote', '引用', 'quote', '引用块');
        this.addMenuItem('bullet', '无序列表', 'bullet', '无序列表');
        this.addMenuItem('ordered', '有序列表', 'ordered', '有序列表');
        this.addMenuItem('task', '任务列表', 'task', '任务列表');
        this.addMenuItem('codeblock', '代码块', 'codeblock', '代码块');
        this.addMenuItem('divider', '分隔线', 'divider', '分隔线');
        this.addMenuItem('clear', '清除格式', 'clear', '清除行内格式');
        this.addMenuItem('copy', '复制为 Markdown', 'copy', '复制选中的 Markdown');
        this.addMenuItem('undo', '撤销', 'undo', '撤销');
        this.addMenuItem('redo', '重做', 'redo', '重做');
        this.hint = document.createElement('div');
        this.hint.className = 'lwm-sel-hint';
        this.morePopup.appendChild(this.hint);
        this.root.appendChild(this.morePopup);

        document.body.appendChild(this.root);

        this.installEvents();
    }

    // -------------------------------------------------------------------------
    // DOM 构建
    // -------------------------------------------------------------------------

    /**
     * 创建一个图标按钮。
     */
    private addButton(
        action: string,
        label: string,
        title: string,
        withCaret = false
    ): HTMLButtonElement {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'lwm-sel-btn';
        button.dataset.action = action;
        button.dataset.title = title;
        button.setAttribute('aria-label', label);
        button.setAttribute('aria-pressed', 'false');
        button.title = title;
        button.innerHTML = this.iconMarkup(action);
        if (withCaret) {
            const caret = document.createElement('span');
            caret.className = 'lwm-sel-caret';
            caret.textContent = '▾';
            caret.setAttribute('aria-hidden', 'true');
            button.appendChild(caret);
        }
        this.row.appendChild(button);
        this.buttons.set(action, button);
        return button;
    }

    /**
     * 分隔线；按模式显隐。
     */
    private addSeparator(key: string): void {
        const separator = document.createElement('div');
        separator.className = 'lwm-sel-sep';
        separator.dataset.sep = key;
        this.row.appendChild(separator);
    }

    /**
     * 链接输入框里的文字按钮。
     */
    private createTextButton(
        action: string,
        label: string,
        title: string,
        primary = false
    ): HTMLButtonElement {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'lwm-sel-textbtn';
        button.dataset.action = action;
        button.dataset.title = title;
        button.title = title;
        button.textContent = label;
        if (primary) button.dataset.primary = 'true';
        this.buttons.set(action, button);
        return button;
    }

    /**
     * 创建二级菜单容器。
     */
    private createPopup(kind: PopupKind): HTMLDivElement {
        const popup = document.createElement('div');
        popup.className = 'lwm-sel-popup';
        popup.dataset.popup = kind;
        popup.dataset.open = 'false';
        popup.setAttribute('role', 'menu');
        return popup;
    }

    /**
     * 标题菜单项。
     */
    private addHeadingItem(level: number, label: string): void {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'lwm-sel-menu-item';
        button.dataset.action = `heading-${level}`;
        button.dataset.title = level === 0 ? '正文（移除标题）' : `设为 ${label} 标题`;
        button.title = button.dataset.title;
        button.setAttribute('role', 'menuitemradio');
        button.textContent = label;
        const check = document.createElement('span');
        check.className = 'lwm-sel-check';
        check.textContent = '✓';
        check.setAttribute('aria-hidden', 'true');
        button.appendChild(check);
        this.headingPopup.appendChild(button);
        this.menuItems.set(`heading-${level}`, button);
    }

    /**
     * 更多菜单项。
     */
    private addMenuItem(
        action: string,
        label: string,
        icon: string,
        title: string
    ): void {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'lwm-sel-menu-item';
        button.dataset.action = action;
        button.dataset.title = title;
        button.title = title;
        button.innerHTML = `${this.iconMarkup(icon)}<span>${label}</span>`;
        const check = document.createElement('span');
        check.className = 'lwm-sel-check';
        check.textContent = '✓';
        check.setAttribute('aria-hidden', 'true');
        button.appendChild(check);
        this.morePopup.appendChild(button);
        this.menuItems.set(action, button);
    }

    /**
     * 图标 SVG。
     */
    private iconMarkup(name: string): string {
        const path = ICONS[name] ?? '';
        return (
            '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" ' +
            `stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" ` +
            `aria-hidden="true">${path}</svg>`
        );
    }

    // -------------------------------------------------------------------------
    // 事件
    // -------------------------------------------------------------------------

    /**
     * 安装全局监听。
     */
    private installEvents(): void {
        // mousedown 一律 preventDefault：保住编辑器的选区与焦点。
        // 链接输入框例外 —— 它必须拿到焦点才能输入。
        this.root.addEventListener('mousedown', (event) => {
            const target = event.target as Element | null;
            if (target?.closest('.lwm-sel-linkbar input')) return;
            event.preventDefault();
            event.stopPropagation();
        });
        this.root.addEventListener('pointerdown', (event) => {
            event.stopPropagation();
        });
        this.root.addEventListener('click', this.onRootClick);
        this.root.addEventListener('keydown', this.onRootKeyDown);

        // 悬停展开二级菜单（点击也能开）
        for (const action of ['heading', 'more'] as const) {
            const button = this.buttons.get(action);
            if (!button) continue;
            button.addEventListener('pointerenter', () => {
                this.scheduleHover(action);
            });
            button.addEventListener('pointerleave', () => {
                this.cancelHover();
            });
        }
        this.root.addEventListener('pointerleave', () => {
            if (!this.openPopup) return;
            this.closeTimer = window.setTimeout(() => {
                this.closeTimer = null;
                this.closePopup();
            }, 140);
        });
        this.root.addEventListener('pointerenter', () => {
            if (this.closeTimer !== null) {
                window.clearTimeout(this.closeTimer);
                this.closeTimer = null;
            }
        });

        // 链接输入框
        this.linkInput.addEventListener('keydown', (event) => {
            event.stopPropagation();
            if (event.key === 'Enter') {
                event.preventDefault();
                this.applyLinkFromInput();
            } else if (event.key === 'Escape') {
                event.preventDefault();
                this.cancelLink();
            }
        });

        // 选区变化：80ms 防抖，拖选时不闪
        document.addEventListener('selectionchange', this.onSelectionChange);
        document.addEventListener('mousedown', this.onDocumentPointerDown, true);
        document.addEventListener('focusin', this.onFocusChange);
        document.addEventListener('focusout', this.onFocusChange);
        document.addEventListener('keydown', this.onDocumentKeyDown, true);
        // 快捷键执行格式（Ctrl+B 等）不一定改变 DOM 选区，
        // 但按钮高亮要跟着变；keyup 时统一补一次刷新
        document.addEventListener('keyup', this.onKeyUp, true);
        document.addEventListener('compositionstart', this.onCompositionStart);
        document.addEventListener('compositionend', this.onCompositionEnd);
        document.addEventListener('scroll', this.onScroll, true);
        window.addEventListener('resize', this.onScroll);
        window.addEventListener('blur', this.hide);
    }

    /**
     * 点击工具栏（事件委托）。
     */
    private readonly onRootClick = (event: MouseEvent): void => {
        const target = event.target as Element | null;
        // 链接输入框：不要抢它的默认行为（光标落点、选择文字）
        if (target?.closest('.lwm-sel-linkbar input')) return;
        event.preventDefault();
        event.stopPropagation();
        const button = target?.closest<HTMLButtonElement>('[data-action]');
        if (!button || button.disabled) return;
        const action = button.dataset.action;
        if (!action) return;

        // 链接输入框开着时点了别的按钮：先放弃这次链接编辑，
        // 免得输入框一直占着（它会冻结工具栏刷新）
        if (
            this.linkCapture &&
            action !== 'link-apply' &&
            action !== 'link-remove' &&
            action !== 'link-cancel'
        ) {
            this.cancelLink(false);
        }

        if (action === 'more' || action === 'heading') {
            this.togglePopup(action);
            return;
        }
        if (action.startsWith('heading-')) {
            this.runHeading(Number(action.slice('heading-'.length)));
            return;
        }
        if (action === 'link') {
            this.openLink();
            return;
        }
        if (action === 'link-apply') {
            this.applyLinkFromInput();
            return;
        }
        if (action === 'link-remove') {
            this.removeLinkFromInput();
            return;
        }
        if (action === 'link-cancel') {
            this.cancelLink();
            return;
        }
        if (action === 'split' || action === 'split-sibling') {
            const target = this.target;
            if (!target || !target.canSplit()) return;
            target.onSplit(action === 'split' ? 'child' : 'sibling');
            return;
        }
        if (
            action === 'bold' ||
            action === 'italic' ||
            action === 'strike' ||
            action === 'code' ||
            action === 'math' ||
            action === 'blockmath'
        ) {
            this.runInlineAction(action);
            return;
        }
        this.runAction(action);
    };

    /**
     * 工具栏里的键盘：方向键移动焦点，Esc 收菜单 / 关工具栏。
     */
    private readonly onRootKeyDown = (event: KeyboardEvent): void => {
        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            if (this.openPopup) this.closePopup();
            else if (this.linkCapture) this.cancelLink();
            else {
                this.restoreEditorFocus();
                this.hide();
            }
            return;
        }
        // 方向键在可用的顶层按钮之间移动（Tab 会撞上编辑器自己的缩进键位）
        if (
            event.key === 'ArrowLeft' ||
            event.key === 'ArrowRight' ||
            event.key === 'Home' ||
            event.key === 'End'
        ) {
            const target = event.target;
            if (!(target instanceof HTMLButtonElement)) return;
            const buttons = Array.from(
                this.row.querySelectorAll<HTMLButtonElement>('.lwm-sel-btn')
            ).filter((button) => !button.disabled && button.style.display !== 'none');
            const current = buttons.indexOf(target);
            if (current < 0) return;
            let next = current;
            if (event.key === 'ArrowLeft') next = current - 1;
            else if (event.key === 'ArrowRight') next = current + 1;
            else if (event.key === 'Home') next = 0;
            else next = buttons.length - 1;
            next = Math.max(0, Math.min(buttons.length - 1, next));
            event.preventDefault();
            event.stopPropagation();
            buttons[next]?.focus();
        }
    };

    /**
     * 把焦点放回编辑器（关闭工具栏 / 键盘操作结束时）。
     */
    private restoreEditorFocus(): void {
        const view = this.target?.view;
        if (view && view.dom.isConnected) view.focus();
    }

    /**
     * 键盘入口：把焦点送进工具栏的第一个可用按钮。
     */
    private focusToolbar(): void {
        const buttons = Array.from(
            this.row.querySelectorAll<HTMLButtonElement>('.lwm-sel-btn')
        ).filter((button) => !button.disabled && button.style.display !== 'none');
        buttons[0]?.focus();
    }

    /**
     * 全局 Esc / Alt+F10：只在自己可见时接管，避免抢搜索框等控件的键位。
     */
    private readonly onDocumentKeyDown = (event: KeyboardEvent): void => {
        if (!this.visible) return;
        // Alt+F10：无障碍入口，焦点进入工具栏后可用方向键 + Enter 操作
        if (event.altKey && event.key === 'F10') {
            event.preventDefault();
            event.stopPropagation();
            this.focusToolbar();
            return;
        }
        if (event.key !== 'Escape') return;
        // 链接输入框 / 工具栏自己的 keydown 已经处理
        const target = event.target as Element | null;
        if (target?.closest('.lwm-sel-toolbar')) return;
        if (this.linkCapture) {
            this.cancelLink();
        } else {
            this.hide();
        }
    };

    /**
     * 键盘操作后补一次刷新（格式快捷键可能不改变选区）。
     */
    private readonly onKeyUp = (): void => {
        if (!this.visible || this.linkCapture || this.composing) return;
        this.scheduleRefresh(60);
    };

    /**
     * 选区变化 → 防抖刷新。
     */
    private readonly onSelectionChange = (): void => {
        if (this.linkCapture || this.composing) return;
        this.scheduleRefresh(80);
    };

    /**
     * 焦点变化 → 编辑器失焦时收起。点击工具栏按钮不会改变焦点
     * （mousedown 已 preventDefault），所以这里不会误收。
     */
    private readonly onFocusChange = (): void => {
        if (this.linkCapture) return;
        this.scheduleRefresh(30);
    };

    /**
     * 点击工具栏外部：收起（同时放弃未应用的链接输入）。
     */
    private readonly onDocumentPointerDown = (event: MouseEvent): void => {
        const target = event.target;
        if (target instanceof Node && this.root.contains(target)) return;
        // 在工具栏外面按下 = 新一轮选字手势，块级操作的抑制立即作废
        // （工具栏此时可能已经被块级操作收起了，所以不能只在 visible 时清）
        this.suppressKey = null;
        if (!this.visible) return;
        if (this.linkCapture) this.cancelLink(false);
        this.hide();
    };

    /**
     * 输入法组合开始：收起工具栏，组合期间不跟着候选框跳。
     */
    private readonly onCompositionStart = (event: Event): void => {
        // 链接输入框里的输入法组合不关工具栏
        const target = event.target;
        if (target instanceof Node && this.root.contains(target)) return;
        this.composing = true;
        this.hide();
    };

    /**
     * 输入法组合结束：恢复显示。
     */
    private readonly onCompositionEnd = (event: Event): void => {
        const target = event.target;
        if (target instanceof Node && this.root.contains(target)) return;
        this.composing = false;
        this.scheduleRefresh(60);
    };

    /**
     * 滚动 / 缩放：只重定位，不做防抖（拖滚动条时跟手）。
     */
    private readonly onScroll = (): void => {
        if (!this.visible || this.linkCapture) return;
        if (this.rafId !== null) return;
        this.rafId = requestAnimationFrame(() => {
            this.rafId = null;
            // 滚动只改坐标，不改选区：只重定位，不重算语法树 / 三态
            if (!this.position()) this.hide();
        });
    };

    // -------------------------------------------------------------------------
    // 刷新 / 定位
    // -------------------------------------------------------------------------

    /**
     * 立即刷新（设置变化 / 模式切换后由宿主调用）。
     */
    public refresh(): void {
        this.clearRefreshTimer();
        this.doRefresh();
    }

    /**
     * 防抖刷新。
     */
    public scheduleRefresh(delay = 80): void {
        if (this.refreshTimer !== null) return;
        this.refreshTimer = window.setTimeout(() => {
            this.refreshTimer = null;
            this.doRefresh();
        }, delay);
    }

    /** 清掉待执行的防抖刷新。 */
    private clearRefreshTimer(): void {
        if (this.refreshTimer !== null) {
            window.clearTimeout(this.refreshTimer);
            this.refreshTimer = null;
        }
        if (this.rafId !== null) {
            cancelAnimationFrame(this.rafId);
            this.rafId = null;
        }
    }

    /** 选区键：文档规模 + 选区位置（文档一变就失效，避免压住新内容）。 */
    private makeSelectionKey(view: EditorView): string {
        const selection = view.state.selection.main;
        return `${view.state.doc.length}:${view.state.doc.lines}:${selection.from}:${selection.to}`;
    }

    /** 记下「当前选区」，块级操作后不再为它弹工具栏。 */
    private suppressCurrentSelection(): void {
        const view = this.target?.view;
        if (view) this.suppressKey = this.makeSelectionKey(view);
    }

    /**
     * 隐藏工具栏（模式切换、文档重建、设置关闭时调用）。
     */
    public readonly hide = (): void => {
        this.closePopup();
        this.clearRefreshTimer();
        if (!this.visible) return;
        // 焦点还在工具栏里的按钮 / 输入框上时，关掉前把焦点还给编辑器
        if (this.root.contains(document.activeElement)) {
            this.restoreEditorFocus();
        }
        // 链接输入框没提交就关工具栏（切模式 / 点外部）时一并放弃，
        // 否则 linkCapture 会把后续刷新永久冻结
        if (this.linkCapture) {
            this.linkCapture = null;
            this.linkBar.dataset.open = 'false';
            this.linkInput.value = '';
        }
        this.visible = false;
        this.target = null;
        this.context = null;
        this.root.dataset.visible = 'false';
        this.root.setAttribute('aria-hidden', 'true');
        // position() 会写 inline display；这里必须一起收回，否则 CSS 的
        // [data-visible='false'] 压不过 inline style，工具栏看起来没消失
        this.root.style.display = 'none';
    };

    /**
     * 真正计算状态并更新 DOM。
     */
    private doRefresh(): void {
        if (this.linkCapture) return;
        if (!this.options.isEnabled()) {
            this.hide();
            return;
        }
        const target = this.options.resolveTarget();
        if (!target || !target.view.dom.isConnected) {
            this.hide();
            return;
        }
        const view = target.view;
        const selection = view.state.selection.main;

        // 空选区 / 输入法组合 / 编辑器没焦点：不显示
        if (selection.empty || view.composing || this.composing) {
            // 选区收起来过，下一次重新选同一段也应该正常弹出
            if (selection.empty) this.suppressKey = null;
            this.hide();
            return;
        }
        // 键盘焦点可能在工具栏按钮上（Alt+F10 / 方向键导航），
        // 这时编辑器不是 activeElement，但选区仍然有效
        const toolbarFocused = this.root.contains(document.activeElement);
        if (!editorHasFocus(view) && !toolbarFocused) {
            this.hide();
            return;
        }

        this.target = target;
        const selectionKey = this.makeSelectionKey(view);
        if (this.suppressKey === selectionKey) {
            this.hide();
            return;
        }
        this.suppressKey = null;
        this.context = getSelectionFormatContext(view);
        this.renderState();

        if (!this.position()) {
            this.hide();
            return;
        }
        // 位置确定后再让已打开的二级菜单重新贴合（popup 的宽度依赖
        // 工具栏已经显示出来，否则 offsetWidth 全是 0）
        this.openPopupInPosition();
        this.visible = true;
        this.root.dataset.visible = 'true';
        this.root.setAttribute('aria-hidden', 'false');
    }

    /**
     * 调试快照（无头探针用）：当前目标、选区与最后一次三态。
     */
    public debugState(): Record<string, unknown> {
        const view = this.target?.view;
        return {
            visible: this.visible,
            mode: this.target?.mode ?? null,
            allowInline: this.target?.allowInline ?? null,
            allowBlockOps: this.target?.allowBlockOps ?? null,
            selection: view
                ? {
                      from: view.state.selection.main.from,
                      to: view.state.selection.main.to,
                  }
                : null,
            context: this.context,
        };
    }

    /**
     * 把三态写回按钮。
     */
    private renderState(): void {
        const target = this.target;
        const context = this.context;
        if (!target || !context) return;

        const readOnly = context.readOnly;
        const inlineOk =
            target.allowInline &&
            !readOnly &&
            !context.multiLine &&
            !context.inInertBlock;
        // 代码块 / front matter 里块级改写同样会破坏结构，一并禁用
        const blockOk = target.allowBlockOps && !readOnly && !context.inInertBlock;
        const headingOk = blockOk && !context.multiLine;
        const linkOk =
            target.allowLinkEditing &&
            !readOnly &&
            !context.multiLine &&
            !context.inInertBlock;

        const inlineKinds: InlineFormatKind[] = ['bold', 'italic', 'strike', 'code', 'math'];
        for (const kind of inlineKinds) {
            this.setButton(kind, context.inline[kind], !inlineOk);
        }
        // 块公式的三态按选区首尾行是否带 $$ 粗判
        this.setButton('blockmath', context.blockMath, !blockOk);
        this.setButton('link', context.inLink ? 'active' : 'off', !linkOk);
        this.setButton(
            'heading',
            context.heading.state,
            !headingOk
        );

        // 不支持的按钮直接收起（mini-CM 里链接 / 标题 / 块公式没有意义），
        // 分隔线也跟着隐显，免得出现悬空的两条竖线
        const blockMathButton = this.buttons.get('blockmath');
        if (blockMathButton) blockMathButton.style.display = target.allowBlockOps ? '' : 'none';
        const linkButton = this.buttons.get('link');
        if (linkButton) {
            linkButton.style.display = target.allowLinkEditing ? '' : 'none';
        }
        const headingButton = this.buttons.get('heading');
        if (headingButton) {
            headingButton.style.display = target.allowBlockOps ? '' : 'none';
        }
        const inlineSep = this.row.querySelector<HTMLElement>('[data-sep="inline-sep"]');
        if (inlineSep) inlineSep.style.display = target.allowBlockOps ? '' : 'none';
        const linkSep = this.row.querySelector<HTMLElement>('[data-sep="link-sep"]');
        if (linkSep) {
            linkSep.style.display =
                target.allowBlockOps ||
                target.allowLinkEditing ||
                target.showSplit
                    ? ''
                    : 'none';
        }

        // 只在导图模式显示「拆分」（两个按钮同显同隐，一起跟着选区快照启用）
        for (const [action, title] of [
            ['split', '把选中的文字拆到新的子节点'],
            ['split-sibling', '把选中的文字拆到同级的新节点'],
        ] as const) {
            const button = this.buttons.get(action);
            if (!button) continue;
            button.style.display = target.showSplit ? '' : 'none';
            const canSplit = target.showSplit && target.canSplit();
            button.disabled = !canSplit;
            button.title = canSplit ? title : '先在节点里选中一段文字';
        }

        // 更多菜单项
        const blockStates: Record<string, 'off' | 'active' | 'mixed'> = {
            quote: context.block.quote,
            bullet: context.block.bullet,
            ordered: context.block.ordered,
            task: context.block.task,
        };
        for (const [action, state] of Object.entries(blockStates)) {
            this.setMenuItem(action, state, !blockOk);
        }
        this.setMenuItem('codeblock', 'off', !blockOk);
        this.setMenuItem('divider', 'off', !blockOk);
        this.setMenuItem(
            'clear',
            'off',
            readOnly || context.inInertBlock || !target.allowInline
        );
        this.setMenuItem('copy', 'off', false);
        this.setMenuItem('undo', 'off', readOnly);
        this.setMenuItem('redo', 'off', readOnly);

        // 标题菜单的当前级别；正文（没有标题）也打勾
        for (let level = 0; level <= 6; level += 1) {
            const item = this.menuItems.get(`heading-${level}`);
            if (!item) continue;
            const active =
                level === 0
                    ? context.heading.state === 'off'
                    : context.heading.state === 'active' &&
                      context.heading.level === level;
            item.dataset.state = active ? 'active' : 'off';
            item.setAttribute('aria-checked', active ? 'true' : 'false');
            item.disabled = !headingOk;
        }

        this.hint.textContent = `已选 ${context.chars} 个字符 · ${context.lines} 行`;

        // 阅读模式下写操作全部变灰，Tooltip 说明原因
        for (const button of [...this.buttons.values(), ...this.menuItems.values()]) {
            const base = button.dataset.title;
            if (!base) continue;
            if (button.disabled && readOnly) {
                button.title = `${base} · 当前为只读视图`;
            } else {
                button.title = base;
            }
        }
    }

    /**
     * 设置按钮三态 / 禁用态。
     */
    private setButton(
        action: string,
        state: 'off' | 'active' | 'mixed',
        disabled: boolean
    ): void {
        const button = this.buttons.get(action);
        if (!button) return;
        button.dataset.state = state;
        button.setAttribute('aria-pressed', state === 'off' ? 'false' : 'true');
        button.disabled = disabled;
    }

    /**
     * 设置菜单项三态 / 禁用态。
     */
    private setMenuItem(
        action: string,
        state: 'off' | 'active' | 'mixed',
        disabled: boolean
    ): void {
        const item = this.menuItems.get(action);
        if (!item) return;
        item.dataset.state = state;
        item.setAttribute('aria-checked', state === 'active' ? 'true' : 'false');
        item.disabled = disabled;
    }

    /**
     * 按选区坐标摆放工具栏。
     *
     * @returns 选区已经滚出视口时返回 false（调用方收起工具栏）
     */
    private position(): boolean {
        const view = this.target?.view;
        if (!view) return false;
        const state = view.state;
        const selection = state.selection.main;
        const start = view.coordsAtPos(selection.from);
        if (!start) return false;

        // 选区完全在视口外：收起
        if (
            start.bottom < 0 ||
            start.top > window.innerHeight ||
            start.right < 0 ||
            start.left > window.innerWidth
        ) {
            return false;
        }

        const firstLine = state.doc.lineAt(selection.from);
        const lastLine = state.doc.lineAt(selection.to);
        // 单行选区量到选区终点；多行选区只按第一行居中（避免横跨整页）
        const endPos = firstLine.number === lastLine.number ? selection.to : firstLine.to;
        const end = view.coordsAtPos(endPos) ?? start;
        const left = Math.min(start.left, end.left);
        const right = Math.max(start.right, end.right);

        // 先显示再量尺寸（不同模式的按钮数量不同）
        this.root.style.visibility = 'hidden';
        this.root.style.display = 'flex';
        const width = this.root.offsetWidth;
        const height = this.root.offsetHeight;

        const center = (left + right) / 2;
        let x = center - width / 2;
        x = Math.max(6, Math.min(x, window.innerWidth - width - 6));

        // 默认贴选区上方；上方放不下就翻到下方
        let y = start.top - height - 8;
        if (y < 6) y = start.bottom + 8;
        y = Math.max(6, Math.min(y, window.innerHeight - height - 6));

        this.root.style.left = `${Math.round(x)}px`;
        this.root.style.top = `${Math.round(y)}px`;
        this.root.style.visibility = 'visible';
        return true;
    }

    // -------------------------------------------------------------------------
    // 二级菜单
    // -------------------------------------------------------------------------

    /**
     * 悬停 150ms 后展开。
     */
    private scheduleHover(kind: PopupKind): void {
        this.cancelHover();
        this.hoverTimer = window.setTimeout(() => {
            this.hoverTimer = null;
            this.showPopup(kind);
        }, 150);
    }

    /**
     * 取消待展开的悬停计时。
     */
    private cancelHover(): void {
        if (this.hoverTimer !== null) {
            window.clearTimeout(this.hoverTimer);
            this.hoverTimer = null;
        }
    }

    /**
     * 点击切换二级菜单。
     */
    private togglePopup(kind: PopupKind): void {
        if (this.openPopup === kind) {
            this.closePopup();
            return;
        }
        this.showPopup(kind);
    }

    /**
     * 展开二级菜单并贴着按钮定位。
     */
    private showPopup(kind: PopupKind): void {
        this.cancelHover();
        this.closePopup();
        const popup = kind === 'heading' ? this.headingPopup : this.morePopup;
        const button = this.buttons.get(kind);
        popup.dataset.open = 'true';
        popup.style.visibility = 'hidden';
        popup.style.display = 'block';
        popup.style.left = '0px';

        // 量一次，右侧放不下就往左挪
        const buttonLeft = button?.offsetLeft ?? 0;
        const popupWidth = popup.offsetWidth;
        const toolbarWidth = this.root.offsetWidth;
        const maxLeft = Math.max(0, toolbarWidth - popupWidth);
        popup.style.left = `${Math.max(0, Math.min(buttonLeft, maxLeft))}px`;
        popup.style.visibility = 'visible';
        this.openPopup = kind;
        if (button) button.dataset.popupOpen = 'true';
    }

    /**
     * 收起二级菜单。
     */
    private closePopup(): void {
        if (this.hoverTimer !== null) {
            window.clearTimeout(this.hoverTimer);
            this.hoverTimer = null;
        }
        if (this.closeTimer !== null) {
            window.clearTimeout(this.closeTimer);
            this.closeTimer = null;
        }
        for (const popup of [this.headingPopup, this.morePopup]) {
            popup.dataset.open = 'false';
            popup.style.display = 'none';
        }
        for (const action of ['heading', 'more']) {
            delete this.buttons.get(action)?.dataset.popupOpen;
        }
        this.openPopup = null;
    }

    /**
     * 工具栏位置变化后，已打开的二级菜单重新贴合。
     */
    private openPopupInPosition(): void {
        if (this.openPopup) this.showPopup(this.openPopup);
    }

    // -------------------------------------------------------------------------
    // 动作
    // -------------------------------------------------------------------------

    /**
     * 块级 / 通用动作。
     */
    private runAction(action: string): void {
        const target = this.target;
        if (!target) return;
        const view = target.view;
        switch (action) {
            case 'quote':
            case 'bullet':
            case 'ordered':
            case 'task':
                toggleLinePrefix(view, action as BlockFormatKind);
                break;
            case 'codeblock':
                toggleCodeBlock(view);
                break;
            case 'divider':
                insertDivider(view);
                break;
            case 'clear':
                clearInlineFormat(view);
                break;
            case 'copy': {
                const selection = view.state.selection.main;
                const text = view.state.sliceDoc(selection.from, selection.to);
                if (text) this.options.onCopy(text);
                break;
            }
            case 'copy-path': {
                const selection = view.state.selection.main;
                const text = view.state.sliceDoc(selection.from, selection.to);
                if (text) this.options.onCopyWithPath(text);
                break;
            }
            case 'undo':
                undo(view);
                break;
            case 'redo':
                redo(view);
                break;
            default:
                break;
        }
        // 复制 / 撤销重做 / 清除格式后工具栏保持；块级操作后收起
        if (
            action === 'copy' ||
            action === 'copy-path' ||
            action === 'undo' ||
            action === 'redo' ||
            action === 'clear'
        ) {
            this.closePopup();
            this.scheduleRefresh(20);
            return;
        }
        this.closePopup();
        // 块级操作（引用 / 列表 / 代码块 / 分隔线）后收起，并压住
        // 操作后映射出来的同一个选区，等用户重新选字再出现
        this.suppressCurrentSelection();
        this.hide();
    }

    /**
     * 行内格式按钮（含块公式）。
     */
    private runInlineAction(action: string): void {
        const target = this.target;
        if (!target) return;
        const view = target.view;
        if (action === 'blockmath') {
            // 块公式会改块结构（两侧各加一行 $$），按块级操作处理：收起工具栏
            toggleBlockMath(view);
            this.closePopup();
            this.suppressCurrentSelection();
            this.hide();
            return;
        }
        applyInlineFormat(view, action as InlineFormatKind);
        // 行内格式执行后选区仍在，刷新高亮与位置
        this.scheduleRefresh(20);
    }

    /**
     * 设置标题级别。
     */
    private runHeading(level: number): void {
        const target = this.target;
        if (!target) return;
        applyHeading(target.view, level);
        this.closePopup();
        this.suppressCurrentSelection();
        this.hide();
    }

    /**
     * 打开链接输入框。
     */
    private openLink(): void {
        const target = this.target;
        if (!target) return;
        const view = target.view;
        const selection = view.state.selection.main;
        this.linkCapture = {
            view,
            doc: stateDoc(view),
            from: selection.from,
            to: selection.to,
        };
        this.linkInput.value = this.context?.linkUrl ?? '';
        this.linkBar.dataset.open = 'true';
        // 先量再定位：输入框让工具栏变高，上面的位置要重新算
        this.position();
        this.linkInput.focus();
        this.linkInput.select();
    }

    /**
     * 应用链接输入框的内容。
     */
    private applyLinkFromInput(): void {
        const capture = this.linkCapture;
        if (!capture) return;
        const view = capture.view;
        if (!view.dom.isConnected || stateDoc(view) !== capture.doc) {
            this.cancelLink();
            return;
        }
        try {
            applyLink(view, capture.from, capture.to, this.linkInput.value);
        } finally {
            this.closeLinkBar();
            view.focus();
            this.scheduleRefresh(20);
        }
    }

    /**
     * 移除选区所在的链接。
     */
    private removeLinkFromInput(): void {
        const capture = this.linkCapture;
        if (!capture) return;
        const view = capture.view;
        if (!view.dom.isConnected || stateDoc(view) !== capture.doc) {
            this.cancelLink();
            return;
        }
        try {
            applyLink(view, capture.from, capture.to, '');
        } finally {
            this.closeLinkBar();
            view.focus();
            this.scheduleRefresh(20);
        }
    }

    /**
     * 关闭链接输入框（放弃本次编辑）。
     *
     * @param restoreFocus - 是否把焦点还给编辑器（点外部关闭时不必抢焦点）
     */
    private cancelLink(restoreFocus = true): void {
        const capture = this.linkCapture;
        this.closeLinkBar();
        if (restoreFocus && capture && capture.view.dom.isConnected) {
            capture.view.focus();
        }
        this.scheduleRefresh(20);
    }

    /**
     * 收起链接输入条。
     */
    private closeLinkBar(): void {
        this.linkCapture = null;
        this.linkBar.dataset.open = 'false';
        this.linkInput.value = '';
        this.closePopup();
    }
}

/** 取当前文档对象（用于判断输入链接期间文档有没有被改过）。 */
function stateDoc(view: EditorView): Text {
    return view.state.doc;
}

/**
 * 编辑器是否真的持有焦点。
 *
 * 不能只看 view.hasFocus：只读视图（viewer）里 CM 的 mousedown 处理器把
 * 焦点放在外层 .cm-editor 上，contentDOM 不是 focused，但用户确实在
 * 选文字；只读模式的工具栏不能因此消失。反过来，搜索面板 / 表单控件
 * 获得焦点时也不算在编辑正文。
 */
function editorHasFocus(view: EditorView): boolean {
    if (view.hasFocus) return true;
    const active = document.activeElement;
    if (!(active instanceof Element) || !view.dom.contains(active)) return false;
    if (
        active.closest(
            '.cm-search, input, textarea, select, button, [role="textbox"]'
        )
    ) {
        return false;
    }
    return (
        active === view.dom ||
        active === view.contentDOM ||
        view.contentDOM.contains(active)
    );
}
