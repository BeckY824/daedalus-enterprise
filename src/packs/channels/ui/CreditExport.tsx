"use client";

/** 归属名单的「导出」（T-1629）：导筛选后的全部行。行由服务端按键重新取一遍（只有这位看得到的字），导一次记一行导出日志 */
import { useState } from "react";
import { App, Button } from "antd";
import { WhyOff } from "@/components/SchemeC";
import { 视图外部话 } from "@/lib/biz-core/view-as-words";
import { beijingDay } from "@/lib/business-clock";
import { 合计文字 } from "@/lib/currency";
import { 写xlsx } from "@/lib/xlsx-write";
import type { exportChannelCredits } from "@/packs/channels/ui/credit-actions";
import type { 归属显示行 } from "@/packs/channels/lib/credit-list";

export type 导动作 = typeof exportChannelCredits;
const 表头 = ["种类", "客户", "项目", "归谁", "日期", "成交金额", "该给", "确认", "理由"] as const;
const 钱字 = (们: { 币种: string; 数: number }[] | null) => (们?.length ? 合计文字(们.map((x) => ({ 币种: x.币种, 合计: x.数 }))) : "");
const 确认字 = (r: 归属显示行) => (r.确认 ? (r.确认.ok ? "已算" : `不算${r.确认.note ? `：${r.确认.note}` : ""}`) : r.要市场管理确认 ? "待确认" : "");

export const 成格 = (r: 归属显示行): string[] => [
  r.种类, r.customerId ? (r.客户名 ?? "") : "你看不到这位客户", r.customerId ? (r.项目名 ?? "") : "", r.给名 ?? "由部门分配",
  beijingDay(new Date(r.时刻)), 钱字(r.金额), 钱字(r.该给), 确认字(r), [r.理由, r.提示].filter(Boolean).join("；"),
];

export default function CreditExport({ 键们, 导, 视图中 }: { 键们: string[]; 导: 导动作; 视图中: boolean }) {
  const { message } = App.useApp();
  const [忙, set忙] = useState(false);
  async function 点() {
    set忙(true);
    try {
      const r = await 导(键们).catch(() => ({ ok: false as const, error: "导出没能完成，请重试" }));
      if (!r.ok) return void message.error(r.error);
      const bytes = 写xlsx([{ 名: "渠道归属", 表头, 行: r.行.map(成格), 列宽: [10, 28, 28, 14, 12, 18, 18, 24, 36] }]);
      const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = "渠道归属.xlsx";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
      if (r.没了) message.warning(`已导出 ${r.行.length} 行，另有 ${r.没了} 行名单上已经变了，刷新后再看`);
      else message.success(`已导出 ${r.行.length} 行`);
    } finally {
      set忙(false);
    }
  }
  return <WhyOff why={视图中 && 视图外部话}><Button onClick={() => void 点()} loading={忙} disabled={视图中}>导出</Button></WhyOff>;
}
