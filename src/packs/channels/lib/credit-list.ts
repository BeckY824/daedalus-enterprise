/**
 * 归属名单给页面看的行（T-1629 癸）：取数不分人，这里按看的人决定露不露客户名、项目名。只读。
 */
import { createHash } from "node:crypto";
import { 读人员, 读客户, 读项目 } from "@/lib/pack-read";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 看得到的客户 } from "@/lib/biz-core/visible-customers";
import { 露客户 } from "@/lib/project-core/db";
import { 客户显名 } from "@/lib/biz-core/customer-title";
import { 公海名打码 } from "@/lib/biz-core/phone-mask";
import { 名字打码器 } from "@/lib/biz-core/name-mask";
import { getSetting } from "@/lib/settings";
import { 取归属名单, type 名单行 } from "./credit-load";
import { 奖励设置键, 认奖励设置, 该给多少 } from "./credit-pay";

export type 归属显示行 = {
  键: string;
  种类: 名单行["种类"];
  /** 看不到这位客户时客户、项目、来访、确认和金额都是 null */
  customerId: string | null;
  客户名: string | null;
  项目名: string | null;
  项目Id: string | null;
  来访Id: string | null;
  /** 只有协助奖定过才有 */
  确认: { ok: boolean; note: string | null } | null;
  /** null = 由部门分配 */
  给: string | null;
  给名: string | null;
  时刻: number;
  理由: string;
  提示: string | null;
  要市场管理确认: boolean;
  金额: 名单行["金额"];
  /** 按设置算出的该给多少；没填、看不到客户或金额的为 null */
  该给: { 币种: string; 数: number }[] | null;
};

/** 一行的稳定记号：名单多一行、少一行都不变（导出按它认行）。只给摘要，看不到客户的人也读不出是哪位 */
const 键头 = (r: 名单行) => createHash("sha256").update([r.种类, r.customerId, r.projectId, r.因来访Id, r.给].join("|")).digest("base64url").slice(0, 16);

export async function 读归属显示名单(me: { id: string }): Promise<归属显示行[]> {
  // 名单谁看都是同一张（含别人名下的成交），取数不按看的人缩范围
  const 行 = await 看全部(() => 取归属名单({ 看的人: me }));
  if (!行.length) return [];
  const [客户们, 项目们, 人们] = await 看全部(() => Promise.all([
    分段查([...new Set(行.map((r) => r.customerId))], (段) => 读客户("渠道").customer.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true, shortName: true, customerNo: true, pool: { select: { customerId: true } } } })),
    分段查(行.flatMap((r) => (r.projectId ? [r.projectId] : [])), (段) => 读项目("渠道", "不限范围").project.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true, customerId: true, ownerId: true, pooledAt: true } })),
    分段查([...new Set(行.flatMap((r) => (r.给 ? [r.给] : [])))], (段) => 读人员("渠道", "不限范围").user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } })),
  ]));
  const 设置 = 认奖励设置(await getSetting(奖励设置键));
  const 可见 = await 看得到的客户(客户们.map((c) => c.id));
  const 打 = await 名字打码器(me.id); // 服务端动作出口，页面整页打码套不到
  const 客 = new Map(客户们.map((c) => [c.id, c]));
  const 项 = new Map(项目们.map((p) => [p.id, p]));
  const 人 = new Map(人们.map((u) => [u.id, u.name]));
  const 用过 = new Map<string, number>();
  const 键 = (r: 名单行) => {
    const 头 = 键头(r), n = 用过.get(头) ?? 0;
    用过.set(头, n + 1);
    return n ? `${头}-${n}` : 头;
  };
  return 行
    .sort((a, b) => b.时刻 - a.时刻 || a.customerId.localeCompare(b.customerId))
    .map((r) => {
      const c = 客.get(r.customerId)!;
      const p = r.projectId ? 项.get(r.projectId) : undefined;
      const 露 = p ? 露客户(me, p, 可见) : 可见.has(r.customerId);
      const 名 = (s: string) => 打.名(公海名打码(s, !!c.pool), c.id);
      return {
        键: 键(r), 种类: r.种类,
        customerId: 露 ? c.id : null,
        客户名: 露 ? 名(客户显名(c)) : null,
        项目名: 露 && p ? 名(p.name) : null,
        项目Id: 露 ? r.projectId : null,
        来访Id: 露 ? r.因来访Id : null,
        确认: 露 && r.确认 ? { ok: r.确认.ok, note: r.确认.note && 打.名(r.确认.note, c.id) } : null,
        给: r.给, 给名: r.给 ? 人.get(r.给) ?? "已删除的人" : null,
        时刻: r.时刻, 理由: r.理由, 提示: r.提示 ?? null, 要市场管理确认: r.要市场管理确认, 金额: 露 ? r.金额 : null, 该给: 露 ? 该给多少(r, 设置) : null,
      };
    });
}
