import { countColumn, type Text } from '@codemirror/state';
import type { SyntaxNode, Tree } from '@lezer/common';
import { listContinuationItem } from '../codemirror/extensions/livePreview/listPrefixes.js';
import type { LayoutRange } from './markdownLayout.js';

const tabColumns = 4;
const sourceMarker = /^([-*+]|\d{1,9}[.)])([ \t]+|$)/;

interface ItemIndent {
    from: number;
    sourceColumn: number;
    targetColumn: number;
    sourceContent: number;
    targetContent: number;
    dash: boolean;
}

function moveLeadingColumns(leading: string, sourceColumn: number, targetColumn: number): string {
    let column = 0;
    let index = 0;
    while (column < sourceColumn && index < leading.length) {
        column = leading[index] === '\t' ? nextTabAfter(column) : column + 1;
        index++;
    }
    return ' '.repeat(targetColumn + column - sourceColumn) + leading.slice(index);
}

function nearestListItem(node: SyntaxNode): SyntaxNode | null {
    for (let parent: SyntaxNode | null = node; parent; parent = parent.parent) {
        if (parent.name === 'ListItem') return parent;
    }
    return null;
}

function nextTabAfter(column: number): number {
    return (Math.floor(column / tabColumns) + 1) * tabColumns;
}

export function dashListIndentChanges(
    doc: Text,
    tree: Tree,
    protectedLines: Uint8Array,
    inScope: (first: number, last: number) => boolean
): Array<LayoutRange & { insert: string }> {
    const changes: Array<LayoutRange & { insert: string }> = [];
    for (let list = tree.topNode.firstChild; list; list = list.nextSibling) {
        if (list.name !== 'BulletList' && list.name !== 'OrderedList') continue;
        const first = doc.lineAt(list.from).number;
        const last = doc.lineAt(Math.max(list.from, list.to - 1)).number;
        if (!inScope(first, last)) continue;

        const items = new Map<number, ItemIndent>();
        const inferred: ItemIndent[] = [];
        for (let lineNumber = first; lineNumber <= last; lineNumber++) {
            const line = doc.line(lineNumber);
            const leading = /^[ \t]*/.exec(line.text)?.[0] ?? '';
            if (leading.length === line.length) continue;
            const position = line.from + leading.length;
            const node = tree.resolve(position, 1);
            const item = nearestListItem(node);
            if (!item) continue;
            const continuation = listContinuationItem(node);
            const indent = countColumn(leading, tabColumns);
            const marker = sourceMarker.exec(line.text.slice(leading.length));

            let owner = items.get(item.from);
            const recognized = node.name === 'ListMark' && node.from === position;
            const lazyDash = !recognized && continuation && marker?.[1] === '-' &&
                owner && indent > owner.sourceColumn;
            if (marker && !protectedLines[lineNumber] && (recognized || lazyDash)) {
                if (recognized) inferred.length = 0;
                const enclosingItem = item.parent?.parent;
                let parent = enclosingItem?.name === 'ListItem' ? items.get(enclosingItem.from) : undefined;
                if (lazyDash) {
                    // 多余的 Tab 有时会把标记变成父项的普通续行。沿用邻近项的深浅关系补回子项。
                    while (inferred.length && inferred[inferred.length - 1].sourceColumn >= indent) inferred.pop();
                    parent = inferred[inferred.length - 1] ?? owner;
                }
                const numberedDash = marker[1] === '-';
                let target = indent;
                if (numberedDash) {
                    target = parent ? Math.max(nextTabAfter(parent.targetColumn),
                        Math.ceil(parent.targetContent / tabColumns) * tabColumns) : 0;
                } else if (parent) {
                    target += parent.targetContent - parent.sourceContent;
                }
                const entry = {
                    from: item.from,
                    sourceColumn: indent,
                    targetColumn: target,
                    sourceContent: countColumn(leading + marker[0], tabColumns),
                    targetContent: countColumn(' '.repeat(target) + marker[0], tabColumns),
                    dash: numberedDash,
                };
                if (recognized) items.set(item.from, entry);
                else inferred.push(entry);

                const prefix = numberedDash ? '\t'.repeat(target / tabColumns) : ' '.repeat(target);
                if ((numberedDash || target !== indent) && prefix !== leading) {
                    changes.push({ from: line.from, to: position, insert: prefix });
                }
                continue;
            }

            const implicitOwner = inferred[inferred.length - 1];
            if (implicitOwner?.from === item.from && indent >= implicitOwner.sourceContent) owner = implicitOwner;
            if (owner?.dash && continuation && !protectedLines[lineNumber] && !marker) {
                // 普通续行统一缩进到列表正文列。深层列表复用标记行的 Tab，再补正文前的空格。
                const prefix = '\t'.repeat(owner.targetColumn / tabColumns) +
                    ' '.repeat(owner.targetContent - owner.targetColumn);
                if (prefix !== leading) changes.push({ from: line.from, to: position, insert: prefix });
                continue;
            }

            // 围栏等结构只平移所属列表项的外层缩进，保留内容的相对位置。
            if (!owner || indent < owner.sourceContent || owner.targetContent === owner.sourceContent) continue;
            const shifted = moveLeadingColumns(leading, owner.sourceContent, owner.targetContent);
            changes.push({ from: line.from, to: position, insert: shifted });
        }
    }
    return changes;
}
