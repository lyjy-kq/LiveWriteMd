/**
 * MindMapApp 协作模块（从 mindmapApp.ts 拆出）：编辑会话状态机：startEdit/撑高/行内格式/拆分选区/finishEdit。
 *
 * 全部是原 MindMapApp 方法，this 换成第一参数 app；跨模块调用走 app 上的薄包装方法。
 *
 * @module webview/mindmap/app/appEditSession
 */

import type { MindMapApp } from '../mindmapApp.js';
import { addChildNode, addSiblingNode } from '.././edit/add.js';
import { NEW_NODE_TEXT } from '.././edit/shared.js';
import { isMediaKind, renameNode } from '.././edit/rename.js';
import { MapCanvas } from '.././engine/canvas.js';
import type { MapNode } from '.././engine/model.js';
import { EditorSelection } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { TEXT_NODE_KINDS, type EditSession, type SplitCapture } from '../mindmapApp.js';


/**
 * 进入编辑：显示 CM 原地翻转成编辑态（不重渲染、不重排画布）。
 *
 * @param uid 节点 uid
 * @param x 触发点击的视口 X（键盘入口无坐标）
 * @param y 触发点击的视口 Y
 * @param selectPlaceholder 新建节点时自动全选占位文字（「分支主题」），
 *        这样直接打字就能替换掉它，不用先手动删
 */
