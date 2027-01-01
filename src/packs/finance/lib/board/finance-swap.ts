/** 财务换人（T-1741）：接手的人补上没办完的到账提醒（还是 到账待办 那条键），走掉的人手上的标已读。从不抛 */
import { 查通知, 改通知们 } from "@/lib/pack-write/notice";
import { 包库 } from "@/lib/pack-db";
import { 看全部 } from "@/lib/team-scope";
import { 分段查, 分段写 } from "@/lib/sql-chunk";
import { 读组织 } from "@/lib/enterprise/org";
import { 指定人们, 能办 } from "@/lib/enterprise/finance-people";
import { notify } from "@/lib/enterprise/notify";
import { 标这些已读 } from "@/lib/enterprise/notice-settle";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 能看的财务 } from "@/packs/finance/lib/board/finance-send";
import { 到账待办, 平台到账待办, 积压键, 等确认回款条件, 等确认批款条件 } from "@/packs/finance/lib/board/todo-notice";

const prisma = 包库("财务");
/** 一次换人超过这么多笔，合成一条 */
const 最多逐条 = 20;

type 笔 = { 键: string; 项目: string | null; 发: (给: string) => Promise<void> };

async function 没办完的(现在: Date): Promise<笔[]> {
  const 条件 = await 等确认回款条件();
  const 回款 = 条件
    ? await 看全部(() => prisma.entProjectPayment.findMany({ where: 条件, select: { id: true, projectId: true }, orderBy: { createdAt: "asc" } }))
    : [];
  const 批款 = await 看全部(() => prisma.entPlatformReceipt.findMany({ where: 等确认批款条件, select: { id: true }, orderBy: { createdAt: "asc" } }));
  // 动手换人的那位不排除：补的不是他刚记的那一笔
  return [
    ...回款.map((r): 笔 => ({ 键: `pay-confirm:${r.id}`, 项目: r.projectId, 发: (给) => 到账待办("", r.id, 现在, [给]) })),
    ...批款.map((r): 笔 => ({ 键: `plat-pay:${r.id}`, 项目: null, 发: (给) => 平台到账待办("", r.id, [给]) })),
  ];
}

/** 改名单、停用之后调（事务外）。前 = 改之前在职的财务 */
export async function 财务换人补到账(前: readonly string[], 现在: Date = new Date()): Promise<void> {
  if (!财务板块开着()) return;
  try {
    const org = await 读组织();
    const 后 = 指定人们("财务", org);
    const 新 = 后.filter((id) => !前.includes(id)), 走 = 前.filter((id) => !后.includes(id));
    for (const 人 of 走) await 标这些已读({ 前缀: ["pay-confirm:", "plat-pay:", 积压键], 人 });
    // 有人走了：留下的也补缺的（他自己记的那笔当时没发给他）
    const 收 = (走.length ? 后 : 新).filter((id) => 能办("财务", { id, role: "" }, org));
    if (!收.length) return;
    const 全部 = await 没办完的(现在);
    for (const userId of 收) {
      // 合并那条还没读：它已经代表了没办完的这些，不再逐条建
      if ((await 查通知("财务", prisma, { where: { userId, dedupeKey: 积压键, readAt: null }, select: { dedupeKey: true } })).length) continue;
      const 看得到: 笔[] = [];
      for (const x of 全部) if (!x.项目 || (await 能看的财务(org, [userId], x.项目)).length) 看得到.push(x);
      const 有 = new Set((await 分段查(看得到.map((x) => x.键), (段) => 查通知("财务", prisma, { where: { userId, dedupeKey: { in: 段 } }, select: { dedupeKey: true } }))).map((r) => r.dedupeKey));
      const 是新的 = 新.includes(userId);
      const 要给 = 是新的 ? 看得到 : 看得到.filter((x) => !有.has(x.键));
      if (要给.length > 最多逐条) {
        const title = "有多笔到账待确认"; // 不写笔数：之后确认了几笔，这条不改
        await notify([userId], { kind: "财务待办", title, link: `/invoicing?tab=${encodeURIComponent("待办")}`, key: 积压键, 不推飞书: true });
        await 改通知们("财务", prisma, { userId, dedupeKey: 积压键 }, { title, readAt: null });
        continue;
      }
      // 以前收过又标了已读的（换走又换回）：清回未读，不重复建
      if (是新的) await 分段写(要给.filter((x) => 有.has(x.键)).map((x) => x.键), (段) => 改通知们("财务", prisma, { userId, dedupeKey: { in: 段 }, readAt: { not: null } }, { readAt: null }));
      for (const x of 要给) if (!有.has(x.键)) await x.发(userId);
    }
  } catch (e) {
    console.warn("[财务换人补提醒] 没做成：", e);
  }
}


/** 撤回回款确认之后调：当时只收过合并那条（没有这笔单条）的在职财务，合并那条清回未读。从不抛 */
export async function 撤回后还合并条(paymentId: string): Promise<void> {
  if (!财务板块开着()) return;
  try {
    const 条件 = await 等确认回款条件();
    const r = 条件 && (await 看全部(() => prisma.entProjectPayment.findFirst({ where: { ...条件, id: paymentId }, select: { projectId: true } })));
    if (!r) return;
    const org = await 读组织();
    const 有单条 = new Set((await 查通知("财务", prisma, { where: { dedupeKey: `pay-confirm:${paymentId}` }, select: { userId: true } })).map((x) => x.userId));
    const 收 = 指定人们("财务", org).filter((id) => !有单条.has(id) && 能办("财务", { id, role: "" }, org));
    const 看得到 = 收.length ? await 能看的财务(org, 收, r.projectId) : [];
    await 分段写(看得到, (段) => 改通知们("财务", prisma, { userId: { in: 段 }, dedupeKey: 积压键, readAt: { not: null } }, { readAt: null }));
  } catch (e) {
    console.warn("[撤回确认后恢复合并提醒] 没做成：", e);
  }
}
