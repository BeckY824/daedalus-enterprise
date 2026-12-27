/**
 * 色板的 JS 镜像。**唯一**允许出现裸 hex 的地方（另一处是 globals.css 的 :root）。
 *
 * 样式表用 var(--xxx)；这里给那些认不了 CSS 变量的地方——antd 的主题对象、
 * echarts 的配置、SVG 属性、邮件 HTML。同一个颜色两处写，所以 tests/design-tokens.test.ts
 * 会把这里的每个值和 :root 对一遍：值对不上就红。这是第四份「必须一致的清单」
 * （前三份：打包白名单、工具 schema、过程条口语）。
 *
 * 2026-09-18 之前全站有 79 个不同的 hex、170 多处，同一个浅蓝四个版本、
 * 同一个"主蓝"两个版本（#2f6bff 和 antd 的 #1668dc 并存）。收敛之后：
 * 语义色一套、分类色八个、头像底色一个，再没有别的。
 */
export const palette = {
  brand: "#0a66d8",
  brandDeep: "#0850a8",
  brandBg: "#e8f0fb",
  brandLine: "#b9d2f2",

  ink: "#1d1d1f",
  inkSoft: "#424245",
  textMuted: "#636368",
  textFaint: "#aeaeb2",
  /** 压在深色底上的字 */
  onInk: "#ffffff",

  line: "#e3e3e8",
  lineSoft: "#ededf0",
  fieldLine: "#c7c7cc",
  fieldLineHover: "#86868b",
  ctlLine: "#86868b",
  panel: "#ffffff",
  workbench: "#f5f5f7",
  hover: "#ececee",
  rowHover: "#f5f5f7",

  success: "#16a34a", successText: "#13753a", successBg: "#f0fdf4", successLine: "#bbf7d0",
  warning: "#d97706", warningText: "#92400e", warningBg: "#fffbeb", warningLine: "#fde68a",
  danger: "#dc2626", dangerText: "#b91c1c", dangerBg: "#fef2f2", dangerLine: "#fecaca",
} as const;

/** 图表色（01-tokens.css 的 --chart-*，浅色那套；暗黑只在样式表里换） */
export const chartColors = {
  blue1: "#c3dcf8",
  blue2: "#7fb2f0",
  blue3: "#2f74dc",
  blue4: "#17458f",
  grey: "#b9bfca",
  loss: "#d9675f",
  track: "rgb(47 116 220 / 7%)",
} as const;

/**
 * 分类色：给"彼此没有高低之分、只是不同"的东西——商机阶段、跟进类型、图表里并列的几条线。
 * 八个色相拉开，相邻的不撞。**不表示好坏**：好坏用上面的 success / warning / danger。
 */
export const categorical = {
  blue: "#2563eb",
  green: "#22c55e",
  yellow: "#eab308",
  orange: "#f97316",
  pink: "#ec4899",
  violet: "#8b5cf6",
  cyan: "#06b6d4",
  amber: "#f59e0b",
  /** WhatsApp 跟进（2026-10-16）：WhatsApp 自己的深青，和电话的绿分得开 */
  teal: "#128c7e",
  /** 微信沟通跟进（2026-10-19 客户反馈）：微信的绿和电话的绿太近，取黄绿，色相分得开 */
  lime: "#65a30d",
} as const;

/** 头像底色只有一种：品牌浅蓝（人和客户一样，12-26 用户：配色不花哨）。字色一律正文色 ink */
export const avatarBg = palette.brandBg;

/** 给需要透明度的地方（图标底、进度条）：hex + 两位 alpha，别再手写 #xxxxxx1f */
export const alpha = (hex: string, a: number) => `${hex}${Math.round(a * 255).toString(16).padStart(2, "0")}`;