export function startEdit(
    app: MindMapApp,
    uid: string,
    x?: number,
    y?: number,
    selectPlaceholder = false
) : void {
    const node = app.canvas.getNode(uid);
    if (!node || node.kind === 'root') return;
    if (app.editSession?.uid === uid) {
        // 已在编辑同一节点：只补焦点，绝不重设选区。
        // focusAt() 会把选区塌成光标 —— 双击选词、拖选到一半再触发
        // 编辑入口时，刚选中的文字会被它清掉（加粗 / 行内代码里的
        // 内容看起来就「选不上」）。正常编辑态本来就有焦点，这里
        // 只兜住少数焦点已丢但会话还没提交的瞬间。
        if (!app.editSession.display.view.hasFocus) {
            app.editSession.display.view.focus();
        }
        return;
    }
    app.commitEditSession();
    // 进入编辑 = 回到单节点操作，框选集合清掉
    if (app.multiSelected.size > 0) {
        app.multiSelected.clear();
        app.canvas.setMultiSelected(app.multiSelected);
        app.updateMultiBar();
    }
    // 占位节点（渐进换真还没轮到它）：先把真实显示实例建出来。
    const display = app.canvas.ensureEditDisplay(uid);
    if (!display) return;
    // commitEditSession 可能刚整树重建过：上面那个 node 可能是旧模型的
    // 对象，高度/种类都取最新的（ensureEditDisplay 还会补量一次尺寸）。
    const current = app.canvas.getNode(uid) ?? node;
    const session: EditSession = {
        uid,
        kind: current.kind,
        initialText: display.getText(),
        // 进编辑前的高度：文本没变时用它把编辑期间撑高的盒子收回去
        baseHeight: current.height,
        // 宽度同理：数学块编辑时按源码撑宽，退出时收回
        baseWidth: current.width,
        display,
    };
    app.editSession = session;
    app.selectedUid = uid;
    app.canvas.setSelected(uid);
    app.canvas.setEditing(uid);
    display.enterEdit({
        kind: node.kind,
        onCommit: (text) => app.finishEdit(session, text),
        // Shift+Enter（文本节点）= 提交当前项 + 新起一个同级节点：
        // 先提交当前节点，用更新后的树确定插入位置。
        // commit() 会自动选中新节点并进入编辑。
        onShiftEnter: TEXT_NODE_KINDS.has(node.kind)
            ? () => {
                  app.finishEdit(session, display.getText());
                  if (!app.selectedUid || !app.currentTree) return;
                  app.commit(addSiblingNode(app.markdown, app.currentTree, app.selectedUid));
              }
            : undefined,
        // 回车换行 / 自动折行让内容变高时撑高盒子。
        onDocChanged: () => app.scheduleGrowEditingNode(session),
        // 选中一段文字 → 工具条的两个拆分按钮可用；塌回光标 → 禁用。
        // 代码块还要顺带撑高：光标移进 / 移出围栏区域时，露出的源码行数
        // 会变（首尾围栏露出来就多两行），盒子不跟就会裁掉最后一行。
        onSelectionChange: () => {
            app.refreshSplitButton();
            if (session.kind === 'code') app.scheduleGrowEditingNode(session);
        },
    });
    // 等一帧让 CM 完成重配与布局，再按点击坐标落光标（不全选）。
    // 这一帧里会话可能已经被提交/重建（外部 UPDATE、整树 setData），
    // 那时旧 display 已销毁，再 focusAt 会向已销毁视图派发选区事务。
    requestAnimationFrame(() => {
        if (app.editSession !== session || display.destroyed) return;
        // 媒体节点（公式 / HTML 块 / mermaid / 代码 / 表格 / 图片）：
        // 编辑态显示的是 Markdown 源码，通常比渲染结果宽得多
        // （LaTeX、`<img src="...">`、表格管道行尤其明显）。
        // 进编辑这一帧按源码自然宽度重算一次，**只撑宽不缩窄**
        // （宽度不得低于显示时的宽度）；高度默认保持不变，装不下的部分
        // 在编辑区箱内纵向滚动（见 mindmapStyles）——代码块例外，见下面
        // 的撑高逻辑。
        //
        // 代码块也参与撑宽：显示态的 40~100 列宽度上限只是「节点摆进
        // 画布」的排版预算，编辑时还按它裁就会让长行只能左右滚 ——
        // 用户反馈「是不是哪里强制了宽度」。`.lwm-node-editing` 已经
        // 把 max-width 放开成 none，这里按源码实际宽度撑开即可。
        //
        // 但必须有上限（仿 live：源码再长也不该改变排版宽度，
        // 超长的行折行显示）：
        // - 表格：封顶在节点自身的显示上限（60em，与列宽预算同一条
        //   CSS 规则）——宽表的管道源码动辄上千 px，不限会把节点
        //   拉成横跨整个画布；
        // - 其它媒体：允许撑宽看源码，但给一个 60em 的绝对天花板。
        if (isMediaKind(session.kind)) {
            const needed = app.measureEditingSourceWidth(display);
            if (needed > session.baseWidth) {
                const nodeEl = display.container.closest('.lwm-node');
                const computedMax = nodeEl
                    ? Number.parseFloat(getComputedStyle(nodeEl).maxWidth)
                    : NaN;
                const fontSize = Number.parseFloat(
                    getComputedStyle(display.view.contentDOM).fontSize
                );
                // 节点没写死上限（或量不到）时用 60em 兜底
                const fallbackCap = (Number.isFinite(fontSize) ? fontSize : 14) * 60;
                const nodeCap =
                    Number.isFinite(computedMax) && computedMax > 0
                        ? computedMax
                        : fallbackCap;
                const cap =
                    session.kind === 'table'
                        ? nodeCap
                        : Math.max(nodeCap, fallbackCap);
                app.canvas.setNodeWidth(session.uid, Math.min(needed, cap));
            }
        }
        display.focusAt(x, y);
        // 代码块编辑态会多出首尾两行围栏（显示态把它们藏起来了）。
        // 盒子不跟着长高就会裁掉最后一行、右侧还多出一条竖向滚动条
        // （用户反馈的「三行的高度只显示两行」）。进编辑这一帧按
        // 编辑内容的真实高度撑高；文本没改就退出时，finishEditDisplay
        // 会用进编辑前的基准高度收回去。
        if (session.kind === 'code') {
            app.scheduleGrowEditingNode(session);
        }
        // 新建节点的占位文字整体选中：接着敲字就是替换，而不是接在
        // 「分支主题」后面。只认占位文字 —— 拆分到新节点时搬过来的
        // 是用户自己的文字，不要动它的选区（focusAt 落在文末即可）。
        //
        // 不能按整段显示文档全选：标题的显示文档是 `# 分支主题`、列表是
        // `- 分支主题` / `1. 分支主题`，全选会把结构前缀也选进去，一敲字
        // 连 `#` / `-` 都被替换掉，节点类型就变了。这里只在文档里找到
        // 占位文字本身的区间来选（哨兵换行在文末，天然落在选区之外）。
        // 用节点自身文字判断是不是占位节点：标题 / 列表 / 段落的 node.text
        // 都是去掉前缀后的正文，正好等于 NEW_NODE_TEXT。
        if (selectPlaceholder && current.text === NEW_NODE_TEXT) {
            const text = display.getText();
            const from = text.indexOf(NEW_NODE_TEXT);
            if (from >= 0) {
                display.view.dispatch({
                    selection: EditorSelection.single(
                        from,
                        from + NEW_NODE_TEXT.length
                    ),
                });
            }
        }
    });
}


