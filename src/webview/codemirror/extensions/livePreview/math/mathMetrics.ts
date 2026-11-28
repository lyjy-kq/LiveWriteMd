/**
 * 块级公式外框的几何常量。
 *
 * 同一组数被两处使用，必须同源：
 * - CSS：`decor/stylesChrome` 里 `.cm-md-math-block` 的 padding / border；
 * - 缩放：`widgets/mathWidgets` 算「公式能用的宽高」时要把它们扣掉。
 *
 * 主编辑器里公式的第一帧是同步套缓存缩好的，那一刻外框还没进 DOM、
 * 量不到内边距，只能按这组常量算可用宽度；两边对不上就会差出一圈留白。
 *
 * @module webview/codemirror/extensions/livePreview/math/mathMetrics
 */

/** 外框左右内边距（em，相对公式所在上下文的基准字号）。 */
export const MATH_BLOCK_PAD_X_EM = 0.9;

/** 外框上下内边距（px）。 */
export const MATH_BLOCK_PAD_Y_PX = 1;

/** 外框四边线宽（px）。 */
export const MATH_BLOCK_BORDER_PX = 1;
