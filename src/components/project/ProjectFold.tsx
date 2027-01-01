"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { Button, Dropdown, Space, Tooltip } from "antd";
import { MoreOutlined } from "@/components/icons";
import { WhyOff } from "@/components/SchemeC";
import { useLocalPref } from "@/lib/local-pref";

/**
 * 企业版项目详情的模块壳（11-01 用户：「页面各模块采用可展开/收起的瀑布流布局……各功能模块采用插件化设计，便于后续独立优化调整」
 * 「收起按钮，放在整个模块的上方的最右边。且换一个图标」）。
 * 任何一张卡（自己带 Card 的组件也行）包一层就能收起：卡头最右一颗圆角小按钮，开着箭头朝上、收着朝下；收起只藏卡身、留卡头。
 * 模块自己的按钮照旧摆在卡头 extra 里，这颗按钮挨在它们右边（globals.css .proj-fold）。
 * 开 / set开 不传 = 自己记着（默认开；给了 id 就记在这台机器上，下次进来还是人上次收 / 展的样子，丢了回默认，12-14）；沟通、卡点要跟搜索联动，由页面管。锁开 = 搜索时都摊开、按钮灰着。
 *
 * 11-12 用户「模块内的按钮格式保持一致，都以完成节点为参照」：连体 = 不摆那颗独立的收起钮，
 * 由卡头里的 FoldSplit（左半主动作、右半收起 / 展开）接手，见下面
 */
/** 一块的收起 / 展开记在这台机器上（键 = 落点 id；没记过 = 默认）。沟通、卡点由页面管（要跟搜索联动），也走这一条 */
export function useFoldMemo(id: string | undefined, 默认开: boolean): [boolean, (v: boolean) => void] {
  const [记, 记下] = useLocalPref<boolean | null>(`fold:${id ?? "-"}`, null);
  const [内开, set内开] = useState(默认开);
  return id ? [记 ?? 默认开, 记下] : [内开, set内开];
}

type 折叠态 = { 摊开: boolean; 锁开: boolean; 名: string; 控制?: string; 切: () => void };
const 折叠上下文 = createContext<折叠态 | null>(null);

/** 卡头的钮把表单开在卡身里（「＋ 关联」）时用：这张卡收着就先展开，不然点了什么也看不到。不在折叠壳里 = 什么都不做 */
export function useUnfold(): () => void {
  const 折 = useContext(折叠上下文);
  return () => { if (折 && !折.摊开) 折.切(); };
}

/** 点的是这张卡自己的卡头，且不是里面的按钮、链接、输入框（弹层挂在 body 上，React 冒泡会过来，靠 contains 排掉） */
function 点在卡头空处(点: Element, 壳: Element): boolean {
  const 头 = 点.closest(".ant-card-head");
  return !!头 && 壳.contains(头) && 头.closest(".proj-fold") === 壳 && !点.closest("button, a, input, textarea, select, label, [role=button], [role=menuitem], .ant-select");
}

export function ProjectFold({ id, 名, 开: 外开, set开: 外set开, 默认开 = true, 锁开 = false, 控制, 连体 = false, children }: {
  /** 落点 id（如 #project-follow）挂在这层壳上 */
  id?: string;
  名: string;
  开?: boolean;
  set开?: (v: boolean) => void;
  默认开?: boolean;
  锁开?: boolean;
  /** 卡身的 id（aria-controls） */
  控制?: string;
  /** 收起 / 展开并进卡头的连体按钮（FoldSplit）右半，不摆独立的那颗 */
  连体?: boolean;
  children: ReactNode;
}) {
  const [内开, set内开] = useFoldMemo(id, 默认开);
  /** 人点过收起 / 展开才放高度动画（dt.fold）：首屏、搜索联动摊开不动，免得一进页面每张卡都从 0 长出来 */
  const [点过, set点过] = useState(false);
  const 开 = 外开 ?? 内开;
  const 存开 = 外set开 ?? set内开;
  const set开 = (v: boolean) => { set点过(true); 存开(v); };
  const 摊开 = 开 || 锁开;
  return (
    <折叠上下文.Provider value={{ 摊开, 锁开, 名, 控制, 切: () => set开(!开) }}>
      {/* 收着时点卡头空白处、标题也展开（T-1619：只有小箭头能点，看着像打不开）；点到卡头里的按钮、链接、输入框照旧各办各的。键盘走小箭头 */}
      <div
        id={id}
        className={`proj-fold${摊开 ? "" : " is-closed"}${连体 ? " has-split" : ""}${点过 ? " fold-anim" : ""}`}
        onClick={摊开 ? undefined : (e) => { if (!window.getSelection()?.toString() && 点在卡头空处(e.target as Element, e.currentTarget)) set开(true); /* 在标题上拖选文字不算点 */ }}
      >
        {children}
        {!连体 && (
          <button
            type="button"
            className="proj-fold-btn"
            aria-expanded={摊开}
            aria-controls={控制}
            aria-label={`${摊开 ? "收起" : "展开"}${名}`}
            title={锁开 ? "搜索时都摊开" : 摊开 ? "收起" : "展开"}
            disabled={锁开}
            onClick={() => set开(!开)}
          >
            {连体箭头}
          </button>
        )}
      </div>
    </折叠上下文.Provider>
  );
}

