/**
 * MindMapApp 协作模块（从 mindmapApp.ts 拆出）：右键菜单（含表格菜单）+ 导图导出入口。
 *
 * 全部是原 MindMapApp 方法，this 换成第一参数 app；跨模块调用走 app 上的薄包装方法。
 *
 * @module webview/mindmap/app/appMenus
 */

import type { MindMapApp } from '../mindmapApp.js';
import { cellAt } from '../../codemirror/extensions/livePreview/table/tableCellSelection.js';
import { runTableCommand } from '../../codemirror/extensions/livePreview/table/tableCommands.js';
import type { TableCommand } from '../../codemirror/extensions/livePreview/table/tableCommands.js';
import {
    nearestCellPosByX as nearestCellPosInView,
    tablePosAtEvent as tablePosAtEventInView,
} from '../../codemirror/extensions/livePreview/table/tablePointer.js';
import { TABLE_MENU_ITEMS } from '../../editing/editorContextMenu.js';
import {
    createContextMenu as createStyledContextMenu,
    MENU_ICONS,
    type ContextMenuItem,
} from '../../editing/contextMenu.js';
import { MODE_SWITCH_ITEMS } from '../../editing/modeSwitchMenu.js';
import { findNodeByUid } from '.././edit/shared.js';
import { renameNode } from '.././edit/rename.js';
import { rasterizeSvg, toPdfDataUrl, toPngDataUrl } from '.././engine/export.js';
import type { NodeDisplay } from '.././miniCm.js';
import type { EditorView } from '@codemirror/view';


// ==================================================================
// 右键菜单 / 导出
// ==================================================================

/** 创建全局右键菜单（导出 / 适应画布 / 全部展开）。 */
export function createContextMenu(app: MindMapApp) : void {
    app.container.addEventListener('contextmenu', app.onContainerContextMenu);
    document.addEventListener('click', app.onDocumentClick);
    // 捕获阶段先于 mini-CM：菜单打开时方向键 / Enter 不能被编辑器吃掉。
    document.addEventListener('keydown', app.onDocumentKeyDown, true);
    window.addEventListener('blur', app.onWindowBlur);
}


/** 空 label 在共享菜单里就是一条分隔线。 */
const DIVIDER: ContextMenuItem = { label: '' };

