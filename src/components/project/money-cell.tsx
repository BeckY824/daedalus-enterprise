"use client";

/**
 * 项目卡上就地改的钱格（金额、定金金额、合同金额）：编辑器 + 存之前那道关。
 * 从 ProjectDetail 拆出来（11-20 审查）：UI 测试要拿真的 .proj-inline-money 配 ProjectInlineField 测「空格子敲『约5万』要有提示」。
 */
import { Fragment } from "react";
import { Select } from "antd";
import AmountInput, { 金额框挡住话, 金额认不出 } from "@/components/AmountInput";
import { 币种选项 } from "@/lib/currency";
import { 钱格改动, type 钱格值 } from "@/lib/project-core/inline-edit";
import type { 编辑器参数 } from "./ProjectInlineField";

/**
 * 各钱格框里最近敲的原文（AmountInput 的 on原文 报上来）：存的时候配旁边选的币种说清是认不出还是币种对不上（审查 11-20 第二轮）。
 * 只在交上来的数是 NaN 时读——NaN 只能是这一格这回敲出来的（草稿不带 NaN），所以留着上一回的字不碍事
 */
const 钱格原文 = new Map<string, string>();

/** 就地改：一格钱（数 + 币种），窄卡上折成两行不溢出。金额框按旁边选的币种核字里写的记号（「5000元」配美元说对不上） */
export function 钱编辑器(名: string) {
  return function 编辑钱({ 草稿, set草稿, 忙 }: 编辑器参数<钱格值>) {
    return (
      <div className="proj-inline-money">
        <AmountInput aria-label={名} autoFocus min={0} max={1e12} precision={2} disabled={忙} currency={草稿.币} on原文={(s) => 钱格原文.set(名, s)} value={草稿.数} onChange={(v) => set草稿({ ...草稿, 数: v })} />
        <Select aria-label={`${名}币种`} showSearch optionFilterProp="label" disabled={忙} value={草稿.币} options={币种选项()} onChange={(v: string) => set草稿({ ...草稿, 币: v })} />
      </div>
    );
  };
}

/** 居间费、其他费用（E-628）：只有金额框，币种固定跟合同金额（旁边不放币种下拉） */
export function 费编辑器(名: string, 币: string) {
  return function 编辑费({ 草稿, set草稿, 忙 }: 编辑器参数<钱格值>) {
    return (
      <div className="proj-inline-money">
        <AmountInput aria-label={名} autoFocus min={0} max={1e12} precision={2} disabled={忙} currency={币} on原文={(s) => 钱格原文.set(名, s)} value={草稿.数} onChange={(v) => set草稿({ ...草稿, 数: v })} />
      </div>
    );
  };
}

/** 钱格就地改的 存：框里敲了认不出的字（AmountInput 交 NaN）不交，框不收、就地说为什么（币种记号对不上就说对不上）；认得出的交给 存项目项（编辑项目） */
export function 钱格存法(存项目项: (patch: ReturnType<typeof 钱格改动>) => Promise<string | null>) {
  return async (格: "金额" | "定金金额" | "合同金额" | "居间费" | "其他费用", v: 钱格值): Promise<string | null> =>
    金额认不出(v.数) ? 金额框挡住话(钱格原文.get(格), v.币) : 存项目项(钱格改动(格, v));
}

/** 按名字存的钱格（自定义费用字段）：框里敲了认不出的字就挡住、返回一句说为什么；认得出返回 null */
export const 钱格挡话 = (名: string, v: 钱格值): string | null => (金额认不出(v.数) ? 金额框挡住话(钱格原文.get(名), v.币) : null);

/**
 * 设计语言 D5 · M10-b：金额不用省略号截断——几种币用「 · 」连，放不下就在「 · 」处换到下一行，每段数字本身不拆（.proj-money-seg nowrap）
 */
export function 钱字(话: string) {
  return (
    <span className="proj-money">
      {话.split(" · ").map((段, i) => <Fragment key={i}>{i > 0 && " · "}<span className="proj-money-seg">{段}</span></Fragment>)}
    </span>
  );
}