/**
 * 模块卡头「标题（计数）」（卡片改进 11-23）：计数拆成单独一段，标题 15 · 600 一行省略、计数 13 灰常规字重不省略（globals.css .mod-t）；
 * 没挂这几条样式的地方两段照旧连成一串、和原来一字不差。标题被截了悬停看全文走全站的 TruncTip（不另挂 title，免得叠两层提示）
 */
export function 计数题(名: string, 数: ReactNode) {
  return (
    <span className="mod-t">
      <span className="mod-t-n">{名}</span><span className="mod-cnt">（{数}）</span>
    </span>
  );
}

/** 连体按钮右半的箭头：收起钮和「完成节点 ▾」同一个图标、同一个大小 */
export const 连体箭头 = (
  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden focusable="false">
    <path d="M4 6.5 8 10.5 12 6.5" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/**
 * 连体按钮的色调（11-12 先这样定，改成全部同色只改这一处）：
 *   success = 完成节点（绿底白字，ProjectDetail 进程钮，样式 .proj-done-btn）
 *   brand   = 品牌蓝实心（新建沟通，它本来就是卡头主按钮）
 *   plain   = 同外形的描边款（新建待办、新建卡点）
 */
export type 连体色 = "success" | "brand" | "plain";
export const 模块钮色: Record<"沟通" | "待办" | "卡点", 连体色> = { 沟通: "brand", 待办: "plain", 卡点: "plain" };

/** 左半主动作：灰着时写原因（悬停看），点不了但右半照样能收起；键 = 客户详情按哪个键等于点它（useDetailKeys），悬停带上键名 */
export type 连体主钮 = { 字: string; onClick: () => void; disabled?: boolean; 原因?: string; testid?: string; 主快捷?: boolean; 键?: "C" | "T" };

/** 客户详情里能用键点的按钮挂这几个属性（C 记沟通、T 建待办，useDetailKeys 认 data-detail-key）；灰着、另有原因提示的不给字 */
export const 键属性 = (键: "C" | "T", 字?: string) => ({ "data-detail-key": 键, "aria-keyshortcuts": 键, title: 字 && `${字}（${键}）` });

/**
 * 模块卡头的连体按钮（外形照「完成节点」：左半主动作 + 右半一个小箭头），右半是这个模块的收起 / 展开（ProjectFold 连体）。
 * 更多 = 同一块的次要动作（T-0838），收进主钮右边一格「⋯」下拉，窄屏也不挤；空的不摆。
 * 左半没有可用动作（只读、没权限）就只剩右半那颗，外形不变。只能放在 <ProjectFold 连体> 里面
 */
export function FoldSplit({ 主, 色 = "plain", 更多 }: { 主?: 连体主钮 | null; 色?: 连体色; 更多?: 连体主钮[] }) {
  const 折 = useContext(折叠上下文);
  if (!折) return null;
  const 型 = 色 === "brand" ? "primary" as const : undefined;
  const 类 = 色 === "success" ? "proj-done-btn" : undefined;
  const 收展话 = 折.锁开 ? "搜索时都摊开" : 折.摊开 ? "收起" : "展开";
  const 左 = 主 && (
    <Button
      type={型}
      className={类}
      disabled={!!主.disabled || !!主.原因}
      onClick={主.onClick}
      data-testid={主.testid}
      {...(主.主快捷 ? { "data-cmd-new": "" } : {})}
      {...(主.键 ? 键属性(主.键, 主.原因 ? undefined : 主.字) : {})}
    >
      {主.字}
    </Button>
  );
  return (
    <Space.Compact className={`split-btn split-${色}${主 ? "" : " split-solo"}${更多?.length ? " split-more" : ""}`}>
      {左 && (主!.原因 ? <WhyOff why={主!.原因} className="proj-stage-tip">{左}</WhyOff> : 左)}
      {!!更多?.length && (
        <Dropdown trigger={["click"]} placement="bottomRight" menu={{ items: 更多.map((x, i) => ({ key: String(i), label: <span data-testid={x.testid}>{x.字}</span>, disabled: !!x.disabled, onClick: x.onClick })) }}>
          <Button type={型} className="split-caret" icon={<MoreOutlined />} aria-label="更多沟通操作" />
        </Dropdown>
      )}
      {/* 右半是收起 / 展开，不是菜单（P-界面-22 ⑥ 保留连体）：悬停给一句「收起 / 展开」（D4 · M9-a），原来只有浏览器自带的 title */}
      <Tooltip title={收展话}>
        <Button
          type={型}
          className={`split-caret${类 ? ` ${类}` : ""}`}
          icon={连体箭头}
          aria-expanded={折.摊开}
          aria-controls={折.控制}
          aria-label={`${折.摊开 ? "收起" : "展开"}${折.名}`}
          disabled={折.锁开}
          onClick={折.切}
        />
      </Tooltip>
    </Space.Compact>
  );
}
