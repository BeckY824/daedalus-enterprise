"use client";

import { useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { useSettingsNote } from "@/components/settings/InlineNote";
import { 动作出错话 } from "@/lib/stale-deploy";

import { type CSSProperties } from "react";
import { 企业版字典 } from "@/lib/project-core/stage-dict";

export type 字典项 = { id: string; name: string; active: boolean; 用的人: number; /** 系统用：有逻辑跟着走的项，写原因；只能改显示名、不能停用（合同状态 / 备货状态，4.1） */ 系统用?: string };
export type 存结果 = { ok: boolean; error?: string };
export type 结果<T extends 存结果 = 存结果> = Promise<T>;

/** 一张卡的忙和跑（父组件按卡分键，ProjectSettingsTab 里 卡()） */
export type 卡忙 = { 忙: boolean; 跑: (f: () => 结果, 成了?: string) => Promise<boolean>; 存: 存法 };
/** 保存键的「做」：成没成交给 SaveButton 显示在按钮里；弹窗等也要写了就地提示时传 成了 */
export type 存法 = <T extends 存结果>(f: () => 结果<T>, 成了?: string | ((r: T) => string | undefined)) => Promise<T | { ok: false; error: string }>;

export const 节点们 = 企业版字典.节点们;
export const 默认天数 = 企业版字典.默认超时天数;

/**
 * 后售培育（P-界面-63、M-节点-10）：不是单独的节点，是潜客培育的显示名，超时天数、必填都用潜客培育这一格。
 * 阶段标题后面说一句（节点那格只有 96px，写在格里会被省略号吃掉），管理员找得到后售培育的配置在哪
 */
export const 含后售注样: CSSProperties = { fontWeight: 400, marginInlineStart: 8 };
export const 含后售注 = <span className="muted" style={含后售注样} title="客户名下已有订单阶段或交付结清的项目时，潜客培育显示成后售培育，配置同这一格">· 潜客培育含后售培育</span>;

/**
 * 项目设置的几张卡分在几段里，忙按键在各段之间共用（持有上限、超时回收、节点推进、阶段存的是同一份组织规则）
 */
let 忙表: Readonly<Record<string, number>> = {};
const 听着 = new Set<() => void>();
const 订阅忙 = (f: () => void) => { 听着.add(f); return () => { 听着.delete(f); }; };
const 记忙 = (键: string, d: 1 | -1) => { 忙表 = { ...忙表, [键]: Math.max(0, (忙表[键] ?? 0) + d) }; 听着.forEach((f) => f()); };
export function useSharedBusy() {
  return [useSyncExternalStore(订阅忙, () => 忙表, () => 忙表), 记忙] as const;
}

/** 一张卡怎么跑、怎么存、成没成写在哪。「功能开关」页上那几颗开关走同一套（T-1106） */
export function useProjectCards() {
  const router = useRouter();
  // 就地提示（PR9：不弹顶部 message）：贴这一页签底部
  const [就地, 提示条] = useSettingsNote();
  /*
    忙按卡分（原型 st.dict / st.switch「不锁整页签」）：一张卡在存，只灰这张卡；字典卡再细到每一行（DictCard 里）。
    例外：持有上限、超时回收、节点推进、阶段四张卡存的是同一份组织规则（改组织规则 读一份、合上改动、整份写回），
    两张同时存后到的会盖掉先到的，所以共用一个键「组织规则」；提成比例、按人提成同理共用「提成」。
    记的是这一键还有几个在跑（字典卡几行同时停用 / 启用，不会一个先回来就把别的放开）
  */
  const [忙们, 记一笔] = useSharedBusy();
  /** 组织规则没存上多半是别人刚改过同一格：也重取一次，点「放弃」才回得到最新值（T-1581）；动过的格各卡自己留着 */
  const 没成也重取 = (键: string) => { if (键 === "组织规则") router.refresh(); };

  const 跑 = async (键: string, f: () => 结果, 成了?: string) => {
    记一笔(键, 1);
    try {
      const r = await f();
      if (!r.ok) {
        就地.error(r.error ?? "没改成，请稍后再试");
        没成也重取(键);
      } else {
        if (成了) 就地.success(成了);
        router.refresh();
      }
      return r.ok;
    } catch (出错) {
      就地.error(动作出错话(出错, "没改成，请稍后再试"));
      return false;
    } finally {
      记一笔(键, -1);
    }
  };
  /**
   * 保存键用（原型 g.save）：成没成显示在 SaveButton 按钮里，不再写就地小条；原因回给按钮，浮在按钮上面
   */
  const 存 = async <T extends 存结果>(键: string, f: () => 结果<T>, 成了?: string | ((r: T) => string | undefined)): Promise<T | { ok: false; error: string }> => {
    记一笔(键, 1);
    try {
      const r = await f();
      if (r.ok) {
        const 话 = typeof 成了 === "function" ? 成了(r) : 成了;
        if (话) 就地.success(话);
        router.refresh();
      } else 没成也重取(键);
      return r;
    } catch (出错) {
      return { ok: false, error: 动作出错话(出错, "没改成，请稍后再试") };
    } finally {
      记一笔(键, -1);
    }
  };
  const 卡 = (键: string): 卡忙 => ({ 忙: (忙们[键] ?? 0) > 0, 跑: (f, 成了) => 跑(键, f, 成了), 存: (f, 成了) => 存(键, f, 成了) });
  return { 跑, 存, 卡, 提示条 };
}
