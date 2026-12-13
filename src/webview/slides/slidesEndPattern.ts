/**
 * 用矢量图填充标题末页的剩余空间。图案独立于 Markdown 和分页流，
 * 和页面一起等比缩放，导出时保留曲线、文字与图表的清晰度。
 */
export type EndPattern = 'auto' | 'mountains' | 'waves' | 'orbits' | 'none';

export function readEndPattern(value: string): EndPattern {
    return value === 'mountains' || value === 'waves' || value === 'orbits' || value === 'none'
        ? value : 'auto';
}

// SVG 渐变的 id 在整份文档中共享，缓存页和同时铺开的打印页不能互相引用。
let serial = 0;

/** 山脊按可用高度起伏，日轮、飞鸟等细节独立校正宽高比。 */
function mountains(id: string, aspect: number): string {
    return `
    <defs>
        <linearGradient id="${id}-mist" x2="0" y2="1">
            <stop stop-color="currentColor" stop-opacity=".46"/>
            <stop offset="1" stop-color="currentColor" stop-opacity="0"/>
        </linearGradient>
        <linearGradient id="${id}-sun" x2="0" y2="1">
            <stop stop-color="var(--deck-accent)" stop-opacity=".85"/>
            <stop offset="1" stop-color="var(--deck-accent)" stop-opacity=".28"/>
        </linearGradient>
    </defs>
    <g transform="translate(813 96) scale(${aspect} 1)">
        <circle r="67" fill="none" stroke="var(--deck-accent)" stroke-opacity=".2"/>
        <circle r="53" fill="url(#${id}-sun)"/>
    </g>
    <g fill="url(#${id}-mist)">
        <path opacity=".42" d="M0 160 Q55 151 89 131 L148 105 167 108 212 88 235 95 264 91 321 117 348 118 416 151 474 163 528 157 583 131 607 127 651 102 667 105 695 93 748 122 791 137 859 122 911 87 930 89 973 63 1007 70 1036 59 1120 113 V236 H0Z"/>
        <path opacity=".55" d="M0 135 L64 110 88 119 113 116 191 154 224 158 272 181 300 175 385 128 405 133 431 124 485 146 500 145 550 171 590 178 658 148 684 149 717 134 753 141 784 155 862 144 899 151 954 131 992 129 1062 82 1120 90 V261 H0Z"/>
        <path opacity=".73" d="M0 111 L28 124 48 123 83 150 115 155 129 167 184 177 231 194 309 203 364 192 425 170 457 171 505 190 568 208 647 203 695 192 726 177 757 178 781 167 808 169 827 156 862 154 892 136 917 134 940 120 974 129 998 121 1071 151 1120 142 V266 H0Z"/>
        <path d="M0 156 Q54 168 99 194 L147 198 196 213 266 215 310 225 417 234 318 242 208 241 144 252 0 258Z M602 235 L696 221 751 217 790 203 850 201 905 177 932 178 991 155 1011 159 1060 128 1088 126 1120 107 V280 L947 254 836 247Z"/>
    </g>
    <g fill="none" stroke="currentColor" stroke-linecap="round">
        <path opacity=".36" d="M92 255h163m26 0h157m-98-9h170m-49 17h185m-97-12h105m41 0h146m-115 14h251m-105 10h138M287 279h91m25 0h150m20 13h124"/>
        <path opacity=".76" stroke-width="2.3" transform="translate(551 79) scale(${aspect} 1)" d="M-32 0q10-3 17 5 5-11 16-13M7 16q6-2 11 4 3-8 12-10M44-14q5-2 8 2 2-5 8-6"/>
    </g>
    <path fill="none" stroke="var(--deck-accent)" opacity=".46" stroke-width="2" stroke-linecap="round" d="M787 245h53m-74 13h58m-23 12h30m-41 12h22"/>`;
}

/** 以不同相位交织的线束，使用非缩放描边保留细线间距。 */
function waves(id: string, aspect: number): string {
    const lines = Array.from({ length: 22 }, (_, index) => {
        const phase = index / 21;
        return `<path d="M-10 ${171 + phase * 104}
            C180 ${145 - phase * 170} 258 ${330 - phase * 78} 472 ${152 + phase * 78}
            S805 ${35 + phase * 292} 1130 ${159 - phase * 117}"/>`;
    }).join('');
    return `
    <defs>
        <linearGradient id="${id}-flow">
            <stop stop-color="currentColor" stop-opacity=".28"/>
            <stop offset=".36" stop-color="var(--deck-accent)" stop-opacity=".6"/>
            <stop offset=".63" stop-color="currentColor" stop-opacity=".24"/>
            <stop offset=".87" stop-color="var(--deck-accent)" stop-opacity=".76"/>
            <stop offset="1" stop-color="var(--deck-accent)" stop-opacity=".12"/>
        </linearGradient>
    </defs>
    <g fill="none" stroke="url(#${id}-flow)" stroke-width="1.3">${lines}</g>
    <path fill="none" stroke="currentColor" opacity=".38" stroke-dasharray="2 6" stroke-width="2"
        d="M0 141C183 290 298 289 517 156S793 36 1120 187"/>
    <g fill="var(--deck-accent)">
        <circle r="5" transform="translate(517 156) scale(${aspect} 1)"/>
        <g transform="translate(836 66) scale(${aspect} 1)">
            <circle r="18" opacity=".13"/><circle r="8" opacity=".78"/>
            <circle cx="42" cy="20" r="3"/>
        </g>
    </g>`;
}

