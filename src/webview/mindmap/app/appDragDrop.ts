/**
 * MindMapApp 协作模块（从 mindmapApp.ts 拆出）：拖拽落点校验与 uid 重映射。
 *
 * 全部是原 MindMapApp 方法，this 换成第一参数 app；跨模块调用走 app 上的薄包装方法。
 *
 * @module webview/mindmap/app/appDragDrop
 */

import type { MindMapApp } from '../mindmapApp.js';
import { isMovableKind, moveNodes } from '.././edit/move.js';
import type { DropPayload } from '.././engine/canvas.js';
import type { MapNode } from '.././engine/model.js';
import { buildMindMapTree } from '.././treeBuilder.js';
import type { MindMapTreeNode } from '.././types.js';
import { findNodeByUid as findTreeNodeByUid } from '../edit/shared.js';


// ==================================================================
// 拖动
// ==================================================================

/** 能收下子节点的落点类型（段落会被原地升级成列表项，所以也算）。 */
function isDropParentKind(kind: string): boolean {
    return kind === 'root' || kind === 'heading' || kind === 'list' || kind === 'para';
}


/**
 * 落点预校验：标题 / 列表 / 段落 / 引用 / 媒体都能拖，root 与 meta 不能；
 * 落点父节点只能是 root / 标题 / 列表 / 段落（段落会被升级成列表项）。
 */
export function validateDropParent(app: MindMapApp, dragUid: string, parentUid: string) : boolean {
    const drag = app.canvas.getNode(dragUid);
    const parent = app.canvas.getNode(parentUid);
    if (!drag || !parent) return false;
    if (!isMovableKind(drag.kind)) return false;
    if (!isDropParentKind(parent.kind)) return false;
    // 禁止拖进自己的子树
    let ancestor: MapNode | null = parent;
    while (ancestor) {
        if (ancestor.uid === dragUid) return false;
        ancestor = ancestor.parent;
    }
    return true;
}


/**
 * 多选整体拖动的落点预校验。
 *
 * 组内每个节点都要能落到目标父节点下；另外要求组内节点是**同一个父节点的
 * 兄弟** —— 这是「它们之间有逻辑」的判据（画布起手时也用同一条规则，
 * 见 pointer.ts 的 multiDragGroup）。兄弟关系保证组内顺序在 Markdown 里
 * 天然成立，块与块之间不会夹着别的父级内容。
 */
export function validateDropGroup(app: MindMapApp, dragUids: string[], parentUid: string) : boolean {
    if (dragUids.length === 0 || !app.currentTree) return false;
    for (const uid of dragUids) {
        if (!validateDropParent(app, uid, parentUid)) return false;
    }
    const parents = dragUids.map(
        (uid) => findTreeNodeByUid(app.currentTree!, uid)?.parent?.data.uid ?? null
    );
    return parents[0] !== null && parents.every((parent) => parent === parents[0]);
}


/**
 * 拖动结束：按落点回写 md，然后按「旧 uid → 新 uid」映射复用 DOM。
 */
