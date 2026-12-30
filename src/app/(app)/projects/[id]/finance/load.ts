/**
 * 项目页财务板块的读取口（T-1056）。load.ts 只调 读财务挂载 一次，后面各单在这里加自己的一行，不用再碰 load.ts。
 * 加一张卡：在自己那行注释下面写「名: 读法」（读法放 lib/project/finance-board/<名>-db.ts），再到 FinanceSlots.tsx 同名注释下摆卡片。
 * 看不看得到由各读法自己在服务端判，看不到就回 null：这里不下发它，也别把金额发下去再靠界面藏。
 */
import { 包库 } from "@/lib/pack-db";
import { 方案敲定老单 } from "@/lib/project/finance-board/order-age-db";
import { 页面财务等待 } from "@/lib/project/finance-required-db";
import { 财务板块开着 } from "@/lib/project/finance-board/switch";
import { 丢单要财务确认, 取消要财务确认, 取消前没发批数 } from "@/lib/project/finance-board/cancel-pending";
import { 读合同变更卡 } from "@/lib/project/finance-board/contract-change-read";
import { 读建议价 } from "@/lib/project/finance-board/price-db";
import { 读回款归份 } from "@/lib/project/finance-board/pay-part-db";
import { 读开票卡 } from "@/lib/project/finance-board/invoice-ask-db";
import { 读发货进度 } from "@/lib/project/finance-board/ship-steps";
import { 读合同补充卡 } from "@/lib/project/finance-board/contract-extra-db";
import { 读付款阶段卡 } from "@/lib/project/finance-board/stage-card";
import { 读平台单卡 } from "@/lib/project/finance-board/platform-card";
import { 读退款卡 } from "@/lib/project/finance-board/refund-card";
import { 读发货卡 } from "@/lib/project/finance-board/shipment-card";
import { 在财务名单 } from "@/lib/project/finance-board/people";
import type { 财务步 } from "@/lib/project/finance-required";
import type { SessionUser } from "@/lib/auth";

const prisma = 包库("财务");

type 等待 = { 步: 财务步; 缺: string[]; 等谁: string[] };
export type 卡上下文 = { me: SessionUser; 规则: Parameters<typeof 页面财务等待>[0]; org: Parameters<typeof 页面财务等待>[1]; p: Parameters<typeof 页面财务等待>[2] & { customerId: string } };

const 读卡们 = {
  // —— 发货进度 ——
  发货进度: (x: 卡上下文) => 读发货进度(x.me, x.p.id),
  // —— 建议成交价 ——
  // 看不了价、也没附过同意的人不摆卡
  建议成交价: async (x: 卡上下文) => {
    const r = await 读建议价(x.me, x.p.id);
    return r && (r.能看 || r.已附同意 || r.话) ? r : null;
  },
  // —— 合同变更 ——
  合同变更: 读合同变更卡,
  // —— 合同补充 ——
  合同补充: (x: 卡上下文) => 读合同补充卡(x.me, x.p.id),
  // —— 付款阶段 ——
  付款阶段: (x: 卡上下文) => 读付款阶段卡(x.me, x.p.id),
  // —— 开票申请 ——
  开票申请: (x: 卡上下文) => 读开票卡(x.me, x.p.id),
  // —— 回款归哪样 ——
  回款归份: (x: 卡上下文) => 读回款归份(x.me, x.p.id),
  // —— 平台单 ——
  平台单: (x: 卡上下文) => 读平台单卡(x.me, x.p.id),
  // —— 退款 ——
  退款: (x: 卡上下文) => 读退款卡(x.me, x.p.id),
  // —— 发货 ——
  发货: (x: 卡上下文) => 读发货卡(x.me, x.p.id),
} satisfies Record<string, (x: 卡上下文) => Promise<object | null>>;

type 读法们 = typeof 读卡们;
export type 财务板块数据 = { /** 看的人在财务名单里：合同、发票、回款提前，财务的事算他的待办（T-1482） */ 在财务名单?: true; /** 打开前就停在方案敲定、建议成交价还没填（看得见价的人才给） */ 建议价提醒?: true; /** 这单转纠纷取消 / 作废后要财务确认留下多少 */ 取消要核?: true; /** 还没发出的发货批数，0 不带（取消框里先说，T-1526） */ 没发批数?: number; /** 这单点丢单后要财务核留下多少（有到账） */ 丢单要核?: true; /** 两道拦设成只提醒时，这一步还差什么 */ 提醒?: 等待; 卡: { [K in keyof 读法们]?: 读法们[K] extends (x: 卡上下文) => Promise<infer R> ? NonNullable<R> : never } };

/** 总开关关着：只有原来的 财务等待，不多查、不多带字段 */
export async function 读财务挂载(x: 卡上下文): Promise<{ 财务等待?: 等待; 财务板块?: 财务板块数据 }> {
  const r = await 页面财务等待(x.规则, x.org, x.p);
  const 等 = r ? { 步: r.步, 缺: r.缺, 等谁: r.等谁, ...(r.老单 ? { 老单: r.老单 } : {}) } : null;
  const 拦着 = 等 && !r?.只提醒 ? { 财务等待: 等 } : {};
  if (!财务板块开着()) return 拦着;
  const 卡 = (await Promise.all(Object.entries(读卡们 as Record<string, (x: 卡上下文) => Promise<object | null>>).map(async ([名, 读]) => [名, await 读(x)] as const))).filter(([, v]) => v);
  const 价卡 = (卡.find(([名]) => 名 === "建议成交价")?.[1] ?? null) as { 能看: boolean; 价?: object | null; 话?: string } | null;
  const 催价 = !x.p.result && !!价卡?.能看 && !价卡.价 && !价卡.话 && await 方案敲定老单(x.p.id, prisma);
  const 要核 = await 取消要财务确认(x.p.id);
  const 丢要核 = !x.p.result && await 丢单要财务确认(x.p.id);
  const 没发 = await 取消前没发批数(x.p.id);
  return { ...拦着, 财务板块: { ...(没发 ? { 没发批数: 没发 } : {}), ...(在财务名单(x.me.id, x.org) ? { 在财务名单: true as const } : {}), ...(要核 ? { 取消要核: true as const } : {}), ...(丢要核 ? { 丢单要核: true as const } : {}), ...(等 && r?.只提醒 ? { 提醒: 等 } : {}), ...(催价 ? { 建议价提醒: true as const } : {}), 卡: Object.fromEntries(卡) as 财务板块数据["卡"] } };
}
