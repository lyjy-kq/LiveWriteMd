/**
 * MindMapApp 协作模块（从 mindmapApp.ts 拆出）：全局快捷键分发 + 空文档提示。
 *
 * 全部是原 MindMapApp 方法，this 换成第一参数 app；跨模块调用走 app 上的薄包装方法。
 *
 * @module webview/mindmap/app/appKeys
 */

import type { MindMapApp } from '../mindmapApp.js';
import { toggleBold, toggleInlineCode, toggleItalic } from '../../codemirror/extensions/keymap.js';
import { canAddSibling } from '../edit/add.js';
import { isMediaKind } from '.././edit/rename.js';
import { pasteTextIntoEditSession } from './appEditSession.js';


// ==================================================================
// 键盘 / 浮层
// ==================================================================

/** 导图内快捷键：Ctrl+S、Ctrl+A 全选、Ctrl+C/X/V、Ctrl+Z/Y、Ctrl+F/H、Tab、Enter、F2、Delete。 */
export function handleWindowKeyDown(app: MindMapApp, event: KeyboardEvent): void {
    if (!app.active) return;
    // 右键菜单打开时按键归菜单：这里是 window 捕获阶段，最先收到事件，
    // 不提前放行的话 Enter / Delete 会被当成「新建同级节点 / 删除节点」，
    // 菜单自己的方向键 / Enter 处理永远轮不到。
    if (app.contextMenuEl || app.quickCards?.menuOpen) return;
    const key = event.key.toLowerCase();
    const isModifierKey = event.key === 'Control' || event.key === 'Meta';
    // 按住 Ctrl 期间只要按了别的键（Ctrl+C / Ctrl+V / Ctrl+F …），
    // 这次 Ctrl 就不能再算「单独按下」，也就不会在松手时清空多选。
    if (!isModifierKey) app.ctrlClearArmed = false;
    // Ctrl/Cmd+S：强制写回 + 保存。
    // 必须排在「编辑会话里直接 return」之前 —— 编辑中按保存正是最常见的
    // 用法；否则按键会落到 VS Code 的默认保存上，而 mini-CM 里还没提交的
    // 内容根本不在文档里，保存的就是旧内容。
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && key === 's') {
        event.preventDefault();
        event.stopPropagation();
        app.forceWrite();
        return;
    }
    // 快速卡片栏里的按键（粘贴 / 复制 / 撤销 / 查找）全部交给卡内 mini-CM
    // 自己处理。卡片不是 editSession，少了这一条 Ctrl+V 会落到画布的
    // 「粘贴子树」上，表现为「往卡片里粘贴，结果粘到主画布」。
    const targetEl = event.target instanceof Element ? event.target : null;
    if (targetEl?.closest('.lwm-qcards')) return;
    const target = targetEl as HTMLElement | null;

    // Ctrl/Cmd+A：文本级全选 vs 导图节点全选，必须先看**焦点在哪**。
    //
    // 用户反馈过一次「明明在单元格编辑态里按 Ctrl+A，却把整张导图的
    // 节点全选了」。根因是这条快捷键以前只看 `app.editSession`：
    // 编辑会话期间焦点一旦不在 mini-CM 上（点选 / 工具条 / 事件时序），
    // 按键就继续往下走，落到「全选节点」分支。现在按 DOM 判断：
    // 1. 焦点在任意 CodeMirror / 输入控件里 → 完全放行，由编辑器自己
    //    全选文字（mini-CM、表格单元格源码态、快速卡片、搜索框都算）；
    // 2. 编辑会话还在（用户视觉上就在单元格里）→ 主动把 mini-CM 的
    //    整段文字选起来，并聚焦，保证「全选单元格文字」的预期；
    // 3. 两者都不是 → 才是导图节点全选。
    if (
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        !event.shiftKey &&
        key === 'a'
    ) {
        const inEditor = targetEl?.closest(
            '.cm-editor, input, textarea, select, [contenteditable="true"]'
        );
        if (inEditor) return;
        event.preventDefault();
        event.stopPropagation();
        const session = app.editSession;
        if (session && !session.display.destroyed) {
            const view = session.display.view;
            view.focus();
            view.dispatch({
                selection: { anchor: 0, head: view.state.doc.length },
                userEvent: 'select.all',
            });
            return;
        }
        app.selectAllNodes();
        return;
    }
    // 节点编辑态：Ctrl/Cmd+V 走应用剪贴板插入 mini-CM。
    //
    // mini-CM 挂在 SVG <foreignObject> 里，Electron / VS Code 对它内部的
    // Ctrl+V 有时不会派发 paste 事件：光标能动、能打字，但剪贴板内容进不来。
    // 节点级粘贴（未进编辑时）走的是 app.pasteFromClipboard，所以一直正常；
    // 这里补上编辑态的文本粘贴。焦点不在节点编辑区时（搜索框 / 工具条输入框）
    // 继续放行，交给原生控件处理。
    if (
        app.editSession &&
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        key === 'v' &&
        // 输入框 / 下拉框 / 按钮上的粘贴交给控件自己；只接管 mini-CM 正文
        !target?.closest('input, textarea, select, button')
    ) {
        event.preventDefault();
        event.stopPropagation();
        void pasteTextIntoEditSession(app);
        return;
    }
    if (app.editSession) return;
    if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
    // 侧边卡片选中时，复制 / 剪切 / 粘贴归卡片栏（作用于这张卡片），
    // 不能再落到导图树的子树剪贴上
    if (app.quickCards?.handleKey(event)) return;

    // 单独按下 Ctrl / Cmd：多选手势的起点（真正的清空在 keyup，见
    // handleWindowKeyUp）。按住期间一旦按了别的键，上面的作废逻辑会取消它，
    // 或者在画布上开始多选手势时被 beginMultiGesture 消费 —— 所以
    // Ctrl+C / Ctrl+V 这些快捷键不会被误清。
    if (isModifierKey && !event.repeat) {
        app.ctrlClearArmed = true;
        return;
    }

    if ((event.ctrlKey || event.metaKey) && !event.altKey) {
        if (key === 'f') {
            event.preventDefault();
            event.stopPropagation();
            app.searchBar.open(false);
            return;
        }
        if (key === 'h') {
            event.preventDefault();
            event.stopPropagation();
            app.searchBar.open(true);
            return;
        }
        if (key === 'z' && !event.shiftKey && app.options.onUndo) {
            event.preventDefault();
            event.stopPropagation();
            app.options.onUndo();
            return;
        }
        if ((key === 'y' || (key === 'z' && event.shiftKey)) && app.options.onRedo) {
            event.preventDefault();
            event.stopPropagation();
            app.options.onRedo();
            return;
        }
        // 剪贴板三件套：子树级复制/剪切/粘贴。
        // 编辑会话里不会走到这里（函数开头已 return），编辑态的
        // Ctrl+C/X/V 由 mini-CM 原生处理（文本级）。
        if (key === 'c' || key === 'x') {
            if (app.clipboardTargetUids().length === 0) return;
            event.preventDefault();
            event.stopPropagation();
            if (key === 'c') void app.copySelection();
            else void app.cutSelection();
            return;
        }
        if (key === 'v') {
            event.preventDefault();
            event.stopPropagation();
            void app.pasteFromClipboard();
            return;
        }
        // live 模式的行内格式三连：加粗 / 斜体 / 行内代码。
        // 必须排在 redo 之后：Ctrl+Shift+Z 是重做，不能被当成别的键。
        if (!event.shiftKey && (key === 'b' || key === 'i' || key === 'g')) {
            // 没选中节点时放行，避免把快捷键吞掉却什么都不做
            if (!app.selectedUid) return;
            event.preventDefault();
            event.stopPropagation();
            app.applyInlineFormat(
                app.selectedUid,
                key === 'b' ? toggleBold : key === 'i' ? toggleItalic : toggleInlineCode,
            );
            return;
        }
    }
    // 多选集合非空时 Delete / Backspace 直接走批量删除。
    // 必须排在「没有 selectedUid 就 return」之前：Ctrl+A 全选只设置多选集合
    // （没有单选锚点），否则全选之后按 Delete 会毫无反应。
    if (
        (event.key === 'Delete' || event.key === 'Backspace') &&
        app.multiSelected.size > 0
    ) {
        event.preventDefault();
        app.deleteSelected();
        return;
    }
    if (!app.selectedUid) return;
    const node = app.canvas.getNode(app.selectedUid);
    if (!node) return;
    const kind = node.kind;
    const media = isMediaKind(kind);
    // Tab = 加子节点；段落也放行（addChildNode 会先把它升级成列表项）
    if (event.key === 'Tab' && kind !== 'meta' && !media) {
        event.preventDefault();
        app.addChild();
    } else if (event.key === 'Enter' && canAddSibling(kind)) {
        event.preventDefault();
        app.addQuick('sibling');
    } else if (event.key === 'F2') {
        event.preventDefault();
        app.startEdit(app.selectedUid);
    } else if ((event.key === 'Delete' || event.key === 'Backspace') && kind !== 'root') {
        event.preventDefault();
        app.deleteSelected();
    }
};


