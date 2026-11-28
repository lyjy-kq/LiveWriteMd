/** 软换行按整条逻辑行对齐，包括元素后面的正文以及同一行其他展开元素。 */
import type { EditorState } from '@codemirror/state';
import type { Tree } from '@lezer/common';
import type { InlineMeasurePart } from '../decor/layoutMetrics.js';
import {
    computeOpenScales,
    openElementOnLine,
    openInlinePart,
    renderedInlineParts,
    withInlineAncestors,
    type OpenScale,
    type OpenScaleInput,
} from './openScale.js';
import { WrapSim, type WrapRead } from './wrapSim.js';

const WRAP_TOLERANCE_PX = 0.0625;
const MAX_MARGIN_PX = 60;
const MAX_NEGATIVE_MARGIN_PX = 4;
const WRAP_CONTAINERS = new Set([
    'Document', 'Paragraph', 'ListItem', 'BulletList', 'OrderedList', 'Blockquote',
    'StrongEmphasis', 'Emphasis', 'Strikethrough', 'SetextHeading1', 'SetextHeading2',
]);
const wrapScaleCache = new Map<string, OpenScale[]>();

export function openWrapCacheStats(): { wrapScaleEntries: number } {
    return { wrapScaleEntries: wrapScaleCache.size };
}

