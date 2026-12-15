/**
 * 幻灯片模式控制器。
 *
 * 职责：
 * - 在 #slides 里搭工具栏 / 16:9 画布 / 缩略图栏；
 * - 文档 → 块 → 逻辑页 → 物理页（模型与分页在 slidesModel / slidesPaginate）；
 * - 测量块高度（带缓存，只重测改过的块）；
 * - 当前页由块级 mini-CM 组成，点击原地编辑，提交后最小改动回写全文；
 * - 翻页 / 键盘 / 主题 / 目录跳转 / 生命周期。
 *
 * 设计取舍：
 * - 块级 mini-CM 直接复用导图节点的 createNodeDisplay（显示态 = live 本尊）；
 * - 页面按「页码锚点」缓存，当前页前后各预加载 5 页，加载过的页面不再
 *   销毁（翻页只是切 visibility，不再重建 mini-CM，所以翻页是瞬时的）；
 * - 高度缓存按「块 id（含源码哈希）+ 字号」，源码一改自然失效；
 * - 表格列宽测量需要「当前块自己的字体环境」，创建表格块后把测量根切到
 *   它的 .cm-content 并触发一次表格重排（见 textMeasure.setMeasureRootOverride）。
 *
 * @module webview/slides/slidesApp
 */

import type { LanguageDescription } from '@codemirror/language';
import { redo, redoDepth, undo, undoDepth } from '@codemirror/commands';
import { toggleBold, toggleInlineCode, toggleItalic } from '../codemirror/extensions/keymap.js';
import {
    createNodeDisplay,
    type NodeDisplay,
} from '../mindmap/miniCm.js';
import {
    maskQuickCardLines,
    parseQuickCards,
} from '../mindmap/edit/staging.js';
import { setMeasureRootOverride } from '../codemirror/extensions/livePreview/measure/textMeasure.js';
import { measureWhitespacePx } from '../codemirror/extensions/livePreview/measure/listIndent.js';
import { copyToClipboard, tableRemeasureEffect } from '../codemirror/extensions/livePreview/state.js';
import {
    runTableCommand,
    type TableCommand,
} from '../codemirror/extensions/livePreview/table/tableCommands.js';
import { tableCellAtEvent } from '../codemirror/extensions/livePreview/table/tablePointer.js';
import { TABLE_MENU_ITEMS } from '../editing/editorContextMenu.js';
import { MODE_SWITCH_ITEMS } from '../editing/modeSwitchMenu.js';
import { createContextMenu, handleContextMenuKey, type ContextMenuItem } from '../editing/contextMenu.js';
import { settingsState } from '../settings/settingsState.js';
import { sendLog } from '../host/logForward.js';
import { beginSpan, endSpan } from '../perf/perfProbe.js';
import type { EditorMode, ThemeType } from '../../shared/types.js';
import { ensureSlidesCss } from './slidesStyles.js';
import { fitEndPattern, readEndPattern, type EndPattern } from './slidesEndPattern.js';
import {
    bodyFontSize,
    findLogicalSlideByLine,
    findNearestLogicalSlideByLine,
    flattenItems,
    parseDeck,
    plainHeading,
    setSlideBodyFontPx,
    setSlideTypographyMode,
    titleFontSize,
    type Deck,
    type LayoutKind,
    type LogicalSlide,
    type SlideBlock,
    type SlidePage,
    type SlidesTypography,
} from './slidesModel.js';
import {
    BLOCK_GAP,
    COLUMN_W,
    CONTENT_H,
    CONTENT_W,
    isSlideMeasured,
    paginateDeck,
    previewLayoutResolution,
    type MeasureResult,
} from './slidesPaginate.js';
import {
    findPageIndexByLine,
    firstSourceLine,
    chapterIndexForPage,
    noteTextForPage,
    notesForPage,
    pageBreadcrumbs,
    pageSnippet,
} from './slidesNavigation.js';
import {
    breakBeforePage,
    deleteSlidePage,
    formatSourceRange,
    setSlideLayout,
    setSlideNote,
    type SlideCommandResult,
} from './slidesCommands.js';
import { slidesAudienceText } from '../../shared/slidesAudience.js';

/** 嵌套节点每深一级的视觉缩进：源码已去缩进，用内边距补回层级。 */
const NODE_INDENT_PX = 20;

/** 幻灯片配色主题设置。 */
export type SlidesThemeSetting = 'auto' | 'paper' | 'ink' | 'indigo';
/** 实际生效的 deck 主题（auto 会解析成纸或墨）。 */
export type SlidesDeckTheme = 'paper' | 'ink' | 'indigo';
/** 标题分页级别设置。 */
export type SlidesHeadingSetting = 'auto' | 1 | 2 | 3;
/** 页面四周的装饰：无 / 内嵌发丝线 / 四角标记。 */
export type SlidesFrameSetting = 'none' | 'rule' | 'corners';
/** 内容页顶部的标题面包屑，独立于正文和续页标题。 */
export type SlidesHeaderSetting = 'breadcrumb' | 'none';

export interface SlidesRuntimeSettings {
    theme: SlidesThemeSetting;
    headingLevel: SlidesHeadingSetting;
    frame: SlidesFrameSetting;
    typography: SlidesTypography;
    header: SlidesHeaderSetting;
    endPattern: EndPattern;
}

/**
 * 幻灯片诊断计数（性能浮层 / 内存报告用）。
 *
 * 这些字段是为了把「卡在哪一步」直接摊开：翻页耗时、是否等测量、
 * 后台测量队列、页面构建、分页、进入编辑，以及缓存页 / 常驻 CM 的
 * 规模。字段只做观测，不参与任何渲染决策。
 */
export interface SlidesDebugStats {
    /** 物理页总数。 */
    pages: number;
    /** 逻辑页数。 */
    logicalSlides: number;
    /** 顶层内容块数。 */
    blocks: number;
    /** 已渲染页面缓存条目数。 */
    cachedPages: number;
    /** 缓存页里常驻的块编辑器（mini-CM）总数。 */
    cmCount: number;
    /** 还没实测的逻辑页数（后台补测队列长度）。 */
    measurePending: number;
    /** 是否还有测量在排队 / 执行。 */
    measuring: boolean;
    /** 是否还有空闲预加载任务。 */
    preloadPending: boolean;
    /** 最近一次整篇重建（解析 → 首屏测量 → 分页 → 渲染）耗时。 */
    lastRebuildMs: number;
    /** 最近一次测量批次的耗时与创建的 CM 数。 */
    lastMeasureMs: number;
    lastMeasureCm: number;
    measureRuns: number;
    /** 最近一次分页耗时。 */
    lastPaginateMs: number;
    paginateRuns: number;
    /** 最近一次翻页（按键 → 页面骨架可见）耗时；waitMeasure 表示触发了后台补测。 */
    lastFlipMs: number;
    lastFlipWaitMeasure: boolean;
    /** 翻页 → 目标页正文全部填完（-1 表示还在填 / 没测到）。 */
    lastFlipSettleMs: number;
    flips: number;
    maxFlipMs: number;
    /** 正文填充队列：还有多少页 / 多少块没建。 */
    fillQueueLen: number;
    fillPendingBlocks: number;
    fillRuns: number;
    lastFillBlockMs: number;
    maxFillBlockMs: number;
    /** 最近一次整页构建耗时（预加载与现场构建都记）。 */
    lastPageBuildMs: number;
    pageBuilds: number;
    /** 因 LRU 上限被回收的页面数（会话累计）。 */
    evictedPages: number;
    /** 最近一次点击块 → 进入编辑（同步部分）的耗时。 */
    lastEditEnterMs: number;
}

export interface SlidesAppOptions {
    /** 编辑提交后的新全文；上层写回隐藏主 CM。 */
    onEdit: (fullText: string) => void;
    /** Ctrl+S：先提交当前编辑，再落盘。 */
    onSave: (fullText: string) => void;
    /** 持久化单条设置（主题按钮）。 */
    onPersistSetting: (key: string, value: string) => void;
    /** mini-CM 代码块高亮语言表（与主编辑器同款）。 */
    codeLanguages: readonly LanguageDescription[];
    /** 分页结果变化：上层刷新大纲里的页码标注。 */
    onPagesChange?: () => void;
    /** 当前页第一行（0-based）变化：上层同步大纲高亮。 */
    onActiveLineChange?: (line0: number | null) => void;
    /** Webview 无权全屏时，将当前文档快照交给扩展宿主放映。 */
    onOpenPresentation?: (content: string, startLine: number | null, fontSize: number) => void;
    /** 把清理过作者信息的演示快照交给扩展导出逐页 PDF。 */
    onExportPdf?: (content: string) => void;
    /** 从只读片段 / 选中页回到文本模式并定位源行。 */
    onRevealSource?: (line0: number) => void;
    /** 独立放映窗口提供这个回调，页面进入只读放映态。 */
    onExitPresentation?: () => void;
    /** 独立窗口没有主编辑器，从快照读取正文基准字号。 */
    presentationFontSize?: number;
    /** 撤销 / 重做（页面浏览态，编辑中由 mini-CM 自己的历史处理）。 */
    onUndo?: () => void;
    onRedo?: () => void;
    /**
     * 右键菜单「切换模式」：宿主转成 `editorAction: setMode`，与编辑器
     * 标题栏的模式按钮走同一条链路；缺省则右键菜单里不出现这一项。
     */
    onSwitchMode?: (mode: EditorMode) => void;
}

const THEME_ORDER: SlidesThemeSetting[] = ['auto', 'paper', 'ink', 'indigo'];
const FRAME_ORDER: SlidesFrameSetting[] = ['none', 'rule', 'corners'];
const FRAME_LABEL: Record<SlidesFrameSetting, string> = {
    none: '无',
    rule: '细线框',
    corners: '四角标记',
};
const THEME_LABEL: Record<SlidesThemeSetting, string> = {
    auto: '自动',
    paper: '纸',
    ink: '墨',
    indigo: '靛',
};
const DECK_LABEL: Record<SlidesDeckTheme, string> = {
    paper: '纸',
    ink: '墨',
    indigo: '靛',
};
const LAYOUT_LABEL: Record<LayoutKind, string> = {
    cover: '封面',
    section: '章节',
    content: '正文',
    'two-column': '图文双栏',
    media: '媒体',
    quote: '引用',
    code: '代码',
    statement: '金句',
    fact: '大数字',
    'image-split': '半幅图',
    'list-columns': '列表分栏',
    end: '结束',
};
const LAYOUT_ORDER: readonly (LayoutKind | 'auto')[] = [
    'auto',
    'content',
    'statement',
    'fact',
    'image-split',
    'list-columns',
    'two-column',
    'section',
    'end',
];

/** 工具栏统一使用 16px 线性图标，按钮文字放到 title / aria-label。 */
const TOOLBAR_ICONS = {
    prev:
        '<svg class="slides-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>',
    next:
        '<svg class="slides-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>',
    overview:
        '<svg class="slides-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><rect x="14" y="14" width="6" height="6" rx="1"/></svg>',
    layout:
        '<svg class="slides-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M3.5 9.5h17M9.5 9.5v10"/></svg>',
    check:
        '<svg class="slides-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="m8 12 2.5 2.5L16.5 9"/></svg>',
    theme:
        '<svg class="slides-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5a8.5 8.5 0 1 0 0 17V3.5Z"/><circle cx="12" cy="12" r="8.5"/></svg>',
    frame:
        '<svg class="slides-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5"/><rect x="8" y="8" width="8" height="8" rx="1"/></svg>',
    typography:
        '<svg class="slides-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19 10.5 5h3L19 19M7.5 14h9"/></svg>',
    rehearsal:
        '<svg class="slides-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h9l4 4v12H6z"/><path d="M15 4v4h4M9 12h6M9 16h5"/></svg>',
    play:
        '<svg class="slides-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 9 6-9 6z" fill="currentColor" stroke="none"/></svg>',
    start:
        '<svg class="slides-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5v14"/><path d="m10 6 8 6-8 6z" fill="currentColor" stroke="none"/></svg>',
    export:
        '<svg class="slides-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v10m0 0 4-4m-4 4-4-4M5 18h14"/></svg>',
    rebuild:
        '<svg class="slides-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/></svg>',
    close:
        '<svg class="slides-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>',
} as const;

