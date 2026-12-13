/**
 * 阅读位置（Reading Position）。
 *
 * 只记录三个与具体渲染模式无关的参数，让实时 / 阅读 / 源码三种模式
 * 共用同一个阅读锚点：
 *
 * - line：视口顶部附近的行号（1-based）。
 * - offsetRatio：视口顶部相对该行块高度的比例（0~1）。
 * - totalLines：记录时的文档总行数，用来判断文档是否已大幅变化。
 *
 * 不存像素值：三种模式的行高、图片 / 公式 / Mermaid 高度都不同，
 * 像素坐标换模式就失效；行号 + 行内比例则始终能落回同一段文字。
 *
 * @module shared/readingPosition
 */

/** 一个文件的阅读位置。 */
export interface ReadingPosition {
    /** 视口顶部锚定行，从 1 开始。 */
    line: number;
    /** 视口顶部在该行块内的比例，0 = 行首，1 = 行尾。 */
    offsetRatio: number;
    /** 记录时文档的总行数，用于读取时做合理性校验。 */
    totalLines: number;
}

/**
 * 把任意来源的数据归一化成合法的 ReadingPosition。
 *
 * 存储层 / 消息层都可能拿到旧版本或损坏的数据，这里统一兜底：
 * 行号、总行数必须是正整数，比例会被裁剪到 0~1。
 *
 * @param raw - 待校验的数据
 * @returns 合法位置；数据不可用时返回 null
 */
export function normalizeReadingPosition(raw: unknown): ReadingPosition | null {
    if (!raw || typeof raw !== 'object') {
        return null;
    }

    const value = raw as Record<string, unknown>;
    const line = Number(value.line);
    const totalLines = Number(value.totalLines);
    const offsetRatio = Number(value.offsetRatio);

    if (!Number.isFinite(line) || line < 1) {
        return null;
    }
    if (!Number.isFinite(totalLines) || totalLines < 1) {
        return null;
    }

    return {
        line: Math.floor(line),
        offsetRatio: Number.isFinite(offsetRatio)
            ? Math.min(1, Math.max(0, Math.round(offsetRatio * 1000) / 1000))
            : 0,
        totalLines: Math.floor(totalLines),
    };
}