/** 节点标题：取节点文本首行，去掉标题 / 列表标记，过长截断。 */
function nodeTitleOf(app: MindMapApp, uid: string | null): string | null {
    if (!uid || !app.currentTree) return null;
    const found = findNodeByUid(app.currentTree, uid);
    if (!found) return null;
    const firstLine = (found.node.data.text.split('\n')[0] ?? '').trim();
    const clean = firstLine
        .replace(/^#{1,6}\s+/, '')
        .replace(/^(?:[-*+]|\d+\.)\s+/, '')
        .trim();
    if (!clean) return null;
    return clean.length > 24 ? `${clean.slice(0, 24)}…` : clean;
}

/** 树里的节点总数（没选中节点时头部显示「N 个节点」）。 */
function countNodes(app: MindMapApp): number {
    if (!app.currentTree) return 0;
    let count = 0;
    const walk = (node: typeof app.currentTree): void => {
        if (!node) return;
        count += 1;
        node.children.forEach(walk);
    };
    walk(app.currentTree);
    return count;
}

/**
 * 打开右键菜单（贴不住右下就往左/上翻，由共享组件负责）。
 *
 * @param event - contextmenu 事件
 * @param table - 落在表格格子时的上下文（点击表格项时再塞回 app）
 * @param nodeUid - 右键命中的节点（菜单据此显示节点组）
 */
export function openContextMenu(
    app: MindMapApp,
    event: MouseEvent,
    table: { uid: string; display: NodeDisplay } | null = null,
    nodeUid: string | null = null
) : void {
    app.closeContextMenu();
    // 本轮的表格上下文：菜单项点击时用它执行命令
    app.tableMenuContext = table;
    const title = nodeTitleOf(app, nodeUid);
    const total = countNodes(app);
    const pageLabel = title
        ? `思维导图 · ${title}`
        : total > 0 ? `思维导图 · ${total} 个节点` : '思维导图';

    // 点击叶子时共享组件会先 close 再 run。这里的 close 只摘 DOM，
    // 表格上下文留到动作执行完再复位 —— 否则临时显示实例先被刷新掉，
    // 增删行列就作用在一个已经销毁的 EditorView 上。
    const run = (action: () => void) => (): void => {
        try {
            action();
        } finally {
            app.closeContextMenu();
        }
    };

    const quick: ContextMenuItem[] = [
        {
            label: '撤销',
            icon: MENU_ICONS.undo,
            disabled: !app.options.onUndo,
            run: run(() => app.options.onUndo?.()),
        },
        {
            label: '重做',
            icon: MENU_ICONS.redo,
            disabled: !app.options.onRedo,
            run: run(() => app.options.onRedo?.()),
        },
        {
            label: '复制',
            icon: MENU_ICONS.copy,
            disabled: !app.selectedUid,
            run: run(() => void app.copySelection()),
        },
        {
            label: '粘贴',
            icon: MENU_ICONS.paste,
            disabled: !app.selectedUid,
            run: run(() => void app.pasteFromClipboard()),
        },
    ];

    const items: ContextMenuItem[] = [];
    const nodeItems: ContextMenuItem[] = [];
    const tableItems: ContextMenuItem[] = [];

    // 节点组：右键命中节点才有
    if (nodeUid) {
        const isRoot = nodeUid === '0';
        nodeItems.push(
            { label: '编辑节点', icon: MENU_ICONS.edit, shortcut: 'F2',
                run: run(() => app.startEdit(nodeUid)) },
            { label: '新建子节点', icon: MENU_ICONS.child, shortcut: 'Tab',
                run: run(() => app.addQuick('child')) },
            { label: '新建同级节点', icon: MENU_ICONS.sibling, shortcut: 'Enter',
                disabled: isRoot, run: run(() => app.addQuick('sibling')) },
            { label: '复制', icon: MENU_ICONS.copy, shortcut: 'Ctrl+C',
                run: run(() => void app.copySelection()) },
            { label: '剪切', icon: MENU_ICONS.cut, shortcut: 'Ctrl+X',
                disabled: isRoot, run: run(() => void app.cutSelection()) },
            { label: '粘贴', icon: MENU_ICONS.paste, shortcut: 'Ctrl+V',
                run: run(() => void app.pasteFromClipboard()) },
            { label: '定位到画布中心', icon: MENU_ICONS.center,
                run: run(() => app.canvas.centerOn(nodeUid)) },
            { label: '删除节点', icon: MENU_ICONS.trash, shortcut: 'Delete', danger: true,
                disabled: isRoot, run: run(() => app.deleteSelected()) },
            DIVIDER
        );
    }

    // 表格组：增删行列与 live 模式完全同一组菜单项（含顺序/文案）
    if (table) {
        tableItems.push(
            {
                label: '表格行列',
                icon: MENU_ICONS.table,
                children: TABLE_MENU_ITEMS.map(({ action, label }) => ({
                    label,
                    danger: action.startsWith('delete'),
                    run: run(() => {
                        app.tableMenuContext = table;
                        app.runTableMenuCommand(action);
                    }),
                })),
            },
            DIVIDER
        );
    }

    // 表格格子上右键时行列命令优先；普通节点菜单保持节点操作在前。
    items.push(...tableItems, ...nodeItems);

    // 视图组
    items.push(
        { label: '适应画布', icon: MENU_ICONS.fit, run: run(() => app.canvas.fit()) },
        { label: '展开全部', icon: MENU_ICONS.expand, run: run(() => app.expandAllNodes()) },
        { label: '搜索节点', icon: MENU_ICONS.search, shortcut: 'Ctrl+F',
            run: run(() => app.searchBar.open(false)) }
    );
    if (app.options.onSave) {
        items.push({ label: '保存文稿', icon: MENU_ICONS.save, shortcut: 'Ctrl+S',
            run: run(() => {
                app.commitEditSession();
                app.options.onSave?.(app.markdown);
            }) });
    }

    // 导出子菜单：宿主接了导出才显示
    if (app.options.onExport) {
        items.push(DIVIDER, {
            label: '导出',
            icon: MENU_ICONS.export,
            children: [
                { label: '导出 PNG', icon: MENU_ICONS.png,
                    run: run(() => void app.handleExport('png')) },
                { label: '导出 SVG', icon: MENU_ICONS.svg,
                    run: run(() => void app.handleExport('svg')) },
                { label: '导出 PDF', icon: MENU_ICONS.pdf,
                    run: run(() => void app.handleExport('pdf')) },
            ],
        });
    }

    // 底部：切换模式（导图这份菜单永远打勾在「思维导图」）
    if (app.options.onSwitchMode) {
        items.push(DIVIDER, {
            label: '切换模式',
            icon: MENU_ICONS.mode,
            children: MODE_SWITCH_ITEMS.map(({ mode, label }) => ({
                label,
                checked: mode === 'mindmap',
                run: run(() => {
                    if (mode !== 'mindmap') app.options.onSwitchMode?.(mode);
                }),
            })),
        });
    }

    app.contextMenuEl = createStyledContextMenu({
        host: document.body,
        x: event.clientX,
        y: event.clientY,
        pageLabel,
        quick,
        items,
        // 只摘 DOM：叶子点击时共享组件先 close 再 run，表格上下文要在 run 里复位
        close: () => removeMenuElement(app),
    });
}


/**
 * 关闭右键菜单。
 *
 * @param keepTableContext - true = 保留表格上下文（菜单项点击后由命令
 *        自己收尾）。默认 false：顺手刷新右键时被临时重建的显示实例。
 */
export function closeContextMenu(app: MindMapApp, keepTableContext = false) : void {
    removeMenuElement(app);
    if (keepTableContext) return;
    const table = app.tableMenuContext;
    app.tableMenuContext = null;
    // 编辑会话里的 display 不能动（refreshNode 会重建 DOM 打断输入）
    if (table && app.editSession?.uid !== table.uid) {
        // 右键把选区挪进了格子（表格 widget 会暂时变回源码），先复位
        table.display.resetSelection();
        app.canvas.refreshNode(table.uid, true);
    }
}

/** 只摘掉菜单 DOM（不碰表格上下文）。 */
function removeMenuElement(app: MindMapApp): void {
    app.contextMenuEl?.remove();
    app.contextMenuEl = null;
}


/**
 * 解析右键落点是否落在表格节点的某一格上。
 *
 * 与 live 模式的行为对齐（main.ts 的 resolveTableContext）：
 * 不进入编辑态、不弹 node 自己的菜单，而是把**整格**变成选区，
 * 后续增删行列作用在「选区覆盖的格子」上。
 *
 * @param event - contextmenu 事件
 * @returns 表格节点 uid + 可执行命令的显示实例；不是表格格子时返回 null
 */
export function resolveTableMenuContext(app: MindMapApp, event: MouseEvent) : { uid: string; display: NodeDisplay } | null {
    const target = event.target instanceof Element ? event.target : null;
    const wrapper = target?.closest<HTMLElement>('.lwm-node[data-kind="table"]');
    if (!wrapper || !wrapper.closest('.lwm-node-layer')) return null;
    const uid = wrapper.dataset.uid;
    if (!uid) return null;
    // 占位节点没有表格 widget / 可定位的 CM：先建一个真实实例
    const display = app.canvas.ensureEditDisplay(uid);
    if (!display) return null;
    const pos = app.tablePosAtEvent(display.view, event);
    const cell = pos == null ? null : cellAt(display.view.state, pos);
    if (!cell) return null;
    const selection = display.view.state.selection.main;
    // 已经框选了一片格子、右键又落在选区里：保持框选（与 live 一致）
    const insideSelection =
        !selection.empty && selection.from <= cell.to && cell.from <= selection.to;
    if (!insideSelection) {
        display.view.dispatch({ selection: { anchor: cell.from, head: cell.to } });
    }
    return { uid, display };
}


/**
 * 右键落点 → 表格源码里的文档位置。
 *
 * 实现见 tablePointer.tablePosAtEvent（正文 / 导图 / 幻灯片共用）：
 * 先认指针下的格子元素，再退回「行 + 按 x 取最近格」，最后才用原生坐标。
 * 这样导图 mini-CM 的高度缓存过期、节点被临时换真、画布有缩放时都能定位。
 *
 * @param _app - 导图应用（保留参数以维持 MindMapApp 上的方法签名）
 * @param view - 表格节点的 mini-CM
 * @param event - contextmenu 事件
 * @returns 文档位置；完全定位不到时返回 null
 */
export function tablePosAtEvent(_app: MindMapApp, view: EditorView, event: MouseEvent) : number | null {
    return tablePosAtEventInView(view, event);
}


/**
 * 在一行里按点击 x 找最接近的格子起点（实现见 tablePointer）。
 *
 * @param _app - 导图应用（保留参数以维持 MindMapApp 上的方法签名）
 * @param view - 编辑器视图
 * @param linePos - 这一行的任意文档位置
 * @param x - 点击的视口 x
 * @returns 最近格子的行内起点；不是表格行时返回 null
 */
export function nearestCellPosByX(_app: MindMapApp, view: EditorView, linePos: number, x: number) : number | null {
    return nearestCellPosInView(view, linePos, x);
}


/**
 * 执行一项表格命令并把结果写回源文档。
 *
 * 显示态 mini-CM 是只读的，runTableCommand 会检查 editable，所以用
 * withEditable 临时放开；命令改的是同一份 EditorState，执行完
 * getText() 就是新表格源码，走 renameNode → commit 给宿主回写。
 *
 * @param command - 表格命令（增删行列）
 */
export function runTableMenuCommand(app: MindMapApp, command: TableCommand) : void {
    const table = app.tableMenuContext;
    app.tableMenuContext = null;
    if (!table || !app.currentTree) return;
    const { uid, display } = table;
    const view = display.view;
    // 正在编辑同一个表格节点：命令直接改编辑会话的 view。与 live 模式
    // 一致，改完**保持编辑态**，走失焦 / Esc 的统一提交链路
    // （finishEdit 里 renameNode → commit），不在这里额外退出编辑。
    const session = app.editSession?.uid === uid ? app.editSession : null;
    const changed = display.withEditable(() =>
        runTableCommand(view, command, view.state.selection.main.from)
    );
    if (changed) {
        if (session) return;
        const text = display.getText();
        const next = renameNode(app.markdown, app.currentTree, uid, text);
        if (next.text !== app.markdown) {
            app.commit({ text: next.text });
            return;
        }
    }
    // 没改动（例如只剩一列不能删）或文档内容碰巧没变：
    // 编辑会话保持原样，否则刷新显示实例
    if (!session) app.canvas.refreshNode(uid, true);
}


/**
 * 执行导出：画布克隆 → SVG / PNG / PDF → onExport 交宿主存盘。
 */
export async function handleExport(app: MindMapApp, format: 'png' | 'svg' | 'pdf') : Promise<void> {
    if (!app.options.onExport || app.exportInFlight) return;
    app.exportInFlight = true;
    const name = app.fileName || 'mindmap';
    try {
        const { svg, width, height } = app.canvas.buildExportSvg();
        if (format === 'svg') {
            app.options.onExport({ format, name, svgText: svg });
        } else {
            const raster = await rasterizeSvg(svg, width, height, format === 'png' ? 2 : 1.5);
            const dataUrl =
                format === 'png' ? toPngDataUrl(raster.canvas) : toPdfDataUrl(raster.canvas);
            app.options.onExport({ format, name, dataUrl });
        }
    } catch (error) {
        const notice = document.createElement('div');
        notice.className = 'lwm-perf-notice';
        notice.textContent = `导出失败: ${
            error instanceof Error ? error.message : String(error)
        }`;
        app.container.appendChild(notice);
        setTimeout(() => notice.remove(), 3000);
    } finally {
        app.exportInFlight = false;
    }
}
