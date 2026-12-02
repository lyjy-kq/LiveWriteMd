/**
 * 块级公式外框的几何常量。
 *
 * 同一组数被三处使用，必须同源：
 * - CSS：`decor/stylesChrome` 里 `.cm-md-math-block` 的 padding / border；
 * - 缩放：`widgets/mathWidgets` 算「公式能用的宽高」时要把它们扣掉。
 * - 行数：外框至少 1 行、最多 3 行，行数上下限也在这里定义。
 *
 * 主编辑器里公式的第一帧是同步套缓存缩好的，那一刻外框还没进 DOM、
 * 量不到内边距，只能按这组常量算可用宽度；两边对不上就会差出一圈留白。
 *
 * @module webview/codemirror/extensions/livePreview/math/mathMetrics
 */

/** 外框左右内边距（em，相对公式所在上下文的基准字号）。 */
export const MATH_BLOCK_PAD_X_EM = 0.9;

/** 外框上下内边距（px）。公式盒已经紧贴字形，留 3px 避免圆角切到墨迹。 */
export const MATH_BLOCK_PAD_Y_PX = 3;

/** 外框四边线宽（px）。 */
export const MATH_BLOCK_BORDER_PX = 1;

/**
 * 块级公式最少占几行正文。
 *
 * 再矮的公式也按一行排（外框用 min-height 兜底），否则一个 `x` 的公式会
 * 缩成一条比正文还矮的小条，和上下文的节奏对不上。
 */
export const MATH_BLOCK_MIN_LINES = 1;

/**
 * 块级公式最多占几行正文。
 *
 * 这只是高度上限：公式按自己的自然高度收紧（1 行多、2 行多都可以），
 * 超过 3 行就不再撑高，而是整体缩小。于是再长的推导也不会吃掉半个屏幕，
 * 单行小公式也不会被拉成一个 3 行的空框。
 */
export const MATH_BLOCK_MAX_LINES = 3;
