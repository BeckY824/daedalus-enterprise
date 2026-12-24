/**
 * 项目页财务板块的读取口（T-1056）。load.ts 只调 读财务挂载 一次，后面各单在这里加自己的一行，不用再碰 load.ts。
 * 加一张卡：在自己那行注释下面写「名: 读法」（读法放 lib/project/finance-board/<名>-db.ts），再到 FinanceSlots.tsx 同名注释下摆卡片。
 * 看不看得到由各读法自己在服务端判，看不到就回 null：这里不下发它，也别把金额发下去再靠界面藏。
 */
import { 页面财务等待 } from "@/lib/project/finance-required-db";
import { 财务板块开着 } from "@/lib/project/finance-board/switch";
import { 读合同变更卡 } from "@/lib/project/finance-board/contract-change-read";
import { 读建议价 } from "@/lib/project/finance-board/price-db";
import { 读开票卡 } from "@/lib/project/finance-board/invoice-ask-db";
import type { 财务步 } from "@/lib/project/finance-required";
import type { SessionUser } from "@/lib/auth";

type 等待 = { 步: 财务步; 缺: string[]; 等谁: string[] };
export type 卡上下文 = { me: SessionUser; 规则: Parameters<typeof 页面财务等待>[0]; org: Parameters<typeof 页面财务等待>[1]; p: Parameters<typeof 页面财务等待>[2] & { customerId: string } };

const 读卡们 = {
  // —— 建议成交价 ——
  // 看不了价、也没附过同意的人不摆卡
  建议成交价: async (x: 卡上下文) => {
    const r = await 读建议价(x.me, x.p.id);
    return r && (r.能看 || r.已附同意) ? r : null;
  },
  // —— 合同变更 ——
  合同变更: 读合同变更卡,
  // —— 付款阶段 ——
  // —— 开票申请 ——
  开票申请: (x: 卡上下文) => 读开票卡(x.me, x.p.id),
  // —— 平台单 ——
  // —— 退款 ——
  // —— 发货 ——
} satisfies Record<string, (x: 卡上下文) => Promise<object | null>>;

type 读法们 = typeof 读卡们;
export type 财务板块数据 = { /** 两道拦设成只提醒时，这一步还差什么 */ 提醒?: 等待; 卡: { [K in keyof 读法们]?: 读法们[K] extends (x: 卡上下文) => Promise<infer R> ? NonNullable<R> : never } };

/** 总开关关着：只有原来的 财务等待，不多查、不多带字段 */
export async function 读财务挂载(x: 卡上下文): Promise<{ 财务等待?: 等待; 财务板块?: 财务板块数据 }> {
  const r = await 页面财务等待(x.规则, x.org, x.p);
  const 等 = r ? { 步: r.步, 缺: r.缺, 等谁: r.等谁 } : null;
  const 拦着 = 等 && !r?.只提醒 ? { 财务等待: 等 } : {};
  if (!财务板块开着()) return 拦着;
  const 卡 = (await Promise.all(Object.entries(读卡们 as Record<string, (x: 卡上下文) => Promise<object | null>>).map(async ([名, 读]) => [名, await 读(x)] as const))).filter(([, v]) => v);
  return { ...拦着, 财务板块: { ...(等 && r?.只提醒 ? { 提醒: 等 } : {}), 卡: Object.fromEntries(卡) as 财务板块数据["卡"] } };
}
