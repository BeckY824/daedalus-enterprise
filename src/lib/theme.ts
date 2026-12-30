import type { ThemeConfig } from "antd";
import { palette, alpha } from "@/lib/palette";
import { antd动效, antd动效老机 } from "@/lib/motion";

/**
 * antd 这边的 token。
 *
 * 真正的一份 token 在 `src/app/globals.css` 的 `:root` 里——字号四级、十组颜色、
 * 间距圆角动效、骨架尺寸都在那儿。这里只是把同样的值喂给 antd，
 * 因为 antd 的组件样式是 CSS-in-JS 生成的，读不到 CSS 变量。
 * **两边的数必须一样**：颜色从 lib/palette.ts 取（tests/design-tokens.test.ts 会和 :root 对一遍），
 * 字号、圆角这些数字还是手抄——改了 globals.css 记得回来对。
 *
 * 早先这里还导出过 RAIL_WIDTH = 76 / PANE_WIDTH = 352，没有任何地方用，
 * 值也停在侧栏加宽之前——已经删掉，宽度只由 --rail-w / --pane-w 说了算。
 */
export const BRAND = palette.brand;

/**
 * antd 的 CSS 变量挂在哪个类上。antd 6 默认就是 CSS 变量模式，但 key 取自 React 的 useId（`css-var-_R_2lb_` 这种），
 * 换个组件树就变——暗黑样式表（src/app/antd-dark.css）要按类名覆盖 `--ant-*`，所以钉死成一个固定的 key。
 * 给了 key 之后 antd 直接拿它当类名（不再加 css-var- 前缀），所以 key 本身写成 `css-var-dd`。
 * 固定之后服务端和浏览器算出来的也是同一个，SSR 不会对不上。改名要同步 antd-dark.css 里的 `.css-var-dd`
 * （tests/antd-dark.test.ts 钉着）
 */
export const ANTD_CSS_VAR_KEY = "css-var-dd";