/**
 * 估算编辑态源码需要多宽（px）。
 *
 * 不用 DOM 量：编辑区的 .cm-line 是自动折行的，scrollWidth 永远等于
 * 盒子宽度，量不出「一整行源码有多长」。用 canvas 按 .cm-content 的
 * 实际字体逐行 measureText（与排版用的是同一套字体，误差只有几个 px），
 * 取最长一行再加上节点左右留白。
 *
 * @param display 已经翻成编辑态的节点显示实例
 * @returns 需要的宽度；拿不到 2D 上下文时返回 0（调用方会跳过撑宽）
 */
export function measureEditingSourceWidth(app: MindMapApp, display: NonNullable<ReturnType<MapCanvas['getDisplay']>>) : number {
    const content = display.view.contentDOM;
    const style = getComputedStyle(content);
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return 0;
    // 字体必须与 CM 内容一致；canvas 的 font 语法与 CSS 一致
    ctx.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    let max = 0;
    for (const line of display.getText().split('\n')) {
        if (line.length === 0) continue;
        max = Math.max(max, ctx.measureText(line).width);
    }
    if (max <= 0) return 0;
    // 节点内边距 + 光标/滚动条的安全余量
    return Math.ceil(max) + 28;
}


/**
 * 编辑中内容变高时撑高单元格（合并到下一帧，每帧最多量一次）。
 *
 * 段落里按回车新增一行、列表项太长自动折行，都会让 mini-CM 的内容
 * 高于节点盒子；不撑高的话编辑态的内部滚动会把新行裁掉，看起来
 * 像「回车没反应」。
 *
 * 代码块也参与：编辑态会露出首尾两行围栏，且换行会让源码变长；
 * 不撑高就会裁掉最后一行并冒出竖向滚动条。其余媒体（表格 / 公式 /
 * mermaid / 图片）仍保持盒内滚动。
 *
 * 高度必须取**布局像素**（offsetHeight）：导图外层是 transform 缩放，
 * contentHeight() 用的 getBoundingClientRect 会被画布缩放系数放大 /
 * 缩小，撑出来的高度就不对了。
 */
export function scheduleGrowEditingNode(app: MindMapApp, session: EditSession) : void {
    if (app.growFrame !== null) return;
    app.growFrame = requestAnimationFrame(() => {
        app.growFrame = null;
        if (app.editSession !== session) return;
        if (!TEXT_NODE_KINDS.has(session.kind) && session.kind !== 'code') return;
        const content = session.display.view.contentDOM;
        // 代码块编辑态**不再单独封顶 20 行**：限高是显示态的排版预算，
        // 编辑时按源码真实高度撑开（超出部分由画布/节点滚动承载）。
        // 退出编辑仍由 finishEditDisplay 用 baseHeight 收回显示态高度。
        const height = content.offsetHeight;
        app.canvas.growNodeHeight(session.uid, height);
    });
}


/** 取消待执行的撑高帧（会话结束/销毁时调用）。 */
export function cancelGrowEditingNode(app: MindMapApp) : void {
    if (app.growFrame === null) return;
    cancelAnimationFrame(app.growFrame);
    app.growFrame = null;
}


