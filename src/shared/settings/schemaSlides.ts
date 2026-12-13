/**
 * 设置 Schema · 幻灯片域分组。
 *
 * 页面外观与分页选项只影响幻灯片。默认沿用编辑器的字体和字号。
 *
 * @module shared/settings/schemaSlides
 */
import type { SettingSection } from './types.js';

export const SLIDES_SECTIONS: SettingSection[] = [
    {
        id: 'slides',
        label: '幻灯片',
        icon: '🖥️',
        description:
            '调整幻灯片的配色、页眉、边框、页尾图案、分页方式和字号。',
        items: [
            {
                key: 'slidesTheme',
                label: '幻灯片主题',
                description:
                    '自动跟随 VS Code 明暗：浅色用「纸」、深色用「墨」。也可以固定成纸 / 墨 / 靛。',
                control: 'select',
                default: 'auto',
                options: [
                    { value: 'auto', label: '自动（跟随编辑器明暗）' },
                    { value: 'paper', label: '纸（暖白 + 朱红）' },
                    { value: 'ink', label: '墨（深色 + 冷蓝）' },
                    { value: 'indigo', label: '靛（浅靛 + 青绿）' },
                ],
            },
            {
                key: 'slidesRunningHeader',
                label: '幻灯片页眉',
                description:
                    '在内容页顶部显示文稿名和各级标题。关闭页眉后，续页仍保留「标题（续）」。放映和导出 PDF 沿用此设置。',
                control: 'select',
                default: 'breadcrumb',
                options: [
                    { value: 'breadcrumb', label: '标题面包屑' },
                    { value: 'none', label: '隐藏' },
                ],
            },
            {
                key: 'slidesFrame',
                label: '页面边框装饰',
                description:
                    '在页面内容区四周的留白里加一点克制的装饰：内嵌发丝线或四角标记。只影响 PPT 渲染，不改文档。工具栏「边框」按钮也能直接切换。',
                control: 'select',
                default: 'none',
                options: [
                    { value: 'none', label: '无' },
                    { value: 'rule', label: '细线框' },
                    { value: 'corners', label: '四角标记' },
                ],
            },
            {
                key: 'slidesEndPattern',
                label: '页尾留白图案',
                description:
                    '在每个分页标题的最后一页，根据正文下方的留白自动绘制图案。自动档按章节依次轮换远山、潮汐、星轨，同一章保持统一风格。空间不足时隐藏，放映和 PDF 同步生效。',
                control: 'select',
                default: 'auto',
                options: [
                    { value: 'auto', label: '逐章轮换（远山 → 潮汐 → 星轨）' },
                    { value: 'mountains', label: '远山落日' },
                    { value: 'orbits', label: '星轨' },
                    { value: 'waves', label: '潮汐' },
                    { value: 'none', label: '关闭' },
                ],
            },
            {
                key: 'slidesHeadingLevel',
                label: '自动分页标题级别',
                description:
                    '按哪一级标题开启新页。选自动时：同时有 H1/H2 就把 H1 当章节页、H2 当内容页；只有一级标题时直接用那一级。',
                control: 'select',
                default: 'auto',
                options: [
                    { value: 'auto', label: '自动' },
                    { value: '1', label: '一级标题（H1）' },
                    { value: '2', label: '二级标题（H2）' },
                    { value: '3', label: '三级标题（H3）' },
                ],
            },
            {
                key: 'slidesTypography',
                label: '幻灯片字号档',
                description:
                    '「跟随编辑器」沿用 live 的正文字号与用户缩放；「投影」使用为 1280×720 大屏优化的固定标题、正文、表格和代码字号。检查、放映与逐页 PDF 共用当前档位。',
                control: 'select',
                default: 'editor',
                options: [
                    { value: 'editor', label: '跟随编辑器（默认）' },
                    { value: 'projection', label: '投影（固定大字号）' },
                ],
            },
        ],
    },
];