export const themeConfig: ThemeConfig = {
  cssVar: { key: ANTD_CSS_VAR_KEY },
  token: {
    colorPrimary: BRAND,
    colorInfo: BRAND,
    /* 链接样的小按钮用墨字，悬停才变蓝（12-26 用户：字别偏蓝） */
    colorLink: palette.ink,
    colorLinkHover: BRAND,
    colorLinkActive: BRAND,
    colorSuccess: palette.success,
    colorWarning: palette.warning,
    colorError: palette.danger,
    /* T-0454：控件 10（--r-ctl；小号按键、输入框、下拉在 12-antd-skin.css 接同一档，4 只剩勾选框这类小件）、大号控件 10；卡片（--r-card）、浮层（--r-pop）另在组件里给 20 */
    borderRadius: 10,
    borderRadiusLG: 10,
    borderRadiusSM: 4,
    fontSize: 14,
    fontSizeSM: 12,
    fontSizeLG: 16,
    /* 页面标题 22 / 区块标题 15，和 --fs-title / --fs-section 对齐 */
    fontSizeHeading4: 22,
    fontSizeHeading5: 15,
    /* 控件三档（16a）：小 28、默认 32、主操作 40。和 :root 的 --ctl-h-sm / --ctl-h / --ctl-h-lg 一字不差（tests/design-tokens.test.ts 对） */
    controlHeight: 32,
    controlHeightSM: 28,
    controlHeightLG: 40,
    colorTextBase: palette.ink,
    colorText: palette.ink,
    colorTextSecondary: palette.textMuted,
    /* Typography type="secondary" 走的是这个，不是 colorTextSecondary。
       派生值是 #9ca3af——跟进记录整列正文就是这么变成浅灰的。说明最浅到 #6b7280 */
    colorTextDescription: palette.textMuted,
    /* --text-faint：placeholder、禁用、装饰。不许当正文 */
    colorTextTertiary: palette.textFaint,
    /* 占位字是要读的提示（浅色默认只有 1.7:1），同说明字 */
    colorTextPlaceholder: palette.textMuted,
    /* 全局框色仍是 --line：按钮、分页、卡片靠它。输入框（--field-line）、复选 / 单选框（--ctl-line）在 globals.css 里
       按控件单独换（D1 · 设计语言 11-21，D17） */
    colorBorder: palette.line,
    colorBorderSecondary: palette.lineSoft,
    colorBgLayout: palette.workbench,
    colorBgContainer: palette.panel,
    colorFillTertiary: palette.hover,
    /* antd 自己的两档阴影：boxShadow 只剩 antd 内部少数地方在用（内容卡的边和影走 globals.css 的 --card-line / --shadow-card：D-55 起 --field-line + 很淡的一层影）；
       boxShadowSecondary 给下拉、气泡等浮层，和 :root --shadow-pop 后两层一样（--shadow-pop 另多一圈 0.5px 发丝）。
       和 :root 还差的几处见 tests/antd-css-drift.test.ts 的名单（设计语言 E6 · D18：只减不增，并一条划一条） */
    boxShadow: "0 1px 2px rgba(0, 0, 0, 0.04), 0 4px 16px rgba(0, 0, 0, 0.05)",
    boxShadowSecondary: "0 2px 6px rgba(0, 0, 0, 0.04), 0 12px 32px rgba(0, 0, 0, 0.10)",
    ...antd动效,
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "Segoe UI Variable Text", "Segoe UI", "PingFang SC", "Noto Sans SC", "Daedalus YaHei", "Microsoft YaHei", Roboto, sans-serif',
  },
  components: {
    Layout: {
      siderBg: palette.workbench,
      bodyBg: palette.workbench,
      headerBg: palette.panel,
      headerHeight: 52,
    },
    Menu: {
      itemBg: "transparent",
      subMenuItemBg: "transparent",
      itemColor: palette.inkSoft,
      itemHoverBg: palette.hover,
      itemHoverColor: palette.ink,
      /* 16a：选中浅灰底深字，不用蓝底 */
      itemSelectedBg: palette.hover,
      itemSelectedColor: palette.ink,
      itemMarginInline: 10,
      itemMarginBlock: 2,
      itemHeight: 34,
      itemBorderRadius: 10,
      iconSize: 15,
      fontSize: 14,
      collapsedIconSize: 16,
    },
    Card: {
      /* 卡片外壳圆角 = --r-mod = --r-card（16）。边和影在 globals.css .ant-card 接 --card-line / --shadow-card。
         暗黑走 antd-dark.css 里 .ant-card 那条，不读这里 */
      borderRadiusLG: 16,
      paddingLG: 16,
      /* = --card-head-h */
      headerHeight: 48,
      headerFontSize: 15,
      colorBorderSecondary: palette.lineSoft,
      boxShadowTertiary: "none",
    },
    Table: {
      headerBg: palette.panel,
      headerColor: palette.textMuted,
      /* 空表那句话走 antd 的禁用色（1.7:1），提到说明字色；只在表格这一层 */
      colorTextDisabled: palette.textMuted,
      headerSplitColor: "transparent",
      rowHoverBg: palette.rowHover,
      // 选中只描边不铺满（12-25 改版，描边在 styles/06-visual-system.css）：选中行底色同普通行
      rowSelectedBg: palette.panel,
      rowSelectedHoverBg: palette.rowHover,
      // 排序只看表头箭头，整列不铺灰（UI-1226 丑二）：排序列的表头、单元格和别的列一个底
      headerSortActiveBg: palette.panel,
      bodySortBg: palette.panel,
      borderColor: palette.lineSoft,
      cellPaddingBlock: 12,
      cellPaddingInline: 14,
      cellPaddingBlockMD: 10,
      cellPaddingInlineMD: 14,
      cellPaddingBlockSM: 8,
      cellPaddingInlineSM: 12,
      /* 表格正文就是正文，和别处一样 14。13.5 是上一版为了多塞一列凑出来的 */
      fontSize: 14,
      headerBorderRadius: 16,  /* = --r-mod（列表表格卡） */
    },
    Button: {
      primaryShadow: "none",
      defaultShadow: "none",
      dangerShadow: "none",
      fontWeight: 600,
      defaultBorderColor: palette.line,
      defaultHoverBorderColor: palette.fieldLine,
      defaultHoverColor: palette.ink,
      defaultActiveBorderColor: palette.fieldLine, /* antd 默认按下那一刻描品牌蓝边（T-0901） */
      defaultActiveColor: palette.ink,
    },
    /* 输入框的白底 + --field-line、悬停 --field-line-hover、聚焦 --focus-ring、报错 --error-ring 都在 globals.css「输入框、搜索框」那段
       （D1 · 设计语言 11-21），这里保持 antd 原值 */
    Input: { activeShadow: `0 0 0 3px ${alpha(palette.brand, 0.14)}` },
    Statistic: { contentFontSize: 26, titleFontSize: 13 },
    Tabs: { titleFontSize: 14, horizontalItemPadding: "10px 0", inkBarColor: palette.ink, itemSelectedColor: palette.ink, itemHoverColor: palette.ink },
    /* 未选中那几段的字用次一级正文 inkSoft（照苹果分段控件：没选中的字也是正文色，选中靠白滑块区分）。
       默认 colorTextLabel = textMuted，压在 hover 灰轨道上比正文色浅太多；
       inkSoft #424245 是 8.49:1。暗黑在 antd-dark.css 同一条里跟着换 */
    Segmented: { trackPadding: 2, trackBg: palette.hover, itemColor: palette.inkSoft },
    Tag: { fontSizeSM: 12, borderRadiusSM: 999 },
    Modal: { titleFontSize: 16, borderRadiusLG: 16 },
    Drawer: { borderRadiusLG: 16 },
    Popover: { borderRadiusLG: 16 },
    Form: { labelFontSize: 13, verticalLabelPadding: "0 0 4px", labelColor: palette.textMuted },
    Breadcrumb: { fontSize: 13 },
    Dropdown: { borderRadiusLG: 16 },
    Select: { optionSelectedBg: palette.brandBg, borderRadiusLG: 16 },
    Alert: { borderRadiusLG: 10 },
    /* 方案 C（12-07）：悬停提示不要黑底——白底、正文色字；磨砂和柔影在 globals.css */
    Tooltip: { colorBgSpotlight: palette.panel, colorTextLightSolid: palette.ink },
  },
};

/** 老电脑轻量显示用的那套：只差动效时长（components/AntdConfig.tsx 在浏览器端换上） */
export const 轻量主题: ThemeConfig = { ...themeConfig, token: { ...themeConfig.token, ...antd动效老机 } };