export function handleDrop(app: MindMapApp, payload: DropPayload) : void {
    if (!app.currentTree) return;
    const { parentUid, prevUid, nextUid } = payload;
    const dragUids =
        payload.dragUids && payload.dragUids.length > 0
            ? payload.dragUids
            : [payload.dragUid];
    const group = dragUids.length > 1;
    const valid = group
        ? app.validateDropGroup(dragUids, parentUid)
        : app.validateDropParent(dragUids[0], parentUid);
    if (!valid) {
        // 非法落点：用当前树重排一次，让被拖节点回到原位
        app.canvas.setData(app.bakeExpandState(app.currentTree), { keepView: true });
        app.syncInternalLinks();
        return;
    }
    const result = moveNodes({
        markdown: app.markdown,
        tree: app.currentTree,
        dragUids,
        newParentUid: parentUid,
        anchorUid: prevUid,
        nextUid,
    });
    if (!result.text || result.text === app.markdown) {
        // 原地放下（位置没变）：重排一次即可
        app.canvas.setData(app.bakeExpandState(app.currentTree), { keepView: true });
        app.syncInternalLinks();
        return;
    }

    const previousTree = app.currentTree;
    const newTree = buildMindMapTree(result.text, app.fileName);
    const remap = app.computeDropRemap(dragUids, parentUid, previousTree, newTree);
    // uid 是路径，拖动后整棵被拖子树都会换 uid：把按 uid 记的
    // 展开/折叠/已知集合与画布标记一起重定向，否则折叠态会丢。
    app.remapUidSets(remap);
    app.canvas.remapFlags(remap);
    app.setMarkdown(result.text);
    app.currentTree = newTree;
    app.canvas.setData(app.bakeExpandState(newTree), {
        uidRemap: remap,
        keepView: true,
    });
    app.syncInternalLinks();
    app.options.onEdit(result.text);
    app.searchBar.refreshAfterDocumentChange();
    // 拖动后按 remap 找回落点上的新 uid。多选整体拖动时不允许回退到旧
    // uid：uid 是路径，旧 uid 可能已经被别的节点占用了（选中错节点）。
    const newUids = dragUids
        .map((uid) => remap.get(uid) ?? (group ? '' : uid))
        .filter((uid): uid is string => !!uid && !!app.canvas.getNode(uid));
    if (group) {
        if (newUids.length > 1) {
            // 多选整体移动：保持整组选中，多选条继续可用（Delete / 复制仍作用于它们）
            app.multiSelected = new Set(newUids);
            app.canvas.setMultiSelected(app.multiSelected);
            app.selectedUid = newUids[newUids.length - 1];
            app.canvas.setSelected(app.selectedUid);
            app.selectOnlyUid = null;
            if (app.toolbarEl) app.toolbarEl.style.display = 'none';
            app.updateMultiBar();
            return;
        }
        if (newUids.length === 1) {
            // 只有一项能定位回来：退回单节点选中，避免多选条显示「删除 1 项」
            app.multiSelected.clear();
            app.canvas.setMultiSelected(app.multiSelected);
            app.selectedUid = newUids[0];
            app.canvas.setSelected(app.selectedUid);
            app.showToolbar(app.selectedUid);
            app.updateMultiBar();
            return;
        }
        // 一个都定位不到（整组被结构转换掉了）：选中状态已经不可信，直接清掉
        app.clearSelection();
        return;
    }
    // 拖动后选中被移动的节点（uid 可能变了）
    const newUid = newUids[0] ?? dragUids[0];
    if (app.canvas.getNode(newUid)) {
        app.multiSelected.clear();
        app.canvas.setMultiSelected(app.multiSelected);
        app.updateMultiBar();
        app.selectedUid = newUid;
        app.canvas.setSelected(newUid);
        app.showToolbar(newUid);
    }
    void previousTree;
}


/** 拖动后把按 uid 记账的本地集合整体重定向。 */
export function remapUidSets(app: MindMapApp, remap: Map<string, string>) : void {
    if (remap.size === 0) return;
    const remapSet = (set: Set<string>): void => {
        const next = new Set<string>();
        for (const uid of set) next.add(remap.get(uid) ?? uid);
        set.clear();
        for (const uid of next) set.add(uid);
    };
    remapSet(app.expandedUids);
    remapSet(app.collapsedUids);
    remapSet(app.knownUids);
    // 多选集合也要迁移：整体拖动后按旧 uid 留着会指到别的节点
    remapSet(app.multiSelected);
    if (app.selectedUid) app.selectedUid = remap.get(app.selectedUid) ?? app.selectedUid;
    // uid 变了：收起 / 已出现 / 展开集合都已重定向，同步持久化
    app.notifyViewStateChange();
}


/**
 * 拖动后计算旧 uid → 新 uid。
 *
 * uid 是结构路径，移动会让整棵被拖子树的路径变化；但子树形状不变，
 * 因此只要在新父节点下找到「同文本 + 同形状」的那棵子树，就能逐层配对。
 * 配对成功时画布直接把旧 wrapper / mini-CM 搬过去，拖动后零重建。
 */
