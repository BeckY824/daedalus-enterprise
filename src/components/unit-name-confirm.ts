"use client";
/**
 * 客户名看着像人名时问一次（T-0724，E-1540 第 7 题第二档）：服务端回 名称确认，这里弹框，点「这是单位名称，保存」带着那个名字再交一次。
 * 名称和简称可能都要确认，逐个问，确认过的一起带上。点「返回修改」= 原样把服务端那句回给调用方，写在格子旁边。
 */
import { 问后果 } from "@/components/dialog-host";

type 结果 = { ok: boolean; error?: string; 名称确认?: string };

export async function 问单位名再存<R extends { ok: boolean }>(做: (确认?: string[]) => Promise<R>): Promise<R> {
  let r = await 做();
  const 确认了: string[] = [];
  for (let 次 = 0; 次 < 2; 次++) {
    const { ok, error, 名称确认: 名 } = r as 结果;
    if (ok || !名 || 确认了.includes(名)) return r;
    const 是单位 = await 问后果({ 题: "客户名称请写单位", 后果: [{ 标: "核对", 话: error ?? "" }], 是: "这是单位名称，保存", 否: "返回修改", 危: false, 默认否: true, 做: async () => ({ ok: true }) });
    if (!是单位) return r;
    确认了.push(名);
    r = await 做([...确认了]);
  }
  return r;
}