/**
 * 在选中节点上执行 live 模式的行内格式快捷键（Ctrl/Cmd+B/I/G）。
 *
 * 导图平时的节点是只读 mini-CM，命令本身只改 EditorState，不会自动
 * 进入编辑；所以这里先翻转成编辑态，再对同一个 view 执行命令。
 *
 * 有个时序坑：`startEdit` 内部排了一帧 rAF 调 `focusAt()`，键盘入口
 * 没有坐标 → 光标被甩到文末（显示文档末尾还有一行哨兵换行）。如果
 * 直接执行命令，`**` 会插进隐藏的哨兵行，源文档里多出一对看不见的
 * 标记。所以：
 * 1. 进编辑前先记下显示态选区（用户可能已经拖选了一段文字）；
 * 2. 我们的 rAF 排在 startEdit 的 focusAt 之后，先把选区恢复回来；
 * 3. 空选区且停在文末时，把光标左移一个字符（哨兵换行之前），
 *    这样空标记落在正文末尾，和 live 里「光标处插一对空标记、
 *    光标停在中间」的行为一致。
 */
export function applyInlineFormat(app: MindMapApp, uid: string, command: (view: EditorView) => boolean,) : void {
    const node = app.canvas.getNode(uid);
    if (!node) return;
    // root 不可编辑；代码/表格/公式/YAML 里插行内标记只会破坏语法
    if (node.kind === 'root' || node.kind === 'meta' || isMediaKind(node.kind)) {
        return;
    }
    const display = app.canvas.getDisplay(uid);
    const saved = display && !display.editing ? display.view.state.selection : null;
    app.startEdit(uid);
    const session = app.editSession;
    if (!session || session.uid !== uid) return;
    requestAnimationFrame(() => {
        // 会话可能已经结束，或者显示实例在 rAF 之前被 setData / 换档
        // 销毁（销毁后的 view 仍接受 dispatch，但会带着旧文档位置把
        // CM 的内部状态搞坏，后续 lineAt 越界）。两种情况都直接放弃。
        if (app.editSession !== session || session.display.destroyed) return;
        const view = session.display.view;
        let selection = saved ?? view.state.selection;
        try {
            if (
                selection.main.empty &&
                selection.main.head >= view.state.doc.length
            ) {
                // 文末哨兵换行不属于正文：光标挪到正文末尾
                selection = EditorSelection.single(
                    Math.max(0, view.state.doc.length - 1),
                );
            }
            view.dispatch({ selection });
        } catch {
            /* 视图已销毁：忽略 */
        }
        command(view);
        // dispatch 不会自动给焦点，编辑态没焦点就没法接着打字
        view.focus();
    });
}


/**
 * 显示态按钮改动了节点本地文档（mermaid 宽度档位 / 表格加行加列）。
 *
 * 这些操作不经过编辑会话，改动只存在于节点的 mini-CM 里。这里按 uid
 * 走 renameNode → commit 回写 markdown；放到微任务里执行，避免在上面的
 * CM dispatch 过程中同步重建整棵树（会把正在派发的 view 销毁掉）。
 * 编辑会话里不处理：那种改动由 blur/Esc 的提交路径统一回写。
 */
export function handleDisplayEdit(app: MindMapApp, node: MapNode, text: string) : void {
    if (app.editSession) return;
    const uid = node.uid;
    queueMicrotask(() => {
        if (app.editSession || !app.currentTree) return;
        // 期间可能整树重建过：按 uid 重新确认节点还在
        if (!app.canvas.getNode(uid)) return;
        app.commit(renameNode(app.markdown, app.currentTree, uid, text));
    });
}


/** 提交当前编辑会话（如有）。 */
export function commitEditSession(app: MindMapApp) : void {
    const session = app.editSession;
    if (!session) return;
    app.finishEdit(session, session.display.getText());
}


/**
 * 节点编辑态里把剪贴板文字插入 mini-CM。
 *
 * 为什么不让浏览器原生 paste 处理：mini-CM 挂在 SVG `<foreignObject>` 里，
 * VS Code / Electron 对它内部的 Ctrl+V 偶尔不会派发 paste 事件（光标能动、
 * 能打字，但剪贴板内容就是进不来）。节点级的 Ctrl+V 走的是应用自己的
 * `readClipboardText`，所以「粘贴节点」一直是好的，只有节点内部文字不行。
 *
 * 这里在 window keydown 捕获阶段直接读剪贴板并写进当前会话的 mini-CM，
 * 行为等价于一次普通粘贴：替换当前选区、进撤销栈、触发 grow。
 *
 * @param app 导图应用
 * @returns 无返回值；剪贴板为空 / 会话已结束时静默跳过
 */