export function computeDropRemap(app: MindMapApp, dragUid: string | string[], parentUid: string, oldTree: MindMapTreeNode, newTree: MindMapTreeNode) : Map<string, string> {
    const dragUids = Array.isArray(dragUid) ? dragUid : [dragUid];
    const remap = new Map<string, string>();
    // 匹配签名只认「类型 + 文本」：标题拖动后层级会变（# → ##），
    // 文本不变，仍然应该复用原来的显示实例（内容重建交给 ensureContent）。
    const signature = (node: MindMapTreeNode): string =>
        `${node.data._kind}\u0000${node.data.text}`;

    /**
     * 对齐两棵树上同一父节点下的子节点。
     *
     * 拖动一个节点会让它后面所有兄弟的 uid 整体前移（0/2 → 0/1 …），
     * 只按相同 uid 复用的话，这些兄弟全部「内容不匹配 → 销毁重建」，
     * 大文档一次 drop 要重建几十个 mini-CM（实测 ~900ms）。
     * 用 LCS 按内容对齐后，除被拖走的子树外都能原地复用。
     */
    const alignChildren = (oldParent: MindMapTreeNode, newParent: MindMapTreeNode): void => {
        const a = oldParent.children;
        const b = newParent.children;
        const n = a.length;
        const m = b.length;
        if (n === 0 || m === 0) return;
        if (n * m > 200_000) {
            // 极端宽的层级：退回按签名分桶的顺序匹配，避免 DP 占内存
            const buckets = new Map<string, MindMapTreeNode[]>();
            for (const node of b) {
                const key = signature(node);
                const list = buckets.get(key);
                if (list) list.push(node);
                else buckets.set(key, [node]);
            }
            for (const oldChild of a) {
                const match = buckets.get(signature(oldChild))?.shift();
                if (match) {
                    remap.set(oldChild.data.uid, match.data.uid);
                    alignChildren(oldChild, match);
                }
            }
            return;
        }
        // DP：dp[i][j] = a[i..] 与 b[j..] 的 LCS 长度
        const dp: number[][] = Array.from({ length: n + 1 }, () =>
            new Array<number>(m + 1).fill(0)
        );
        for (let i = n - 1; i >= 0; i -= 1) {
            for (let j = m - 1; j >= 0; j -= 1) {
                dp[i][j] =
                    signature(a[i]) === signature(b[j])
                        ? dp[i + 1][j + 1] + 1
                        : Math.max(dp[i + 1][j], dp[i][j + 1]);
            }
        }
        let i = 0;
        let j = 0;
        while (i < n && j < m) {
            if (signature(a[i]) === signature(b[j])) {
                remap.set(a[i].data.uid, b[j].data.uid);
                alignChildren(a[i], b[j]);
                i += 1;
                j += 1;
            } else if (dp[i + 1][j] >= dp[i][j + 1]) {
                i += 1;
            } else {
                j += 1;
            }
        }
    };

    // 根节点 uid 恒为 "0"
    remap.set(oldTree.data.uid, newTree.data.uid);
    alignChildren(oldTree, newTree);

    // 被拖子树单独配对：它们跨了父层，上面的按兄弟对齐匹配不到。
    // 落到新父节点下找「同文本 + 同类型 + 同子节点数」的那棵。
    // 多选整体拖动要逐个配对，已经配过的目标节点不能再用（同文本兄弟）。
    const newParent = findTreeNodeByUid(newTree, parentUid)?.node;
    if (!newParent) return remap;
    const claimed = new Set<string>();
    for (const uid of dragUids) {
        const oldNode = app.canvas.getNode(uid);
        if (!oldNode) continue;
        let target: MindMapTreeNode | null = null;
        for (const child of newParent.children) {
            if (claimed.has(child.data.uid)) continue;
            if (
                child.data.text === oldNode.text &&
                child.data._kind === oldNode.kind &&
                child.children.length === oldNode.children.length
            ) {
                target = child;
                break;
            }
        }
        if (!target) continue;
        claimed.add(target.data.uid);
        const pair = (from: MapNode, to: MindMapTreeNode): void => {
            remap.set(from.uid, to.data.uid);
            claimed.add(to.data.uid);
            const count = Math.min(from.children.length, to.children.length);
            for (let i = 0; i < count; i += 1) {
                pair(from.children[i], to.children[i]);
            }
        };
        pair(oldNode, target);
    }
    return remap;
}