const MENU_DIVIDER: ContextMenuItem = { label: '' };
const menuIcon = (path: string) =>
    `<svg class="slides-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
const MENU_ICONS = {
    first: menuIcon('M5 5v14m13-13-7 6 7 6'),
    last: menuIcon('M19 5v14M6 6l7 6-7 6'),
    jump: menuIcon('M9 4 6 20M18 4l-3 16M4 9h17M3 15h17'),
    undo: menuIcon('M9 5 4 10l5 5M4 10h11a5 5 0 0 1 0 10h-3'),
    redo: menuIcon('m15 5 5 5-5 5m5-5H9a5 5 0 0 0 0 10h3'),
    copy: menuIcon('M9 9h11v12H9zM15 6V3H4v12h2'),
    edit: menuIcon('M4 16 16 4l4 4L8 20H4zM13 7l4 4'),
    table: menuIcon('M3 5h18v14H3zM3 10h18M3 15h18M10 10v9'),
    source: menuIcon('m8 7-5 5 5 5m8-10 5 5-5 5M14 4l-4 16'),
    split: menuIcon('M4 8V4h16v4M4 16v4h16v-4M3 12h3m4 0h4m4 0h3'),
    mode: menuIcon('m12 3 9 5-9 5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5'),
    screen: menuIcon('M3 5h18v13H3zM8 21h8'),
    save: menuIcon('M4 3h12l4 4v14H4zM8 3v6h8V3M8 21v-7h8v7'),
    trash: menuIcon('M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7'),
};

const PAGE_W = 1280;
const PAGE_H = 720;

/** 读取设置面板里的幻灯片选项。 */
export function readSlidesSettings(): SlidesRuntimeSettings {
    const rawTheme = settingsState.getString('slidesTheme') || 'auto';
    const theme: SlidesThemeSetting = (
        ['auto', 'paper', 'ink', 'indigo'] as const
    ).includes(rawTheme as SlidesThemeSetting)
        ? (rawTheme as SlidesThemeSetting)
        : 'auto';

    const rawLevel = settingsState.getString('slidesHeadingLevel') || 'auto';
    const headingLevel: SlidesHeadingSetting =
        rawLevel === '1'
            ? 1
            : rawLevel === '2'
              ? 2
              : rawLevel === '3'
                ? 3
                : 'auto';

    const rawFrame = settingsState.getString('slidesFrame') || 'none';
    const frame: SlidesFrameSetting = (
        ['none', 'rule', 'corners'] as const
    ).includes(rawFrame as SlidesFrameSetting)
        ? (rawFrame as SlidesFrameSetting)
        : 'none';
    const typography: SlidesTypography =
        settingsState.getString('slidesTypography') === 'projection'
            ? 'projection'
            : 'editor';
    const header: SlidesHeaderSetting =
        settingsState.getString('slidesRunningHeader') === 'none'
            ? 'none'
            : 'breadcrumb';
    const endPattern = readEndPattern(settingsState.getString('slidesEndPattern'));
    return { theme, headingLevel, frame, typography, header, endPattern };
}

/** 待测量的块；只记「测什么」，等真正测量时再建 mini-CM。 */
interface MeasureRequest {
    block: SlideBlock;
    font: number;
    /** 测量宽度：整页宽（单栏）或半页宽（双栏候选）。 */
    width: number;
    /** 高度缓存键：id + 字号 + 宽度。 */
    key: string;
    isTitle: boolean;
}

/** 正在测量的块：mini-CM 已经建好并挂在测量宿主里。 */
interface MeasureEntry extends MeasureRequest {
    wrap: HTMLElement;
    display: NodeDisplay;
}

/**
 * 一屏最多同时挂多少个测量块。
 *
 * 所有测量块同处一个宿主里时，每新建一个 CM 都会让它测量自己的 DOM，
 * 而浏览器要为**整个宿主**重排一次 —— 块越多每次越慢，整体是 O(N²)。
 * 40 个小节（约 200 块）实测能到 68 秒。分块后每次只让浏览器排 3 块，
 * 成本回到线性，并且块之间能让出主线程 —— 单次同步任务控制在
 * 100~200ms，翻页 / 补测时不会出现半秒级的掉帧。
 */
const MEASURE_CHUNK = 3;

/**
 * 页面预加载半径：当前页前后各 5 页。
 *
 * 预加载只建 DOM / mini-CM，不做测量；已经建过的页面永远保留（用户明确
 * 要求「加载过的不卸载」），翻页时只切 visibility，所以来回翻页没有
 * 重建成本。首次打开仍只渲染当前页，其余页在空闲帧里逐页补上。
 */
const PRELOAD_RADIUS = 5;

/**
 * 已渲染页面上限（LRU）。
 *
 * 用户允许「加载过的页不卸载」，但页面常驻的是一整套 mini-CM：真实
 * 165 页 deck 会攒出数百个 EditorView（内存 + 每帧样式/布局压力）。
 * 保留最近 24 页：普通短 deck 仍然全部命中；长 deck 翻回去时按需重建
 * 一页骨架 + 逐块补齐（每块几毫秒），比把内存堆到几百 MB 更划算。
 */
const MAX_CACHED_PAGES = 24;

/** 高度会异步变化（渲染/解码/重排发生在后续帧）的块类型。 */
const ASYNC_BLOCK_KINDS = new Set(['image', 'mermaid', 'math', 'table']);

/**
 * 单个测量实例就很贵的块类型。
 *
 * 这些块一个 mini-CM 的创建 + 首次排版就要几十毫秒（代码要分词高亮、
 * 表格要按宽度重新分配列、mermaid / 图片要等异步渲染）。测量时一批里
 * 只放一个，把长任务切到用户可接受的长度；纯文本块仍然 3 个一批。
 */
const HEAVY_MEASURE_KINDS = new Set([
    'code',
    'table',
    'mermaid',
    'image',
    'math',
    'html',
]);

/** 用户正在操作的信号；后台补测看到这些事件后先让路。 */
const INTERACTION_EVENTS = [
    'wheel',
    'pointerdown',
    'touchstart',
    'keydown',
] as const;

interface RenderedEntry {
    block: SlideBlock;
    wrap: HTMLElement;
    display: NodeDisplay;
}

/**
 * 已缓存的一页。
 *
 * dirtyFit：这一页建好之后还没在真实尺寸上做过自适应 / 溢出判定。
 * 预加载的页面先不量（隐藏页量了也是白量，而且会把整棵舞台拖进一次
 * 强制布局）；真正显示时再一次性校准。
 */
interface PageRecord {
    el: HTMLElement;
    entries: RenderedEntry[];
    dirtyFit: boolean;
    /** 图片 load 回调只绑一次。 */
    imagesBound: boolean;
    /**
     * 还没创建的正文块（预加载页按块逐步填充）。
     *
     * 一次建一整页的 mini-CM 是 100~300ms 的长任务，用户翻页 / 点击
     * 正好撞上就卡一下。改成建页面骨架 + 每帧填一个块：页面切换立即
     * 发生，正文在接下来几帧补齐。
     */
    pending: PendingBlockSpec[] | null;
}

/** 延后创建的正文块：记录放哪、用什么字号 / 宽度、缩放多少。 */
interface PendingBlockSpec {
    block: SlideBlock;
    parent: HTMLElement;
    font: number;
    width: number;
    /** 额外类名（标题块 / statement 块等）。 */
    extraClass?: string;
    /** 页面级自适应比例（分页阶段给的，先写上避免填充时抖一下）。 */
    fit?: number;
}

export class SlidesApp {
    private readonly host: HTMLElement;
    private readonly options: SlidesAppOptions;

    private readonly toolbar: HTMLElement;
    private readonly pageInfoEl: HTMLInputElement;
    private readonly pageTotalEl: HTMLElement;
    private readonly layoutEl: HTMLElement;
    private readonly layoutButton: HTMLElement;
    private readonly layoutPopover: HTMLElement;
    private readonly themeButton: HTMLElement;
    /** 主题下拉菜单（点按钮展开，选完收起）。 */
    private readonly themePopover: HTMLElement;
    /** 边框装饰按钮 / 下拉（和主题并排，同样点开选）。 */
    private readonly frameButton: HTMLElement;
    private readonly framePopover: HTMLElement;
    private readonly typographyButton: HTMLElement;
    private readonly typographyPopover: HTMLElement;
    private readonly checkButton: HTMLElement;
    private readonly fullscreenButton: HTMLElement;
    private readonly statusEl: HTMLElement;
    private readonly stageWrap: HTMLElement;
    private readonly stageBox: HTMLElement;
    private readonly stage: HTMLElement;
    private readonly measureHost: HTMLElement;

    private fullText = '';
    /** fullText 的按行缓存（判断代码块围栏行时用，避免每块都 split 全文）。 */
    private fullTextLinesCache: { text: string; lines: string[] } = {
        text: '',
        lines: [],
    };
    private title = '';
    private deck: Deck | null = null;
    private pages: SlidePage[] = [];
    private pageIndex = 0;

    private settings: SlidesRuntimeSettings = {
        theme: 'auto',
        headingLevel: 'auto',
        frame: 'none',
        typography: 'editor',
        header: 'breadcrumb',
        endPattern: 'auto',
    };
    private editorTheme: ThemeType = 'dark';
    private effectiveTheme: SlidesDeckTheme = 'ink';
    private fontSignature = '';

    /** 大纲页码标注：标题行（1-based）→ "P8" / "P8,9"；空串回退行号。 */
    private pageLabels = new Map<number, string>();
    /** 上一次通知大纲的页码签名；没变就不重渲染整块大纲。 */
    private pageLabelSignature = '';

    /** 放映态：铺满 webview（或浏览器全屏），隐藏画布外的一切。 */
    private presenting = false;
    /** requestFullscreen 被沙箱拒绝时改用 CSS 铺满的兜底放映。 */
    private fallbackPresenting = false;
    /** 放映时按 B 黑屏，避免把作者界面留在投影上。 */
    private blackout = false;

    /**
     * 一次滚轮手势是否已经翻过页。
     *
     * 语义是「滑动一开始就翻」，不是「滑完再翻」：第一次滚轮立刻切页，
     * 同一次手势里的后续惯性事件全部吃掉；只有连续 200ms 没有滚轮事件，
     * 才认为手势结束、解锁下一次翻页。
     */
    private wheelFlipLocked = false;
    private wheelUnlockTimer: number | null = null;

    private active = false;
    private dirty = true;
    private rebuilding = false;
    private rebuildToken = 0;
    private rebuildTimer: number | null = null;
    /** 延迟重分页的句柄（交互期间不重分页）。 */
    private repaginateTimer: number | null = null;
    private pendingAnchorLine: number | null = null;
    private pendingText: string | null = null;
    /** 上一次使用的 live 正文基准字号（px），用于检测字号/缩放变化。 */
    private liveBodyFontPx = 0;

    /**
     * 已渲染的页面：key = pageAnchorId（逻辑页 + 段 + 首个块 id）。
     *
     * 用锚点而不是页码做 key：后台补测导致页码整体后移时，页面内容没变，
     * 已经建好的 DOM / mini-CM 继续复用。内容真改了 → 块 id 里的源码
     * 哈希变化 → 锚点变化 → 自然重建那一页。
     */
    private readonly pageEls = new Map<string, PageRecord>();
    /**
     * 分页版本：每次 rebuild / 后台重分页 +1。
     *
     * 只有版本变化时才需要清理缓存页、同步页脚。翻页本身（页码不变）
     * 不应该每帧遍历所有缓存页做 querySelector。
     */
    private paginationVersion = 0;
    private prunedPaginationVersion = -1;
    private footerPaginationVersion = -1;
    /** 当前可见的页面元素（其余缓存页 visibility:hidden，布局照常参与测量）。 */
    private currentPageEl: HTMLElement | null = null;
    /** 预加载调度句柄（idle callback / timeout）。 */
    private preloadCancel: (() => void) | null = null;
    /** 正文块逐步填充的调度句柄（一次只跑一个填充循环）。 */
    private fillTimer: number | null = null;
    private fillRaf: number | null = null;
    /** 需要优先填充的页面（当前可见页），排在预加载页前面。 */
    private readonly fillQueue: PageRecord[] = [];

    private activeDisplay: NodeDisplay | null = null;
    /**
     * 正在编辑的块类型（heading / para / list / quote / code / table…）。
     *
     * 选中文字工具栏用它决定要不要提供行内格式：代码 / 表格 / 公式块里
     * 插 `**` 只会破坏语法，只保留复制。
     */
    private activeDisplayKind: string | null = null;
    private measureOverrideOwner: NodeDisplay | null = null;

    /**
     * 舞台右键菜单挂在放映容器内，原生全屏时依然可见。
     *
     * 幻灯片里的表格和正文一样需要「增删行列」：块编辑器显示态是只读的，
     * 命令走 display.withEditable 临时放开，改完由 onDisplayChange 回写
     * 全文（见 createBlockDisplay）。
     */
    private stageMenuEl: HTMLDivElement | null = null;

    /** 临时总览。关闭后释放静态摘要 DOM。 */
    private overviewEl: HTMLElement | null = null;
    private overviewQuery = '';
    private overviewReturnFocus: HTMLElement | null = null;
    /** 版式菜单里尚未写回文档的候选。 */
    private pendingLayout: LayoutKind | 'auto' | null = null;
    private pendingLayoutSummary = '';
    /** 排练条：讲稿、下一页与计时。 */
    private rehearsalEl: HTMLElement | null = null;
    private rehearsalStartedAt = 0;
    private rehearsalPausedAt = 0;
    private rehearsalPausedMs = 0;
    private rehearsalTimer: number | null = null;
    private rehearsalEditing = false;
    private rehearsalReturnFocus: HTMLElement | null = null;
    /** 打印要一次性保留所有页，期间暂停 LRU 回收。 */
    private preparingPrint = false;

    /** 高度缓存：key = 块 id + 字号。源码改过 id 就变，自动失效。 */
    private readonly heightCache = new Map<string, number>();
    private readonly titleHeightCache = new Map<string, number>();
    private lastMeasure: MeasureResult = {
        body: new Map(),
        bodyColumn: new Map(),
        titles: new Map(),
        cmCount: 0,
        ms: 0,
    };

    /** 观测计数（只在 debugStats 里读，不参与排版决策）。 */
    private readonly stats = {
        lastRebuildMs: 0,
        lastMeasureMs: 0,
        lastMeasureCm: 0,
        measureRuns: 0,
        lastPaginateMs: 0,
        paginateRuns: 0,
        lastFlipMs: 0,
        lastFlipWaitMeasure: false,
        lastFlipSettleMs: -1,
        flips: 0,
        maxFlipMs: 0,
        fillRuns: 0,
        lastFillBlockMs: 0,
        maxFillBlockMs: 0,
        lastPageBuildMs: 0,
        pageBuilds: 0,
        evictedPages: 0,
        lastEditEnterMs: 0,
    };
    /** 最近一次翻页的起点（用于统计正文填完的 settle 时间）。 */
    private flipStartedAt: number | null = null;
    /** 本次翻页是否触发了现场补测（诊断用）。 */
    private flipSawMeasure = false;
    /** 是否有一批测量正在执行（诊断用）。 */
    private measureInFlight = false;
    /**
     * 未测逻辑页数缓存。
     *
     * HUD 每 500ms 读一次 debugStats；如果每次都遍历所有逻辑页并
     * flattenItems（slidesPaginate.isSlideMeasured），大文档下诊断本身
     * 就成了卡顿源。计数只在测量结果变化 / 换文档时重算。
     */
    private measurePendingCache = -1;
    /**
     * 翻页后台补测的「最后一次」令牌。
     *
     * 翻页不再同步等测量：先把估算分页画出来，测量在后台跑。用户连续
     * 翻页时只认最后一次翻页的回调，避免测量完成后把用户拽回旧页。
     */
    private flipMeasureToken = 0;
    /**
     * 翻页补测只保留「最新想看的页」。
     *
     * 快速连翻会产生一串待测页；逐个排队会让测量任务连续不断，用户每
     * 翻一页都撞在一个几十毫秒的长任务后面。这里只记最新的一页：正在
     * 测的那页跑完，如果用户已经翻走就不再补旧页（回到那页会再触发），
     * 中间页交给空闲补测泵。
     */
    private pendingFlipSlide: number | null = null;
    private flipMeasureBusy = false;
    /** 翻页补测的防抖：连翻期间不启动测量，停下来再测。 */
    private flipMeasureTimer: number | null = null;

    /**
     * 测量串行队列。
     *
     * 测量宿主是共用的：翻页 / 大纲跳转的按需补测和后台补测如果同时
     * 跑，后一个会把前一个刚挂上的块清掉，两边读到的都是 0 高度。
     * 所有测量都排队执行，天然互斥。
     */
    private measureChain: Promise<unknown> = Promise.resolve();
    /** 后台补测的下一次调度；rebuild / 离开模式时取消。 */
    private pumpCancel: (() => void) | null = null;
    /** 最近一次用户交互（滚轮/按键/点击）的时间，补测期间让路用。 */
    private lastInteraction = 0;
    /** 距上次重分页又补测了几页（重分页要重建缩略图，太频繁会闪）。 */
    private pumpSincePaginate = 0;

    private readyResolve: (() => void) | null = null;
    private readyPromise: Promise<void> = Promise.resolve();

    private readonly resizeObserver: ResizeObserver;
    /** 仅观察当前末页的内容块，异步图表、折叠与字体变化后重新计算留白。 */
    private readonly patternObserver = new ResizeObserver(() => {
        const root = this.currentPageEl;
        if (root?.isConnected) {
            fitEndPattern(
                root,
                this.settings.endPattern,
                Number(root.dataset.chapterIndex) || 0
            );
        }
    });
    private readonly onInteractionBound: () => void;
    private readonly onKeyDownBound: (event: KeyboardEvent) => void;
    private readonly onToolbarClickBound: (event: MouseEvent) => void;
    private readonly onWheelBound: (event: WheelEvent) => void;
    private readonly onFullscreenChangeBound: () => void;
    private readonly onDocumentPointerDownBound: (event: PointerEvent) => void;
    /** 舞台上的右键：应用内菜单（表格格子上多一组增删行列）。 */
    private readonly onStageContextMenuBound: (event: MouseEvent) => void;
    /** 点菜单外 / 按 Esc 关闭舞台菜单。 */
    private readonly onStageMenuDismissBound: (event: PointerEvent) => void;
    private readonly onStageMenuKeyDownBound: (event: KeyboardEvent) => void;

    constructor(host: HTMLElement, options: SlidesAppOptions) {
        this.host = host;
        this.options = options;
        ensureSlidesCss();

        host.innerHTML = '';
        this.toolbar = document.createElement('div');
        this.toolbar.className = 'slides-toolbar';
        this.toolbar.innerHTML = `
            <button class="slides-icon-button" type="button" data-action="prev"
                aria-label="上一页" title="上一页（← / PageUp / 滚轮上滑）">${TOOLBAR_ICONS.prev}</button>
            <span class="slides-page-control">
                <input class="slides-pageinfo" type="text" inputmode="numeric" value="1"
                    aria-label="跳到幻灯片页码" title="输入页码后按 Enter">
                <span class="slides-page-total">/ –</span>
            </span>
            <button class="slides-icon-button" type="button" data-action="next"
                aria-label="下一页" title="下一页（→ / PageDown / 空格 / 滚轮下滑）">${TOOLBAR_ICONS.next}</button>
            <span class="slides-divider" aria-hidden="true"></span>
            <button class="slides-icon-button" type="button" data-action="overview"
                aria-label="总览" title="查看全部页面与内容摘要（O）">${TOOLBAR_ICONS.overview}</button>
            <span class="slides-layout"></span>
            <span class="slides-menu slides-layout-menu">
                <button class="slides-icon-button" type="button" data-action="layout"
                    aria-label="版式" aria-haspopup="true" aria-expanded="false"
                    title="版式">${TOOLBAR_ICONS.layout}</button>
                <div class="slides-theme-popover slides-layout-popover" hidden role="menu"></div>
            </span>
            <button class="slides-icon-button" type="button" data-action="check"
                aria-label="检查" title="跳到下一页需要注意的内容">${TOOLBAR_ICONS.check}</button>
            <span class="slides-spacer"></span>
            <span class="slides-status"></span>
            <span class="slides-menu">
                <button class="slides-icon-button" type="button" data-action="theme"
                    aria-label="主题" aria-haspopup="true" aria-expanded="false"
                    title="主题">${TOOLBAR_ICONS.theme}</button>
                <div class="slides-theme-popover slides-deck-theme-popover" hidden role="menu">
                    <button type="button" data-theme="auto" role="menuitemradio">自动（跟随明暗）</button>
                    <button type="button" data-theme="paper" role="menuitemradio">纸</button>
                    <button type="button" data-theme="ink" role="menuitemradio">墨</button>
                    <button type="button" data-theme="indigo" role="menuitemradio">靛</button>
                </div>
                <button class="slides-icon-button" type="button" data-action="frame"
                    aria-label="边框" aria-haspopup="true" aria-expanded="false"
                    title="边框">${TOOLBAR_ICONS.frame}</button>
                <div class="slides-theme-popover slides-frame-popover" hidden role="menu">
                    <button type="button" data-frame="none" role="menuitemradio">无</button>
                    <button type="button" data-frame="rule" role="menuitemradio">细线框</button>
                    <button type="button" data-frame="corners" role="menuitemradio">四角标记</button>
                </div>
                <button class="slides-icon-button" type="button" data-action="typography"
                    aria-label="字号" aria-haspopup="true" aria-expanded="false"
                    title="字号">${TOOLBAR_ICONS.typography}</button>
                <div class="slides-theme-popover slides-type-popover" hidden role="menu">
                    <button type="button" data-typography="editor" role="menuitemradio">跟随编辑器</button>
                    <button type="button" data-typography="projection" role="menuitemradio">投影大字号</button>
                </div>
            </span>
            <span class="slides-divider" aria-hidden="true"></span>
            <button class="slides-icon-button" type="button" data-action="rehearsal"
                aria-label="排练" title="显示讲稿、下一页与计时（R）">${TOOLBAR_ICONS.rehearsal}</button>
            <button class="slides-icon-button" type="button" data-action="fullscreen"
                aria-label="放映" title="从当前页开始放映（F5）">${TOOLBAR_ICONS.play}</button>
            <button class="slides-icon-button" type="button" data-action="fullscreen-start"
                aria-label="从头放映" title="从第一页开始放映">${TOOLBAR_ICONS.start}</button>
            <span class="slides-divider" aria-hidden="true"></span>
            <button class="slides-icon-button" type="button" data-action="export-pdf"
                aria-label="导出 PDF" title="导出逐页 16:9 PDF">${TOOLBAR_ICONS.export}</button>
            <button class="slides-icon-button" type="button" data-action="rebuild"
                aria-label="重新排版" title="重新测量与分页">${TOOLBAR_ICONS.rebuild}</button>
        `;
        this.pageInfoEl = this.toolbar.querySelector(
            '.slides-pageinfo'
        ) as HTMLInputElement;
        this.pageTotalEl = this.toolbar.querySelector(
            '.slides-page-total'
        ) as HTMLElement;
        this.layoutEl = this.toolbar.querySelector(
            '.slides-layout'
        ) as HTMLElement;
        this.statusEl = this.toolbar.querySelector(
            '.slides-status'
        ) as HTMLElement;
        this.themeButton = this.toolbar.querySelector(
            '[data-action="theme"]'
        ) as HTMLElement;
        this.themePopover = this.toolbar.querySelector(
            '.slides-deck-theme-popover'
        ) as HTMLElement;
        this.frameButton = this.toolbar.querySelector(
            '[data-action="frame"]'
        ) as HTMLElement;
        this.framePopover = this.toolbar.querySelector(
            '.slides-frame-popover'
        ) as HTMLElement;
        this.layoutButton = this.toolbar.querySelector(
            '[data-action="layout"]'
        ) as HTMLElement;
        this.layoutPopover = this.toolbar.querySelector(
            '.slides-layout-popover'
        ) as HTMLElement;
        this.typographyButton = this.toolbar.querySelector(
            '[data-action="typography"]'
        ) as HTMLElement;
        this.typographyPopover = this.toolbar.querySelector(
            '.slides-type-popover'
        ) as HTMLElement;
        this.checkButton = this.toolbar.querySelector(
            '[data-action="check"]'
        ) as HTMLElement;
        this.fullscreenButton = this.toolbar.querySelector(
            '[data-action="fullscreen"]'
        ) as HTMLElement;

        this.stageWrap = document.createElement('div');
        this.stageWrap.className = 'slides-stage-wrap';
        this.stageBox = document.createElement('div');
        this.stageBox.className = 'slides-stage-box';
        // stage 是 1280×720 的缩放包装层；真正的页面是它的子元素
        // (.slide-page)。只显示当前页，预加载的页面叠在同一位置但
        // visibility:hidden —— 看得见与否不影响布局，mini-CM 照样能量。
        this.stage = document.createElement('div');
        this.stage.className = 'slides-stage';
        this.stageBox.appendChild(this.stage);
        this.stageWrap.appendChild(this.stageBox);

        this.measureHost = document.createElement('div');
        this.measureHost.className = 'slides-measure deck-paper';
        this.measureHost.setAttribute('aria-hidden', 'true');

        host.append(this.toolbar, this.stageWrap, this.measureHost);

        this.settings = readSlidesSettings();
        this.host.classList.toggle(
            'slides-projection-type',
            this.settings.typography === 'projection'
        );
        this.host.classList.toggle(
            'slides-hide-running-head',
            this.settings.header === 'none'
        );
        this.fontSignature = this.computeFontSignature();
        this.effectiveTheme = this.resolveDeckTheme();

        this.onToolbarClickBound = (event) => this.onToolbarClick(event);
        this.onKeyDownBound = (event) => this.onKeyDown(event);
        this.onWheelBound = (event) => this.onWheel(event);
        this.onFullscreenChangeBound = () => this.onFullscreenChange();
        this.onDocumentPointerDownBound = (event) =>
            this.onDocumentPointerDown(event);
        this.onStageContextMenuBound = (event) =>
            this.onStageContextMenu(event);
        // 菜单关闭用捕获阶段：点菜单以外任何地方、按 Esc 都先收起菜单，
        // 别让这次点击再落到块上把块带进编辑态。
        this.onStageMenuDismissBound = (event) => {
            if (!this.stageMenuEl) return;
            const target = event.target as Element | null;
            if (target?.closest?.('.lwm-popmenu')) return;
            this.closeStageMenu();
        };
        this.onStageMenuKeyDownBound = (event) => {
            if (!this.stageMenuEl) return;
            const handled = handleContextMenuKey(this.stageMenuEl, event);
            if (!handled) this.closeStageMenu();
            if (handled || event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
            }
        };
        // 只用来看「用户是不是正忙着」：后台补测只在交互停下来之后做
        this.onInteractionBound = () => {
            this.lastInteraction = performance.now();
        };
        this.toolbar.addEventListener('click', this.onToolbarClickBound);
        this.pageInfoEl.addEventListener('focus', () => {
            this.pageInfoEl.select();
        });
        this.pageInfoEl.addEventListener('keydown', (event) => {
            if (event.key === 'Enter') {
                event.preventDefault();
                this.jumpToInputPage();
            } else if (event.key === 'Escape') {
                event.preventDefault();
                this.pageInfoEl.value = String(this.pageIndex + 1);
                this.pageInfoEl.blur();
            }
        });
        this.pageInfoEl.addEventListener('change', () => {
            this.jumpToInputPage();
        });
        // 滚轮翻页必须非 passive（要 preventDefault 掉浏览器的惯性滚动）
        this.stageWrap.addEventListener('wheel', this.onWheelBound, {
            passive: false,
        });
        // 黑屏时舞台不可见，仍可在放映容器上右键恢复。
        this.host.addEventListener(
            'contextmenu',
            this.onStageContextMenuBound
        );
        document.addEventListener('keydown', this.onKeyDownBound);
        document.addEventListener('fullscreenchange', this.onFullscreenChangeBound);
        document.addEventListener(
            'pointerdown',
            this.onDocumentPointerDownBound,
            true
        );
        document.addEventListener(
            'pointerdown',
            this.onStageMenuDismissBound,
            true
        );
        document.addEventListener(
            'keydown',
            this.onStageMenuKeyDownBound,
            true
        );
        for (const type of INTERACTION_EVENTS) {
            document.addEventListener(type, this.onInteractionBound, {
                passive: true,
            });
        }

        this.resizeObserver = new ResizeObserver(() => this.fitStage());
        this.resizeObserver.observe(this.stageWrap);

        this.updateChrome();
        // 正文基准字号跟 live 走：构造时就注入，后续每次解析再刷新
        this.syncLiveBodyFont();
    }

    // =================================================================
    // 生命周期 / 文档
    // =================================================================

    /**
     * 设置文档。非激活状态只记下内容，等进入模式再解析/测量，避免在文本
     * 模式里做无谓的后台排版。
     */
    setDocument(text: string, title?: string): void {
        // 解析 / 分页用的是 live 当前字号：每次换文档前同步一次
        this.syncLiveBodyFont();
        if (title) this.title = title;
        if (this.fullText === text) {
            if (!this.deck) this.dirty = true;
            return;
        }
        // 编辑会话中收到外部更新：先记下，提交后再应用，避免把正在输入
        // 的 mini-CM 文档直接换掉。
        if (this.activeDisplay) {
            this.pendingText = text;
            return;
        }
        this.fullText = text;
        this.beginReady();
        if (!this.active) {
            this.dirty = true;
            return;
        }
        const deck = parseDeck(text, this.settings.headingLevel);
        this.deck = deck;
        this.renderCoverPreview(deck);
        // rebuild 是异步的：期间旧页面仍在 DOM 里，必须置位让点击/滚轮/
        // 键盘知道「正在重建」，别让人点进一个马上会被销毁的旧块编辑器。
        this.rebuilding = true;
        void this.rebuild(null);
    }

    /**
     * 卡片栏提交后的轻量同步（从右侧栏改的是卡片内容，不是幻灯片正文）。
     *
     * - 掩码文本没变（只改了卡片正文）：行号/分页完全不变，只更新全文，
     *   不重排、不闪页，也不会在卡片失焦那次点击上吞掉后续的块编辑；
     * - 卡片增删 / 换序导致掩码文本变化：才重新解析重建。
     *
     * 不走 setDocument：那条路径会先 destroyRendered + 播封面占位，卡片
     * 每提交一次就闪一次，还会让紧接着的点击落到被销毁的旧 DOM 上。
     */
    public commitCardText(text: string): void {
        if (this.fullText === text) return;
        // 极端防御：块编辑器还开着时，传入的 text 是基于旧全文算出来的，
        // 按行回写会错位。正常路径在卡片栏 pointerdown 时就把块编辑提交了
        //（见 appState 的 flushBlockEditSync 钩子）。
        if (this.activeDisplay) {
            sendLog(
                'WARN',
                'commitCardText ignored: a slide block edit is still active'
            );
            return;
        }
        const masked = maskQuickCardLines(text);
        if (this.deck && masked === this.deck.parseText) {
            this.fullText = text;
            this.deck.fullText = text;
            return;
        }
        this.applyExternalText(text);
    }

    /**
     * 外部（隐藏 CM 的 undo/redo、卡片结构变化）改全文后的重建。
     *
     * 不走 setDocument：那条路径会先清空舞台播封面占位，撤销一次就闪一下。
     * 这里保留当前页 DOM，直接按新全文重新解析 / 测量 / 分页。
     */
    public applyExternalText(text: string): void {
        if (this.fullText === text) return;
        this.fullText = text;
        this.beginReady();
        if (!this.active) {
            this.dirty = true;
            return;
        }
        // 结构变化：取消块编辑提交排下的那次重建，直接按新全文重建一次
        if (this.rebuildTimer !== null) {
            window.clearTimeout(this.rebuildTimer);
            this.rebuildTimer = null;
        }
        this.pendingAnchorLine = null;
        this.rebuilding = true;
        void this.rebuild(this.getCurrentLine0());
    }

    /**
     * 同步提交正在编辑的幻灯片块（卡片栏在 PPT 里动手之前调用）。
     *
     * mini-CM 的 blur 处理器会同步走 commitBlock → onEdit；卡片栏随后
     * getMarkdown 读到的就是包含这次块编辑的新全文，不会基于旧文本换序 /
     * 删除而把块编辑覆盖掉。
     */
    public flushBlockEditSync(): void {
        if (!this.activeDisplay) return;
        const display = this.activeDisplay;
        this.activeDisplay = null;
        try {
            display.view.contentDOM.blur();
        } catch {
            /* 已销毁 */
        }
    }

    /** 初次渲染（或最近一次 rebuild）完成的 Promise。 */
    whenReady(): Promise<void> {
        return this.readyPromise;
    }

    /** 进入 / 离开幻灯片模式。 */
    setActive(active: boolean, startLine?: number | null): void {
        if (this.active === active) {
            if (active && startLine != null) this.goToLine(startLine);
            return;
        }
        if (!active) {
            // 离开前把编辑会话提交掉（失焦提交），再清掉页面实例
            if (this.activeDisplay) {
                try {
                    this.activeDisplay.view.contentDOM.blur();
                } catch {
                    /* 已销毁 */
                }
            }
            this.active = false;
            this.dirty = true;
            // 离开模式时退出放映，别把全屏 / 铺满状态带到导图或正文
            if (this.presenting) void this.exitPresenting();
            this.toggleThemeMenu(false);
            this.toggleFrameMenu(false);
            this.toggleLayoutMenu(false);
            this.toggleTypographyMenu(false);
            this.closeOverview();
            this.closeRehearsal();
            this.host.querySelector<HTMLDialogElement>('.slides-delete-dialog')?.close();
            this.closeStageMenu();
            // 手势锁是「本次会话」的状态，离开模式必须清掉，
            // 否则下次进来第一次滚轮会被当成续接手势而吞掉
            if (this.wheelUnlockTimer !== null) {
                window.clearTimeout(this.wheelUnlockTimer);
                this.wheelUnlockTimer = null;
            }
            this.wheelFlipLocked = false;
            if (this.rebuildTimer !== null) {
                window.clearTimeout(this.rebuildTimer);
                this.rebuildTimer = null;
            }
            this.cancelPump();
            this.cancelPreload();
            this.cancelDeferredRepaginate();
            this.cancelFlipMeasure();
            this.rebuilding = false;
            this.destroyRendered();
            this.clearMeasureOverride();
            return;
        }

        this.active = true;
        if (this.options.onExitPresentation) this.applyPresenting(true);
        // 把「当前光标行」直接传给 rebuild：首屏只测这一页，
        // 否则会先量第一页再跳到光标页，白测一次。
        const followOutline = startLine != null && !this.options.onExitPresentation;
        if (this.dirty || !this.deck) {
            this.dirty = false;
            this.beginReady();
            void this.rebuild(startLine ?? null).then(() => {
                if (followOutline) this.goToLine(startLine);
            });
        } else {
            if (this.pages.length === 0) {
                this.beginReady();
                void this.rebuild(startLine ?? null).then(() => {
                    if (followOutline) this.goToLine(startLine);
                });
            } else {
                // 回到幻灯片：把大纲的页码标注重新挂上（离开时恢复成了行号）
                this.publishPages();
                this.renderPage();
                if (startLine != null) this.goToLine(startLine);
                // 上次离开时后台补测被取消了，回来继续（没有要补的就直接结束）
                if (this.deck) this.schedulePump(this.deck, this.rebuildToken);
            }
        }
    }

    /** 扩展侧主题变化：deck 主题为 auto 时跟随明暗。 */
    setEditorTheme(theme: ThemeType): void {
        this.editorTheme = theme;
        if (this.settings.theme !== 'auto') return;
        const next = this.resolveDeckTheme();
        if (next === this.effectiveTheme) return;
        this.effectiveTheme = next;
        this.updateChrome();
        if (this.active) {
            // deck 主题与 mini-CM 的明暗都是建页时定下的，换主题只能重建
            this.destroyRendered();
            this.renderPage();
        }
    }

    /** 设置面板变化：主题 / 分页级别 / 字体族 / live 字号缩放。 */
    applySettings(): void {
        const next = readSlidesSettings();
        const nextFontSignature = this.computeFontSignature();
        // live 的正文字号（编辑器字号 × fontScale）也算结构变化：
        // 行高、折行、分页全部要按新字号重算。
        const nextLiveFontPx = this.readLiveBodyFontPx();
        const liveFontChanged =
            Math.abs(nextLiveFontPx - this.liveBodyFontPx) > 0.01;
        this.liveBodyFontPx = nextLiveFontPx;
        setSlideBodyFontPx(nextLiveFontPx);
        const structural =
            next.headingLevel !== this.settings.headingLevel ||
            next.typography !== this.settings.typography ||
            nextFontSignature !== this.fontSignature ||
            liveFontChanged;
        // 边框装饰只改页面类名，不用重新测量；但缓存页要重建
        const frameChanged = next.frame !== this.settings.frame;
        const patternChanged = next.endPattern !== this.settings.endPattern;

        this.settings = next;
        if (patternChanged) {
            // 切换预设不改正文，也不需要重分页。缓存页在切回时重新适配。
            for (const entry of this.pageEls.values()) {
                entry.el.querySelector('.slide-end-pattern')?.remove();
            }
            this.watchEndPattern();
        }
        this.fontSignature = nextFontSignature;
        setSlideTypographyMode(next.typography);
        this.host.classList.toggle(
            'slides-projection-type',
            next.typography === 'projection'
        );
        this.host.classList.toggle(
            'slides-hide-running-head',
            next.header === 'none'
        );
        const themeChanged = this.resolveDeckTheme() !== this.effectiveTheme;
        if (themeChanged) this.effectiveTheme = this.resolveDeckTheme();
        this.updateChrome();

        if (structural) {
            this.clearCaches();
            if (!this.active) {
                this.dirty = true;
                return;
            }
            this.beginReady();
            void this.rebuild(null);
        } else if (this.active && (themeChanged || frameChanged)) {
            if (themeChanged) {
                // mini-CM 的明暗在建实例时固化，换主题只能重建
                this.destroyRendered();
                this.renderPage();
            } else {
                // 边框装饰只是页面类名，换掉类名即可；以前这里把全部
                // 缓存页的 mini-CM 销毁重建，切一次边框就白丢所有缓存。
                this.updateFrameClass();
            }
        }
    }

    /** 当前页第一行（0-based），切回文本模式时用它定位。 */
    getCurrentLine0(): number | null {
        const page = this.pages[this.pageIndex];
        if (!page) return null;
        return firstSourceLine(page);
    }

    /**
     * 大纲里的页码标注：标题行（1-based）→ "P8" / "P8,9"。
     *
     * 返回空串表示这一行没有对应页码（例如还没分页），大纲会回退显示行号。
     */
    getOutlinePageLabel(line1: number): string {
        return this.pageLabels.get(line1) ?? '';
    }

    /**
     * 分页结果变化后重建「标题行 → 页码」表。
     *
     * 只记标题**第一次出现**的那一页：续页不再追加 `,9`。大纲是用来
     * 跳转的，指向首发页就够了；一长串页码反而看不出重点。
     */
    private rebuildPageLabels(): void {
        const labels = new Map<number, string>();
        this.pages.forEach((page, index) => {
            if (page.logicalIndex < 0) return;
            const headings: SlideBlock[] = [];
            if (page.titleBlock) headings.push(page.titleBlock);
            for (const block of page.blocks) {
                if (block.kind === 'heading') headings.push(block);
            }
            for (const heading of headings) {
                const line1 = heading.fromLine + 1;
                // 同一标题在后续页（续页 / 重复渲染）再次出现时不覆盖
                if (!labels.has(line1)) labels.set(line1, `P${index + 1}`);
            }
        });
        this.pageLabels = labels;
    }

    /** 重建页码表并通知上层刷新大纲。 */
    private publishPages(): void {
        this.rebuildPageLabels();
        // 页码没变就不要让大纲把整列标题行 innerHTML 重建一遍：
        // 后台补测每次重分页都会走到这里，数百个标题时是几十毫秒的
        // 长任务，而绝大多数重分页并不会改变任何标题的页码。
        const signature = Array.from(this.pageLabels.entries())
            .map(([line, label]) => `${line}:${label}`)
            .join('|');
        if (signature === this.pageLabelSignature) return;
        this.pageLabelSignature = signature;
        this.options.onPagesChange?.();
    }

    /** 当前行（0-based）所在页；用于大纲点击。 */
    goToLine(line0: number): boolean {
        if (!this.deck || this.pages.length === 0) return false;
        // 用页面真实源区间定位：同一逻辑页自动续成三页时，第 3 页的行
        // 必须直接命中第 3 页，而不是标题所在的首页。
        const index = findPageIndexByLine(this.pages, line0);
        if (index < 0) return false;
        this.pageIndex = index;
        const logicalIndex = this.pages[index].logicalIndex;
        if (this.active) {
            this.renderPage();
            // 和翻页同一条两段式：先画估算页，测量放后台；测完只安排
            // 一次延迟重分页（会按当前页锚点保持内容不跳）。
            void this.ensureSlideMeasured(logicalIndex, false).then(
                (measured) => {
                    if (!measured || !this.active) return;
                    this.scheduleDeferredRepaginate(350);
                }
            );
        }
        return true;
    }

    /** 在 pages 里定位某逻辑页的物理页；优先精确到段 / 首个块。 */
    private findPageIndex(
        logicalIndex: number,
        segmentIndex?: number,
        anchor?: string
    ): number {
        if (anchor) {
            const exact = this.pages.findIndex(
                (page) => this.pageAnchorId(page) === anchor
            );
            if (exact >= 0) return exact;
        }
        if (segmentIndex !== undefined) {
            const bySegment = this.pages.findIndex(
                (page) =>
                    page.logicalIndex === logicalIndex &&
                    page.segmentIndex === segmentIndex
            );
            if (bySegment >= 0) return bySegment;
        }
        return this.pages.findIndex((page) => page.logicalIndex === logicalIndex);
    }

    /**
     * 按需补测一张逻辑页（已测过直接返回 false）。
     * 测完立即用新高度重分页；当前页由 repaginate 保持不动。
     */
    private async ensureSlideMeasured(
        logicalIndex: number,
        repaginate = true
    ): Promise<boolean> {
        const deck = this.deck;
        if (!deck) return false;
        const slide = deck.logical[logicalIndex];
        if (!slide) return false;
        if (isSlideMeasured(slide, this.lastMeasure)) return false;
        this.flipSawMeasure = true;
        const token = this.rebuildToken;
        const measured = await this.measureDeck(
            deck,
            token,
            new Set([logicalIndex])
        );
        if (token !== this.rebuildToken) return false;
        this.setMeasureResult(measured);
        if (repaginate) this.repaginatePreservingPage();
        return true;
    }

    /**
     * 当前正在编辑的块视图（没有块处于编辑态时返回 null）。
     *
     * 选中文字浮动工具栏靠它把格式命令落到幻灯片块的 mini-CM 上。
     */
    getEditingView(): NodeDisplay['view'] | null {
        const display = this.activeDisplay;
        if (!display || !display.editing || display.destroyed) return null;
        return display.view;
    }

    /** 正在编辑的块类型（heading / para / code / table…）。 */
    getEditingKind(): string | null {
        return this.activeDisplay ? this.activeDisplayKind : null;
    }

    /** 内存 / 性能统计用（HUD 与「显示内存占用」共用一份口径）。 */
    debugStats(): SlidesDebugStats {        if (this.measurePendingCache < 0) {
            let pending = 0;
            if (this.deck) {
                for (const slide of this.deck.logical) {
                    if (!isSlideMeasured(slide, this.lastMeasure)) {
                        pending += 1;
                    }
                }
            }
            this.measurePendingCache = pending;
        }
        const measurePending = this.measurePendingCache;
        let fillPendingBlocks = 0;
        for (const record of this.pageEls.values()) {
            if (record.pending) fillPendingBlocks += record.pending.length;
        }
        return {
            pages: this.pages.length,
            blocks: this.deck?.blocks.length ?? 0,
            logicalSlides: this.deck?.logical.length ?? 0,
            cachedPages: this.pageEls.size,
            // 预加载会让常驻的 mini-CM 数量随访问过的页数增长，这正是
            // 「不卸载」的代价；内存统计里能直接看到
            cmCount: this.renderedCount(),
            measurePending,
            measuring: this.measureInFlight,
            preloadPending: this.preloadCancel !== null,
            lastRebuildMs: Math.round(this.stats.lastRebuildMs),
            lastMeasureMs: Math.round(this.stats.lastMeasureMs),
            lastMeasureCm: this.stats.lastMeasureCm,
            measureRuns: this.stats.measureRuns,
            lastPaginateMs: Math.round(this.stats.lastPaginateMs * 10) / 10,
            paginateRuns: this.stats.paginateRuns,
            lastFlipMs: Math.round(this.stats.lastFlipMs),
            lastFlipWaitMeasure: this.stats.lastFlipWaitMeasure,
            lastFlipSettleMs: Math.round(this.stats.lastFlipSettleMs),
            flips: this.stats.flips,
            maxFlipMs: Math.round(this.stats.maxFlipMs),
            fillQueueLen: this.fillQueue.length,
            fillPendingBlocks,
            fillRuns: this.stats.fillRuns,
            lastFillBlockMs: Math.round(this.stats.lastFillBlockMs),
            maxFillBlockMs: Math.round(this.stats.maxFillBlockMs),
            lastPageBuildMs: Math.round(this.stats.lastPageBuildMs),
            pageBuilds: this.stats.pageBuilds,
            evictedPages: this.stats.evictedPages,
            lastEditEnterMs: Math.round(this.stats.lastEditEnterMs * 10) / 10,
        };
    }

    destroy(): void {
        if (this.presenting) void this.exitPresenting();
        document.removeEventListener('keydown', this.onKeyDownBound);
        document.removeEventListener(
            'fullscreenchange',
            this.onFullscreenChangeBound
        );
        document.removeEventListener(
            'pointerdown',
            this.onDocumentPointerDownBound,
            true
        );
        document.removeEventListener(
            'pointerdown',
            this.onStageMenuDismissBound,
            true
        );
        document.removeEventListener(
            'keydown',
            this.onStageMenuKeyDownBound,
            true
        );
        this.host.removeEventListener(
            'contextmenu',
            this.onStageContextMenuBound
        );
        this.closeStageMenu();
        this.host.querySelector<HTMLDialogElement>('.slides-delete-dialog')?.close();
        this.closeOverview();
        this.closeRehearsal();
        for (const type of INTERACTION_EVENTS) {
            document.removeEventListener(type, this.onInteractionBound);
        }
        this.toolbar.removeEventListener('click', this.onToolbarClickBound);
        this.stageWrap.removeEventListener('wheel', this.onWheelBound);
        this.resizeObserver.disconnect();
        if (this.rebuildTimer !== null) {
            window.clearTimeout(this.rebuildTimer);
            this.rebuildTimer = null;
        }
        if (this.wheelUnlockTimer !== null) {
            window.clearTimeout(this.wheelUnlockTimer);
            this.wheelUnlockTimer = null;
        }
        this.cancelPump();
        this.cancelPreload();
        this.cancelDeferredRepaginate();
        this.cancelFlipMeasure();
        // 让还在排队的测量立刻作废（宿主马上要被清空，量出来的都是 0）
        this.rebuildToken += 1;
        this.destroyRendered();
        this.clearMeasureOverride();
        this.host.innerHTML = '';
        this.readyResolve?.();
        this.readyResolve = null;
        this.deck = null;
        this.pages = [];
        this.measurePendingCache = -1;
        this.pageLabels = new Map();
        this.fullText = '';
    }

    /**
     * 为逐页 PDF 准备所有物理页。
     *
     * 这是唯一允许全篇测量的入口：用户主动导出时等待所有页稳定，随后
     * 逐页同步填充静态舞台。浏览器打印前会移除工具栏与编辑交互。
     */
    async preparePrintOutput(): Promise<void> {
        this.preparingPrint = true;
        try {
            this.syncLiveBodyFont();
            const token = ++this.rebuildToken;
            const deck = parseDeck(this.fullText, this.settings.headingLevel);
            const all = new Set(deck.logical.map((slide) => slide.index));
            const measured = await this.measureDeck(deck, token, all);
            if (token !== this.rebuildToken) return;
            this.deck = deck;
            this.setMeasureResult(measured);
            this.pages = paginateDeck(deck, measured);
            this.paginationVersion += 1;
            this.pageIndex = 0;
            this.destroyRendered();

            for (let index = 0; index < this.pages.length; index += 1) {
                const record = this.ensurePageElement(index);
                this.fillRecordNow(record);
                record.el.style.visibility = 'visible';
                this.currentPageEl = record.el;
                this.fitPageElement(record.el);
                this.checkOverflow(record.el);
                record.dirtyFit = false;
            }
            await document.fonts?.ready;

            // 图片 / Mermaid 可能晚于字体完成。给资源一个明确的等待窗口，
            // 超时也继续打印：打印稿上会保留可定位的占位，而不是无限挂起。
            const images = Array.from(
                this.stage.querySelectorAll<HTMLImageElement>('img')
            );
            await Promise.all(
                images.map(
                    (img) =>
                        img.complete
                            ? Promise.resolve()
                            : new Promise<void>((resolve) => {
                                  const done = (): void => resolve();
                                  const timer = window.setTimeout(done, 3000);
                                  img.addEventListener(
                                      'load',
                                      () => {
                                          window.clearTimeout(timer);
                                          done();
                                      },
                                      { once: true }
                                  );
                                  img.addEventListener(
                                      'error',
                                      () => {
                                          window.clearTimeout(timer);
                                          done();
                                      },
                                      { once: true }
                                  );
                              })
                )
            );
            // 再校准一轮：图片解码后高度会变，页内缩放和溢出标记以此为准。
            for (const child of Array.from(this.stage.children)) {
                if (child instanceof HTMLElement) {
                    this.fitPageElement(child);
                    this.checkOverflow(child);
                }
            }
            document.documentElement.dataset.printPages = String(
                this.pages.length
            );
        } finally {
            this.preparingPrint = false;
        }
    }

    /** 导出专用同步填充；不排队，避免打印页面只拿到空骨架。 */
    private fillRecordNow(record: PageRecord): void {
        while (record.pending && record.pending.length > 0) {
            const spec = record.pending.shift();
            if (!spec) break;
            const { wrap, display } = this.createBlockDisplay(
                spec.block,
                spec.font,
                spec.extraClass ?? '',
                spec.width
            );
            if (spec.fit && spec.fit < 1) {
                wrap.style.zoom = String(spec.fit);
                wrap.dataset.fit = String(spec.fit);
            }
            this.attachEdit(wrap, display, spec.block);
            record.entries.push({ wrap, display, block: spec.block });
            spec.parent.appendChild(wrap);
            this.bindImageReflow(record.el);
        }
        record.pending = null;
    }

    // =================================================================
    // 解析 → 测量 → 分页
    // =================================================================

    private beginReady(): void {
        // 上一轮等待者（enterSlidesMode 的 await whenReady）不能悬着：
        // setDocument 会替换就绪 Promise，旧的那份必须先放行，否则一次
        // 抢跑的 UPDATE 就能让进入模式的 await 永远不返回、卡片栏漏建。
        this.resolveReady();
        this.readyPromise = new Promise<void>((resolve) => {
            this.readyResolve = resolve;
        });
    }

    private resolveReady(): void {
        this.readyResolve?.();
        this.readyResolve = null;
    }

    private clearCaches(): void {
        this.heightCache.clear();
        this.titleHeightCache.clear();
        this.measurePendingCache = -1;
    }

    /** 更新测量结果；顺带让「未测页数」缓存失效。 */
    private setMeasureResult(result: MeasureResult): void {
        this.lastMeasure = result;
        this.measurePendingCache = -1;
    }

    private computeFontSignature(): string {
        return [
            settingsState.getString('fontFamilyEnglish') || '',
            settingsState.getString('fontFamilyChinese') || '',
        ].join('|');
    }

    private resolveDeckTheme(): SlidesDeckTheme {
        if (this.settings.theme === 'auto') {
            return this.editorTheme === 'light' ? 'paper' : 'ink';
        }
        return this.settings.theme;
    }

    /**
     * 读 live 编辑器当前的正文基准字号（编辑器字号 × fontScale）。
     *
     * #editor .cm-content 的计算字号就是 live 正文的真实字号，包含用户
     * 字体设置与 Ctrl+滚轮缩放；取不到时退回 14px。
     */
    private readLiveBodyFontPx(): number {
        if (this.options.presentationFontSize) return this.options.presentationFontSize;
        const content = document.querySelector<HTMLElement>(
            '#editor .cm-content'
        );
        if (content) {
            const px = Number.parseFloat(getComputedStyle(content).fontSize);
            if (Number.isFinite(px) && px > 0) return px;
        }
        return 14;
    }

    /**
     * 把 live 的基准字号同步给纯函数层。
     *
     * bodyFontSize / titleFontSize 是纯函数（解析、分页、测量都会用），
     * 由这里在每次解析前注入；字号跟 live 走之后，三个模式的正文
     * 字号 / 缩进基准就是同一套设置。
     */
    private syncLiveBodyFont(): void {
        this.liveBodyFontPx = this.readLiveBodyFontPx();
        setSlideTypographyMode(this.settings.typography);
        setSlideBodyFontPx(this.liveBodyFontPx);
    }

    /** 解析 → 测当前页 → 分页 → 渲染；其余页在后台补测。 */
    private async rebuild(anchorLine: number | null): Promise<void> {
        const rebuildStart = performance.now();
        // 纯函数分页依赖的基准字号：每次重建前按 live 当前字号刷新
        this.syncLiveBodyFont();
        const token = ++this.rebuildToken;
        // 旧文档的后台测量回调作废；新分页出来后由 pump 重新排
        this.flipMeasureToken += 1;
        this.cancelFlipMeasure();
        this.cancelPump();
        this.cancelDeferredRepaginate();
        // 重建期间别在空闲帧里建页 / 填块，等新分页出来再重新安排
        this.cancelPreload();
        this.cancelFill();
        try {
            const deck = parseDeck(this.fullText, this.settings.headingLevel);
            // 只测首屏要显示的那一页。整篇测量是「打开幻灯片要几十秒」的
            // 根因：每块建一个 mini-CM，且所有已挂实例会被反复强制布局，
            // 成本随块数平方增长 —— 与首屏无关，文档越大越慢。
            const targetSlide = this.resolveTargetSlide(deck, anchorLine);
            const measured = await this.measureDeck(
                deck,
                token,
                new Set([targetSlide])
            );
            if (token !== this.rebuildToken) return;
            this.setMeasureResult(measured);

            const previousLogical = this.pages[this.pageIndex]?.logicalIndex;
            const paginateStart = performance.now();
            const paginateSpan = beginSpan('slides.paginate');
            const pages = paginateDeck(deck, measured);
            endSpan(paginateSpan);
            this.stats.lastPaginateMs = performance.now() - paginateStart;
            this.stats.paginateRuns += 1;
            this.deck = deck;
            this.pages = pages;
            this.paginationVersion += 1;
            this.pumpSincePaginate = 0;
            // 换文档后即使页码碰巧相同也要让大纲重挂一次
            this.pageLabelSignature = '';

            if (anchorLine !== null) {
                const index = findPageIndexByLine(pages, anchorLine);
                if (index >= 0) this.pageIndex = index;
            } else if (previousLogical !== undefined) {
                // 外部更新后尽量停在原来的逻辑页
                const index = pages.findIndex(
                    (page) => page.logicalIndex === previousLogical
                );
                if (index >= 0) this.pageIndex = index;
            }

            this.pageIndex = Math.max(
                0,
                Math.min(this.pageIndex, Math.max(0, pages.length - 1))
            );

            if (this.active) {
                // 先更新大纲页码，再画页面：大纲刷新和首屏渲染互不阻塞
                this.publishPages();
                this.renderPage();
                // 首屏已经画出来，剩下的页空闲时再量。
                // 补测只影响页码标注，不阻塞打开。
                this.schedulePump(deck, token);
            }
        } catch (error) {
            const message =
                error instanceof Error ? error.stack || error.message : String(error);
            sendLog('ERROR', `Slides rebuild failed: ${message}`);
        } finally {
            if (token === this.rebuildToken) {
                this.stats.lastRebuildMs = performance.now() - rebuildStart;
                this.rebuilding = false;
                this.resolveReady();
                // 编辑期间收到过外部更新：提交完成后应用它
                if (this.pendingText !== null && !this.activeDisplay) {
                    const pending = this.pendingText;
                    this.pendingText = null;
                    this.setDocument(pending, this.title);
                }
            }
        }
    }

    /** 首屏先测哪一页：锚点行所在的逻辑页 → 最近的上方页 → 上次停留页 → 第一页。 */
    private resolveTargetSlide(deck: Deck, anchorLine: number | null): number {
        if (anchorLine !== null) {
            const byLine =
                findLogicalSlideByLine(deck, anchorLine) ??
                findNearestLogicalSlideByLine(deck, anchorLine);
            if (byLine !== null) return byLine;
        }
        const previous = this.pages[this.pageIndex]?.logicalIndex;
        if (
            previous !== undefined &&
            previous >= 0 &&
            previous < deck.logical.length
        ) {
            return previous;
        }
        return 0;
    }

    /**
     * 测量块高度（缓存命中直接复用）。
     *
     * `onlySlides` 指定只测哪些逻辑页；不传时测全篇。所有调用都串行
     * 排队 —— 测量宿主是共用的，两次测量同时跑会互相清空对方挂上的块。
     */
    private measureDeck(
        deck: Deck,
        token: number,
        onlySlides?: ReadonlySet<number>
    ): Promise<MeasureResult> {
        const job = this.measureChain
            .then(() => {
                const span = beginSpan('slides.measure');
                return this.measureDeckNow(deck, token, onlySlides).finally(
                    () => endSpan(span)
                );
            })
            .finally(() => {
                this.measureInFlight = false;
            });
        // 队列不能因为某一次失败而断掉
        this.measureChain = job.catch(() => undefined);
        return job;
    }

    /** 高度缓存键：节点 id + 字号 + 测量宽度（单栏 / 半栏两套）。 */
    private heightKey(id: string, font: number, width: number): string {
        return `${id}@${font}@${width}`;
    }

    private async measureDeckNow(
        deck: Deck,
        token: number,
        onlySlides?: ReadonlySet<number>
    ): Promise<MeasureResult> {
        const t0 = performance.now();
        // 排队期间可能已经来了新的 rebuild：直接返回缓存里的结果
        if (token !== this.rebuildToken) return this.collectMeasureResult(deck);

        this.measureInFlight = true;
        const host = this.measureHost;
        host.className = `slides-measure deck-${this.effectiveTheme}`;
        host.innerHTML = '';

        // 只收集指定逻辑页上的块（标题 + 正文）。其余页先用缓存/默认值
        // 分页，等后台补测 —— 这样打开耗时与文档总长度无关。
        //
        // 注意：测量单位仍是「顶层块」而不是节点。长列表拆成几十个条目
        // 分别建 mini-CM，解析成本会翻十倍；节点高度按源码行数从整块
        // 高度里分摊（见 distributeBlockHeight），渲染层再兜底缩放。
        const wanted = onlySlides
            ? this.collectSlideBlockIds(deck, onlySlides)
            : null;
        const fullRequests: MeasureRequest[] = [];
        const addBlock = (
            block: SlideBlock,
            font: number,
            width: number,
            into: MeasureRequest[]
        ): void => {
            if (wanted && !wanted.has(block.id)) return;
            const key = this.heightKey(block.id, font, width);
            if (this.heightCache.has(key)) return;
            into.push({
                block,
                font,
                width,
                key,
                isTitle: false,
            });
        };

        for (const slide of deck.logical) {
            for (const block of slide.blocks) {
                if (block.kind === 'hr') continue;
                addBlock(
                    block,
                    bodyFontSize(block),
                    CONTENT_W,
                    fullRequests
                );
            }
        }
        for (const slide of deck.logical) {
            if (!slide.heading) continue;
            // 和正文一样只测指定页：否则打开一个文档要把全文标题都建一遍
            if (wanted && !wanted.has(slide.heading.id)) continue;
            const font = titleFontSize(
                slide.heading.level ?? 2,
                deck.slideLevel
            );
            const key = `${slide.heading.id}@${font}`;
            if (this.titleHeightCache.has(key)) continue;
            fullRequests.push({
                block: slide.heading,
                font,
                width: CONTENT_W,
                key,
                isTitle: true,
            });
        }

        let cmCount = 0;
        // 第一遍：整页宽度。短页不需要双栏，也就不必再测半栏宽度。
        cmCount += await this.runMeasurePass(fullRequests, token);

        // 第二遍：只给「内容超过一页、且存在同级兄弟」的页测半栏宽度。
        // 少这一层过滤，每页都要多建一轮 mini-CM，模式进入会明显变慢。
        const columnRequests: MeasureRequest[] = [];
        for (const slide of deck.logical) {
            if (onlySlides && !onlySlides.has(slide.index)) continue;
            if (!this.shouldMeasureColumns(slide)) continue;
            for (const block of slide.blocks) {
                if (block.kind === 'hr') continue;
                addBlock(
                    block,
                    bodyFontSize(block),
                    COLUMN_W,
                    columnRequests
                );
            }
        }
        cmCount += await this.runMeasurePass(columnRequests, token);

        host.innerHTML = '';
        host.style.width = '';
        const elapsed = performance.now() - t0;
        this.stats.lastMeasureMs = elapsed;
        this.stats.lastMeasureCm = cmCount;
        this.stats.measureRuns += 1;
        return this.collectMeasureResult(deck, cmCount, elapsed);
    }

    /** 分批跑一组同宽度的测量请求；每批之间让出一帧。 */
    private async runMeasurePass(
        requests: MeasureRequest[],
        token: number
    ): Promise<number> {
        let count = 0;
        let i = 0;
        while (i < requests.length) {
            if (token !== this.rebuildToken) break;
            // 组批：轻块最多 MEASURE_CHUNK 个；碰到重块就让它单独一批。
            // 以前固定 3 个一批，遇到代码 / 表格时一个任务就是 100~300ms，
            // 用户点击、翻页都会被这个长任务卡住。
            const chunk: MeasureRequest[] = [];
            while (i < requests.length && chunk.length < MEASURE_CHUNK) {
                const request = requests[i];
                const heavy = HEAVY_MEASURE_KINDS.has(request.block.kind);
                if (chunk.length > 0 && heavy) break;
                chunk.push(request);
                i += 1;
                if (heavy) break;
            }
            count += await this.measureChunk(chunk, token);
            // 让出一帧：没有分页标题的大文档（整个逻辑页）也不会
            // 一口气霸占主线程
            if (i < requests.length) {
                // 用户刚翻页 / 刚点击：测量批次之间再多让一点，避免
                // 「翻一页撞一个长任务」。空闲补测不追时间，慢一点无妨。
                if (performance.now() - this.lastInteraction < 250) {
                    await new Promise((resolve) =>
                        window.setTimeout(resolve, 80)
                    );
                }
                await this.nextFrame();
            }
        }
        return count;
    }

    /**
     * 这一页是否需要半栏高度。
     *
     * 双栏只在「内容一页装不下 + 有同级兄弟」时才有机会成立；短页直接
     * 单列更稳，也省掉一半测量成本。
     */
    private shouldMeasureColumns(slide: LogicalSlide): boolean {
        // 作者明确要求分栏：无条件测
        if (slide.layoutOverride === 'list-columns') return true;
        // 明确要求单列：不测
        if (slide.layoutOverride === 'content') return false;

        const flat = flattenItems(slide.items).filter(
            (item) => item.kind !== 'hr'
        );
        if (flat.length < 2) return false;
        // 最长的一段同级兄弟：四个以上才「值得」分栏（两条短句并排
        // 反而更空）；同时记下是否一页装不下，装不下也值得试双栏。
        let maxRun = 1;
        let run = 1;
        for (let i = 1; i < flat.length; i += 1) {
            if (
                flat[i].parentId === flat[i - 1].parentId &&
                flat[i].depth === flat[i - 1].depth &&
                // 媒体和文字不参与同一段「同级」计数：表格不会和段落并排
                flat[i].media === flat[i - 1].media
            ) {
                run += 1;
                maxRun = Math.max(maxRun, run);
            } else {
                run = 1;
            }
        }

        // 同级兄弟不足 4 个时，只有「内容放不下」才值得试双栏。
        // 如果放不下的是表格 / 图片 / 代码这类媒体，分栏也救不了 ——
        // 测半栏纯属浪费（表格的二次测量尤其贵）。
        if (maxRun < 4) {
            for (const block of slide.blocks) {
                if (
                    block.kind !== 'table' &&
                    block.kind !== 'image' &&
                    block.kind !== 'mermaid' &&
                    block.kind !== 'code' &&
                    block.kind !== 'math' &&
                    block.kind !== 'html'
                ) {
                    continue;
                }
                const height = this.heightCache.get(
                    this.heightKey(block.id, bodyFontSize(block), CONTENT_W)
                );
                if (height !== undefined && height > CONTENT_H * 0.5) {
                    return false;
                }
            }
        }

        // 已经量过的整页高度合计装得下 → 单列即可。
        // 这里用顶层块的高度（测量单位就是块），不是节点分摊后的高度。
        let total = 0;
        let count = 0;
        let measuredAll = true;
        for (const block of slide.blocks) {
            if (block.kind === 'hr') continue;
            const height = this.heightCache.get(
                this.heightKey(block.id, bodyFontSize(block), CONTENT_W)
            );
            if (height === undefined) {
                measuredAll = false;
                break;
            }
            total += height;
            count += 1;
        }
        if (!measuredAll) return maxRun >= 4;
        total += BLOCK_GAP * Math.max(0, count - 1);
        return maxRun >= 4 || total > CONTENT_H - 80;
    }

    /** 建一批 mini-CM、等高度稳定、写缓存，然后立刻销毁释放内存。 */
    private async measureChunk(
        requests: MeasureRequest[],
        token: number
    ): Promise<number> {
        const host = this.measureHost;
        const entries: MeasureEntry[] = [];
        // 同一批请求宽度相同（整批要么单栏、要么半栏）
        const width = requests[0]?.width ?? CONTENT_W;
        try {
            // 测量宿主的宽度决定文字折行；半栏高度必须真的按半栏宽量。
            host.style.width = `${width}px`;
            for (const request of requests) {
                if (token !== this.rebuildToken) break;
                const { wrap, display } = this.createBlockDisplay(
                    request.block,
                    request.font,
                    request.isTitle ? 'slide-title-block' : '',
                    request.width
                );
                host.appendChild(wrap);
                entries.push({ ...request, wrap, display });
            }
            await this.settleEntries(entries, token);
            if (token !== this.rebuildToken) return entries.length;
            for (const entry of entries) {
                const cache = entry.isTitle
                    ? this.titleHeightCache
                    : this.heightCache;
                cache.set(entry.key, entry.display.contentHeight());
            }
            return entries.length;
        } finally {
            for (const entry of entries) {
                this.destroyDisplay(entry.display);
                entry.wrap.remove();
            }
            host.style.width = '';
        }
    }

    /** 指定逻辑页用到的全部块 id（标题 + 正文）。 */
    private collectSlideBlockIds(
        deck: Deck,
        slides: ReadonlySet<number>
    ): Set<string> {
        const ids = new Set<string>();
        for (const index of slides) {
            const slide = deck.logical[index];
            if (!slide) continue;
            if (slide.heading) ids.add(slide.heading.id);
            for (const block of slide.blocks) ids.add(block.id);
        }
        return ids;
    }

    /**
     * 把整块高度按源码行数分摊给它的节点。
     *
     * 分页需要「单个列表条目」的高度，但逐条建 mini-CM 太贵。列表条目
     * 的排版高度和源码行数高度相关，用行数比例分摊既便宜又足够准；
     * 真实渲染仍由 fitPageElement 兜底。
     */
    private distributeBlockHeight(
        slide: LogicalSlide,
        block: SlideBlock,
        height: number,
        target: Map<string, number>
    ): void {
        const tops = slide.items.filter((item) => item.blockId === block.id);
        const flat = flattenItems(tops);
        if (flat.length === 0) return;
        const weights = flat.map((item) =>
            Math.max(1, item.source.split('\n').length)
        );
        const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
        flat.forEach((item, index) => {
            // 下限 12px：空条目不至于把分页算成负数高度
            target.set(
                item.id,
                Math.max(12, (height * weights[index]) / totalWeight)
            );
        });
    }

    /** 从缓存汇总当前拿到的全部高度；还没测的块不放入，分页用默认 90px。 */
    private collectMeasureResult(
        deck: Deck,
        cmCount = 0,
        ms = 0
    ): MeasureResult {
        const body = new Map<string, number>();
        const bodyColumn = new Map<string, number>();
        const titles = new Map<string, number>();
        for (const slide of deck.logical) {
            for (const block of slide.blocks) {
                if (block.kind === 'hr') continue;
                const font = bodyFontSize(block);
                const full = this.heightCache.get(
                    this.heightKey(block.id, font, CONTENT_W)
                );
                if (full !== undefined) {
                    this.distributeBlockHeight(slide, block, full, body);
                }
                const column = this.heightCache.get(
                    this.heightKey(block.id, font, COLUMN_W)
                );
                if (column !== undefined) {
                    this.distributeBlockHeight(
                        slide,
                        block,
                        column,
                        bodyColumn
                    );
                }
            }
            if (!slide.heading) continue;
            const font = titleFontSize(
                slide.heading.level ?? 2,
                deck.slideLevel
            );
            const height = this.titleHeightCache.get(
                `${slide.heading.id}@${font}`
            );
            if (height !== undefined) titles.set(slide.heading.id, height);
        }
        return { body, bodyColumn, titles, cmCount, ms };
    }

    /**
     * 等这一批测量块的高度稳定。
     *
     * 只有段落/列表/代码时，两帧后高度就定了，不用多等；含图片 /
     * Mermaid / 公式 / 表格时它们会在后续帧里改高度，再轮询到两次采样
     * 一致为止（最多约 1.2 秒，之后按当前值排版）。
     */
    private async settleEntries(
        entries: MeasureEntry[],
        token: number
    ): Promise<void> {
        try {
            await document.fonts.ready;
        } catch {
            /* 字体 API 不可用时直接轮询 */
        }
        if (token !== this.rebuildToken) return;
        const hasAsync = entries.some((entry) =>
            ASYNC_BLOCK_KINDS.has(entry.block.kind)
        );
        // 纯文本 / 代码块：DOM 一挂上就是最终排版（装饰同步应用、行高
        // 由 CSS 决定），直接读高度即可。以前每批都白等两帧，一次翻页
        // 要串好几个批次就是几百毫秒。
        if (!hasAsync) return;
        // 两帧：让 rAF 里排队的表格重排、CM 自身的 measure 跑完
        await this.nextFrame();
        if (token !== this.rebuildToken) return;
        await this.nextFrame();
        if (token !== this.rebuildToken) return;

        let previous = this.sumHeights(entries);
        for (let i = 0; i < 20; i += 1) {
            if (token !== this.rebuildToken) return;
            await new Promise((resolve) => window.setTimeout(resolve, 60));
            const current = this.sumHeights(entries);
            if (Math.abs(current - previous) < 0.5) return;
            previous = current;
        }
    }

    private sumHeights(entries: MeasureEntry[]): number {
        return entries.reduce(
            (acc, entry) =>
                acc +
                (entry.display.destroyed ? 0 : entry.display.contentHeight()),
            0
        );
    }

    /** 等一帧（测量宿主在可见容器里，rAF 会正常触发）。 */
    private nextFrame(): Promise<void> {
        return new Promise((resolve) => {
            window.requestAnimationFrame(() => resolve());
        });
    }

    // =================================================================
    // 后台补测
    // =================================================================

    /**
     * 逐页补测剩下的逻辑页。
     *
     * 只在空闲时做，编辑/重排期间自动让路；每补几页才重分页一次。
     * 打开文件时不再为「用户可能永远不会看的内容」付测量成本。
     */
    private schedulePump(deck: Deck, token: number): void {
        // 先把首屏让给浏览器绘制，再开始补测
        this.schedulePumpNext(deck, token, 300);
    }

    private cancelPump(): void {
        this.pumpCancel?.();
        this.pumpCancel = null;
    }

    private async pumpStep(deck: Deck, token: number): Promise<void> {
        if (token !== this.rebuildToken || !this.active) return;
        // 编辑 / 重排期间让路：补测只是为了页码更准，不能和用户抢主线程
        if (this.activeDisplay || this.rebuilding) {
            this.schedulePumpNext(deck, token, 400);
            return;
        }
        // 用户刚动过滚轮/键盘/鼠标：先别测。补测一页要几百毫秒，
        // 落在翻页/滚动中间就是明显的掉帧。
        if (performance.now() - this.lastInteraction < 600) {
            this.schedulePumpNext(deck, token, 800);
            return;
        }

        const index = this.nextUnmeasuredSlide(deck);
        if (index < 0) {
            // 全部测完：补一次重分页，让缩略图和页码落到最终结果
            if (this.pumpSincePaginate > 0) {
                this.pumpSincePaginate = 0;
                this.repaginatePreservingPage();
            }
            return;
        }

        const measured = await this.measureDeck(deck, token, new Set([index]));
        if (token !== this.rebuildToken) return;
        this.setMeasureResult(measured);
        this.pumpSincePaginate += 1;
        if (this.pumpSincePaginate >= 4) {
            // 用户正在翻页 / 打字时先别重分页：后台补测改变页边界会让
            // 当前页缓存整体失效、页数跳动，翻页手感立刻变差。等交互
            // 停下来再一次性整理，补测结果先记账，不会丢。
            if (performance.now() - this.lastInteraction < 700) {
                this.schedulePumpNext(deck, token, 250);
                return;
            }
            this.pumpSincePaginate = 0;
            this.scheduleDeferredRepaginate(150);
        }
        this.schedulePumpNext(deck, token, 120);
    }

    /**
     * 安排下一次补测。
     *
     * 优先用 requestIdleCallback：它只在浏览器空闲时执行，用户一旦滚动 /
     * 输入就会先处理交互。补测只影响后续页码，晚一点完成完全没关系。
     * timeout 兜底保证持续交互时最终也能测完。
     */
    private schedulePumpNext(deck: Deck, token: number, delay: number): void {
        this.cancelPump();
        const run = (): void => {
            this.pumpCancel = null;
            void this.pumpStep(deck, token);
        };
        const ric = (
            window as unknown as {
                requestIdleCallback?: (
                    callback: () => void,
                    options?: { timeout: number }
                ) => number;
            }
        ).requestIdleCallback;
        if (typeof ric === 'function') {
            // 必须绑回 window：部分 DOM API 脱离 receiver 调用会抛
            // Illegal invocation
            const id = ric.call(window, run, { timeout: delay + 3000 });
            const cancel = (
                window as unknown as {
                    cancelIdleCallback?: (handle: number) => void;
                }
            ).cancelIdleCallback;
            this.pumpCancel = () => cancel?.call(window, id);
            return;
        }
        const id = window.setTimeout(run, delay);
        this.pumpCancel = () => window.clearTimeout(id);
    }

    /**
     * 下一张要补测的逻辑页：从当前页向两边扩散。
     * 用户最可能翻到相邻页，先测它们，翻页时就不用等测量。
     */
    private nextUnmeasuredSlide(deck: Deck): number {
        const count = deck.logical.length;
        const current = this.pages[this.pageIndex]?.logicalIndex ?? 0;
        if (
            current >= 0 &&
            current < count &&
            !isSlideMeasured(deck.logical[current], this.lastMeasure)
        ) {
            return current;
        }
        for (let distance = 1; distance < count; distance += 1) {
            const after = current + distance;
            if (
                after < count &&
                !isSlideMeasured(deck.logical[after], this.lastMeasure)
            ) {
                return after;
            }
            const before = current - distance;
            if (
                before >= 0 &&
                !isSlideMeasured(deck.logical[before], this.lastMeasure)
            ) {
                return before;
            }
            if (after >= count && before < 0) break;
        }
        return -1;
    }

    /**
     * 用最新高度重新分页，并让当前页保持不动。
     *
     * 补测会让某些逻辑页从「默认 90px」变成真实高度、页数随之后移；
     * 按逻辑页 + 段 + 首个块定位，用户不会看到页码跳走。只有当前页
     * 的内容真的变了才重画，避免无谓地重建 mini-CM。
     */
    private repaginatePreservingPage(): void {
        const deck = this.deck;
        if (!deck) return;
        const span = beginSpan('slides.repaginate');
        const previous = this.pages[this.pageIndex];
        const previousLine = firstSourceLine(previous);
        const paginateStart = performance.now();
        const paginateSpan = beginSpan('slides.paginate');
        const pages = paginateDeck(deck, this.lastMeasure);
        endSpan(paginateSpan);
        this.stats.lastPaginateMs = performance.now() - paginateStart;
        this.stats.paginateRuns += 1;
        this.pages = pages;
        this.paginationVersion += 1;
        if (previous) {
            const anchor = this.pageAnchorId(previous);
            const exact = pages.findIndex(
                (page) => this.pageAnchorId(page) === anchor
            );
            const fallback =
                exact >= 0
                    ? exact
                    : previousLine !== null
                      ? findPageIndexByLine(pages, previousLine)
                      : pages.findIndex(
                            (page) => page.logicalIndex === previous.logicalIndex
                        );
            if (fallback >= 0) this.pageIndex = fallback;
        }
        this.pageIndex = Math.max(
            0,
            Math.min(this.pageIndex, Math.max(0, pages.length - 1))
        );
        if (!this.active) {
            endSpan(span);
            return;
        }
        // 页码可能整体后移：先清理缓存里已经不存在的页、对齐页脚，
        // 再通知大纲刷新标注，最后决定要不要重画当前页
        this.prunePageCache();
        this.syncPageMargins();
        this.publishPages();
        if (
            !previous ||
            !this.currentPageEl ||
            !this.samePageContent(previous, pages[this.pageIndex])
        ) {
            this.renderPage();
        } else {
            // 页数可能变化而当前页内容没变；工具栏总数也要同步。
            this.updateChrome();
            this.options.onActiveLineChange?.(this.getCurrentLine0());
        }
        endSpan(span);
    }

    /** 一页的稳定标识：逻辑页 + 段 + 首个块（续页靠块区分）。 */
    private pageAnchorId(page: SlidePage): string {
        return `${page.logicalIndex}:${page.segmentIndex}:${
            page.blocks[0]?.id ?? page.titleBlock?.id ?? ''
        }`;
    }

    private samePageContent(
        a: SlidePage | undefined,
        b: SlidePage | undefined
    ): boolean {
        if (!a || !b) return a === b;
        if (a.layout !== b.layout || a.titleBlock?.id !== b.titleBlock?.id) {
            return false;
        }
        if (a.blocks.length !== b.blocks.length) return false;
        return a.blocks.every((block, index) => block.id === b.blocks[index].id);
    }

    // =================================================================
    // 块编辑器
    // =================================================================

    /**
     * 量出片段被 dedent 掉的那段行首空白有多宽（px）。
     *
     * 分页把列表链切开后，续页片段的首个条目仍带原始缩进；渲染前这段
     * 空白被去掉（≥4 格会被当成缩进代码块），要靠左内边距补回来。
     * 写死「每级 20px」在 28/30px 字号下会明显偏窄，同一层级换页后横向
     * 跳；这里用和 live listIndentDecorations 同一套 canvas 口径，按块
     * 的真实字号 / 字体族量。
     *
     * 字体族必须在 .slides-measure 里解析：块 wrap 还没挂进文档时
     * getComputedStyle 拿不到可用的 font-family。
     */
    private measureFragmentIndent(indentText: string, font: number): number {
        if (!indentText) return 0;
        const probe = document.createElement('span');
        probe.style.cssText =
            'position:fixed;left:-30000px;top:0;visibility:hidden;white-space:pre';
        probe.style.fontSize = `${font}px`;
        probe.style.fontFamily =
            'var(--livewritemd-editor-font-family, var(--vscode-editor-font-family, sans-serif))';
        this.measureHost.appendChild(probe);
        const family = getComputedStyle(probe).fontFamily || 'sans-serif';
        probe.remove();
        return measureWhitespacePx(indentText, {
            size: font,
            family,
            weight: '400',
        });
    }

    /**
     * 创建一个块显示。
     *
     * 所有块都带哨兵行：整篇文档只有一个块时，光标永远落在块内会禁用
     * live 的块级装饰；哨兵把选区引到块外，显示态才是完整的渲染态。
     */
    private createBlockDisplay(
        block: SlideBlock,
        font: number,
        extraClass = '',
        /** 这一块的可用排版宽度（设计像素）：整页 1136 / 半栏 552。 */
        width = CONTENT_W
    ): { wrap: HTMLElement; display: NodeDisplay } {
        const wrap = document.createElement('div');
        wrap.className =
            `slide-block kind-${block.kind} ${extraClass}`.trim();
        wrap.style.setProperty(
            '--livewritemd-editor-font-size',
            `${font}px`
        );
        // 嵌套节点（列表项的子内容）渲染时源码已去掉公共缩进，
        // 用左内边距补回层级。按块的真实字体量出 indentText 的像素宽，
        // 不用写死的「每级 20px」：28/30px 字号下会偏窄，换页后横向跳。
        const indentText = block.indent ?? '';
        const measuredIndent = this.measureFragmentIndent(indentText, font);
        const nodeIndent =
            measuredIndent > 0
                ? measuredIndent
                : block.depth && block.depth > 1
                  ? (block.depth - 1) * NODE_INDENT_PX
                  : 0;
        if (nodeIndent > 0) {
            wrap.style.paddingLeft = `${nodeIndent.toFixed(2)}px`;
        }
        // 表格列宽不能去猜 zoom 后的 clientWidth（CSS zoom 下它和排版
        // 宽度不是一回事），直接把这一块的可用宽写进变量，测量与渲染
        // 用同一个数，表格就不会「测量时按宽表算、渲染时按窄表重排」。
        const contentWidth = width - nodeIndent;
        if (contentWidth > 0) {
            wrap.style.setProperty(
                '--lwm-table-max-width',
                `${contentWidth}px`
            );
        }
        // 代码块不再单独压行高：内容排版（行高 / 字重 / 内边距）与 live /
        // map 节点保持同一套，幻灯片只覆盖字号与可用宽。

        const display = createNodeDisplay({
            doc: block.source,
            headingNumber: block.headingNumber ?? null,
            listNumbers: block.listNumbers,
            sentinel: true,
            codeFoldSourceLineOffset: this.codeFoldOffsetFor(block),
            theme: this.effectiveTheme === 'ink' ? 'dark' : 'light',
            codeLanguages: this.options.codeLanguages,
            // 表格边缘 + 按钮在显示态直接改源码；幻灯片里也要接出去，
            // 否则下一次 setDocument 会把它覆盖掉。
            onDisplayChange: (text) => {
                // 放映态所有控件只读：复选框、表格边缘、图片宽度按钮
                // 都不能在观众画面里改文档。
                if (!this.presenting && !this.options.onExitPresentation) {
                    this.commitBlock(block, text);
                }
            },
        });
        display.container.classList.add('slide-block-cm');
        wrap.appendChild(display.container);

        if (block.kind === 'table') {
            this.scheduleTableMeasure(display);
        }
        return { wrap, display };
    }

    /**
     * 代码块折叠的源行偏移。
     *
     * 只有「块源码的首行就是源文档里的围栏行」才启用：幻灯片超高代码块
     * 会被切成多页片段，后续片段的 fromLine 落在内容行上，硬套会把折叠
     * 记到错误的源行。分页片段保持完整展示，不参与折叠。
     *
     * @param block - 当前渲染的幻灯片块
     * @returns 源行偏移；不参与折叠时返回 undefined
     */
    private codeFoldOffsetFor(block: SlideBlock): number | undefined {
        if (block.kind !== 'code') return undefined;
        if (this.fullTextLinesCache.text !== this.fullText) {
            this.fullTextLinesCache = {
                text: this.fullText,
                lines: this.fullText.split('\n'),
            };
        }
        const firstLine = this.fullTextLinesCache.lines[block.fromLine] ?? '';
        return /^\s*(`{3,}|~{3,})/.test(firstLine)
            ? block.fromLine
            : undefined;
    }

    /**
     * 表格列宽用的是 getMeasureContext() 的全局口径；幻灯片段落字号
     * 和主编辑器不同，必须把测量根切到表格自己的 .cm-content 再重排一次。
     */
    private scheduleTableMeasure(display: NodeDisplay): void {
        requestAnimationFrame(() => {
            if (display.destroyed) return;
            setMeasureRootOverride(display.view.contentDOM);
            this.measureOverrideOwner = display;
            display.view.dispatch({
                effects: [tableRemeasureEffect.of(null)],
            });
            // 列宽按幻灯片宽度重算之后，块高度 / 宽度都变了：
            // 下一帧重新做一次自适应，别让首次按「撑宽的表格」算出的
            // 缩放比例（常见 0.6 左右）一直留着，把表缩得很小。
            requestAnimationFrame(() => {
                if (display.destroyed) return;
                const root = display.container.closest(
                    '.slide-page'
                ) as HTMLElement | null;
                if (!root) return;
                const record = this.recordForEl(root);
                // 预加载页：只记脏，等真正显示时再校准；当前页才立刻重排。
                if (record) record.dirtyFit = true;
                if (this.currentPageEl !== root) return;
                this.fitPageElement(root);
                this.checkOverflow(root);
                if (record) record.dirtyFit = false;
            });
        });
    }

    // =================================================================
    // 舞台右键菜单
    // =================================================================

    private onStageContextMenu(event: MouseEvent): void {
        if (!this.active || this.rebuilding || !(event.target instanceof Element)) return;
        if (this.stageMenuEl?.contains(event.target)) {
            event.preventDefault();
            return;
        }
        if (!this.blackout && !this.stageWrap.contains(event.target)) return;
        if (event.target.closest('input, textarea, select')) return;
        const page = this.pages[this.pageIndex];
        if (!page) return;
        event.preventDefault();
        event.stopPropagation();
        this.closeStageMenu();
        this.closeToolbarMenus();

        const wrap = event.target.closest('.slide-block');
        const entry = this.currentRecord()?.entries.find(item => item.wrap === wrap);
        const last = this.pages.length - 1;
        const quick: ContextMenuItem[] = [
            { label: '上一页', icon: TOOLBAR_ICONS.prev, shortcut: 'PgUp',
                disabled: this.pageIndex === 0, run: () => this.go(-1) },
            { label: '下一页', icon: TOOLBAR_ICONS.next, shortcut: 'PgDn',
                disabled: this.pageIndex === last, run: () => this.go(1) },
        ];
        const firstPage = { label: '跳到首页', icon: MENU_ICONS.first, shortcut: 'Home',
            disabled: this.pageIndex === 0, run: () => this.goTo(0) };
        const lastPage = { label: '跳到末页', icon: MENU_ICONS.last, shortcut: 'End',
            disabled: this.pageIndex === last, run: () => this.goTo(last) };
        const items: ContextMenuItem[] = [];
        if (this.presenting) {
            // 只读放映窗口和浏览器全屏共用这组命令。黑屏期间不允许误翻页。
            if (this.blackout) quick.length = 0;
            else items.push(firstPage, lastPage, MENU_DIVIDER);
            items.push(
                { label: this.blackout ? '恢复画面' : '黑屏', icon: MENU_ICONS.screen,
                    shortcut: 'B', run: () => this.toggleBlackout() },
                { label: '结束放映', icon: TOOLBAR_ICONS.close, shortcut: 'Esc',
                    run: () => this.exitPresenting() }
            );
        } else {
            const editor = this.activeDisplay?.view;
            quick.push({ label: '幻灯片总览', icon: TOOLBAR_ICONS.overview,
                shortcut: 'O', run: () => this.toggleOverview() });
            // 编辑中沿用当前块的历史，浏览时回到整篇 Markdown 的撤销栈。
            if (editor || this.options.onUndo) quick.push({
                label: '撤销', icon: MENU_ICONS.undo, shortcut: 'Ctrl+Z',
                disabled: editor && !undoDepth(editor.state),
                run: () => editor ? undo(editor) : this.options.onUndo?.(),
            });
            if (editor || this.options.onRedo) quick.push({
                label: '重做', icon: MENU_ICONS.redo, shortcut: 'Ctrl+Y',
                disabled: editor && !redoDepth(editor.state),
                run: () => editor ? redo(editor) : this.options.onRedo?.(),
            });
            if (entry && !entry.display.destroyed) {
                items.push(...this.blockMenuItems(entry, event, page), MENU_DIVIDER);
            }
            items.push(
                { label: '从当前页放映', icon: TOOLBAR_ICONS.play, shortcut: 'F5',
                    run: () => this.toggleFullscreen(false) },
                { label: '放映与导航', icon: TOOLBAR_ICONS.start, children: [
                    { label: '从头放映', icon: TOOLBAR_ICONS.start, run: () => this.toggleFullscreen(true) },
                    { label: '排练与讲稿', icon: TOOLBAR_ICONS.rehearsal, shortcut: 'R', run: () => this.toggleRehearsal() },
                    MENU_DIVIDER, firstPage, lastPage,
                    { label: '跳到指定页', icon: MENU_ICONS.jump, run: () => {
                        this.pageInfoEl.focus();
                        this.pageInfoEl.select();
                    } },
                ] },
                MENU_DIVIDER,
                ...this.designMenuItems(page),
                { label: '页面工具', icon: TOOLBAR_ICONS.check, children: this.pageMenuItems(page) }
            );
            if (this.options.onExportPdf) items.push({
                label: '导出 PDF', icon: TOOLBAR_ICONS.export, run: () => this.exportPdf(),
            });
            if (this.options.onSwitchMode) items.push(MENU_DIVIDER, {
                label: '切换模式', icon: MENU_ICONS.mode,
                children: MODE_SWITCH_ITEMS.map(({ mode, label }) => ({
                    label, checked: mode === 'slides',
                    run: () => { if (mode !== 'slides') this.options.onSwitchMode?.(mode); },
                })),
            });
            if (page.logicalIndex >= 0) items.push(MENU_DIVIDER, {
                label: '删除本页', icon: MENU_ICONS.trash, danger: true,
                run: () => this.confirmPageDeletion(page),
            });
        }

        this.stageMenuEl = createContextMenu({
            host: this.host, x: event.clientX, y: event.clientY,
            pageLabel: `${this.pageIndex + 1} / ${this.pages.length}`,
            quick, items, close: () => this.closeStageMenu(),
        });
    }

    /** 只对实际命中的块执行操作。合成片段允许复制和定位，不允许改写源码。 */
    private blockMenuItems(entry: RenderedEntry, event: MouseEvent, page: SlidePage): ContextMenuItem[] {
        const { display, block, wrap } = entry;
        const view = display.view;
        const editable = !wrap.classList.contains('slide-block-static');
        const items: ContextMenuItem[] = [];
        const cell = editable && block.kind === 'table' && tableCellAtEvent(view, event);
        if (cell) {
            const selection = view.state.selection.main;
            if (selection.empty || selection.from > cell.to || selection.to < cell.from) {
                view.dispatch({ selection: { anchor: cell.from, head: cell.to } });
            }
            items.push({
                label: '表格行列', icon: MENU_ICONS.table,
                children: TABLE_MENU_ITEMS.map(({ label, action }) => ({
                    label, danger: action.startsWith('delete'),
                    run: () => this.runTableMenuCommand(display, action),
                })),
            });
        }
        if (editable && !display.editing) items.push({
            label: '编辑此块', icon: MENU_ICONS.edit, run: () => {
                if (!display.destroyed && wrap.isConnected) this.beginBlockEdit(display, block, event);
            },
        });
        const selection = view.state.selection.main;
        if (!selection.empty) items.push({
            label: '复制选中内容', icon: MENU_ICONS.copy, shortcut: 'Ctrl+C',
            run: () => this.copyMarkdown(view.state.sliceDoc(selection.from, selection.to)),
        });
        if (display.editing) {
            const edit: ContextMenuItem[] = [
                { label: '剪切', shortcut: 'Ctrl+X', disabled: selection.empty,
                    run: () => this.editClipboard(display, 'cut') },
                { label: '粘贴', shortcut: 'Ctrl+V', run: () => this.editClipboard(display, 'paste') },
                { label: '全选此块', shortcut: 'Ctrl+A', run: () => view.dispatch({
                    selection: { anchor: 0, head: view.state.doc.length },
                }) },
            ];
            if (['para', 'heading', 'quote', 'list'].includes(block.kind)) edit.push(
                MENU_DIVIDER,
                { label: '加粗', shortcut: 'Ctrl+B', run: () => toggleBold(view) },
                { label: '斜体', shortcut: 'Ctrl+I', run: () => toggleItalic(view) },
                { label: '行内代码', run: () => toggleInlineCode(view) }
            );
            items.push({ label: '文本编辑', icon: MENU_ICONS.edit, children: edit });
        }
        items.push({ label: '复制此块 Markdown', icon: MENU_ICONS.copy,
            run: () => this.copyMarkdown(view.state.doc.toString()) });
        // 只有原始块边界能插分页线，避免切开列表子树、代码围栏或拆页表格。
        const slide = this.deck?.logical[page.logicalIndex];
        const segment = slide?.segments[page.segmentIndex];
        if (editable && !this.activeDisplay && segment?.some((original, index) =>
            index > 0 && original.fromLine === block.fromLine)) {
            items.push({ label: '在此块前换页', icon: MENU_ICONS.split,
                run: () => {
                    if (this.deck && page === this.pages[this.pageIndex]) {
                        this.applyStructureCommand(breakBeforePage(this.deck, page, block));
                    }
                } });
        }
        if (this.options.onRevealSource) items.push({
            label: '定位到原文', icon: MENU_ICONS.source, run: () => this.options.onRevealSource?.(block.fromLine),
        });
        return items;
    }

    private designMenuItems(page: SlidePage): ContextMenuItem[] {
        const slide = this.deck?.logical[page.logicalIndex];
        const items: ContextMenuItem[] = [];
        if (slide) items.push({
            label: '页面版式', icon: TOOLBAR_ICONS.layout,
            children: LAYOUT_ORDER.map(layout => ({
                label: layout === 'auto' ? '自动' : LAYOUT_LABEL[layout],
                checked: (slide.layoutOverride ?? 'auto') === layout,
                // 版式会写入 Markdown，沿用工具栏的预览和确认步骤。
                run: () => {
                    this.toggleLayoutMenu(true);
                    this.previewLayout(layout);
                },
            })),
        });
        const setting = (key: string, value: string) => {
            settingsState.set(key, value);
            this.options.onPersistSetting(key, value);
            this.applySettings();
        };
        const header = this.settings.header === 'breadcrumb';
        const patterns = [
            ['auto', '逐章轮换'], ['mountains', '远山落日'], ['waves', '潮汐'],
            ['orbits', '星轨'], ['none', '关闭图案'],
        ];
        items.push({
            label: '主题与字号', icon: TOOLBAR_ICONS.theme, children: [
                ...THEME_ORDER.map(theme => ({
                    label: THEME_LABEL[theme], checked: theme === this.settings.theme,
                    run: async () => { await this.flushEdit(); this.chooseTheme(theme); },
                })),
                MENU_DIVIDER,
                ...(['editor', 'projection'] as const).map(type => ({
                    label: type === 'editor' ? '跟随编辑器' : '投影大字号',
                    checked: type === this.settings.typography,
                    run: async () => { await this.flushEdit(); this.chooseTypography(type); },
                })),
            ],
        }, {
            label: '页眉与装饰', icon: TOOLBAR_ICONS.frame, children: [
                { label: '标题面包屑', checked: header,
                    run: () => setting('slidesRunningHeader', header ? 'none' : 'breadcrumb') },
                MENU_DIVIDER,
                ...FRAME_ORDER.map(frame => ({
                    label: frame === 'none' ? '无边框' : FRAME_LABEL[frame],
                    checked: frame === this.settings.frame, run: () => this.chooseFrame(frame),
                })),
                MENU_DIVIDER,
                ...patterns.map(([pattern, label]) => ({
                    label, checked: pattern === this.settings.endPattern,
                    run: () => setting('slidesEndPattern', pattern),
                })),
            ],
        });
        return items;
    }

    private pageMenuItems(page: SlidePage): ContextMenuItem[] {
        const items: ContextMenuItem[] = [
            { label: '保存文稿', icon: MENU_ICONS.save, shortcut: 'Ctrl+S', run: () => this.save() },
            { label: '复制本页 Markdown', icon: MENU_ICONS.copy, run: () => {
                const heading = page.titleBlock ?? this.deck?.logical[page.logicalIndex]?.heading;
                const source = [heading, ...page.blocks].map(block => {
                    if (!block) return '';
                    const active = this.currentRecord()?.entries.find(item => item.block === block && item.display.editing);
                    return active?.display.view.state.doc.toString() ?? block.source;
                }).filter(Boolean).join('\n\n');
                void this.copyMarkdown(source || this.deckTitle());
            } },
            { label: '检查排版', icon: TOOLBAR_ICONS.check, run: () => this.jumpToNextIssue() },
            { label: '重新排版', icon: TOOLBAR_ICONS.rebuild, run: async () => {
                await this.flushEdit();
                await this.rebuild(this.getCurrentLine0());
            } },
        ];
        if (this.options.onRevealSource && firstSourceLine(page) !== null) {
            items.push({ label: '定位本页原文', icon: MENU_ICONS.source, run: () => this.runSlideCommand('source') });
        }
        return items;
    }

    private async copyMarkdown(text: string): Promise<boolean> {
        try {
            await copyToClipboard(text).catch(() => navigator.clipboard.writeText(text));
            this.setStatus('已复制');
            return true;
        } catch {
            this.setStatus('无法访问剪贴板，请使用 Ctrl+C');
            return false;
        }
    }

    private async editClipboard(display: NodeDisplay, action: 'cut' | 'paste'): Promise<void> {
        const { view } = display;
        const { state } = view;
        let text = '';
        if (action === 'cut') {
            const selection = state.selection.main;
            if (selection.empty || !await this.copyMarkdown(state.sliceDoc(selection.from, selection.to))) return;
        } else {
            try {
                text = await navigator.clipboard.readText();
            } catch {
                this.setStatus('请使用 Ctrl+V 粘贴');
                return;
            }
            if (!text) return;
        }
        // 读剪贴板可能弹出授权窗口，期间移动过光标或切换过页面就放弃本次替换。
        if (display.editing && !display.destroyed && view.state === state) {
            view.dispatch(state.replaceSelection(text));
        }
    }

    private async exportPdf(): Promise<void> {
        await this.flushEdit();
        this.options.onExportPdf?.(slidesAudienceText(this.fullText));
    }

    /** 删除以确认时看到的页面为准。重排或外部编辑导致页界变化时不复用旧行号。 */
    private async confirmPageDeletion(original: SlidePage): Promise<void> {
        const index = this.pageIndex;
        const signature = this.pageSignature(original);
        await this.flushEdit();
        await this.waitForRebuild();
        await this.ensureSlideMeasured(original.logicalIndex);
        const deck = this.deck;
        const page = this.pages[index];
        const unchanged = () => this.active && !this.presenting && !this.rebuilding &&
            this.pageIndex === index && this.pages[index] && this.pageSignature(this.pages[index]) === signature;
        if (!deck || !page || !unchanged() || deck.fullText !== this.fullText) {
            this.setStatus('页面已更新，请重新选择要删除的页');
            return;
        }
        const before = this.fullText;
        const result = deleteSlidePage(deck, this.pages, page);
        if ('error' in result) {
            this.setStatus(result.error);
            return;
        }

        const siblings = this.pages.filter(other =>
            other !== page && other.logicalIndex === page.logicalIndex);
        const sharedHeading = siblings.length > 0 && deck.logical[page.logicalIndex]?.heading;
        const deletesNotes = notesForPage(deck, page).length > 0 &&
            !siblings.some(other => other.segmentIndex === page.segmentIndex);
        const title = this.pageTitle(page);
        const dialog = document.createElement('dialog');
        dialog.className = 'slides-delete-dialog';
        dialog.setAttribute('aria-labelledby', 'slides-delete-title');
        dialog.innerHTML = `
            <form method="dialog">
                <h3 id="slides-delete-title">删除第 ${index + 1} 页？</h3>
                <p class="slides-delete-preview"></p>
                <p>将从原文删除本页内容${deletesNotes ? '和讲稿' : ''}${sharedHeading ? '，保留共用标题' : ''}。${this.options.onUndo ? '可按 Ctrl+Z 撤销。' : ''}</p>
                <footer>
                    <button value="cancel" autofocus>取消</button>
                    <button value="delete">删除本页</button>
                </footer>
            </form>`;
        dialog.querySelector('.slides-delete-preview')!.textContent =
            [title, pageSnippet(page, 84)].filter(Boolean).join(' · ') || formatSourceRange(page);
        dialog.addEventListener('keydown', event => event.stopPropagation());
        dialog.addEventListener('close', () => {
            dialog.remove();
            if (dialog.returnValue !== 'delete') return;
            if (!unchanged() || this.deck !== deck || this.fullText !== before) {
                this.setStatus('页面已更新，未删除内容');
                return;
            }
            this.applyStructureCommand(result);
        }, { once: true });
        this.host.appendChild(dialog);
        dialog.showModal();
    }

    /** 收起舞台右键菜单（没打开时是空操作）。 */
    private closeStageMenu(): void {
        this.stageMenuEl?.remove();
        this.stageMenuEl = null;
    }

    /**
     * 执行一项表格命令。
     *
     * 显示态 mini-CM 是只读的，用 withEditable 临时放开；命令改完文档后
     * mini-CM 的 updateListener 会走 onDisplayChange → commitBlock，
     * 把新源码写回全文（与表格边缘「+」同一条链路）。
     *
     * @param display - 表格块的显示实例
     * @param command - 增删行列命令
     */
    private runTableMenuCommand(
        display: NodeDisplay,
        command: TableCommand
    ): void {
        if (display.destroyed) return;
        const view = display.view;
        try {
            display.withEditable(() =>
                // 作用对象是当前选区：框选了一片格子就整片动，只点一格就动那一格
                runTableCommand(view, command, view.state.selection.main.from)
            );
        } catch (error) {
            sendLog(
                'WARN',
                `幻灯片表格命令失败: ${
                    error instanceof Error ? error.message : String(error)
                }`
            );
        }
    }

    private clearMeasureOverride(): void {
        this.measureOverrideOwner = null;
        setMeasureRootOverride(null);
    }

    private destroyDisplay(display: NodeDisplay): void {
        if (this.measureOverrideOwner === display) {
            this.clearMeasureOverride();
        }
        try {
            display.destroy();
        } catch (error) {
            console.warn('destroy slide block failed', error);
        }
    }

    /** 已渲染页面里常驻的块编辑器数量（内存统计用）。 */
    private renderedCount(): number {
        let count = 0;
        for (const entry of this.pageEls.values()) {
            count += entry.entries.length;
        }
        return count;
    }

    /** 销毁所有已渲染页面（离开模式 / 重建文档 / 换主题时用）。 */
    private destroyRendered(): void {
        this.patternObserver.disconnect();
        // 菜单指向的显示实例马上要被销毁：先收掉，别让按钮点在一个
        // 已经 destroy 的 EditorView 上
        this.closeStageMenu();
        this.cancelFill();
        for (const entry of this.pageEls.values()) {
            // 还没填的块只有规格没有实例，直接丢弃
            entry.pending = null;
            for (const block of entry.entries) {
                this.destroyDisplay(block.display);
            }
        }
        this.pageEls.clear();
        this.currentPageEl = null;
        this.activeDisplay = null;
        this.stage.innerHTML = '';
    }

    /**
     * 去掉已经不在分页结果里的缓存页（改内容 / 重新分页后）。
     *
     * 只删「这一页在 pages 里已经不存在」的缓存，仍在用的页面一律保留 ——
     * 用户要求加载过的页面不卸载，翻回去也不用重建。
     */
    private prunePageCache(): void {
        if (this.pageEls.size === 0) {
            // 封面预览等临时节点不在缓存里，也要一起清掉
            for (const child of Array.from(this.stage.children)) child.remove();
            return;
        }
        const alive = new Set(
            this.pages.map((page) => this.pageSignature(page))
        );
        const aliveEls = new Set<HTMLElement>();
        for (const [key, entry] of this.pageEls) {
            aliveEls.add(entry.el);
            if (alive.has(key)) continue;
            for (const block of entry.entries) {
                this.destroyDisplay(block.display);
            }
            entry.el.remove();
            this.pageEls.delete(key);
            if (this.currentPageEl === entry.el) this.currentPageEl = null;
        }
        // 预览页等不在 pageEls 里的残留节点
        for (const child of Array.from(this.stage.children)) {
            if (!aliveEls.has(child as HTMLElement)) child.remove();
        }
    }

    // =================================================================
    // 渲染
    // =================================================================

    private deckTitle(): string {
        return this.deck?.meta.title || this.title || '未命名';
    }

    private pageTitle(page: SlidePage): string {
        if (page.layout === 'cover') return this.deck?.meta.title || '封面';
        const slide = this.deck?.logical[page.logicalIndex];
        const text = slide?.heading?.headingLabel || plainHeading(slide?.heading) || '正文';
        return page.continued ? `${text}（续）` : text;
    }

    /** 测量期间先把封面画出来，避免切模式后短暂白屏。 */
    private renderCoverPreview(deck: Deck): void {
        // 换文档：上一轮的页面与 mini-CM 全部作废
        this.destroyRendered();
        const el = document.createElement('div');
        el.className =
            `slide-page deck-${this.effectiveTheme} layout-cover frame-${this.settings.frame}`;
        if (deck.meta.title || deck.meta.subtitle) {
            this.renderCover(el);
        } else {
            const empty = document.createElement('div');
            empty.className = 'slides-empty';
            empty.textContent = '正在排版…';
            el.appendChild(empty);
        }
        el.style.visibility = 'visible';
        this.stage.appendChild(el);
        this.currentPageEl = el;
        this.fitStage();
    }

    /**
     * 显示当前页。
     *
     * 页面按锚点缓存：已经建好的页只是把 visibility 切回来，不再重建
     * mini-CM；没建过的页现场建一页，并在空闲帧里把前后 5 页补上。
     */
    private renderPage(): void {
        this.closeStageMenu();
        // 只有分页结果真的变过才清理缓存 / 对齐页脚：翻页本身页码不变，
        // 以前每次翻页都遍历一遍所有缓存页，页数越多越亏。
        if (this.prunedPaginationVersion !== this.paginationVersion) {
            this.prunePageCache();
            this.prunedPaginationVersion = this.paginationVersion;
        }
        this.fitStage();
        const page = this.pages[this.pageIndex];
        if (!page) {
            for (const child of Array.from(this.stage.children)) child.remove();
            const empty = document.createElement('div');
            empty.className = 'slides-empty';
            empty.textContent = '没有可显示的内容。';
            this.stage.appendChild(empty);
            this.currentPageEl = null;
            this.updateChrome();
            return;
        }

        const record = this.ensurePageElement(this.pageIndex);
        this.showPageElement(record);
        // 后台补测可能让页码整体后移，缓存页的页脚跟着更新
        if (this.footerPaginationVersion !== this.paginationVersion) {
            this.syncPageMargins();
            this.footerPaginationVersion = this.paginationVersion;
        }
        this.updateChrome();
        // 大纲高亮跟着「当前页第一行」走（PPT 里没有正文光标）
        this.options.onActiveLineChange?.(this.getCurrentLine0());
        // 前后 5 页空闲时补建，翻页就不必现场建 mini-CM
        this.schedulePreload();
    }

    /**
     * 页面缓存 key：整页每个块的 id 都算进去。
     *
     * 不能只用 pageAnchorId（首块）—— 用户改的是页内第二块时首块没变，
     * 复用旧 DOM 会显示改前的文字。块 id 自带源码哈希，改过就换 key。
     */
    private pageSignature(page: SlidePage): string {
        return [
            // 字号档切换后，即使分块相同，缓存里的行内字号和列宽也已过期。
            this.settings.typography,
            this.liveBodyFontPx,
            this.fontSignature,
            page.titleFont,
            page.logicalIndex,
            page.segmentIndex,
            page.continued,
            this.deck?.logical[page.logicalIndex]?.heading?.id ?? '',
            page.titleBlock?.id ?? '',
            page.blocks.map((block) => block.id).join('|'),
            page.layout,
        ].join('::');
    }

    /** 取（必要时创建）某一页的 DOM。 */
    private ensurePageElement(index: number): PageRecord {
        const page = this.pages[index];
        const key = this.pageSignature(page);
        const cached = this.pageEls.get(key);
        if (cached) {
            // 命中即刷新 LRU 顺序（Map 的插入顺序就是淘汰顺序）
            this.pageEls.delete(key);
            this.pageEls.set(key, cached);
            return cached;
        }
        const buildStart = performance.now();
        const span = beginSpan('slides.pageBuild');
        const built = this.buildPageElement(page, index);
        endSpan(span);
        this.stats.lastPageBuildMs = performance.now() - buildStart;
        this.stats.pageBuilds += 1;
        this.pageEls.set(key, built);
        this.evictPagesIfNeeded();
        return built;
    }

    /**
     * 页面缓存 LRU 回收。
     *
     * 跳过当前页与正在编辑的块所在页；被回收的页面如果有没填完的正文，
     * 直接把规格丢掉（填充循环发现 el 已断开会自动跳过）。翻回来时
     * 重新走骨架 + 逐块填充，不会再出现整页同步长任务。
     */
    private evictPagesIfNeeded(): void {
        if (this.preparingPrint) return;
        if (this.pageEls.size <= MAX_CACHED_PAGES) return;
        for (const [key, record] of Array.from(this.pageEls.entries())) {
            if (this.pageEls.size <= MAX_CACHED_PAGES) break;
            if (record.el === this.currentPageEl) continue;
            if (
                this.activeDisplay &&
                record.entries.some(
                    (entry) => entry.display === this.activeDisplay
                )
            ) {
                continue;
            }
            record.pending = null;
            for (const entry of record.entries) {
                this.destroyDisplay(entry.display);
            }
            record.el.remove();
            this.pageEls.delete(key);
            this.stats.evictedPages += 1;
        }
    }

    /**
     * 构建一整页（含页脚、自适应、图片回调）。
     *
     * 先设为 visibility:hidden：预加载时不该闪出来；隐藏不影响布局，
     * mini-CM 的高度、表格列宽、getBoundingClientRect 都照常可用。
     */
    private buildPageElement(
        page: SlidePage,
        index: number
    ): PageRecord {
        const el = document.createElement('div');
        el.className =
            `slide-page deck-${this.effectiveTheme} layout-${page.layout} frame-${this.settings.frame}`;
        el.style.visibility = 'hidden';

        const entries: RenderedEntry[] = [];
        const pending: PendingBlockSpec[] = [];
        {
            if (page.layout === 'cover') {
                this.renderCover(el);
            } else if (page.layout === 'section') {
                this.renderSection(el, page, pending);
            } else if (page.layout === 'statement') {
                this.renderStatement(el, page, pending);
            } else if (page.layout === 'fact') {
                this.renderFact(el, page, pending);
            } else if (page.layout === 'end') {
                this.renderEnd(el, page);
            } else {
                this.renderContent(el, page, pending);
            }

            // 页眉与页脚共用内容页范围，封面、章节和结束页保留整块留白。
            const hideMargins =
                page.layout === 'cover' ||
                page.layout === 'section' ||
                page.layout === 'end';
            if (!hideMargins) {
                const header = document.createElement('div');
                header.className = 'slide-running-head';
                el.prepend(header);
                this.updatePageHeading(el, page);
                const footer = document.createElement('div');
                footer.className = 'slide-footer';
                footer.innerHTML =
                    `<span class="slide-footer-title">${this.escapeHtml(this.deckTitle())}</span>` +
                    '<span class="slide-page-no"></span>';
                this.updateFolio(footer, index);
                el.appendChild(footer);
            }
        }

        this.markSectionEnd(el, index);
        this.stage.appendChild(el);
        // 图片解码是异步的：先把 load 回调挂上（只挂监听，不做布局）。
        this.bindImageReflow(el);
        // 预加载的隐藏页不在这里做自适应：fitPageElement 要读 offsetHeight /
        // scrollWidth，会把整个舞台的脏布局同步算出来。页面真正显示时再
        // 校准一次即可（showPageElement），预加载阶段只建 DOM。
        return {
            el,
            entries,
            dirtyFit: true,
            imagesBound: true,
            pending: pending.length > 0 ? pending : null,
        };
    }

    /** 把某一页切成可见页；其余缓存页隐藏，但布局与实例都保留。 */
    private showPageElement(record: PageRecord): void {
        const el = record.el;
        if (this.currentPageEl !== el) {
            if (this.currentPageEl) {
                this.currentPageEl.style.visibility = 'hidden';
            }
            el.style.visibility = 'visible';
            this.currentPageEl = el;
            this.watchEndPattern();
        }
        // 正文还没填完：优先把它排到填充队列最前面，填完再统一自适应。
        // 页面骨架（标题 / 栏容器）已经可见，翻页本身不再等整页的 CM。
        if (record.pending && record.pending.length > 0) {
            this.requestFill(record, true);
            return;
        }
        // 只有「还没校准过」的页才需要自适应。翻回已经校准过的缓存页时
        // 这一步完全跳过，翻页只剩切 visibility。
        if (!record.dirtyFit) return;
        requestAnimationFrame(() => {
            if (this.currentPageEl !== el || !el.isConnected) return;
            this.fitPageElement(el);
            this.checkOverflow(el);
            record.dirtyFit = false;
        });
    }

    /**
     * 请求填充一页的正文块。
     *
     * foreground = 当前可见页：用 rAF 每帧补一块，尽快补齐，并且不因
     * 用户交互暂停；后台预加载页用 setTimeout(0) 逐块补，用户一动就先
     * 让路（晚一点补完全没关系）。
     */
    private requestFill(record: PageRecord, foreground: boolean): void {
        if (!record.pending || record.pending.length === 0) return;
        const existing = this.fillQueue.indexOf(record);
        if (existing >= 0) {
            // 已经在队列里：后台请求保持原位置，前台请求提到队首
            if (foreground && existing > 0) {
                this.fillQueue.splice(existing, 1);
                this.fillQueue.unshift(record);
            }
            this.kickFill(foreground);
            return;
        }
        if (foreground) this.fillQueue.unshift(record);
        else this.fillQueue.push(record);
        this.kickFill(foreground);
    }

    private kickFill(foreground: boolean, delay = 0): void {
        if (foreground) {
            // 当前页等着看，取消后台那次的 setTimeout，改到下一帧；
            // 已经有 rAF 在排队就不重复排。
            if (this.fillTimer !== null) {
                window.clearTimeout(this.fillTimer);
                this.fillTimer = null;
            }
            if (this.fillRaf !== null) return;
            this.fillRaf = requestAnimationFrame(() => {
                this.fillRaf = null;
                this.fillStep();
            });
            return;
        }
        // 后台填充：已经有任何一次调度在排队就让它跑，不叠加
        if (this.fillRaf !== null || this.fillTimer !== null) return;
        this.fillTimer = window.setTimeout(() => {
            this.fillTimer = null;
            this.fillStep();
        }, delay);
    }

    /** 填充一步：只创建一个正文块，然后让出主线程。 */
    private fillStep(): void {
        const record = this.fillQueue[0];
        if (!record) return;
        // 后台预加载页的填充让路给用户交互：把块补完远不如翻页手感重要
        if (
            !this.isCurrent(record) &&
            performance.now() - this.lastInteraction < 500
        ) {
            this.kickFill(false, 150);
            return;
        }
        if (!record.pending || record.pending.length === 0) {
            this.fillQueue.shift();
            this.finishFill(record);
            const next = this.fillQueue[0];
            if (next) this.kickFill(this.isCurrent(next));
            return;
        }
        if (!record.el.isConnected) {
            record.pending = null;
            this.fillQueue.shift();
            if (this.fillQueue.length > 0) this.kickFill(false);
            return;
        }
        const spec = record.pending.shift();
        if (spec) {
            const blockStart = performance.now();
            const span = beginSpan(`slides.fill.${spec.block.kind}`);
            const { wrap, display } = this.createBlockDisplay(
                spec.block,
                spec.font,
                spec.extraClass ?? '',
                spec.width
            );
            if (spec.fit && spec.fit < 1) {
                wrap.style.zoom = String(spec.fit);
                wrap.dataset.fit = String(spec.fit);
            }
            this.attachEdit(wrap, display, spec.block);
            record.entries.push({ wrap, display, block: spec.block });
            spec.parent.appendChild(wrap);
            // 图片是逐块建出来的，页面骨架阶段还看不到 img：每填一块就
            // 补绑一次 load 回调，图片解码完才能重新量高度 / 挑宽度档位。
            this.bindImageReflow(record.el);
            endSpan(span);
            const blockMs = performance.now() - blockStart;
            this.stats.lastFillBlockMs = blockMs;
            this.stats.maxFillBlockMs = Math.max(
                this.stats.maxFillBlockMs,
                blockMs
            );
            this.stats.fillRuns += 1;
        }
        if (record.pending.length === 0) {
            record.pending = null;
            this.fillQueue.shift();
            this.finishFill(record);
            const next = this.fillQueue[0];
            if (next) this.kickFill(this.isCurrent(next));
            return;
        }
        // 当前页用 rAF（跟着绘制节奏）；后台页让出一轮事件循环即可
        this.kickFill(this.isCurrent(record));
    }

    private isCurrent(record: PageRecord): boolean {
        return record.el === this.currentPageEl;
    }

    /** 一页的正文全部填完：当前页立刻做一次自适应。 */
    private finishFill(record: PageRecord): void {
        if (!record.el.isConnected) return;
        if (!this.isCurrent(record)) {
            // 后台预加载页：保留 dirtyFit，真正显示时再量
            return;
        }
        const span = beginSpan('slides.finishFill');
        this.fitPageElement(record.el);
        this.checkOverflow(record.el);
        this.watchEndPattern();
        endSpan(span);
        record.dirtyFit = false;
        if (this.flipStartedAt !== null) {
            this.stats.lastFlipSettleMs = Math.round(
                performance.now() - this.flipStartedAt
            );
            this.flipStartedAt = null;
        }
    }

    /** 编辑父标题后，续页正文可继续复用。只刷新标题文字，避免重建整页编辑器。 */
    private updatePageHeading(root: HTMLElement, page: SlidePage): void {
        const header = root.querySelector<HTMLElement>('.slide-running-head');
        if (!header || !this.deck) return;
        const labels = pageBreadcrumbs(this.deck, page);
        // 正文已经渲染了当前标题时，页眉只展示它的上级路径。
        // 大数字页不渲染标题块，因此保留末级标题作为页面说明。
        const bodyHasTitle =
            page.continued ||
            (!!page.titleBlock && page.layout !== 'fact');
        if (bodyHasTitle && labels.length > 0) {
            const text = this.pageTitle(page).replace(/（续）$/, '');
            if (labels[labels.length - 1] === text) labels.pop();
        }
        const path = labels.join(' › ');
        if (header.getAttribute('aria-label') !== path) {
            header.setAttribute('aria-label', path);
            header.replaceChildren(...labels.map((label) => {
                const crumb = document.createElement('span');
                crumb.textContent = label;
                return crumb;
            }));
        }
    }

    /** 同一标题只装饰最后一张物理页，手动断页和自动续页都沿用逻辑页归属。 */
    private markSectionEnd(root: HTMLElement, index: number): void {
        const page = this.pages[index];
        const last = page.blocks.length > 0 &&
            page.logicalIndex !== this.pages[index + 1]?.logicalIndex &&
            page.layout !== 'statement' && page.layout !== 'fact';
        const chapterIndex = this.deck
            ? chapterIndexForPage(this.deck, page)
            : 0;
        if (root.dataset.chapterIndex !== String(chapterIndex)) {
            root.dataset.chapterIndex = String(chapterIndex);
            if (root === this.currentPageEl) {
                root.querySelector('.slide-end-pattern')?.remove();
            }
        }
        if (last === root.hasAttribute('data-section-end')) return;
        root.toggleAttribute('data-section-end', last);
        if (!last) root.querySelector('.slide-end-pattern')?.remove();
        if (root === this.currentPageEl) this.watchEndPattern();
    }

    private watchEndPattern(): void {
        this.patternObserver.disconnect();
        const root = this.currentPageEl;
        if (!root?.hasAttribute('data-section-end') || this.settings.endPattern === 'none' ||
            this.preparingPrint || this.recordForEl(root)?.pending) return;
        // 初次回调在绘制前执行，预加载页无需提前读取几何尺寸。
        for (const block of root.querySelectorAll('.slide-header, .slide-block')) {
            this.patternObserver.observe(block);
        }
    }

    /** 进度线与页码一起更新，导出和翻回缓存页也使用最终页数。 */
    private updateFolio(footer: HTMLElement, index: number): void {
        const number = footer.querySelector<HTMLElement>('.slide-page-no');
        if (!number) return;
        const total = this.pages.length;
        const label = `${index + 1} / ${total}`;
        if (number.textContent === label) return;
        number.innerHTML = `<strong>${index + 1}</strong> / ${total}`;
        number.style.setProperty('--slide-progress', `${100 * (index + 1) / total}%`);
    }

    /** 后台补测会改变页首和页码，父标题修改也可能命中原来的缓存页。 */
    private syncPageMargins(): void {
        if (this.pages.length === 0) return;
        const indexByKey = new Map<string, number>();
        this.pages.forEach((page, index) =>
            indexByKey.set(this.pageSignature(page), index)
        );
        for (const [key, entry] of this.pageEls) {
            const index = indexByKey.get(key);
            if (index === undefined) continue;
            this.updatePageHeading(entry.el, this.pages[index]);
            this.markSectionEnd(entry.el, index);
            const title = entry.el.querySelector<HTMLElement>('.slide-footer-title');
            if (title && title.textContent !== this.deckTitle()) title.textContent = this.deckTitle();
            this.updateFolio(entry.el, index);
        }
    }

    // -----------------------------------------------------------------
    // 预加载：当前页前后各 5 页
    // -----------------------------------------------------------------

    /** 安排一次预加载（空闲帧；不支持 requestIdleCallback 时退回 setTimeout）。 */
    private schedulePreload(delay = 60): void {
        if (this.preloadCancel) return;
        if (!this.active || this.pages.length <= 1) return;
        const run = (): void => {
            this.preloadCancel = null;
            this.preloadStep();
        };
        const ric = (
            window as unknown as {
                requestIdleCallback?: (
                    callback: () => void,
                    options?: { timeout: number }
                ) => number;
            }
        ).requestIdleCallback;
        if (typeof ric === 'function') {
            const id = ric.call(window, run, { timeout: delay + 1500 });
            const cancel = (
                window as unknown as {
                    cancelIdleCallback?: (handle: number) => void;
                }
            ).cancelIdleCallback;
            this.preloadCancel = () => cancel?.call(window, id);
            return;
        }
        const id = window.setTimeout(run, delay);
        this.preloadCancel = () => window.clearTimeout(id);
    }

    private cancelPreload(): void {
        this.preloadCancel?.();
        this.preloadCancel = null;
    }

    /** 取消尚未启动的翻页补测。 */
    private cancelFlipMeasure(): void {
        if (this.flipMeasureTimer !== null) {
            window.clearTimeout(this.flipMeasureTimer);
            this.flipMeasureTimer = null;
        }
        this.pendingFlipSlide = null;
    }

    /** 取消失败 / 过期的延迟重分页。 */
    private cancelDeferredRepaginate(): void {
        if (this.repaginateTimer !== null) {
            window.clearTimeout(this.repaginateTimer);
            this.repaginateTimer = null;
        }
    }

    /** 停掉正文填充（离开模式 / 重建文档 / 主题切换时）。 */
    private cancelFill(): void {
        if (this.fillTimer !== null) {
            window.clearTimeout(this.fillTimer);
            this.fillTimer = null;
        }
        if (this.fillRaf !== null) {
            cancelAnimationFrame(this.fillRaf);
            this.fillRaf = null;
        }
        this.fillQueue.length = 0;
    }

    /** 一次空闲只建一页：每页要同步创建一批 mini-CM，不能一口气全建。 */
    private preloadStep(): void {
        if (!this.active) return;
        const span = beginSpan('slides.preload');
        // 重建 / 编辑优先；编辑期间不走预加载，免得和输入抢主线程
        if (this.rebuilding || this.activeDisplay) {
            endSpan(span);
            this.schedulePreload(800);
            return;
        }
        // 用户刚翻过页 / 滚过轮：先让交互，等停下来再补
        if (performance.now() - this.lastInteraction < 500) {
            endSpan(span);
            this.schedulePreload(500);
            return;
        }
        // 已经建了骨架、正文还没填完的页先填（重建 / 取消填充后尤其常见）
        const unfinished = this.nextUnfinishedPage();
        if (unfinished) {
            this.requestFill(unfinished, false);
            endSpan(span);
            this.schedulePreload(30);
            return;
        }
        const index = this.nextPreloadIndex();
        if (index < 0) {
            endSpan(span);
            return;
        }
        const record = this.ensurePageElement(index);
        // 骨架建好后正文按帧补：预加载不再一次性造整页 mini-CM，
        // 把 100~300ms 的长任务拆成每帧一个块。
        if (record.pending && record.pending.length > 0) {
            this.requestFill(record, false);
        }
        endSpan(span);
        this.schedulePreload(40);
    }

    /** 从近到远向两边找第一个还没建过的页：+1、-1、+2、-2…… */
    private nextPreloadIndex(): number {
        for (let distance = 1; distance <= PRELOAD_RADIUS; distance += 1) {
            const after = this.pageIndex + distance;
            if (after < this.pages.length && !this.isPageBuilt(after)) {
                return after;
            }
            const before = this.pageIndex - distance;
            if (before >= 0 && !this.isPageBuilt(before)) return before;
        }
        return -1;
    }

    private isPageBuilt(index: number): boolean {
        const page = this.pages[index];
        if (!page) return false;
        return this.pageEls.has(this.pageSignature(page));
    }

    /** 预加载半径内第一张「骨架已建、正文未填完」的页。 */
    private nextUnfinishedPage(): PageRecord | null {
        for (let distance = 1; distance <= PRELOAD_RADIUS; distance += 1) {
            for (const index of [this.pageIndex + distance, this.pageIndex - distance]) {
                if (index < 0 || index >= this.pages.length) continue;
                const record = this.pageEls.get(
                    this.pageSignature(this.pages[index])
                );
                if (record?.pending && record.pending.length > 0) {
                    return record;
                }
            }
        }
        return null;
    }

    /**
     * 图片解码后才能拿到真实高度：每张图加载完补做一次自适应。
     *
     * 用 once + 容器存活判断：页面可能已经被 prunePageCache 移除，旧图片
     * 的 load 回调落到不存在的节点上时直接忽略。
     */
    private bindImageReflow(root: HTMLElement): void {
        for (const img of Array.from(root.querySelectorAll('img'))) {
            // 逐块填充会反复扫到同一页的图片：每张图只挂一次监听
            if (img.dataset.lwmImageReflow === '1') continue;
            img.dataset.lwmImageReflow = '1';
            if (img.complete) continue;
            img.addEventListener(
                'load',
                () => {
                    if (!root.isConnected) return;
                    const record = this.recordForEl(root);
                    if (record) record.dirtyFit = true;
                    // 不在当前页就先不量：等翻回来时 showPageElement 统一校准
                    if (this.currentPageEl !== root) return;
                    // 等一帧：CM 的 requestMeasure 和图片解码都要先落地，
                    // 否则量到的仍是加载前的旧高度。
                    requestAnimationFrame(() => {
                        if (!root.isConnected || this.currentPageEl !== root) {
                            return;
                        }
                        this.fitPageElement(root);
                        this.checkOverflow(root);
                        if (record) record.dirtyFit = false;
                    });
                },
                { once: true }
            );
        }
    }

    /** 由页面根元素找回缓存记录（图片 load / 表格重排这类异步回调）。 */
    private recordForEl(el: HTMLElement): PageRecord | null {
        for (const record of this.pageEls.values()) {
            if (record.el === el) return record;
        }
        return null;
    }

    private renderCover(stage: HTMLElement): void {
        const meta = this.deck?.meta ?? {};
        const inner = document.createElement('div');
        inner.className = 'cover-inner';
        inner.innerHTML = `
            <div class="cover-title">${this.escapeHtml(meta.title || 'Markdown 幻灯片')}</div>
            <div class="cover-rule"></div>
            ${meta.subtitle ? `<div class="cover-subtitle">${this.escapeHtml(meta.subtitle)}</div>` : ''}
            <div class="cover-meta">
                ${meta.author ? `<span>${this.escapeHtml(meta.author)}</span>` : ''}
                ${meta.date ? `<span>${this.escapeHtml(meta.date)}</span>` : ''}
            </div>
        `;
        stage.appendChild(inner);
    }

    private renderSection(
        stage: HTMLElement,
        page: SlidePage,
        pending: PendingBlockSpec[]
    ): void {
        const inner = document.createElement('div');
        inner.className = 'section-inner';
        const kicker = document.createElement('div');
        kicker.className = 'section-kicker';
        kicker.textContent = this.deck?.meta.title || '';
        inner.appendChild(kicker);
        if (page.titleBlock) {
            pending.push({
                block: page.titleBlock,
                parent: inner,
                font: Math.max(48, page.titleFont),
                width: CONTENT_W,
                extraClass: 'slide-title-block',
            });
        }
        stage.appendChild(inner);
    }

    /** 金句页使用短标题和居中的引文。 */
    private renderStatement(
        stage: HTMLElement,
        page: SlidePage,
        pending: PendingBlockSpec[]
    ): void {
        const inner = document.createElement('div');
        inner.className = 'statement-inner';
        if (page.titleBlock) {
            const kicker = document.createElement('div');
            kicker.className = 'statement-kicker';
            kicker.textContent = page.titleBlock.headingLabel || plainHeading(page.titleBlock);
            inner.appendChild(kicker);
        }
        const para = page.blocks.find((block) => block.kind === 'para') ?? page.blocks[0];
        if (para) {
            pending.push({
                block: para,
                parent: inner,
                font: 54,
                width: 960,
            });
        }
        stage.appendChild(inner);
    }

    /**
     * 大数字页：整段按 96px 渲染。
     * 故意不把「数字」和「说明」拆成两个块——拆分会让编辑语义分裂，
     * 用户改一半还要猜另一半在哪里。
     */
    private renderFact(
        stage: HTMLElement,
        page: SlidePage,
        pending: PendingBlockSpec[]
    ): void {
        const inner = document.createElement('div');
        inner.className = 'fact-inner';
        const para = page.blocks.find((block) => block.kind === 'para') ?? page.blocks[0];
        if (para) {
            pending.push({
                block: para,
                parent: inner,
                font: 96,
                width: 960,
            });
        }
        stage.appendChild(inner);
    }

    /** 结束页：优先用作者写的结束标题，没有才回退到 deck 标题。 */
    private renderEnd(stage: HTMLElement, page: SlidePage): void {
        const inner = document.createElement('div');
        inner.className = 'end-inner';
        const title =
            page.titleBlock?.headingLabel ||
            plainHeading(page.titleBlock) ||
            this.deck?.meta.title ||
            '谢谢';
        const signature = [this.deck?.meta.author, this.deck?.meta.date].filter(Boolean).join('  ·  ');
        inner.innerHTML =
            `<div class="end-title">${this.escapeHtml(title)}</div>` +
            (signature ? `<div class="end-sub">${this.escapeHtml(signature)}</div>` : '');
        stage.appendChild(inner);
    }

    private renderContent(
        stage: HTMLElement,
        page: SlidePage,
        pending: PendingBlockSpec[]
    ): void {
        // 半幅图把标题塞进文字列，页面本身没有内边距，不能再走顶部 header
        const split = page.layout === 'image-split';
        const continuedHeading =
            page.continued && page.logicalIndex >= 0
                ? this.deck?.logical[page.logicalIndex]?.heading
                : undefined;
        const header = document.createElement('div');
        header.className = 'slide-header';
        const headerTitle = page.titleBlock ?? continuedHeading;
        if (!split && headerTitle) {
            // 标题也只建一个占位槽：标题块同样是完整 mini-CM，
            // 同步创建要 30~100ms，正好卡在翻页同步段里。
            const slot = document.createElement('div');
            slot.className = 'slide-title-slot';
            header.appendChild(slot);
            pending.push({
                block: headerTitle,
                parent: slot,
                font: page.titleFont,
                width: CONTENT_W,
                extraClass: 'slide-title-block',
            });
            const rule = document.createElement('div');
            rule.className = 'title-rule';
            header.appendChild(rule);
        }
        if (header.childNodes.length > 0) stage.appendChild(header);

        // 列表分栏：分页器已经按节点算好左右两列（page.columns）。
        // 拆出来的两半仍是同一条 Markdown 列表，编辑任一半只回写对应行。
        const body = document.createElement('div');
        body.className = page.columns
            ? 'slide-two-col slide-list-col'
            : page.layout === 'two-column' || split
              ? 'slide-two-col'
              : 'slide-body';

        const addBlock = (block: SlideBlock, column?: HTMLElement): void => {
            // 半栏页的块按半栏宽分表格列；整页按内容宽
            const blockWidth = column
                ? split && column.classList.contains('col-text') ? 512 : COLUMN_W
                : CONTENT_W;
            // 分栏用的合成块带 #L / #R 后缀，缩放比例记在原块 id 上
            const fit =
                page.fitScales.get(block.id) ??
                page.fitScales.get(block.id.replace(/#[LR]$/, ''));
            // 正文块不在这里同步创建：一次建整页的 mini-CM 是 100~300ms
            // 的长任务，翻页 / 点击都会被卡住。先记下「放哪、多大」，
            // 由 fill 循环每帧补一个（当前页立即开始，预加载页空闲时补）。
            pending.push({
                block,
                parent: column ?? body,
                font: bodyFontSize(block),
                width: blockWidth,
                fit: fit && fit < 1 ? fit : undefined,
            });
        };

        if (page.columns) {
            // 分页器已经保证两列都从同级节点开始；这里只负责摆放。
            const [leftColumn, rightColumn] = page.columns;
            const left = document.createElement('div');
            left.className = 'col';
            const right = document.createElement('div');
            right.className = 'col';
            for (const block of leftColumn) addBlock(block, left);
            for (const block of rightColumn) addBlock(block, right);
            body.appendChild(left);
            body.appendChild(right);
        } else if (page.layout === 'two-column' || split) {
            const left = document.createElement('div');
            left.className = split ? 'col col-text' : 'col';
            const right = document.createElement('div');
            right.className = split ? 'col col-media' : 'col';

            // 半幅图：标题作为文字列的第一个块（页面 padding 为 0，
            // 不能再用顶部 header，否则标题会顶到页面边缘）。
            const splitTitle = page.titleBlock ?? continuedHeading;
            if (split && splitTitle) {
                pending.push({
                    block: splitTitle,
                    parent: left,
                    font: page.titleFont,
                    width: 512,
                    extraClass: 'slide-title-block',
                });
            }

            const media = page.blocks.filter(
                (block) =>
                    block.kind === 'image' ||
                    block.kind === 'mermaid' ||
                    block.kind === 'table'
            );
            const text = page.blocks.filter((block) => !media.includes(block));
            // 有媒体时：文字全进左列、媒体全进右列（哪怕某一边为空）。
            // 没有媒体时才按数量对半切——不能把媒体块同时塞进两列，
            // 否则同一个块会被创建两次编辑器。
            const leftBlocks =
                media.length > 0
                    ? text
                    : page.blocks.slice(0, Math.ceil(page.blocks.length / 2));
            const rightBlocks =
                media.length > 0
                    ? media
                    : page.blocks.slice(leftBlocks.length);
            for (const block of leftBlocks) addBlock(block, left);
            for (const block of rightBlocks) addBlock(block, right);
            body.appendChild(left);
            body.appendChild(right);
        } else {
            for (const block of page.blocks) addBlock(block);
        }
        stage.appendChild(body);

        if (page.overflow) {
            const badge = document.createElement('div');
            badge.className = 'overflow-badge';
            badge.textContent = '内容超出页面';
            stage.appendChild(badge);
        }
    }

    /**
     * 渲染后在真实 DOM 上做一次等比缩放。
     *
     * 分页测量是按「整页宽度、顺序堆叠」估的，双栏 / 列表分栏 / 超宽
     * 表格和长代码行的真实尺寸量不出来。这里按容器量一次，统一缩所有
     * 子块，既避免一块大一块小，也保证不会超出页面。
     *
     * 关键：测量前把 zoom 归一到 1。CSS zoom 不改变 offsetHeight（仍是
     * 未缩放的布局高度），却会让 scrollWidth 按反比放大 —— 在已有缩放
     * 上再量一次会把比例算重，代码块会越补测越小。
     *
     * 最低压到 0.4：再小就看不清了，让它继续标「内容超出页面」提示作者
     * 精简，而不是缩成一团糊字。
     */
    /**
     * 页面自适应的缩放下限。
     *
     * 普通正文 / 代码保持 0.4：再小就影响阅读，留给作者精简内容。
     * 但表格 / 公式 / mermaid / 图片是「整块媒体」——它们本来就可以
     * 等比缩小，单独占一页时即使缩到很小也比直接打「内容超出页面」
     * 更有用，所以下限放到 0.05。多块混排页仍按 0.4，避免把同页
     * 正文一起缩得看不清。
     */
    private fitFloor(container: HTMLElement): number {
        const children = Array.from(container.children).filter(
            (child): child is HTMLElement => child instanceof HTMLElement
        );
        if (children.length !== 1) return 0.4;
        return /(?:^|\s)kind-(?:table|math|mermaid|image)(?:\s|$)/.test(
            children[0].className
        )
            ? 0.05
            : 0.4;
    }

    private fitPageElement(root: HTMLElement): void {
        // 封面、章节和重点页没有普通正文容器。仅当长标题或引文超过
        // 内容区时缩小组合，避免挤掉署名、日期或最后一行。
        const feature = root.querySelector<HTMLElement>(
            ':scope > :is(.cover-inner, .section-inner, .statement-inner, .fact-inner, .end-inner)'
        );
        if (feature) {
            feature.style.zoom = '1';
            const scale = Math.min(1, CONTENT_H / Math.max(1, feature.scrollHeight));
            if (scale < 1) feature.style.zoom = String(scale);
            return;
        }
        const containers = Array.from(
            root.querySelectorAll<HTMLElement>(
                '.slide-body, .slide-two-col > .col'
            )
        );
        for (const container of containers) {
            const children = Array.from(container.children).filter(
                (child): child is HTMLElement => child instanceof HTMLElement
            );
            if (children.length === 0) continue;
            // 按未缩放尺寸量（分页阶段的等比缩放也先撤掉，最后统一重算）
            for (const child of children) child.style.zoom = '1';
            const style = getComputedStyle(container);
            const gap = Number.parseFloat(style.rowGap) || 0;
            // 双栏的每一列高度会跟着内容一起长（grid 行 auto），
            // 拿它自己的 clientHeight 永远等于内容高、永远判不出溢出；
            // 可用高度要取外层网格（它被 flex 限制在页面剩余空间里）。
            const parent = container.parentElement;
            const heightOwner =
                parent?.classList.contains('slide-two-col') === true
                    ? parent
                    : container;
            // 半幅图的两栏各有内边距，图表不能占用页眉与页脚留白。
            const availH = heightOwner.clientHeight -
                parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
            const availW = container.clientWidth -
                parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
            if (availH <= 0 || availW <= 0) continue;

            // 图片优先适配剩余高度，最后才考虑等比缩小正文。
            this.fitImageWidths(children, gap, availH);

            let totalH = gap * Math.max(0, children.length - 1);
            let maxW = 0;
            for (const child of children) {
                totalH += child.offsetHeight;
                // 代码块的长行由块内横向滚动接管（见 slidesStyles 的
                // `.slide-block.kind-code .cm-scroller`）。把 scrollWidth
                // 算进整页缩放，会让一两行超长代码把整页压到 0.4 —
                // 代码字号小到看不清，下半页还空着。宽度只按块本身的
                // 盒子算，长行自己滚。
                maxW = Math.max(
                    maxW,
                    child.classList.contains('kind-code')
                        ? child.clientWidth
                        : child.scrollWidth
                );
            }
            const scale = Math.min(
                1,
                availH / Math.max(1, totalH),
                availW / Math.max(1, maxW)
            );
            const clamped = Math.max(this.fitFloor(container), scale);
            if (clamped >= 0.995) continue;
            for (const child of children) {
                child.style.zoom = String(
                    Math.round(clamped * 1000) / 1000
                );
            }
        }

        // 同一双栏页的左右两列必须用同一个缩放比例：只缩溢出的一列会让
        // 两边字号一大一小。取两列里较小的那个比例统一应用。
        for (const grid of Array.from(
            root.querySelectorAll<HTMLElement>('.slide-two-col')
        )) {
            const cols = Array.from(grid.children).filter(
                (child): child is HTMLElement => child instanceof HTMLElement
            );
            if (cols.length !== 2) continue;
            const scales = cols.map((col) => {
                const first = col.firstElementChild as HTMLElement | null;
                return first ? Number.parseFloat(first.style.zoom) || 1 : 1;
            });
            const uniform = Math.min(...scales);
            for (const col of cols) {
                for (const child of Array.from(col.children)) {
                    if (child instanceof HTMLElement) {
                        child.style.zoom = String(uniform);
                    }
                }
            }
        }
    }

    /** 文本先占位，独立图片按各自宽高比均分剩余高度。只改展示尺寸，保留源码。 */
    private fitImageWidths(children: HTMLElement[], gap: number, availH: number): void {
        const images: Array<{ wrapper: HTMLElement; ratio: number }> = [];
        let remaining = availH - gap * (children.length - 1);
        for (const block of children) {
            remaining -= block.offsetHeight;
            if (!block.classList.contains('kind-image')) continue;
            const image = block.querySelector<HTMLImageElement>('.cm-md-image');
            if (!image?.naturalHeight || !image.naturalWidth) continue;
            const wrapper = image.closest<HTMLElement>('.cm-md-image-wrapper');
            if (!wrapper) continue;

            // 仅返还图片占据的高度，行盒与内边距仍要从预算里扣除。
            remaining += image.offsetHeight;
            images.push({ wrapper, ratio: image.naturalWidth / image.naturalHeight });
        }
        if (!images.length) return;

        // CSS 同时限制栏宽和原图自然宽度，向下取整避开像素舍入溢出。
        const height = Math.max(24, Math.floor(remaining / images.length) - 1);
        for (const { wrapper, ratio } of images) {
            wrapper.style.setProperty('--lwm-slide-image-width', `${Math.max(1, Math.floor(height * ratio))}px`);
        }
    }

    /**
     * 渲染 + 自适应之后再判一次是否真的溢出。
     *
     * 分页阶段的 overflow 是「按估算高度 + 最小缩放」得出的预判；
     * 真实 DOM 上缩放之后可能已经放得下，所以这里既补标记，也**撤掉**
     * 已经不需要的标记（否则代码块明明缩进去了还挂着提示）。
     */
    private checkOverflow(root: HTMLElement): void {
        let overflow = this.measureOverflow(root);
        if (overflow) {
            // 表格列宽、图片解码、字体加载都是异步的，可能在首次自适应
            // 之后才把块撑高（表格尤其常见：末行尺寸晚一帧才定）。先按
            // 最新尺寸再缩一次；offsetHeight 对「缩放中重排的表格」会
            // 量出偏小的值，所以再按真实 rects 补一次几何缩放，缩完还超
            // 才真的提示作者。
            this.fitPageElement(root);
            if (this.measureOverflow(root)) this.shrinkToFit(root);
            overflow = this.measureOverflow(root);
        }
        const badge = root.querySelector('.overflow-badge');
        if (root === this.currentPageEl) {
            const page = this.pages[this.pageIndex];
            if (page && page.overflow !== overflow) {
                page.overflow = overflow;
                this.updateChrome();
            }
        }
        if (!overflow) {
            badge?.remove();
            if (root.hasAttribute('data-section-end') &&
                (this.preparingPrint || !this.recordForEl(root)?.pending)) {
                fitEndPattern(
                    root,
                    this.settings.endPattern,
                    Number(root.dataset.chapterIndex) || 0
                );
            }
            return;
        }
        root.querySelector('.slide-end-pattern')?.remove();
        if (badge) return;
        const next = document.createElement('div');
        next.className = 'overflow-badge';
        next.textContent = '内容超出页面';
        root.appendChild(next);
    }

    /**
     * 按真实 rects 再压一次子块。
     *
     * 与 fitPageElement 的区别：这里用 getBoundingClientRect 的**比值**
     * 直接求「还需要缩多少」，不依赖 offsetHeight。对异步重排的表格 /
     * 图片，offsetHeight 与最终渲染尺寸会差一截，这一步兜住那部分。
     * 仍然以 0.4 为下限：再小就是看不清，留给「内容超出页面」提示。
     */
    private shrinkToFit(root: HTMLElement): void {
        const body =
            (root.querySelector('.slide-body') as HTMLElement | null) ??
            (root.querySelector('.slide-two-col') as HTMLElement | null);
        if (!body) return;
        const children = Array.from(body.children).filter(
            (child): child is HTMLElement => child instanceof HTMLElement
        );
        if (children.length === 0) return;
        const bodyRect = body.getBoundingClientRect();
        if (bodyRect.height <= 0 || bodyRect.width <= 0) return;

        const contentBottom = Math.max(
            ...children.map((child) => child.getBoundingClientRect().bottom)
        );
        const contentRight = Math.max(
            ...children.map((child) => child.getBoundingClientRect().right)
        );
        const extraH =
            contentBottom > bodyRect.bottom
                ? bodyRect.height / Math.max(1, contentBottom - bodyRect.top)
                : 1;
        const extraW =
            contentRight > bodyRect.right
                ? bodyRect.width / Math.max(1, contentRight - bodyRect.left)
                : 1;
        const extra = Math.min(extraH, extraW);
        if (extra >= 0.999) return;

        // 单块媒体页允许缩到更小（见 fitFloor）：宁可小一点，也不打溢出提示
        const floor = this.fitFloor(body);
        for (const child of children) {
            const current = Number.parseFloat(child.style.zoom) || 1;
            child.style.zoom = String(
                Math.max(floor, Math.round(current * extra * 1000) / 1000)
            );
        }
    }

    /** 当前页里的块是否越出内容区（只量，不改）。 */
    private measureOverflow(root: HTMLElement): boolean {
        const body =
            (root.querySelector('.slide-body') as HTMLElement | null) ??
            (root.querySelector('.slide-two-col') as HTMLElement | null);
        if (!body) return false;
        const bodyRect = body.getBoundingClientRect();
        const blocks = Array.from(
            root.querySelectorAll<HTMLElement>(
                '.slide-body > .slide-block, .slide-two-col .slide-block'
            )
        );
        for (const block of blocks) {
            const rect = block.getBoundingClientRect();
            if (
                rect.bottom > bodyRect.bottom + 2 ||
                rect.right > bodyRect.right + 2
            ) {
                return true;
            }
        }
        return false;
    }

    private attachEdit(
        wrap: HTMLElement,
        display: NodeDisplay,
        block: SlideBlock
    ): void {
        // 合成片段（超高块按行拆出来的）：段落/引用/列表/表格只读，
        // 提交半块会把原文结构打散；代码块例外 —— 片段带的是原样代码行 +
        // 合成围栏，提交时只替换对应的源码行区间，可以安全编辑。
        if (
            this.presenting ||
            this.options.onExitPresentation ||
            (block.synthetic && block.kind !== 'code')
        ) {
            wrap.classList.add('slide-block-static');
            return;
        }
        // 片段与快速卡片行相交（松散列表 / HTML block 可以跨过卡片区）：
        // 渲染源码来自掩码副本，卡片位置是空行；这种片段也必须只读 ——
        // 一旦进入编辑，commitBlock 会按整段行区间替换原文，把卡片块删掉。
        if (this.blockOverlapsQuickCards(block)) {
            wrap.classList.add('slide-block-static');
            return;
        }
        wrap.addEventListener('click', (event) => {
            if (
                !this.active ||
                display.destroyed ||
                display.editing ||
                this.rebuilding
            ) {
                return;
            }
            // 和主编辑器的 lineForce 同一条规则：自带点击语义的 widget
            // （代码复制、图片缩放、复选框、折叠箭头）不打断它们；
            // 点这些按钮不应该顺手把整块切进编辑态。
            const target = event.target as Element | null;
            if (
                target?.closest?.(
                    '.cm-md-codeblock-copy, .cm-md-preview-actions, ' +
                        '.cm-md-checkbox, .cm-md-fold-arrow, ' +
                        '.cm-md-footnote-ref'
                )
            ) {
                return;
            }
            this.beginBlockEdit(display, block, event);
        });
    }

    private beginBlockEdit(display: NodeDisplay, block: SlideBlock, event: MouseEvent): void {
        // 光标位置必须在 enterEdit **之前**算：翻转后显示态 DOM 会被
        // 替换，按坐标命中的节点就失效了。而且不能交给 CM 的
        // posAtCoords —— 页面自适应用的是 CSS zoom，缩放后它会把
        // 客户端坐标当成未缩放坐标换算，落点偏出固定 x/y 倍率
        // （就是「点这里却选中那里」的那个 bug）。浏览器原生命中测试
        // 跑在真实布局上，再把命中的 DOM 节点交给 posAtDOM 即可。
        const enterStart = performance.now();
        const span = beginSpan('slides.editEnter');
        const caretPos = this.caretPosFromPoint(
            display,
            event.clientX,
            event.clientY
        );
        // 代码 / mermaid 在渲染态是整体 widget，native 命中往往只给出
        // 「块起点」；先按点击到的 .cm-line 记一个行首位置，进编辑后
        // 用它把光标放到真正点到的那一行（围栏行不可见，不能用）。
        const isCodeLike =
            block.kind === 'code' || block.kind === 'mermaid';
        const lineCaretPos = isCodeLike
            ? this.caretLineFromPoint(display, event.clientX, event.clientY)
            : null;
        const codeBodyStart = isCodeLike ? block.source.indexOf('\n') : -1;
        this.activeDisplay = display;
        this.activeDisplayKind = this.editableKind(block);
        display.enterEdit({
            kind: this.editableKind(block),
            onCommit: (text) => {
                if (this.activeDisplay === display) this.activeDisplay = null;
                // mini-CM 的 Esc / 失焦只负责回调，不会自己收回编辑态；
                // 不 exitEdit 的话 blur 监听还挂着，稍后销毁视图时会
                // 再提交一次（同内容，但白跑一轮 onEdit）。
                display.exitEdit();
                this.commitBlock(block, text);
            },
        });
        let caretTarget = caretPos;
        if (isCodeLike) {
            // 第一条代码行的位置：块源码第一行是围栏，+1 即正文首行
            const firstCodePos =
                codeBodyStart >= 0 ? codeBodyStart + 1 : 0;
            const bodyTarget =
                caretTarget !== null && caretTarget > codeBodyStart
                    ? caretTarget
                    : lineCaretPos !== null && lineCaretPos > codeBodyStart
                      ? lineCaretPos
                      : null;
            caretTarget = bodyTarget ?? firstCodePos;
        }
        if (caretTarget !== null) display.focusAtPos(caretTarget);
        else display.focusAt(event.clientX, event.clientY);
        endSpan(span);
        this.stats.lastEditEnterMs = performance.now() - enterStart;
    }

    /**
     * 把一次点击的客户端坐标换算成块内文档偏移。
     *
     * 优先用 caretPositionFromPoint（标准）/ caretRangeFromPoint（WebKit），
     * 两者都返回「真实布局下的文本节点 + 偏移」，不受 CSS zoom 影响。
     * 命中的不是本块编辑器时返回 null，调用方退回旧的坐标路径。
     */
    private caretPosFromPoint(
        display: NodeDisplay,
        x: number,
        y: number
    ): number | null {
        const doc = document as Document & {
            caretPositionFromPoint?: (
                x: number,
                y: number
            ) => { offsetNode: Node; offset: number } | null;
            caretRangeFromPoint?: (x: number, y: number) => Range | null;
        };
        let node: Node | null = null;
        let offset = 0;
        const caret = doc.caretPositionFromPoint?.(x, y);
        if (caret) {
            node = caret.offsetNode;
            offset = caret.offset;
        } else {
            const range = doc.caretRangeFromPoint?.(x, y);
            if (range) {
                node = range.startContainer;
                offset = range.startOffset;
            }
        }
        // 点页面空白 / 块边框时可能命中的是外层节点，那种情况不猜位置
        if (!node || !display.view.dom.contains(node)) return null;
        try {
            return display.view.posAtDOM(node, offset);
        } catch {
            // widget 节点（图片 / 公式 / Mermaid）没有可对应的文档位置
            return null;
        }
    }

    /**
     * 渲染态点击命中的那一行的行首位置（代码 / mermaid 用）。
     *
     * 代码块在渲染态是一个整体 widget，caretPositionFromPoint 拿到的
     * offsetNode 属于 widget 内部，posAtDOM 只能退回块起点；但
     * elementFromPoint 能找到真正的 .cm-line，用它的行首位置就能把
     * 光标放到点到的源码行，而不是压在看不见的围栏行上。
     */
    private caretLineFromPoint(
        display: NodeDisplay,
        x: number,
        y: number
    ): number | null {
        const hit = document.elementFromPoint(x, y);
        const line = hit instanceof Element ? hit.closest('.cm-line') : null;
        if (!line || !display.view.dom.contains(line)) return null;
        try {
            return display.view.posAtDOM(line, 0);
        } catch {
            return null;
        }
    }

    private editableKind(block: SlideBlock): string {
        switch (block.kind) {
            case 'heading':
                return 'heading';
            case 'para':
                return 'para';
            case 'list':
                return 'list';
            case 'quote':
                return 'quote';
            case 'image':
                return 'image';
            case 'code':
            case 'mermaid':
                return 'code';
            case 'table':
                return 'table';
            case 'math':
                return 'math';
            default:
                return 'para';
        }
    }

    /**
     * 片段行区间是否与任一快速卡片相交。
     *
     * 相交片段的源码来自掩码副本（卡片行是空行），任何按行整段回写都会
     * 把卡片内容抹掉。点击编辑（attachEdit）与显示态 widget 回写
     *（onDisplayChange → commitBlock）都必须走这一道检查。
     */
    private blockOverlapsQuickCards(block: SlideBlock): boolean {
        if (!this.fullText.includes('<<<')) return false;
        return parseQuickCards(this.fullText).some(
            (card) =>
                block.fromLine <= card.toLine && block.toLine >= card.fromLine
        );
    }

    /**
     * 把被编辑块的源码写回全文：只替换块占用的行区间，其他行原样保留。
     */
    private commitBlock(block: SlideBlock, newSource: string): void {
        const normalized = newSource.replace(/\r\n?/g, '\n');
        if (normalized === block.source) return;
        // 显示态 widget（复选框 / 表格加减行 / 媒体宽度）也会走到这里。
        // 与卡片相交的片段源码是掩码后的空行，整段替换会删掉卡片。
        if (this.blockOverlapsQuickCards(block)) {
            this.setStatus('该块与快速卡片相交，请在文本模式中编辑');
            return;
        }
        // 分页切出来的代码片段：只替换原代码块对应的源码行
        if (block.synthetic && block.kind === 'code') {
            this.commitSyntheticCode(block, normalized);
            return;
        }
        const lines = this.fullText.split('\n');
        // 片段源码在渲染时被去掉了公共缩进（否则嵌套列表会被当成代码块），
        // 回写时逐行补回，源码的层级才不会在编辑一次之后塌掉。
        const indent = block.indent ?? '';
        const replacement =
            normalized.length > 0
                ? normalized
                      .split('\n')
                      .map((line) => (line.length > 0 ? indent + line : line))
                : [];
        lines.splice(
            block.fromLine,
            block.toLine - block.fromLine + 1,
            ...replacement
        );
        this.fullText = lines.join('\n');
        this.options.onEdit(this.fullText);
        this.setStatus(`已回写 · 第 ${block.fromLine + 1} 行`);
        this.scheduleRebuild(block.fromLine);
    }

    /**
     * 提交分页代码片段的编辑。
     *
     * 片段源码 = 合成开始围栏 + 本页代码行 + 合成结束围栏；原文档里的
     * 围栏不会重复出现，所以剥掉首尾围栏、按 block.indent 补回缩进后，
     * 只 splice 到原代码块对应的行区间 [fromLine, toLine - 2]。
     * （fromLine 是片段第一行代码在原文档里的行号；toLine 多算了
     *   两个合成围栏行，减 2 才是本页最后一行代码。）
     */
    private commitSyntheticCode(block: SlideBlock, normalized: string): void {
        let edited = normalized.split('\n');
        const openFence = /^\s*(?:`{3,}|~{3,})/;
        const closeFence = /^\s*(?:`{3,}|~{3,})\s*$/;
        if (
            edited.length >= 2 &&
            openFence.test(edited[0] ?? '') &&
            closeFence.test(edited[edited.length - 1] ?? '')
        ) {
            edited = edited.slice(1, -1);
        }
        const indent = block.indent ?? '';
        const replacement = edited.map((line) =>
            line.length > 0 ? indent + line : line
        );
        const lines = this.fullText.split('\n');
        const start = block.fromLine;
        const end = Math.max(start, block.toLine - 2);
        lines.splice(start, end - start + 1, ...replacement);
        this.fullText = lines.join('\n');
        this.options.onEdit(this.fullText);
        this.setStatus(`已回写 · 第 ${block.fromLine + 1} 行`);
        this.scheduleRebuild(block.fromLine);
    }

    private scheduleRebuild(anchorLine: number | null): void {
        this.pendingAnchorLine = anchorLine;
        if (this.rebuildTimer !== null) window.clearTimeout(this.rebuildTimer);
        if (!this.active) {
            this.dirty = true;
            return;
        }
        this.rebuilding = true;
        this.rebuildTimer = window.setTimeout(() => {
            this.rebuildTimer = null;
            const anchor = this.pendingAnchorLine;
            this.pendingAnchorLine = null;
            void this.rebuild(anchor);
        }, 140);
    }

    // =================================================================
    // 导航
    // =================================================================

    private async flushEdit(): Promise<void> {
        if (!this.activeDisplay) return;
        const display = this.activeDisplay;
        this.activeDisplay = null;
        try {
            display.view.contentDOM.blur();
        } catch {
            /* 已销毁 */
        }
        await this.waitForRebuild();
    }

    private async waitForRebuild(): Promise<void> {
        for (let i = 0; i < 80; i += 1) {
            if (!this.rebuilding && this.rebuildTimer === null) return;
            await new Promise((resolve) => window.setTimeout(resolve, 50));
        }
    }

    private async go(delta: number): Promise<void> {
        const span = beginSpan('slides.flip');
        const start = performance.now();
        this.flipSawMeasure = false;
        this.flipStartedAt = start;
        this.stats.lastFlipSettleMs = -1;
        await this.goTo(this.pageIndex + delta);
        if (!this.active) {
            endSpan(span);
            return;
        }
        const elapsed = performance.now() - start;
        this.stats.lastFlipMs = elapsed;
        this.stats.lastFlipWaitMeasure = this.flipSawMeasure;
        this.stats.flips += 1;
        this.stats.maxFlipMs = Math.max(this.stats.maxFlipMs, elapsed);
        // 目标页已经完整（缓存页 / 空页）：settle 就是这次翻页本身
        const record = this.currentRecord();
        if (!record?.pending || record.pending.length === 0) {
            this.stats.lastFlipSettleMs = Math.round(
                performance.now() - start
            );
            this.flipStartedAt = null;
        }
        endSpan(span);
    }

    /** 当前可见页的缓存记录（可能还没建 / 是封面预览）。 */
    private currentRecord(): PageRecord | null {
        const el = this.currentPageEl;
        if (!el) return null;
        return this.recordForEl(el);
    }

    private async goTo(index: number): Promise<void> {
        if (!this.active) return;
        await this.flushEdit();
        await this.waitForRebuild();
        const clamped = Math.max(
            0,
            Math.min(index, Math.max(0, this.pages.length - 1))
        );
        const target = this.pages[clamped];
        const logicalIndex = target?.logicalIndex ?? -1;
        const anchor = target ? this.pageAnchorId(target) : null;

        // 关键：先按现有（可能是估算的）分页把目标页画出来，绝不同步等
        // 测量。一次未测量页的补测要建 mini-CM、等字体/表格稳定，常见
        // 100ms~1s；等它完成再翻页就是用户说的「翻一页卡一下」。估算
        // 分页的页边界可能略有偏差，测量完成后按锚点重定位即可。
        this.pageIndex = clamped;
        this.renderPage();

        if (logicalIndex >= 0 && this.deck) {
            const slide = this.deck.logical[logicalIndex];
            if (slide && !isSlideMeasured(slide, this.lastMeasure)) {
                this.scheduleFlipMeasure(logicalIndex, anchor);
            }
        }
    }

    /**
     * 翻页触发的后台补测。
     *
     * 只认最后一次翻页的结果：快速连续翻页时，早先页的补测仍会执行
     * （测量队列串行），但不会把当前页拉回去。补测完成后
     * `ensureSlideMeasured` 已经重分页并尽量保持当前页；这里再按翻页时
     * 记下的锚点校正一次页码（分页整体后移时页码会变、内容不变）。
     */
    private scheduleFlipMeasure(
        logicalIndex: number,
        anchor: string | null
    ): void {
        void anchor;
        this.flipSawMeasure = true;
        // 只保留最新请求：正在测的页跑完再决定要不要测这一页
        this.pendingFlipSlide = logicalIndex;
        if (this.flipMeasureTimer !== null) {
            window.clearTimeout(this.flipMeasureTimer);
        }
        // 连翻期间绝不启动测量：一页的测量任务可能 100ms+，撞在下一次
        // 翻页按键上就是「翻页卡一下」。用户停手 220ms 再测完全来得及。
        this.flipMeasureTimer = window.setTimeout(() => {
            this.flipMeasureTimer = null;
            this.pumpFlipMeasure();
        }, 220);
    }

    /** 翻页补测的单飞循环：同一时刻只测一页，只追最新请求。 */
    private pumpFlipMeasure(): void {
        if (this.flipMeasureBusy || !this.active) return;
        const index = this.pendingFlipSlide;
        if (index === null) return;
        // 用户正在编辑 / 重建 / 刚有过交互：测量是百毫秒级的长任务，
        // 不能让它在输入或下一次翻页时插进来。稍后再试，请求不丢。
        if (
            this.activeDisplay ||
            this.rebuilding ||
            this.measureInFlight ||
            performance.now() - this.lastInteraction < 300
        ) {
            if (this.flipMeasureTimer !== null) {
                window.clearTimeout(this.flipMeasureTimer);
            }
            this.flipMeasureTimer = window.setTimeout(() => {
                this.flipMeasureTimer = null;
                this.pumpFlipMeasure();
            }, 250);
            return;
        }
        this.pendingFlipSlide = null;
        this.flipMeasureBusy = true;
        void this.ensureSlideMeasured(index, false)
            .then((measured) => {
                if (!measured || !this.active) return;
                // 测量本身已经拿到，但先不重分页：用户可能正在连翻，
                // 页边界一变缓存全失效、页码乱跳。等交互停下来（或
                // 用户在这一页停留几百毫秒）再统一整理。
                this.scheduleDeferredRepaginate(450);
            })
            .finally(() => {
                this.flipMeasureBusy = false;
                // 期间又翻了页：继续追最新那一页（旧页已经不关心了）。
                // 若刚有交互，交给下一轮延时，别让两批测量背靠背执行。
                if (this.pendingFlipSlide !== null) {
                    if (performance.now() - this.lastInteraction < 300) {
                        if (this.flipMeasureTimer !== null) {
                            window.clearTimeout(this.flipMeasureTimer);
                        }
                        this.flipMeasureTimer = window.setTimeout(() => {
                            this.flipMeasureTimer = null;
                            this.pumpFlipMeasure();
                        }, 250);
                    } else {
                        this.pumpFlipMeasure();
                    }
                }
            });
    }

    /**
     * 延迟重分页：交互期间只记账，停下来再一次性整理。
     *
     * 这是「连续翻页越翻越卡」的关键之一：后台每测完一页就立刻重分页，
     * 会把已建好的缓存页按新页边界判死、销毁重建，翻页正好撞上就是
     * 一两百毫秒的长任务。推迟到用户停手之后，翻页过程只切 visibility。
     */
    private scheduleDeferredRepaginate(delay = 400): void {
        if (this.repaginateTimer !== null) {
            window.clearTimeout(this.repaginateTimer);
        }
        this.repaginateTimer = window.setTimeout(() => {
            this.repaginateTimer = null;
            if (
                !this.active ||
                this.rebuilding ||
                this.activeDisplay ||
                !this.deck
            ) {
                // 编辑 / 重建优先，稍后再试
                if (this.active) this.scheduleDeferredRepaginate(500);
                return;
            }
            if (performance.now() - this.lastInteraction < 600) {
                this.scheduleDeferredRepaginate(300);
                return;
            }
            this.pumpSincePaginate = 0;
            this.repaginatePreservingPage();
        }, delay);
    }

    private async save(): Promise<void> {
        await this.flushEdit();
        this.options.onSave(this.fullText);
    }

    private onToolbarClick(event: MouseEvent): void {
        // 工具栏上的任何操作都可能翻页 / 重排：先收起舞台菜单
        this.closeStageMenu();
        const target = event.target as HTMLElement;
        // 主题下拉的选项没有 data-action，先按 data-theme 处理。
        // 必须限定在浮层里：webview 的 body/root 上也挂着 data-theme
        // （明暗主题），不加作用域会让工具栏的每次点击都变成改主题。
        const themeOption = target.closest(
            '.slides-theme-popover:not(.slides-frame-popover) [data-theme]'
        ) as HTMLElement | null;
        if (themeOption) {
            const theme = themeOption.dataset.theme as
                | SlidesThemeSetting
                | undefined;
            if (theme) this.chooseTheme(theme);
            return;
        }
        // 边框装饰下拉：同样限定在浮层里，避免和页面上的 data-* 撞车
        const frameOption = target.closest(
            '.slides-frame-popover [data-frame]'
        ) as HTMLElement | null;
        if (frameOption) {
            const frame = frameOption.dataset.frame as
                | SlidesFrameSetting
                | undefined;
            if (frame) this.chooseFrame(frame);
            return;
        }
        const layoutOption = target.closest(
            '.slides-layout-popover [data-layout]'
        ) as HTMLElement | null;
        if (layoutOption) {
            const layout = layoutOption.dataset.layout as
                | LayoutKind
                | 'auto'
                | undefined;
            if (layout) this.previewLayout(layout);
            return;
        }
        const applyLayout = target.closest(
            '.slides-layout-popover [data-layout-command]'
        ) as HTMLElement | null;
        if (applyLayout) {
            const command = applyLayout.dataset.layoutCommand;
            if (command === 'apply' && this.pendingLayout) {
                void this.chooseLayout(this.pendingLayout);
            } else if (command === 'cancel') {
                this.pendingLayout = null;
                this.pendingLayoutSummary = '';
                this.updateLayoutMenu();
            }
            return;
        }
        const slideCommand = target.closest(
            '.slides-layout-popover [data-slide-command]'
        ) as HTMLElement | null;
        if (slideCommand) {
            this.runSlideCommand(slideCommand.dataset.slideCommand ?? '');
            return;
        }
        const typeOption = target.closest(
            '.slides-type-popover [data-typography]'
        ) as HTMLElement | null;
        if (typeOption) {
            const typography = typeOption.dataset.typography as
                | SlidesTypography
                | undefined;
            if (typography) this.chooseTypography(typography);
            return;
        }
        const button = target.closest(
            'button[data-action]'
        ) as HTMLButtonElement | null;
        if (!button) return;
        const action = button.dataset.action;
        if (action === 'prev') void this.go(-1);
        else if (action === 'next') void this.go(1);
        else if (action === 'overview') this.toggleOverview();
        else if (action === 'check') this.jumpToNextIssue();
        else if (action === 'theme') this.toggleThemeMenu();
        else if (action === 'frame') this.toggleFrameMenu();
        else if (action === 'layout') this.toggleLayoutMenu();
        else if (action === 'typography') this.toggleTypographyMenu();
        else if (action === 'rehearsal') this.toggleRehearsal();
        else if (action === 'fullscreen') void this.toggleFullscreen(false);
        else if (action === 'fullscreen-start') void this.toggleFullscreen(true);
        else if (action === 'export-pdf') void this.exportPdf();
        else if (action === 'rebuild') {
            this.rebuilding = true;
            void this.rebuild(null);
        }
    }

    // =================================================================
    // 主题下拉 / 全屏
    // =================================================================

    /** 展开或收起主题菜单（force 明确指定目标状态）。 */
    private toggleThemeMenu(force?: boolean): void {
        const open = force ?? this.themePopover.hidden;
        if (open) this.closeToolbarMenus();
        this.themePopover.hidden = !open;
        this.themeButton.setAttribute('aria-expanded', String(open));
        if (open) this.updateThemeMenu();
    }

    /** 展开或收起边框装饰菜单。 */
    private toggleFrameMenu(force?: boolean): void {
        const open = force ?? this.framePopover.hidden;
        if (open) this.closeToolbarMenus();
        this.framePopover.hidden = !open;
        this.frameButton.setAttribute('aria-expanded', String(open));
        if (open) this.updateFrameMenu();
    }

    /** 版式菜单：当前逻辑页的选项、降级说明和结构命令。 */
    private toggleLayoutMenu(force?: boolean): void {
        const open = force ?? this.layoutPopover.hidden;
        if (open) this.closeToolbarMenus();
        this.layoutPopover.hidden = !open;
        this.layoutButton.setAttribute('aria-expanded', String(open));
        if (!open) {
            this.pendingLayout = null;
            this.pendingLayoutSummary = '';
        }
        if (open) this.updateLayoutMenu();
    }

    /** 字号档菜单。 */
    private toggleTypographyMenu(force?: boolean): void {
        const open = force ?? this.typographyPopover.hidden;
        if (open) this.closeToolbarMenus();
        this.typographyPopover.hidden = !open;
        this.typographyButton.setAttribute('aria-expanded', String(open));
        if (open) this.updateTypographyMenu();
    }

    private updateLayoutMenu(): void {
        const page = this.pages[this.pageIndex];
        if (!page) {
            this.layoutPopover.innerHTML = '';
            return;
        }
        const slide =
            page.logicalIndex >= 0
                ? this.deck?.logical[page.logicalIndex]
                : undefined;
        const saved =
            slide?.layoutDirectiveLine !== undefined ? page.requestedLayout : 'auto';
        const current = this.pendingLayout ?? saved;
        const rows = LAYOUT_ORDER.map((layout) => {
            const active = layout === current;
            const label = layout === 'auto' ? '自动' : LAYOUT_LABEL[layout];
            return `<button type="button" data-layout="${layout}" role="menuitemradio"
                aria-checked="${active}" class="${active ? 'active' : ''}">${label}</button>`;
        });
        if (page.fallbackReason) {
            rows.push(
                `<div class="slides-menu-note">${this.escapeHtml(
                    page.fallbackReason
                )}</div>`
            );
        }
        if (this.pendingLayout) {
            rows.push(
                `<div class="slides-menu-note slides-layout-preview">${this.escapeHtml(
                    this.pendingLayoutSummary || '尚未计算预览结果'
                )}</div>`,
                '<button type="button" data-layout-command="apply" class="slides-layout-apply">应用版式</button>',
                '<button type="button" data-layout-command="cancel">取消预览</button>'
            );
        }
        rows.push(
            '<div class="slides-context-sep"></div>',
            '<button type="button" data-slide-command="break">在此块前换页</button>',
            '<button type="button" data-slide-command="source">定位源码</button>'
        );
        this.layoutPopover.innerHTML = rows.join('');
    }

    private updateTypographyMenu(): void {
        this.typographyPopover
            .querySelectorAll<HTMLElement>('[data-typography]')
            .forEach((option) => {
                const active =
                    option.dataset.typography === this.settings.typography;
                option.classList.toggle('active', active);
                option.setAttribute('aria-checked', String(active));
            });
    }

    /** 点击菜单外面收起下拉。 */
    private onDocumentPointerDown(event: PointerEvent): void {
        if (
            this.themePopover.hidden &&
            this.framePopover.hidden &&
            this.layoutPopover.hidden &&
            this.typographyPopover.hidden
        ) {
            return;
        }
        const target = event.target as Element | null;
        if (target?.closest?.('.slides-menu')) return;
        this.closeToolbarMenus();
    }

    /** 收起工具栏所有下拉。 */
    private closeToolbarMenus(): void {
        this.toggleThemeMenu(false);
        this.toggleFrameMenu(false);
        this.toggleLayoutMenu(false);
        this.toggleTypographyMenu(false);
        this.pendingLayout = null;
        this.pendingLayoutSummary = '';
    }

    /** 页号输入框：一次解析、越界保留原页并给出可用范围。 */
    private jumpToInputPage(): void {
        if (this.pages.length === 0) {
            this.pageInfoEl.value = '1';
            return;
        }
        const target = Number.parseInt(this.pageInfoEl.value, 10);
        if (!Number.isFinite(target)) {
            this.pageInfoEl.value = String(this.pageIndex + 1);
            return;
        }
        if (target < 1 || target > this.pages.length) {
            this.setStatus(`页码需要在 1–${this.pages.length} 之间`);
            this.pageInfoEl.value = String(this.pageIndex + 1);
            return;
        }
        void this.goTo(target - 1);
    }

    /** 当前页表已知的问题；不为了计数而触发全篇测量。 */
    private collectIssues(): Array<{ index: number; reason: string }> {
        const issues: Array<{ index: number; reason: string }> = [];
        this.pages.forEach((page, index) => {
            if (page.overflow) {
                issues.push({ index, reason: '内容超出页面' });
            } else if (page.fallbackReason) {
                issues.push({ index, reason: page.fallbackReason });
            }
        });
        return issues;
    }

    /** 检查按钮：从当前页往后循环定位下一条已知问题。 */
    private jumpToNextIssue(): void {
        const issues = this.collectIssues();
        if (issues.length === 0) {
            this.setStatus('已测量的页面未发现溢出或版式降级');
            return;
        }
        const next =
            issues.find((issue) => issue.index > this.pageIndex) ?? issues[0];
        void this.goTo(next.index);
        this.setStatus(`第 ${next.index + 1} 页：${next.reason}`);
    }

    /** 应用版式命令；编辑中的块先提交，避免候选文本基于旧全文。 */
    private async chooseLayout(next: LayoutKind | 'auto'): Promise<void> {
        this.toggleLayoutMenu(false);
        this.pendingLayout = null;
        this.pendingLayoutSummary = '';
        await this.flushEdit();
        const page = this.pages[this.pageIndex];
        if (!page || !this.deck) return;
        const result = setSlideLayout(this.deck, page, next);
        this.applyStructureCommand(result);
    }

    /**
     * 只计算候选全文和降级结果，不写文档、不改当前页。
     * 用户确认「应用版式」后才走 chooseLayout。
     */
    private previewLayout(next: LayoutKind | 'auto'): void {
        const page = this.pages[this.pageIndex];
        if (!page || !this.deck) return;
        const result = setSlideLayout(this.deck, page, next);
        if ('error' in result) {
            this.pendingLayoutSummary = result.error;
            this.pendingLayout = null;
            this.updateLayoutMenu();
            return;
        }
        const candidate = parseDeck(result.text, this.settings.headingLevel);
        const candidateIndex =
            findLogicalSlideByLine(candidate, result.anchorLine) ??
            page.logicalIndex;
        const slide = candidate.logical[candidateIndex];
        if (next === 'auto' || !slide) {
            this.pendingLayout = next;
            this.pendingLayoutSummary =
                '预览：恢复自动判定；应用后按当前内容重新分页。';
            this.updateLayoutMenu();
            return;
        }
        const resolution = previewLayoutResolution(slide, next);
        const segments = Math.max(1, slide.segments.length);
        this.pendingLayout = next;
        this.pendingLayoutSummary = resolution.fallbackReason
            ? `预览：${LAYOUT_LABEL[next]}无法完整表达当前内容，将自动改用正文（${resolution.fallbackReason}）。`
            : `预览：将使用${LAYOUT_LABEL[next]}，当前逻辑页含 ${slide.blocks.length} 个正文块、${segments} 个分页段。`;
        this.updateLayoutMenu();
    }

    /** 版式菜单里的结构命令。 */
    private async runSlideCommand(command: string): Promise<void> {
        this.toggleLayoutMenu(false);
        const page = this.pages[this.pageIndex];
        if (!page) return;
        if (command === 'source') {
            const line = firstSourceLine(page);
            if (line !== null) this.options.onRevealSource?.(line);
            return;
        }
        if (command === 'break') {
            await this.flushEdit();
            if (!this.deck) return;
            const current = this.pages[this.pageIndex];
            if (!current) return;
            this.applyStructureCommand(breakBeforePage(this.deck, current));
        }
    }

    /** 把纯函数层算出的候选全文交给隐藏 CM，保持一步撤销。 */
    private applyStructureCommand(
        result: SlideCommandResult | { error: string }
    ): void {
        if ('error' in result) {
            this.setStatus(result.error);
            return;
        }
        if (result.text === this.fullText) {
            this.setStatus('内容没有变化');
            return;
        }
        this.fullText = result.text;
        this.options.onEdit(result.text);
        this.setStatus(result.summary);
        this.scheduleRebuild(result.anchorLine);
    }

    private chooseTypography(next: SlidesTypography): void {
        this.toggleTypographyMenu(false);
        if (this.settings.typography === next) return;
        this.settings.typography = next;
        settingsState.set('slidesTypography', next);
        this.options.onPersistSetting('slidesTypography', next);
        this.host.classList.toggle(
            'slides-projection-type',
            next === 'projection'
        );
        setSlideTypographyMode(next);
        this.clearCaches();
        this.updateChrome();
        if (!this.active) {
            this.dirty = true;
            return;
        }
        this.beginReady();
        void this.rebuild(this.getCurrentLine0());
    }

    // =================================================================
    // 总览 / 排练
    // =================================================================

    /** 总览是覆盖层，不复制页面编辑器，也不改变当前页。 */
    private toggleOverview(force?: boolean): void {
        if (this.overviewEl && force !== true) {
            this.closeOverview();
            return;
        }
        if (!this.overviewEl) {
            this.overviewReturnFocus = document.activeElement as HTMLElement;
            const panel = document.createElement('div');
            panel.className = 'slides-overview';
            panel.setAttribute('role', 'dialog');
            panel.setAttribute('aria-label', '幻灯片总览');
            panel.innerHTML = `
                <div class="slides-overview-panel">
                    <div class="slides-overview-head">
                        <strong>总览</strong>
                        <input type="search" data-overview-search placeholder="搜索页码、标题或正文…" aria-label="搜索幻灯片">
                        <span class="slides-overview-count"></span>
                        <button type="button" data-overview-action="close" title="关闭总览（Esc）">关闭</button>
                    </div>
                    <div class="slides-overview-list" role="listbox" aria-label="幻灯片页面"></div>
                </div>
            `;
            panel.addEventListener('click', (event) => {
                const target = event.target as Element | null;
                if (target === panel) this.closeOverview();
                const close = target?.closest?.('[data-overview-action="close"]');
                if (close) this.closeOverview();
                const item = target?.closest?.<HTMLElement>('[data-overview-page]');
                if (item) {
                    const index = Number(item.dataset.overviewPage);
                    if (Number.isSafeInteger(index)) {
                        this.closeOverview();
                        void this.goTo(index);
                    }
                }
            });
            panel.addEventListener('input', (event) => {
                const input = event.target as HTMLInputElement;
                if (!input.matches('[data-overview-search]')) return;
                this.overviewQuery = input.value;
                this.renderOverview();
            });
            this.host.appendChild(panel);
            this.overviewEl = panel;
        }
        this.toggleThemeMenu(false);
        this.toggleFrameMenu(false);
        this.toggleLayoutMenu(false);
        this.toggleTypographyMenu(false);
        this.renderOverview();
        this.overviewEl
            .querySelector<HTMLInputElement>('[data-overview-search]')
            ?.focus();
    }

    private closeOverview(): void {
        if (!this.overviewEl) return;
        this.overviewEl.remove();
        this.overviewEl = null;
        this.overviewQuery = '';
        this.overviewReturnFocus?.focus?.();
        this.overviewReturnFocus = null;
    }

    private renderOverview(): void {
        const panel = this.overviewEl;
        if (!panel) return;
        const list = panel.querySelector<HTMLElement>('.slides-overview-list');
        const count = panel.querySelector<HTMLElement>('.slides-overview-count');
        if (!list) return;
        const query = this.overviewQuery.trim().toLowerCase();
        const matches: number[] = [];
        this.pages.forEach((page, index) => {
            if (query) {
                const haystack = [
                    String(index + 1),
                    this.pageTitle(page),
                    pageSnippet(page, 400),
                ]
                    .join(' ')
                    .toLowerCase();
                if (!haystack.includes(query)) return;
            }
            matches.push(index);
        });
        if (count) {
            count.textContent = query
                ? `${matches.length} / ${this.pages.length}`
                : `${this.pages.length} 页`;
        }
        list.innerHTML = matches
            .slice(0, 240)
            .map((index) => {
                const page = this.pages[index];
                const title =
                    this.pageTitle(page) ||
                    (page.layout === 'cover' ? '封面' : '无标题页');
                const notes = notesForPage(this.deck, page).length;
                const reason = page.fallbackReason
                    ? `<span class="slides-overview-warn">${this.escapeHtml(
                          page.fallbackReason
                      )}</span>`
                    : '';
                return `<button type="button" class="slides-overview-card ${
                    index === this.pageIndex ? 'active' : ''
                }" data-overview-page="${index}" role="option" aria-selected="${
                    index === this.pageIndex
                }">
                    <span class="slides-overview-no">${index + 1}</span>
                    <span class="slides-overview-body">
                        <strong>${this.escapeHtml(title)}</strong>
                        <span>${this.escapeHtml(pageSnippet(page))}</span>
                        <small>${LAYOUT_LABEL[page.layout]}${
                            page.continued ? ' · 续页' : ''
                        }${notes ? ' · 有讲稿' : ''}${
                            formatSourceRange(page)
                                ? ` · ${formatSourceRange(page)}`
                                : ''
                        }${reason}</small>
                    </span>
                </button>`;
            })
            .join('');
    }

    /** 排练条常驻在舞台右下角；正式放映前自动隐藏。 */
    private toggleRehearsal(force?: boolean): void {
        if (this.rehearsalEl && force !== true) {
            this.closeRehearsal();
            return;
        }
        if (this.rehearsalEl) return;
        this.rehearsalReturnFocus = document.activeElement as HTMLElement;
        const panel = document.createElement('aside');
        panel.className = 'slides-rehearsal';
        panel.setAttribute('aria-label', '排练助手');
        panel.addEventListener('click', (event) => {
            const button = (event.target as Element | null)?.closest?.<
                HTMLElement
            >('[data-rehearsal-action]');
            if (!button) return;
            const action = button.dataset.rehearsalAction;
            if (action === 'close') this.closeRehearsal();
            else if (action === 'pause') this.toggleRehearsalPause();
            else if (action === 'edit') {
                this.rehearsalEditing = true;
                this.renderRehearsal();
            } else if (action === 'cancel-edit') {
                this.rehearsalEditing = false;
                this.renderRehearsal();
            } else if (action === 'save-note') {
                const textarea = panel.querySelector<HTMLTextAreaElement>(
                    '[data-rehearsal-note]'
                );
                this.saveRehearsalNote(textarea?.value ?? '');
            }
        });
        this.host.appendChild(panel);
        this.rehearsalEl = panel;
        this.rehearsalStartedAt = performance.now();
        this.rehearsalPausedAt = 0;
        this.rehearsalPausedMs = 0;
        this.startRehearsalTimer();
        this.renderRehearsal();
    }

    private closeRehearsal(): void {
        if (!this.rehearsalEl) return;
        if (this.rehearsalTimer !== null) {
            window.clearInterval(this.rehearsalTimer);
            this.rehearsalTimer = null;
        }
        this.rehearsalEl.remove();
        this.rehearsalEl = null;
        this.rehearsalEditing = false;
        this.rehearsalReturnFocus?.focus?.();
        this.rehearsalReturnFocus = null;
    }

    private startRehearsalTimer(): void {
        if (this.rehearsalTimer !== null) return;
        this.rehearsalTimer = window.setInterval(() => {
            this.updateRehearsalTime();
        }, 500);
    }

    private rehearsalElapsedMs(): number {
        const now = this.rehearsalPausedAt || performance.now();
        return Math.max(
            0,
            now - this.rehearsalStartedAt - this.rehearsalPausedMs
        );
    }

    private toggleRehearsalPause(): void {
        if (this.rehearsalPausedAt) {
            this.rehearsalPausedMs += performance.now() - this.rehearsalPausedAt;
            this.rehearsalPausedAt = 0;
        } else {
            this.rehearsalPausedAt = performance.now();
        }
        this.renderRehearsal();
    }

    private updateRehearsalTime(): void {
        const text = this.rehearsalEl?.querySelector<HTMLElement>(
            '[data-rehearsal-time]'
        );
        if (text) text.textContent = this.formatDuration(this.rehearsalElapsedMs());
    }

    private formatDuration(ms: number): string {
        const total = Math.floor(ms / 1000);
        const minutes = Math.floor(total / 60);
        const seconds = total % 60;
        return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(
            2,
            '0'
        )}`;
    }

    private renderRehearsal(): void {
        const panel = this.rehearsalEl;
        if (!panel) return;
        const page = this.pages[this.pageIndex];
        const next = this.pages[this.pageIndex + 1];
        const notes = page ? noteTextForPage(this.deck, page) : '';
        const nextTitle = next ? this.pageTitle(next) || '无标题页' : '已到最后一页';
        const nextSnippet = next ? pageSnippet(next, 80) : '';
        const paused = this.rehearsalPausedAt > 0;
        const noteBody = this.rehearsalEditing
            ? `<textarea data-rehearsal-note spellcheck="false" placeholder="写下这一页的提示，保存后会写入 Markdown 的讲稿注释。">${this.escapeHtml(
                  notes
              )}</textarea>
               <div class="slides-rehearsal-actions">
                   <button type="button" data-rehearsal-action="save-note">保存到文档</button>
                   <button type="button" data-rehearsal-action="cancel-edit">取消</button>
               </div>`
            : `<div class="slides-rehearsal-notes">${
                  notes
                      ? this.escapeHtml(notes).replace(/\n/g, '<br>')
                      : '这一页还没有讲稿。'
              }</div>
               <button type="button" data-rehearsal-action="edit">${
                   notes ? '编辑讲稿' : '添加讲稿'
               }</button>`;
        panel.innerHTML = `
            <div class="slides-rehearsal-head">
                <strong>排练</strong>
                <span data-rehearsal-time>${this.formatDuration(
                    this.rehearsalElapsedMs()
                )}</span>
                <button type="button" data-rehearsal-action="pause">${
                    paused ? '继续' : '暂停'
                }</button>
                <button type="button" data-rehearsal-action="close" title="关闭排练（Esc）">关闭</button>
            </div>
            <div class="slides-rehearsal-page">第 ${this.pageIndex + 1} 页 · ${
                page ? LAYOUT_LABEL[page.layout] : '无内容'
            }</div>
            ${noteBody}
            <div class="slides-rehearsal-next">
                <span>下一页</span>
                <strong>${this.escapeHtml(nextTitle)}</strong>
                ${nextSnippet ? `<small>${this.escapeHtml(nextSnippet)}</small>` : ''}
            </div>
        `;
        this.updateRehearsalTime();
    }

    private saveRehearsalNote(text: string): void {
        const page = this.pages[this.pageIndex];
        if (!page || !this.deck) return;
        const result = setSlideNote(this.deck, page, text);
        if ('error' in result) {
            this.setStatus(result.error);
            return;
        }
        this.rehearsalEditing = false;
        this.applyStructureCommand(result);
    }

    /** 把当前边框装饰在菜单里标成选中。 */
    private updateFrameMenu(): void {
        this.framePopover
            .querySelectorAll<HTMLElement>('[data-frame]')
            .forEach((option) => {
                const active = option.dataset.frame === this.settings.frame;
                option.classList.toggle('active', active);
                option.setAttribute('aria-checked', String(active));
            });
    }

    /** 选中一种页面装饰（只影响渲染，不改文档）。 */
    private chooseFrame(next: SlidesFrameSetting): void {
        this.toggleFrameMenu(false);
        if (this.settings.frame === next) return;
        this.settings.frame = next;
        settingsState.set('slidesFrame', next);
        this.options.onPersistSetting('slidesFrame', next);
        this.updateChrome();
        if (this.active) {
            // 装饰只挂在页面类名上：原地换类名，不重建任何 mini-CM
            this.updateFrameClass();
        }
    }

    /** 把所有已建页面（含封面预览）的 frame-* 类名换成当前设置。 */
    private updateFrameClass(): void {
        const next = `frame-${this.settings.frame}`;
        for (const child of Array.from(this.stage.children)) {
            if (!(child instanceof HTMLElement)) continue;
            if (!child.classList.contains('slide-page')) continue;
            child.classList.remove('frame-none', 'frame-rule', 'frame-corners');
            child.classList.add(next);
        }
    }

    /** 把当前主题在菜单里标成选中。 */
    private updateThemeMenu(): void {
        this.themePopover
            .querySelectorAll<HTMLElement>('[data-theme]')
            .forEach((option) => {
                const active = option.dataset.theme === this.settings.theme;
                option.classList.toggle('active', active);
                option.setAttribute('aria-checked', String(active));
            });
    }

    /** 选中一个 deck 主题（按钮不再轮换，直接挑）。 */
    private chooseTheme(next: SlidesThemeSetting): void {
        this.toggleThemeMenu(false);
        if (this.settings.theme === next) return;
        this.settings.theme = next;
        settingsState.set('slidesTheme', next);
        this.options.onPersistSetting('slidesTheme', next);
        this.effectiveTheme = this.resolveDeckTheme();
        this.updateChrome();
        if (this.active) {
            // 和 setEditorTheme 同理：颜色类名与 mini-CM 主题都换一套
            this.destroyRendered();
            this.renderPage();
        }
    }

    /** 浏览器内用原生全屏，VS Code Webview 则交给独立放映窗口。 */
    private async toggleFullscreen(fromBeginning = false): Promise<void> {
        if (this.presenting) {
            await this.exitPresenting();
            return;
        }
        this.closeOverview();
        this.closeRehearsal();
        this.closeToolbarMenus();
        if (fromBeginning && this.pages.length > 0) {
            this.pageIndex = 0;
            this.renderPage();
        }
        const pendingEdit = this.flushEdit();
        const element = this.host as HTMLElement & {
            webkitRequestFullscreen?: () => Promise<void>;
        };
        const request =
            element.requestFullscreen?.bind(element) ??
            element.webkitRequestFullscreen?.bind(element);
        if (request && document.fullscreenEnabled !== false) {
            try {
                await request();
                // 真正进了浏览器全屏：状态交给 fullscreenchange 统一处理
                return;
            } catch {
                /* 权限策略禁止原生全屏时，改用独立窗口。 */
            }
        }
        await pendingEdit;
        if (!this.active) return;
        if (this.options.onOpenPresentation) {
            const page = this.pages[this.pageIndex];
            // 续页沿用上一页标题，用正文块的起始行可以直接定位到续页。
            const startLine = fromBeginning
                ? null
                : page?.sourceSpans[0]?.first ??
                  page?.titleBlock?.fromLine ??
                  null;
            // 讲稿和快速卡片在 Webview 内就先清掉，扩展宿主拿不到原文。
            this.options.onOpenPresentation(
                slidesAudienceText(this.fullText),
                startLine,
                this.readLiveBodyFontPx()
            );
            return;
        }
        this.fallbackPresenting = true;
        this.applyPresenting(true);
    }

    private async exitPresenting(): Promise<void> {
        if (this.options.onExitPresentation) {
            this.options.onExitPresentation();
            return;
        }
        if (this.fallbackPresenting) {
            this.fallbackPresenting = false;
            this.applyPresenting(false);
            return;
        }
        const doc = document as Document & {
            webkitExitFullscreen?: () => Promise<void>;
        };
        try {
            await (doc.exitFullscreen?.() ?? doc.webkitExitFullscreen?.());
        } catch {
            /* 已经不在全屏 */
        }
        this.applyPresenting(false);
    }

    private onFullscreenChange(): void {
        if (this.options.onExitPresentation) return;
        if (document.fullscreenElement === this.host) {
            this.fallbackPresenting = false;
            this.applyPresenting(true);
        } else if (!this.fallbackPresenting) {
            this.applyPresenting(false);
        }
    }

    /** 切换放映样式：铺满、隐藏页脚外的界面、重新适配画布尺寸。 */
    private applyPresenting(on: boolean): void {
        if (this.presenting === on) return;
        this.closeStageMenu();
        this.presenting = on;
        if (on) {
            this.blackout = false;
            this.host.classList.remove('slides-blackout');
            this.closeOverview();
            this.closeRehearsal();
            this.closeToolbarMenus();
        } else {
            this.blackout = false;
            this.host.classList.remove('slides-blackout');
        }
        this.host.classList.toggle('slides-presenting', on);
        this.fullscreenButton.innerHTML = on
            ? TOOLBAR_ICONS.close
            : TOOLBAR_ICONS.play;
        this.fullscreenButton.title = on
            ? '退出放映（Esc）'
            : '从当前页开始放映（F5）';
        this.fullscreenButton.setAttribute(
            'aria-label',
            on ? '退出放映' : '放映'
        );
        requestAnimationFrame(() => this.fitStage());
    }

    /** 放映时 B 键黑屏 / 恢复；编排态不响应。 */
    private toggleBlackout(): void {
        if (!this.presenting) return;
        this.blackout = !this.blackout;
        this.host.classList.toggle('slides-blackout', this.blackout);
    }

    // =================================================================
    // 滚轮翻页
    // =================================================================

    /**
     * 滚轮翻页：手势一开始就翻。
     *
     * 旧做法要累计 60px 再翻，触控板手感是「滑完了才动」，而且第一个
     * 小增量会被吞。现在第一个有效滚轮事件就切页，随后同一次手势里的
     * 所有事件（触控板惯性 / 快速滚轮连发）都只 preventDefault，不翻页；
     * 200ms 内没有新的滚轮事件才解锁。编辑中的块不接管滚轮；横向滚动
     * 不翻页。
     */
    private onWheel(event: WheelEvent): void {
        if (!this.active || this.rebuilding) return;
        if (this.blackout) {
            event.preventDefault();
            return;
        }
        // 右侧快速卡片栏有自己的滚动（长卡片 / 固定卡片）：滚轮落在卡片上
        // 不翻页，否则卡片内容还没滚完就先换了下一页。
        const wheelTarget = event.target as Element | null;
        if (
            wheelTarget?.closest?.(
                '.lwm-qcards, .slides-overview, .slides-rehearsal'
            )
        ) {
            return;
        }
        // 触控板横向双指：让浏览器自己处理，不翻页
        if (Math.abs(event.deltaX) > Math.abs(event.deltaY) * 1.2) return;

        let delta = event.deltaY;
        // deltaMode：1 = 行，2 = 页；统一换算成像素
        if (event.deltaMode === 1) delta *= 16;
        else if (event.deltaMode === 2) delta *= 400;
        if (Math.abs(delta) < 1) return;

        // 吃掉滚动，避免外层 webview / 页面跟着动
        event.preventDefault();
        // 翻页后旧页面可能被换成缓存页 / 重建：菜单立刻收起
        this.closeStageMenu();

        if (this.wheelFlipLocked) {
            // 同一次手势的后续事件：只续期，不再翻页
            this.armWheelUnlock();
            return;
        }
        this.wheelFlipLocked = true;
        this.armWheelUnlock();

        // 编辑中滚轮：先提交当前块（失焦提交 → 写回文档），再按原方向换页。
        // flushEdit 会等提交引发的重建结束，避免翻页时旧页面还在半边。
        if (this.activeDisplay) {
            const dir = delta > 0 ? 1 : -1;
            void this.flushEdit().then(() => {
                if (this.active && !this.activeDisplay) void this.go(dir);
            });
            return;
        }
        void this.go(delta > 0 ? 1 : -1);
    }

    /** 每次滚轮事件都把「手势结束」的计时往后推。 */
    private armWheelUnlock(): void {
        if (this.wheelUnlockTimer !== null) {
            window.clearTimeout(this.wheelUnlockTimer);
        }
        this.wheelUnlockTimer = window.setTimeout(() => {
            this.wheelUnlockTimer = null;
            this.wheelFlipLocked = false;
        }, 200);
    }

    private onKeyDown(event: KeyboardEvent): void {
        if (!this.active) return;
        const targetEl = event.target as HTMLElement | null;

        // 总览 / 排练是模态感很强的临时界面，Esc 只关最上层。
        if (event.key === 'Escape' && this.overviewEl) {
            event.preventDefault();
            this.closeOverview();
            return;
        }
        if (event.key === 'Escape' && this.rehearsalEl) {
            event.preventDefault();
            if (this.rehearsalEditing) {
                this.rehearsalEditing = false;
                this.renderRehearsal();
            } else {
                this.closeRehearsal();
            }
            return;
        }

        // Esc 的第一优先级是收下拉菜单，其次是退出放映
        if (
            event.key === 'Escape' &&
            (!this.themePopover.hidden ||
                !this.framePopover.hidden ||
                !this.layoutPopover.hidden ||
                !this.typographyPopover.hidden)
        ) {
            event.preventDefault();
            this.closeToolbarMenus();
            return;
        }
        if (event.key === 'Escape' && this.presenting) {
            event.preventDefault();
            void this.exitPresenting();
            return;
        }

        // 放映态只接受翻页、黑屏和退出。保存 / 撤销 / 主题 / 版式都不能
        // 在观众画面里触发，避免一次误按改到文档。
        if (this.presenting) {
            if (event.key === 'F5') {
                event.preventDefault();
                void this.exitPresenting();
                return;
            }
            if (event.key === 'b' || event.key === 'B') {
                event.preventDefault();
                this.toggleBlackout();
                return;
            }
            if (
                event.key === 'ArrowRight' ||
                event.key === 'PageDown' ||
                event.key === ' '
            ) {
                event.preventDefault();
                if (!this.blackout) void this.go(1);
                return;
            }
            if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
                event.preventDefault();
                if (!this.blackout) void this.go(-1);
                return;
            }
            if (event.key === 'Home' || event.key === 'End') {
                event.preventDefault();
                if (!this.blackout) {
                    void this.goTo(event.key === 'Home' ? 0 : this.pages.length - 1);
                }
                return;
            }
            // 其它按键（包括 Ctrl+S / Ctrl+Z / T）一律吞掉。
            event.preventDefault();
            return;
        }

        const isSave =
            (event.ctrlKey || event.metaKey) &&
            event.key.toLowerCase() === 's';
        if (isSave) {
            event.preventDefault();
            void this.save();
            return;
        }

        // F5 和工具栏共用放映入口，放映前提交正在编辑的块。
        if (event.key === 'F5') {
            event.preventDefault();
            void this.toggleFullscreen(false);
            return;
        }

        const target = targetEl;
        if (target?.closest?.('.cm-editor')) {
            if (event.key === 'Escape') {
                // CM 的 Esc 只提交、不 blur；下一帧主动失焦回到显示态
                window.setTimeout(() => {
                    (document.activeElement as HTMLElement | null)?.blur();
                }, 0);
            }
            return;
        }

        // 输入框、搜索和讲稿编辑保留原生按键；页面号输入自己的 Enter
        // 在 input 监听里处理，不能让这里的空格 / 方向键抢走。
        if (
            target?.closest?.(
                'input, textarea, select, [contenteditable="true"]'
            )
        ) {
            return;
        }

        if (event.key === 'o' || event.key === 'O') {
            event.preventDefault();
            this.toggleOverview();
            return;
        }
        if (event.key === 'r' || event.key === 'R') {
            event.preventDefault();
            this.toggleRehearsal();
            return;
        }

        // 页面浏览态：Ctrl/Cmd+Z 撤销、Shift+Z / Y 重做。
        // 编辑中的目标在上面已返回，走 mini-CM 自己的历史（含 Ctrl+B/I/G）。
        if ((event.ctrlKey || event.metaKey) && !event.altKey) {
            const key = event.key.toLowerCase();
            if (key === 'z') {
                event.preventDefault();
                if (event.shiftKey) this.options.onRedo?.();
                else this.options.onUndo?.();
                return;
            }
            if (key === 'y' && !event.shiftKey) {
                event.preventDefault();
                this.options.onRedo?.();
                return;
            }
        }

        if (
            event.key === 'ArrowRight' ||
            event.key === 'PageDown' ||
            event.key === ' '
        ) {
            event.preventDefault();
            void this.go(1);
        } else if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
            event.preventDefault();
            void this.go(-1);
        } else if (event.key === 'Home') {
            event.preventDefault();
            void this.goTo(0);
        } else if (event.key === 'End') {
            event.preventDefault();
            void this.goTo(this.pages.length - 1);
        } else if (!this.presenting && (event.key === 't' || event.key === 'T')) {
            this.cycleThemeSetting();
        }
    }

    /** 键盘 T：不打开菜单，直接按固定顺序轮换（给熟练用户留的快捷方式）。 */
    private cycleThemeSetting(): void {
        const next =
            THEME_ORDER[
                (THEME_ORDER.indexOf(this.settings.theme) + 1) %
                    THEME_ORDER.length
            ];
        this.chooseTheme(next);
    }

    // =================================================================
    // 工具栏 / 缩略图 / 缩放
    // =================================================================

    private updateChrome(): void {
        const page = this.pages[this.pageIndex];
        if (document.activeElement !== this.pageInfoEl) {
            this.pageInfoEl.value = String(this.pageIndex + 1);
        }
        this.pageInfoEl.max = String(Math.max(1, this.pages.length));
        this.pageTotalEl.textContent = `/ ${Math.max(1, this.pages.length)}`;
        const actual = page ? LAYOUT_LABEL[page.layout] : '';
        const requested = page ? LAYOUT_LABEL[page.requestedLayout] : '';
        this.layoutEl.textContent = page
            ? page.fallbackReason
                ? `${actual}（${requested}→正文）`
                : actual
            : '';
        this.layoutEl.title = page?.fallbackReason ?? '';
        const layoutLabel = page
            ? `版式：${actual}${page.fallbackReason ? '（已降级）' : ''}`
            : '版式';
        this.layoutButton.title = layoutLabel;
        this.layoutButton.setAttribute('aria-label', layoutLabel);
        this.layoutButton.setAttribute(
            'aria-expanded',
            String(!this.layoutPopover.hidden)
        );
        const themeLabel =
            this.settings.theme === 'auto'
                ? `主题：自动（${DECK_LABEL[this.effectiveTheme]}）`
                : `主题：${THEME_LABEL[this.settings.theme]}`;
        this.themeButton.title = themeLabel;
        this.themeButton.setAttribute('aria-label', themeLabel);
        this.themeButton.setAttribute(
            'aria-expanded',
            String(!this.themePopover.hidden)
        );
        const frameLabel = `边框：${FRAME_LABEL[this.settings.frame]}`;
        this.frameButton.title = frameLabel;
        this.frameButton.setAttribute('aria-label', frameLabel);
        this.frameButton.setAttribute(
            'aria-expanded',
            String(!this.framePopover.hidden)
        );
        const typeLabel =
            this.settings.typography === 'projection'
                ? '字号：投影'
                : '字号：跟随编辑器';
        this.typographyButton.title = typeLabel;
        this.typographyButton.setAttribute('aria-label', typeLabel);
        this.typographyButton.setAttribute(
            'aria-expanded',
            String(!this.typographyPopover.hidden)
        );
        const issues = this.collectIssues();
        this.checkButton.dataset.count = issues.length
            ? String(issues.length)
            : '';
        this.checkButton.setAttribute(
            'aria-label',
            issues.length ? `检查：${issues.length} 页需要注意` : '检查'
        );
        this.checkButton.title = issues.length
            ? `${issues.length} 页需要注意，点击定位`
            : '未发现溢出或版式降级';
        this.updateLayoutMenu();
        this.updateThemeMenu();
        this.updateFrameMenu();
        this.updateTypographyMenu();
        if (this.overviewEl) this.renderOverview();
        this.renderRehearsal();
    }

    private fitStage(): void {
        // 放映态不留给画布留白，让 16:9 尽量铺满
        const pad = this.presenting ? 0 : 28;
        const availW = Math.max(100, this.stageWrap.clientWidth - pad);
        const availH = Math.max(100, this.stageWrap.clientHeight - pad);
        const scale = Math.max(
            0.08,
            Math.min(availW / PAGE_W, availH / PAGE_H)
        );
        this.stage.style.transform = `scale(${scale})`;
        this.stageBox.style.width = `${PAGE_W * scale}px`;
        this.stageBox.style.height = `${PAGE_H * scale}px`;
    }

    private setStatus(text: string): void {
        this.statusEl.textContent = text;
        window.setTimeout(() => {
            if (this.statusEl.textContent === text) {
                this.statusEl.textContent = '';
            }
        }, 1600);
    }

    private escapeHtml(text: string): string {
        return text
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }
}
