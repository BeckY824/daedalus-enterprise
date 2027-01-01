/**
 * 消息「要处理」里财务板块的几类（T-1593）：取消的单要作废发票、要登记退款，请重传合同，退款被财务退回；
 * 另给「等财务放行」「请备货」收重：同一张发货单只留本人最新那条。只读；这一页真有哪类才查哪类
 */
import { 查通知 } from "@/lib/pack-write/notice";
import { 读项目, 读附件 } from "@/lib/pack-read";
import { 包库 } from "@/lib/pack-db";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 已取消项目 } from "@/lib/project/finance-board/states";
import { 能办 } from "@/lib/enterprise/finance-people";
import { 读组织 } from "@/lib/enterprise/org";
import type { 消息现况 } from "@/lib/enterprise/notice-live";
import type { 现况条 } from "@/lib/enterprise/notice-live-ship";

const prisma = 包库("财务");

export const 财务事键式: readonly (readonly [string, RegExp])[] = [
  ["取消票", /^cancel-invoice:([^:]+):(.+)$/],
  ["取消退", /^cancel-refund:([^:]+):(.+)$/],
  ["重传合同", /^contract-reupload:([^:]+):(\d+)$/],
  ["退款退回", /^refund-return:([^:]+)$/],
];

const 只看: 消息现况 = { 态: "只看" };
const 要办: 消息现况 = { 态: "要办" };
const 已办 = (话: string): 消息现况 => ({ 态: "已办", 话 });

export async function 财务事现况(me: { id: string; role: string }, 条们: (事: string) => 现况条[]): Promise<Map<string, 消息现况>> {
  const 出 = new Map<string, 消息现况>();
  const [票, 退, 传, 回] = ["取消票", "取消退", "重传合同", "退款退回"].map(条们);
  if (![票, 退, 传, 回].some((x) => x.length)) return 出;
  const 件们 = (们: 现况条[]) => [...new Set(们.map((x) => x.件))];
  const 退款 = new Map((await 分段查(件们(回), (段) => prisma.entRefund.findMany({ where: { id: { in: 段 } }, select: { id: true, projectId: true, status: true, byUserId: true, createdAt: true } }))).map((r) => [r.id, r]));
  const 项ids = [...new Set([...件们(票), ...件们(退), ...件们(传), ...[...退款.values()].map((r) => r.projectId)])];
  const 项 = new Map((await 看全部(() => 分段查(项ids, (段) => 读项目("财务").project.findMany({ where: { id: { in: 段 } }, select: { id: true, ownerId: true, result: true, exceptionCategoryId: true, pooledAt: true, deletedAt: true } })))).map((p) => [p.id, p]));

  if (票.length || 退.length) {
    const 核 = new Set((await 分段查([...件们(票), ...件们(退)], (段) => prisma.entProjectFinance.findMany({ where: { projectId: { in: 段 }, cancelStatus: "已核" }, select: { projectId: true } }))).map((f) => f.projectId));
    const 财 = 票.length > 0 && 能办("财务", me, await 读组织());
    // 差额变了、没了，键会被改成带「:过:」（cancel-tell.ts 旧的标读）
    const 还欠 = (x: 现况条) => { const p = 项.get(x.件); return !x.键.includes(":过:") && !!p && !p.deletedAt && 已取消项目(p) && 核.has(x.件); };
    for (const x of 票) 出.set(x.id, !还欠(x) ? 已办("已处理") : 财 ? 要办 : 只看);
    for (const x of 退) 出.set(x.id, !还欠(x) ? 已办("已处理") : 项.get(x.件)!.ownerId === me.id ? 要办 : 已办("已转走"));
  }

  if (传.length) {
    // 请重传以后又传过合同件 = 办过了，同合同补充卡（contract-extra-db.ts 传过了）
    const 件 = await 看全部(() => 分段查(件们(传), (段) => 读附件("财务").attachment.findMany({ where: { projectId: { in: 段 }, tag: "合同" }, select: { projectId: true, createdAt: true } })));
    const 新 = await 最新的(me.id, 传.map((x) => `contract-reupload:${x.件}:`));
    for (const x of 传) {
      const p = 项.get(x.件);
      if (!p || p.deletedAt || p.pooledAt || 件.some((a) => a.projectId === x.件 && a.createdAt.getTime() > Number(x.二))) 出.set(x.id, 已办("已处理"));
      else if (p.ownerId !== me.id) 出.set(x.id, 已办("已转走"));
      else 出.set(x.id, 新.get(`contract-reupload:${x.件}:`) !== x.id ? 已办("已处理") : 已取消项目(p) ? 只看 : 要办); // 取消了财务仍能请重传，不收掉、也不催
    }
  }

  if (回.length) {
    const 后 = await 分段查([...new Set([...退款.values()].map((r) => r.projectId))], (段) => prisma.entRefund.findMany({ where: { projectId: { in: 段 } }, select: { projectId: true, createdAt: true } }));
    for (const x of 回) {
      const r = 退款.get(x.件), p = r && 项.get(r.projectId);
      // 不一定还要退：看过就算，不一直挂着
      if (!r || !p || p.deletedAt || p.pooledAt || x.读 || 后.some((y) => y.projectId === r.projectId && y.createdAt > r.createdAt)) 出.set(x.id, 已办("已处理"));
      else 出.set(x.id, p.ownerId === me.id ? 要办 : 只看);
    }
  }
  return 出;
}

/** 这几个键头下，本人最新那条消息的 id */
async function 最新的(meId: string, 头们: readonly string[]): Promise<Map<string, string>> {
  const 出 = new Map<string, string>();
  const 要 = [...new Set(头们)];
  for (let i = 0; i < 要.length; i += 50) {
    const 段 = 要.slice(i, i + 50);
    if (!段.length) break;
    const 行 = await 查通知("财务", prisma, { where: { userId: meId, OR: 段.map((头) => ({ dedupeKey: { startsWith: 头 } })) }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true, dedupeKey: true } });
    for (const n of 行) { const 头 = 段.find((h) => n.dedupeKey.startsWith(h)); if (头) 出.set(头, n.id); }
  }
  return 出;
}

/** 还算要办的发货单消息里，同一单有更新一条的 = 旧的（改了货重新送、重新备） */
export async function 发货旧的(meId: string, 要办的: readonly 现况条[], 键头们: readonly string[]): Promise<string[]> {
  if (!要办的.length) return [];
  const 新 = await 最新的(meId, 要办的.flatMap((x) => 键头们.map((h) => `${h}:${x.件}`)));
  const 建 = new Map((await 分段查([...new Set(新.values())], (段) => 查通知("财务", prisma, { where: { id: { in: 段 } }, select: { id: true, createdAt: true } }))).map((n) => [n.id, n.createdAt.getTime()]));
  return 要办的.filter((x) => 键头们.some((h) => { const id = 新.get(`${h}:${x.件}`); return !!id && id !== x.id && (建.get(id) ?? 0) > x.建.getTime(); })).map((x) => x.id);
}
