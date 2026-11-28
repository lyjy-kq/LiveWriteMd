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
import { createModeSwitchSubmenu } from '../../editing/modeSwitchMenu.js';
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
    document.addEventListener('keydown', app.onDocumentKeyDown);
    window.addEventListener('blur', app.onWindowBlur);
}


/** 打开右键菜单（贴不住右下就往左/上翻）。 */
export function openContextMenu(app: MindMapApp, event: MouseEvent, table: { uid: string; display: NodeDisplay } | null = null) : void {
    app.closeContextMenu();
    // 本轮的表格上下文：菜单项点击时用它执行命令
    app.tableMenuContext = table;
    const menu = document.createElement('div');
    menu.className = 'lwm-context-menu';
    // 顶部「切换模式」一级菜单（悬停展开五种模式）：与编辑器标题栏同一个
    // 切换入口，导图这份菜单永远处于导图模式，当前项固定打勾在「思维导图」
    if (app.options.onSwitchMode) {
        const modeMenu = createModeSwitchSubmenu({
            getCurrentMode: () => 'mindmap',
            onSelect: (mode) => {
                // 先收菜单（表格上下文一起复位），再转发切换
                app.closeContextMenu();
                if (mode === 'mindmap') return;
                app.options.onSwitchMode?.(mode);
            },
        });
        menu.appendChild(modeMenu.root);
        const modeSep = document.createElement('div');
        modeSep.className = 'lwm-context-sep';
        menu.appendChild(modeSep);
    }
    const items: Array<{ label: string; action: () => void } | 'sep'> = [];
    // 表格节点：增删行列与 live 模式完全同一组菜单项（含顺序/文案）
    if (table) {
        for (const item of TABLE_MENU_ITEMS) {
            items.push({
                label: item.label,
                action: () => app.runTableMenuCommand(item.action),
            });
        }
        items.push('sep');
    }
    if (app.options.onExport) {
        items.push(
            { label: '导出 PNG', action: () => void app.handleExport('png') },
            { label: '导出 SVG', action: () => void app.handleExport('svg') },
            { label: '导出 PDF', action: () => void app.handleExport('pdf') },
            'sep'
        );
    }
    items.push(
        { label: '适应画布', action: () => app.canvas.fit() },
        { label: '全部展开', action: () => app.expandAllNodes() }
    );
    for (const item of items) {
        if (item === 'sep') {
            const sep = document.createElement('div');
            sep.className = 'lwm-context-sep';
            menu.appendChild(sep);
            continue;
        }
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = item.label;
        // 按下时别把焦点从 mini-CM 抢走：编辑态表格有 blur 提交，
        // mousedown 的默认焦点转移会先触发提交 → exitEdit 把选区复位到
        // 文末，等 click 真正执行增删行列时 selection.main 已经在表格外，
        // 命令静默返回 false（表现为「删除/插入行列不生效」）。
        // preventDefault 只挡焦点转移，不挡 click。
        button.addEventListener('mousedown', (e) => e.preventDefault());
        button.addEventListener('click', (e) => {
            e.stopPropagation();
            // 保留表格上下文：命令要用 display 执行，执行完自己收尾并降档；
            // 这里要是走默认关闭，临时全量实例会先被销毁，命令就作用在
            // 一个已经 destroy 的 EditorView 上。
            app.closeContextMenu(true);
            item.action();
        });
        menu.appendChild(button);
    }
    document.body.appendChild(menu);
    const rect = menu.getBoundingClientRect();
    let x = event.clientX;
    let y = event.clientY;
    if (x + rect.width > window.innerWidth - 4) x = window.innerWidth - rect.width - 4;
    if (y + rect.height > window.innerHeight - 4) y = window.innerHeight - rect.height - 4;
    menu.style.left = `${Math.max(4, x)}px`;
    menu.style.top = `${Math.max(4, y)}px`;
    app.contextMenuEl = menu;
}


/**
 * 关闭右键菜单。
 *
 * @param keepTableContext - true = 保留表格上下文（菜单项点击后由命令
 *        自己收尾）。默认 false：顺手刷新右键时被临时重建的显示实例。
 */
export function closeContextMenu(app: MindMapApp, keepTableContext = false) : void {
    app.contextMenuEl?.remove();
    app.contextMenuEl = null;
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
