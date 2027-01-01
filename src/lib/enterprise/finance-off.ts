/**
 * 财务板块关着时，打开期间发的财务消息里「关着就办不了」的那些（T-1259）：不算要处理、不计红数，全部里照样看得到。
 * 只在读的时候判，不改库里的行；再打开就照原样算。
 * 到账确认认「财务确认」、结算确认认「财务管理」：这两件板块关着、各自开关开着时项目页上还能办，不收。提成底价、待判定和财务板块无关，不收。
 */
import type { Prisma } from "@/generated/prisma";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 结算开着 } from "@/lib/project-core/settle-switch";
import { 凭证开着 } from "@/lib/project-core/proof-switch";

import { 财务关着话 } from "./notice-category";
export { 财务关着话 };

/** 去重键开头：开票、退款、平台到账、取消、发货、底价、没人能办财务的告知 */
const 板块键头 = ["invoice-ask:", "invoice-ask-return:", "invoice-ask-taken:", "refund-new:", "refund-return:", "refund-voided:", "plat-pay:", "pay-backlog:", "cancel-todo:", "cancel-invoice:", "cancel-refund:", "contract-reupload:", "ship-ask:", "ship-ready-ask:", "ship-goods:", "ship-reready:", "ship-admin:", "ship-stop:", "ship-resume:", "price-need:", "price-ask:", "price-rate:", "fin-none:", "ship-returned:", "ship-return-undone:"];
/** 开头对、中间还要带这几个字的：合同变更只收还等人审的两种和同意后等传签好件的（T-1716）；放行后只收告诉发运、生产那两种岗位消息，告诉负责人的结果不收 */
const 头带字 = [["contract-change:", ":待审:"], ["contract-change:", ":待重审:"], ["contract-change:", ":已同意:"], ["ship-verdict:", ":岗"]] as const;
/** 财务催办（款项到期、催验收、发货临近、等处理）整类 */
const 催办种类 = "财务提醒";

const 此刻键头 = () => [...板块键头, ...(凭证开着() ? [] : ["pay-confirm:"]), ...(结算开着() ? [] : ["settle-todo:"])];

export function 关着办不了(r: { dedupeKey: string; kind?: string }): boolean {
  if (财务板块开着()) return false;
  const k = r.dedupeKey;
  return r.kind === 催办种类 || 此刻键头().some((p) => k.startsWith(p)) || 头带字.some(([头, 字]) => k.startsWith(头) && k.includes(字));
}

const 条件们 = (): Prisma.EntNoticeWhereInput[] => [
  { kind: 催办种类 },
  ...此刻键头().map((p) => ({ dedupeKey: { startsWith: p } })),
  ...头带字.map(([头, 字]) => ({ AND: [{ dedupeKey: { startsWith: 头 } }, { dedupeKey: { contains: 字 } }] })),
];
/** 上面那条判定的查库写法：数未读时排掉 / 单独数出来。板块开着回 null */
export const 办不了条件 = (们 = 条件们()): Prisma.EntNoticeWhereInput | null => {
  if (财务板块开着()) return null;
  return 们.length ? { OR: 们 } : { id: { in: [] } };
};
export const 数得进红数 = (): Prisma.EntNoticeWhereInput => { const c = 办不了条件(); return c ? { NOT: c } : {}; };

/** 同一判定的裸 SQL（左栏角标一句数用）：接在 WHERE 后面 */
export function 数得进红数SQL(): { sql: string; 参: string[] } {
  if (财务板块开着()) return { sql: "", 参: [] };
  const 头 = 此刻键头();
  const 段 = [`"kind" = ?`, ...头.map(() => `"dedupeKey" LIKE ?`), ...头带字.map(() => `"dedupeKey" LIKE ?`)];
  return { sql: ` AND NOT (${段.join(" OR ")})`, 参: [催办种类, ...头.map((p) => `${p}%`), ...头带字.map(([头, 字]) => `${头}%${字}%`)] };
}