/** 星轨的远近两侧分开绘制，前景轨道掠过行星。 */
function orbits(id: string, aspect: number): string {
    const stars = [[117,139],[233,205],[282,63],[385,151],[542,74],[618,243],[703,119],
        [771,66],[868,224],[959,112],[1010,59],[1052,189],[471,267],[167,85]];
    const sky = stars.map(([left, top], index) => {
        const size = index % 4 === 1 ? 1 : 0.36;
        return `<path transform="translate(${left} ${top}) scale(${size * aspect} ${size})"
            d="M0-11Q1-1 9 0Q1 1 0 11Q-1 1-9 0Q-1-1 0-11"/>`;
    }).join('');
    return `
    <defs>
        <linearGradient id="${id}-planet" x2=".7" y2="1">
            <stop stop-color="var(--deck-accent)" stop-opacity=".7"/>
            <stop offset="1" stop-color="var(--deck-accent)" stop-opacity=".04"/>
        </linearGradient>
    </defs>
    <g fill="none" stroke="currentColor" stroke-width="1.3" opacity=".46">
        <path d="M0 216Q458 -47 1120 199M0 277Q528 59 1120 256" stroke-dasharray="3 7"/>
        <path d="M-40 112Q382 394 1160 64M-40 97Q490 361 1140 122"/>
    </g>
    <g fill="var(--deck-accent)" opacity=".78">${sky}</g>
    <g transform="translate(809 148) scale(${aspect} 1) rotate(-18)">
        <ellipse rx="145" ry="26" fill="none" stroke="currentColor" stroke-width="1.6"/>
        <circle r="78" fill="var(--deck-bg)"/>
        <circle r="78" fill="url(#${id}-planet)" stroke="var(--deck-accent)" stroke-opacity=".55"/>
        <path d="M-145 0A145 26 0 0 0 145 0" fill="none" stroke="var(--deck-accent)" stroke-width="2.5"/>
        <circle cx="-114" cy="-88" r="9" fill="var(--deck-accent)" opacity=".8"/>
    </g>`;
}

const artwork = { mountains, waves, orbits };
const patternCycle = ['mountains', 'waves', 'orbits'] as const;

/** 只读取完成缩放的真实块边界，避免图案自身影响测量或下一轮分页。 */
export function fitEndPattern(
    root: HTMLElement,
    setting: EndPattern,
    chapterIndex = 0
): void {
    const previous = root.querySelector<HTMLElement>('.slide-end-pattern');
    if (setting === 'none' || !root.hasAttribute('data-section-end') ||
        root.querySelector('.overflow-badge')) {
        previous?.remove();
        return;
    }
    // 半幅图右边铺满画布，只取左边文字栏；其他双栏取两栏中最低的底边。
    const split = root.classList.contains('layout-image-split');
    const area = split ? root.querySelector('.col-text') : root;
    const blocks = area?.querySelectorAll<HTMLElement>('.slide-block');
    if (!blocks?.length) {
        previous?.remove();
        return;
    }
    const bounds = root.getBoundingClientRect();
    if (!bounds.height) return;
    let bottom = bounds.top;
    for (const block of blocks) bottom = Math.max(bottom, block.getBoundingClientRect().bottom);
    const used = Math.ceil((bottom - bounds.top) * 720 / bounds.height);
    // 页脚上方留出 56px，正文下至少 28px。窄缝保持干净，大空档保留呼吸感。
    const space = 720 - 56 - used - 28;
    if (space < 90) {
        previous?.remove();
        return;
    }
    const width = split ? 512 : 1136;
    const height = Math.min(space, split ? 182 : 340);
    // 自动档逐章轮换，颜色仍取当前 deck 主题。这样同一章保持一种
    // 气质，翻到下一章时远山、潮汐、星轨自然更替。
    const pattern = setting === 'auto'
        ? patternCycle[((chapterIndex % patternCycle.length) + patternCycle.length) % patternCycle.length]
        : setting;
    const box = previous ?? document.createElement('div');
    box.style.bottom = `${56 + Math.round((space - height) * 0.35)}px`;
    const key = `${pattern}-${width}-${height}`;
    if (box.dataset.pattern === key) return;
    box.dataset.pattern = key;
    box.className = 'slide-end-pattern';
    box.setAttribute('aria-hidden', 'true');
    box.style.width = `${width}px`;
    box.style.height = `${height}px`;
    const aspect = (height / 320) / (width / 1120);
    // 仅插入内置路径与尺寸，文档内容不参与 SVG 构造。
    box.innerHTML = `<svg viewBox="0 0 1120 320" preserveAspectRatio="none" width="100%" height="100%">
        ${artwork[pattern]('slide-art-' + ++serial, aspect)}
    </svg>`;
    if (!previous) root.appendChild(box);
}
