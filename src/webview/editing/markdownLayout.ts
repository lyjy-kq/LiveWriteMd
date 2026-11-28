import { isolateHistory } from '@codemirror/commands';
import { DocInput, syntaxTree } from '@codemirror/language';
import { Transaction, type ChangeSet, type ChangeSpec, type EditorState } from '@codemirror/state';
import { EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view';
import { pairDollarLines } from '../codemirror/extensions/livePreview/math/mathCollect.js';
import { listContinuationItem } from '../codemirror/extensions/livePreview/listPrefixes.js';
import { tunedMarkdownLanguage } from '../codemirror/extensions/markdownParser.js';
import { parseQuickCards } from '../mindmap/edit/staging.js';
import { dashListIndentChanges } from './dashListIndent.js';

export interface LayoutRange {
    from: number;
    to: number;
}

const blankLine = /^[ \t]*$/;
const literalBlocks = /^(FencedCode|CodeBlock|HTMLBlock|CommentBlock|ProcessingInstructionBlock|Table|LinkReference)$/;
const sectionBlock = /^(ATXHeading[1-6]|BulletList|OrderedList)$/;

export function markdownLayoutChanges(state: EditorState, ranges?: readonly LayoutRange[], listIndentOnly = false): ChangeSpec[] {
    const { doc } = state;
    const tree = tunedMarkdownLanguage.parser.parse(new DocInput(doc));
    const linesInScope = ranges?.map(({ from, to }) => ({
        first: doc.lineAt(from).number,
        last: doc.lineAt(Math.max(from, to - 1)).number,
    }));
    const inScope = (first: number, last: number) => !linesInScope ||
        linesInScope.some((range) => range.first <= last && first <= range.last);

    // 公式、代码和卡片中的空白可能有意义，保护整段源码。
    const protectedLines = new Uint8Array(doc.lines + 1);
    const protect = (first: number, last: number) => protectedLines.fill(1, first, last + 1);
    tree.iterate({ enter: (node) => {
        if (!literalBlocks.test(node.name)) return;
        protect(doc.lineAt(node.from).number, doc.lineAt(Math.max(node.from, node.to - 1)).number);
        return false;
    }});
    if (doc.line(1).text.trim() === '---') {
        for (let line = 2; line <= doc.lines; line++) {
            const marker = doc.line(line).text.trim();
            if (marker !== '---' && marker !== '...') continue;
            protect(1, line);
            break;
        }
    }
    const source = doc.toString();
    if (source.includes('<<<')) {
        for (const card of parseQuickCards(source)) protect(card.fromLine + 1, card.toLine + 1);
    }
    if (source.includes('$$')) {
        for (const [first, last] of pairDollarLines(state, tree)) protect(first, last);
    }

    const changes = dashListIndentChanges(doc, tree, protectedLines, inScope);
    if (listIndentOnly) return changes;
    for (let line = 1; line <= doc.lines;) {
        if (protectedLines[line] || !blankLine.test(doc.line(line).text)) {
            line++;
            continue;
        }
        const first = line;
        while (line <= doc.lines && !protectedLines[line] && blankLine.test(doc.line(line).text)) line++;
        if (first > 1 && line <= doc.lines && line - first > 1 && inScope(first - 1, line)) {
            changes.push({ from: doc.line(first).from, to: doc.line(line).from, insert: '\n' });
        }
    }

    // 在相邻的顶层章节、正文与独立列表之间补一个空行。保留导图标题的正文续行。
    for (let block = tree.topNode.firstChild; block; block = block.nextSibling) {
        const previous = block.prevSibling;
        if (!previous || !sectionBlock.test(block.name)) continue;
        if (!block.name.startsWith('ATXHeading') && previous.name !== 'Paragraph') continue;
        const first = doc.lineAt(block.from);
        const last = doc.lineAt(Math.max(previous.from, previous.to - 1));
        if (first.number === last.number + 1 && inScope(last.number, first.number) &&
            !protectedLines[first.number] && !protectedLines[last.number]) {
            changes.push({ from: first.from, to: first.from, insert: '\n' });
        }
    }
    return changes.sort((left, right) => left.from - right.from || left.to - right.to);
}

export function formatMarkdownLayout(view: EditorView, ranges?: readonly LayoutRange[], listIndentOnly = false): ChangeSet | null {
    if (!view.state.facet(EditorView.editable) || view.state.readOnly || view.composing) return null;
    const specs = markdownLayoutChanges(view.state, ranges, listIndentOnly);
    if (specs.length === 0) return null;
    const changes = view.state.changes(specs);
    view.dispatch({
        changes,
        annotations: [Transaction.userEvent.of('input.format'), isolateHistory.of('full')],
    });
    return changes;
}

/** 离开已编辑的行再整理缩进，输入、Tab 调整和中文组词期间保留当前光标位置。 */
export const autoDashListIndent = ViewPlugin.fromClass(class {
    private pending: LayoutRange[] = [];
    private timer: number | undefined;

    update(update: ViewUpdate): void {
        if (update.docChanged) {
            const edited = update.transactions.some((transaction) => transaction.docChanged &&
                !transaction.isUserEvent('input.format') &&
                ['input', 'delete', 'move.line', 'indent'].some((event) => transaction.isUserEvent(event)));
            if (!edited) {
                this.pending = [];
            } else {
                this.pending = this.pending.map(({ from, to }) => ({
                    from: update.changes.mapPos(from, -1),
                    to: update.changes.mapPos(to, 1),
                }));
                update.changes.iterChangedRanges((_from, _to, from, to) => {
                    const line = update.state.doc.lineAt(from);
                    const last = update.state.doc.lineAt(Math.max(from, to - 1));
                    const tree = syntaxTree(update.state);
                    let editedList = false;
                    for (let lineNumber = line.number; lineNumber <= last.number; lineNumber++) {
                        const current = update.state.doc.line(lineNumber);
                        const content = current.text.trimStart();
                        if (/^-(?:[ \t]|$)/.test(content)) {
                            editedList = true;
                            break;
                        }
                        if (!content) continue;
                        const position = current.to - content.length;
                        const owner = listContinuationItem(tree.resolve(position, 1));
                        const mark = owner?.getChild('ListMark');
                        if (mark && update.state.sliceDoc(mark.from, mark.to) === '-') {
                            editedList = true;
                            break;
                        }
                    }
                    if (!editedList) return;
                    if (this.pending.some((range) => range.from <= from && range.to >= to)) return;
                    this.pending.push({ from, to });
                });
            }
        }
        if (update.docChanged || update.selectionSet || update.focusChanged) this.schedule(update.view);
    }

    schedule(view: EditorView): void {
        if (this.pending.length === 0 || this.timer !== undefined) return;
        this.timer = window.setTimeout(() => {
            this.timer = undefined;
            if (view.composing || this.pending.length === 0) return;
            const { doc, selection } = view.state;
            const active = view.hasFocus ? selection.ranges.map((range) => ({
                from: doc.lineAt(range.from).from,
                to: doc.lineAt(range.to).to,
            })) : [];
            const stillEditing = ({ from, to }: LayoutRange) => active.some((range) => {
                const last = Math.max(from, to - 1);
                return range.from <= last && from <= range.to;
            });
            const ready = this.pending.filter((range) => !stillEditing(range));
            if (ready.length === 0) return;
            const waiting = this.pending.filter(stillEditing);
            const changes = formatMarkdownLayout(view, ready, true);
            this.pending = changes ? waiting.map(({ from, to }) => ({
                from: changes.mapPos(from, -1),
                to: changes.mapPos(to, 1),
            })) : waiting;
        }, 0);
    }

    destroy(): void {
        if (this.timer !== undefined) window.clearTimeout(this.timer);
    }
}, {
    eventObservers: {
        compositionend(_event, view) {
            this.schedule(view);
        },
    },
});