export async function pasteTextIntoEditSession(app: MindMapApp) : Promise<void> {
    const session = app.editSession;
    if (!session || session.display.destroyed) return;
    const clip = await app.readClipboardText();
    if (!clip) return;
    // 读取剪贴板是异步的：期间可能已经提交 / 换了节点
    const current = app.editSession;
    if (!current || current !== session || current.display.destroyed) return;
    if (!current.display.editing) return;
    const view = current.display.view;
    // 剪贴板里的 CRLF / CR 统一成 CM 的 LF
    const text = clip.replace(/\r\n?/g, '\n');
    view.focus();
    view.dispatch(view.state.replaceSelection(text));
}


/**
 * Ctrl/Cmd+S：强制写回 + 保存。
 *
 * 平时的提交靠 blur/Esc；实际用下来 blur 偶尔送不到（见
 * MindMapApp.onWindowBlur / onDocumentPointerDown 的注释），改动会留在
 * mini-CM 里。这里走同一条 renameNode 通道把文本落回源文档，然后不管
 * 有没有改动都把手里的全文交给宿主立即落盘（onSave），不等 300ms 防抖。
 */
export function forceWrite(app: MindMapApp) : void {
    // 快速卡片编辑不是 editSession：它的文本还只在 mini-CM 里，
    // 不先提交的话下面交给 onSave 的是卡片改动之前的全文。
    app.quickCards?.flushEdit();
    if (app.editSession) app.commitEditSession();
    app.options.onSave?.(app.markdown);
}


/**
 * 销毁前提交（只写回文档，不重建画布）。
 *
 * INIT 重建时 MindMapApp 会被销毁；直接 exitEdit 会把用户刚输入的内容
 * 丢掉（webview 里的文本还在，但扩展侧拿不到）。马上要销毁画布，
 * 所以复用 renameNode → onEdit 这条纯文本通道，跳过 setData。
 */
export function flushEditBeforeDestroy(app: MindMapApp) : void {
    const session = app.editSession;
    if (!session) return;
    app.editSession = null;
    app.splitCapture = null;
    app.cancelGrowEditingNode();
    if (!session.display.destroyed) session.display.exitEdit();
    const text = session.display.getText();
    if (text === session.initialText || !app.currentTree) return;
    const result = renameNode(app.markdown, app.currentTree, session.uid, text);
    if (result.text === app.markdown) return;
    app.setMarkdown(result.text);
    app.options.onEdit(result.text);
}


/**
 * 刷新「拆分」的选区快照。
 *
 * 调用时机：编辑态选区变化（miniCm 的 onSelectionChange）、
 * 会话结束（清空）。浮动工具栏（selectionToolbar）在导图模式下
 * 读这份快照决定「拆分为子节点 / 兄弟节点」两个按钮是否可用 ——
 * 旧的节点工具条拆分入口已经移除，不再有第二套按钮要显隐。
 */
export function refreshSplitButton(app: MindMapApp) : void {
    app.splitCapture = app.captureSplitSelection();
}


/** 「拆分到子节点」当前的选区快照（没有可拆分选区时返回 null）。 */
export function captureSplitSelection(app: MindMapApp) : SplitCapture | null {
    const session = app.editSession;
    // 限文本节点：媒体节点（代码/表格/公式…）编辑的是源码，
    // 从中剪一段走只会得到一截坏语法。
    if (!session || !TEXT_NODE_KINDS.has(session.kind)) return null;
    if (session.display.destroyed) return null;
    // 新建节点的占位文字是自动全选的，不是用户主动选的：
    // 这时别弹「拆分」（把「分支主题」拆出去没有意义）。
    // 标题 / 列表的显示文档带 `# ` / `- ` 前缀，不能拿整段文档和占位
    // 文字直接比；改成看节点模型（node.text 是去掉前缀后的正文）是不是
    // 占位文字，同时确认编辑内容还没被改过 —— 用户真动手改过之后，
    // 再选中文字就应该正常出现拆分入口。
    const node = app.canvas.getNode(session.uid);
    if (
        node?.text === NEW_NODE_TEXT &&
        session.display.getText() === session.initialText
    ) {
        return null;
    }
    const sel = session.display.view.state.selection.main;
    if (sel.empty) return null;
    const text = session.display.view.state
        .sliceDoc(sel.from, sel.to)
        .replace(/\s*\n\s*/g, ' ')
        .trim();
    if (!text) return null;
    return {
        uid: session.uid,
        from: sel.from,
        to: sel.to,
        text,
        fullText: session.display.getText(),
    };
}