function canSimulateRow(text: string, input: OpenScaleInput): boolean {
    // widget 和双向文本无法用普通 span 准确复刻，沿用单行补偿。
    if (!input.layout.wrapping || input.layout.width <= 0 || /[\t$\u0590-\u08ff]|!\[|\[\^|\[[ xX]\]/.test(text)) return false;
    for (let parent = input.info.node.parent; parent; parent = parent.parent) {
        if (!WRAP_CONTAINERS.has(parent.name) && !parent.name.startsWith('ATXHeading')) {
            return false;
        }
    }
    return true;
}

/** 优先保住行高和折行数，其次对齐每一段未切换文字的坐标。 */
function wrapScore(target: WrapRead, candidate: WrapRead): number {
    let error = Math.abs(candidate.height - target.height) * 1000;
    for (let index = 0; index < target.segments.length; index++) {
        const expected = target.segments[index];
        const actual = candidate.segments[index];
        if (index % 2 === 1) {
            // 被展开的内容只比较首尾。内部换行点可以变化，后续正文仍按每个片段对齐。
            const expectedEnd = expected.at(-1);
            const actualEnd = actual.at(-1);
            if (expectedEnd && actualEnd) {
                error = Math.max(error, Math.abs(expected[0].left - actual[0].left),
                    Math.abs(expectedEnd.right - actualEnd.right), Math.abs(expectedEnd.top - actualEnd.top) * 100);
            }
            continue;
        }
        error = Math.max(error, Math.abs(expected.length - actual.length) * 1000);
        for (let fragment = 0; fragment < Math.min(expected.length, actual.length); fragment++) {
            error = Math.max(error, Math.abs(expected[fragment].top - actual[fragment].top) * 100,
                Math.abs(expected[fragment].left - actual[fragment].left),
                Math.abs(expected[fragment].right - actual[fragment].right));
        }
    }
    return error;
}

function sourceParts(state: EditorState, { info, layout }: OpenScaleInput, scale: OpenScale): InlineMeasurePart[] {
    let from = info.from;
    const parts = scale.visualFragments?.map((fragment) => {
        const to = from + fragment.length;
        const part = openInlinePart(state, openElementOnLine(info, from, to), fragment.scale);
        from = to;
        return part;
    }) ?? [openInlinePart(state, info, scale)];
    return withInlineAncestors(info, layout, parts);
}

interface WrapEntry extends OpenScaleInput {
    index: number;
    result: OpenScale;
}

interface WrapJob {
    key: string;
    entries: WrapEntry[];
    target: number;
    initial: number;
    addProbe: (sim: WrapSim, results: OpenScale[]) => number;
}

export function computeOpenScalesWrapped(
    state: EditorState,
    tree: Tree,
    inputs: OpenScaleInput[],
    singleLineResults: OpenScale[]
): OpenScale[] {
    const results = singleLineResults.slice();
    const rows = new Map<number, WrapEntry[]>();
    inputs.forEach((entry, index) => {
        if (!entry.layout.wrapping) return;
        const from = state.doc.lineAt(entry.info.from).from;
        const peers = rows.get(from) ?? [];
        peers.push({ ...entry, index, result: results[index] });
        rows.set(from, peers);
    });

    const baseline = new WrapSim();
    const jobs: WrapJob[] = [];
    for (const [from, entries] of rows) {
        const line = state.doc.lineAt(from);
        if (entries.some((entry) => entry.info.to > line.to || !canSimulateRow(line.text, entry))) continue;
        entries.sort((first, second) => first.info.from - second.info.from);
        const layout = entries[0].layout;
        const rendered = (start: number, end: number) =>
            renderedInlineParts(state, tree.topNode, start, end, layout, true);
        const parts: InlineMeasurePart[][] = [];
        let cursor = line.from;
        for (const { info } of entries) {
            parts.push(rendered(cursor, info.from), rendered(info.from, info.to));
            cursor = info.to;
        }
        parts.push(rendered(cursor, line.to));
        const addProbe = (sim: WrapSim, scales: OpenScale[]) => {
            const segments = parts.slice();
            entries.forEach((entry, index) => {
                segments[2 * index + 1] = sourceParts(state, entry, scales[index]);
            });
            return sim.add(layout, segments);
        };
        const initialScales = entries.map((entry) => entry.result);
        const key = JSON.stringify([layout, line.text, entries.map(({ info, result }) => [info.from - from, info.to - from, result]), parts],
            (key, value) => key === 'sourceFrom' ? value - from : value);
        const cached = wrapScaleCache.get(key);
        if (cached) {
            entries.forEach((entry, index) => { results[entry.index] = cached[index]; });
            continue;
        }
        const trackText: number[] = [];
        entries.forEach(({ info }, index) => {
            if (info.node.name === 'StrongEmphasis') trackText.push(2 * index + 1);
        });
        jobs.push({
            key, entries, addProbe,
            target: baseline.add(layout, parts, trackText),
            initial: addProbe(baseline, initialScales),
        });
    }

    const baselines = baseline.flush();
    const fragmentInputs: OpenScaleInput[] = [];
    const fragmentPlans = jobs.map((job) => {
        const target = baselines[job.target];
        if (wrapScore(target, baselines[job.initial]) <= WRAP_TOLERANCE_PX) return [];
        return job.entries.map(({ info, layout }, index) => {
            const fragments = target.textFragments.get(2 * index + 1) ?? [];
            return fragments.map((fragment, fragmentIndex) => {
                const from = fragmentIndex === 0 ? info.from : fragment.from;
                const to = fragments[fragmentIndex + 1]?.from ?? info.to;
                const inputIndex = fragmentInputs.length;
                fragmentInputs.push({ info: openElementOnLine(info, from, to), layout, targetWidth: fragment.width });
                return { length: to - from, width: fragment.width, inputIndex };
            });
        });
    });
    const fragmentScales = computeOpenScales(state, fragmentInputs);
    const alternatives = new WrapSim();
    const pending = jobs.map((job, jobIndex) => {
        const target = baselines[job.target];
        const initial = job.entries.map((entry) => entry.result);
        const initialScore = wrapScore(target, baselines[job.initial]);
        if (initialScore <= WRAP_TOLERANCE_PX) return { job, target, initial, initialScore, probes: [] };
        // 常用字号保持单行结果。只有折行已经变化的行才追加候选字号。
        const probes: Array<{ scales: OpenScale[]; read: WrapRead | number }> = [
            { scales: initial, read: baselines[job.initial] },
        ];
        const plans = fragmentPlans[jobIndex];
        if (plans.some((plan) => plan.length > 0)) {
            // 每个视觉行继续占用原来的宽度，首尾修饰符只从各自那一行借空间。
            const scales = initial.map((result, index) => {
                const visualFragments = plans[index].map(({ length, width, inputIndex }) => ({
                    length, scale: { ...fragmentScales[inputIndex], boxWidth: width },
                }));
                return visualFragments.length > 0 ? { ...result, visualFragments } : result;
            });
            probes.push({ scales, read: job.addProbe(alternatives, scales) });
        }
        // 标记本身可能引入新的内部断点。仅对渲染时本来没断开的元素尝试保留整段。
        if (initial.some((_, index) => target.segments[2 * index + 1].length === 1)) {
            const scales = initial.map((result, index) => ({
                ...result, keepOnOneLine: target.segments[2 * index + 1].length === 1,
            }));
            probes.push({ scales, read: job.addProbe(alternatives, scales) });
        }
        for (const offset of [0.025, -0.025, 0.05, -0.05, 0.1, -0.1, 0.2, -0.2, 0.35, 0.5]) {
            const scales = initial.map((result) => ({
                ...result, scale: Math.max(0.55, Math.min(1.12, result.scale + offset)), marginRight: 0,
            }));
            probes.push({ scales, read: job.addProbe(alternatives, scales) });
        }
        return { job, target, initial, initialScore, probes };
    });
    const alternativeReads = alternatives.flush();

    // 尾差会改变折行机会。加上间距以后重新排整行，只有实际更接近才采用。
    const verify = new WrapSim();
    const finalJobs = pending.map(({ job, target, initial, initialScore, probes }) => {
        const candidates = probes.map(({ scales, read }) => {
            const measured = typeof read === 'number' ? alternativeReads[read] : read;
            const fitted = scales.map((result, index) => {
                if (result.visualFragments) return result;
                const segment = 2 * index + 1;
                const before = target.segments[segment].at(-1);
                const after = measured.segments[segment].at(-1);
                if (!before || !after || Math.abs(before.top - after.top) > 2) return result;
                const marginRight = result.marginRight + before.right - after.right;
                // 让剩余的候选字号承担大幅缩宽，负边距过大时会拉着后缀盖住源码。
                return marginRight >= -MAX_NEGATIVE_MARGIN_PX && marginRight <= MAX_MARGIN_PX
                    ? { ...result, marginRight } : result;
            });
            return { scales, measured, fitted, probe: job.addProbe(verify, fitted) };
        });
        return { job, target, initial, initialScore, candidates };
    });
    const verified = verify.flush();
    for (const { job, target, initial, initialScore, candidates } of finalJobs) {
        let best = initial;
        let bestScore = initialScore;
        for (const candidate of candidates) {
            const rawScore = wrapScore(target, candidate.measured);
            const fittedScore = wrapScore(target, verified[candidate.probe]);
            const score = Math.min(rawScore, fittedScore);
            if (score < bestScore - WRAP_TOLERANCE_PX) {
                best = rawScore <= fittedScore ? candidate.scales : candidate.fitted;
                bestScore = score;
            }
        }
        if (wrapScaleCache.size >= 200) wrapScaleCache.clear();
        wrapScaleCache.set(job.key, best);
        job.entries.forEach((entry, index) => { results[entry.index] = best[index]; });
    }
    return results;
}