/**
 * 松开 Ctrl / Cmd：如果是「单独按了一下 Ctrl」（按住期间没有按别的键、
 * 也没有在画布上开始多选手势），就把上一次多选清掉。
 *
 * 用 keyup 而不是 keydown 判定，是为了不误伤 Ctrl+C / Ctrl+V / Ctrl+F
 * 这些组合键：组合键里的其它键一按下就把 ctrlClearArmed 取消了。
 */
export function handleWindowKeyUp(app: MindMapApp, event: KeyboardEvent): void {
    if (!app.active) return;
    if (event.key !== 'Control' && event.key !== 'Meta') return;
    if (!app.ctrlClearArmed) return;
    app.ctrlClearArmed = false;
    // 没有多选时不动普通单选：点一下 Ctrl 不该把当前选中的节点也弄没。
    if (app.multiSelected.size > 0) {
        app.clearSelection();
    }
}


/** 空文档提示浮层。 */
export function toggleEmptyHint(app: MindMapApp, empty: boolean) : void {
    const existing = app.container.querySelector<HTMLElement>('.lwm-empty-hint');
    existing?.remove();
    if (!empty || !app.active) return;
    const hint = document.createElement('div');
    hint.className = 'lwm-empty-hint';
    hint.textContent =
        '文档还没有标题或列表：选中根节点后按 Tab（或工具条「＋子节点」）开始编写。';
    app.container.appendChild(hint);
}