/**
 * 拆分：把编辑态选中的文字从当前节点剪掉，作为新节点的内容。
 *
 * 两个入口共用这套流程，只有 placement 不同：
 * - 「拆分为子节点」→ child；
 * - 「拆分为兄弟节点」→ sibling（当前节点后面的同级节点）。
 *
 * 为什么要捕获而不是点菜单时再读选区：点击菜单按钮必然让编辑区
 * **失焦**，而 mini-CM 的 blur 处理器会立刻提交编辑会话 ——
 * 轮到菜单 action 执行时 editSession 已经是 null，现场读的方案
 * 会静默什么都不做（实测「点了没反应」）。所以打开菜单时就把
 * 选区位置 / 选中文字 / 节点全文都快照下来。
 *
 * 执行时按会话是否还活着分两条路：
 * 1. 会话还活着（无头测试 / 焦点没丢）：先在 mini-CM 里挖掉选区，
 *    连同其它未提交改动一起提交；
 * 2. 会话已被失焦提交（真实点击）：源文档里是「剪掉前」的全文，
 *    按快照位置算出删掉选中段后的文本，直接 renameNode 写回。
 * 最后用剪下来的文字新建子节点 / 兄弟节点 —— commit 会自动选中并进编辑。
 *
 * @param placement - child = 新子节点；sibling = 当前节点后面的同级节点
 */
export function splitSelection(app: MindMapApp, captured: SplitCapture, placement: 'child' | 'sibling') : void {
    const session = app.editSession;
    if (
        session &&
        session.uid === captured.uid &&
        !session.display.destroyed
    ) {
        session.display.view.dispatch({
            changes: { from: captured.from, to: captured.to },
        });
        app.commitEditSession();
    } else if (app.currentTree) {
        const newText =
            captured.fullText.slice(0, captured.from) +
            captured.fullText.slice(captured.to);
        app.commit(
            renameNode(app.markdown, app.currentTree, captured.uid, newText)
        );
    }
    if (!app.currentTree) return;
    app.commit(
        placement === 'sibling'
            ? addSiblingNode(
                  app.markdown,
                  app.currentTree,
                  captured.uid,
                  captured.text
              )
            : addChildNode(
                  app.markdown,
                  app.currentTree,
                  captured.uid,
                  captured.text
              )
    );
}


/** 结束编辑会话：文本有变化走 renameNode → commit。 */
export function finishEdit(app: MindMapApp, session: EditSession, text: string | null) : void {
    if (app.editSession !== session) return;
    app.editSession = null;
    // 会话结束：拆分快照作废，按钮收起
    app.splitCapture = null;
    app.refreshSplitButton();
    // 会话结束后不再撑高（提交路径会完整重测，允许回缩）
    app.cancelGrowEditingNode();
    session.display.exitEdit();
    app.canvas.setEditing(null);
    if (text !== null && text !== session.initialText && app.currentTree) {
        app.commit(renameNode(app.markdown, app.currentTree, session.uid, text));
        return;
    }
    // 编辑期间到达的外部更新：setData 会整树重建并复用/重建各节点内容，
    // 以前先 refreshNode 再 setData，等于把同一个节点重建两遍。直接整树替换。
    if (app.pendingTree) {
        const tree = app.pendingTree;
        app.pendingTree = null;
        app.currentTree = tree;
        app.canvas.setData(app.bakeExpandState(tree));
        // 树变了：内链箭头按新内容重算
        app.syncInternalLinks();
        app.toggleEmptyHint(tree.children.length === 0);
        return;
    }
    // 文本没变：显示实例本来就是完整的，exitEdit 已经切回显示态，
    // 就地收尾即可（只把编辑时撑高的盒子收回去）。
    if (app.canvas.finishEditDisplay(session.uid, session.baseHeight, session.baseWidth)) {
        return;
    }
    app.canvas.refreshNode(session.uid, true);
}
