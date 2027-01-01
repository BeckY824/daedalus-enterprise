/**
 * 撞单归属名单取数（T-1629 庚）：现算、只读，不落库。批量取齐事实，交给 判归属到人，拼成名单行。
 * 这里不判谁能进名单页：调用方（页面、导出）先判权限。来访、进公海、项目按不限范围取，同一张名单谁看都一样；金额按看的人遮。
 * 合同额用 订单展示金额（先过 换合同合计）：和销售提成固定时取的成交金额同一个函数；不读提成固定下来的那个数（那是财务包的表）。
 */
import type { Prisma } from "@/generated/prisma";
import { 包库 } from "@/lib/pack-db";
import { 读人员, 读客户, 读项目 } from "@/lib/pack-read";
import { 分段查 } from "@/lib/sql-chunk";
import { 权限组织 } from "@/lib/biz-core/org";
import { 金额遮角色, 项目金额遮 } from "@/lib/project/amount-mask";
import { 换合同合计 } from "@/lib/project/contracts-db";
import { 结算开着 } from "@/lib/project-core/settle-switch";
import { 订单展示金额, 计入别币, 结算金额列 } from "@/lib/project/order-amount";
import { 算哪天 } from "@/lib/project/sign-date";
import { 订单落段, 老订单落段 } from "@/lib/project-core/sign-date";
import { 判归属到人, 认状态, type 渠道来访, type 归属事实 } from "./credit-core";
import { 读历任 } from "./tenure-db";

const prisma = 包库("渠道");

export type 名单行 = {
  种类: "渠道提成" | "贡献奖" | "协助奖" | "小额奖";
  customerId: string;
  /** 贡献奖、小额奖按客户记，为 null */
  projectId: string | null;
  /** null = 由部门分配 */
  给: string | null;
  时刻: number;
  因来访Id: string;
  理由: string;
  提示?: string;
  要市场管理确认: boolean;
  /** 只有协助奖有；还没定的为 null */
  确认?: { ok: boolean; note: string | null; byUserId: string; at: number } | null;
  /** 只有渠道提成有；看不到金额的人为 null，没填成交金额（库里是 0）为空数组 */
  金额: { 币种: string; 数: number }[] | null;
};

const 分组 = <T>(行们: readonly T[], 键: (r: T) => string) => {
  const 出 = new Map<string, T[]>();
  for (const r of 行们) (出.get(键(r)) ?? 出.set(键(r), []).get(键(r))!).push(r);
  return 出;
};

/** 客户ids 不传 = 全部：有成交项目的，加上有来访记录的 */
export async function 取归属名单(入: { 看的人: { id: string }; 客户ids?: readonly string[] }): Promise<名单行[]> {
  const { 看的人, 客户ids } = 入;
  const 开 = 结算开着();
  const 选 = {
    id: true, customerId: true, phase: true, result: true, signDate: true, createdAt: true, ownerId: true, creatorId: true, pooledAt: true,
    members: { where: { inviteStatus: "JOINED" as const }, select: { userId: true } },
    amount: true, currency: true, contractAmount: true, contractCurrency: true, ...(开 ? 结算金额列 : {}),
    logs: { where: { kind: "node", fromPhase: "商机", toPhase: "订单" }, select: { at: true } },
  };
  // 成交 = 现在还在订单（退单的不在）、结局不是异常状态
  const 取成交 = (只要: Prisma.ProjectWhereInput) =>
    读项目("渠道", "不限范围").project.findMany({
      where: { AND: [只要, { deletedAt: null }, { OR: [{ phase: "订单", logs: { some: { kind: "node", fromPhase: "商机", AND: [订单落段({})] } } }, 老订单落段({})] }] },
      select: 选,
    });
  const 取访 = (只要: Prisma.EntChannelVisitWhereInput) => prisma.entChannelVisit.findMany({ where: 只要, orderBy: [{ at: "asc" }, { id: "asc" }] });

  const 圈 = 客户ids ? [...new Set(客户ids)] : null;
  const 全成交 = 圈 ? await 分段查(圈, (段) => 取成交({ customerId: { in: 段 } })) : await 取成交({});
  const 成交行 = await 换合同合计(全成交.filter((p) => p.result !== "异常状态"));
  const 访行 = 圈 ? await 分段查(圈, (段) => 取访({ customerId: { in: 段 } })) : await 取访({});
  const ids = [...new Set([...成交行.map((p) => p.customerId), ...访行.map((v) => v.customerId)])];
  if (!ids.length) return [];

  const 客户们 = await 分段查(ids, (段) => 读客户("渠道").customer.findMany({ where: { id: { in: 段 }, deletedAt: null }, select: { id: true, createdAt: true, channelId: true, attributionChannelId: true, channelOwnerId: true } }));
  const 公海们 = await 分段查(ids, (段) => 读客户("渠道").customerOwnerLog.findMany({ where: { customerId: { in: 段 }, kind: "pool-release" }, select: { id: true, customerId: true, at: true, reason: true } }));
  // 标过无效、还没恢复的才算；恢复过的那条记录不删，只补了 restoredAt
  const 无效们 = await 分段查(ids, (段) => 读客户("渠道").entPoolInvalidLog.findMany({ where: { customerId: { in: 段 }, restoredAt: null }, select: { customerId: true, at: true } }));
  const 线索们 = await 分段查(ids, (段) => 读项目("渠道", "不限范围").project.findMany({ where: { customerId: { in: 段 } }, select: { id: true, customerId: true } }));
  const 项目客户 = new Map(线索们.map((p) => [p.id, p.customerId]));
  const 判定们 = await 分段查([...项目客户.keys()], (段) => 读项目("渠道", "不限范围").entLeadVerify.findMany({ where: { projectId: { in: 段 } }, select: { projectId: true, finalResult: true, finalAt: true, invalidReason: true } }));

  const 渠道ids = [...new Set([...访行.map((v) => v.channelId), ...客户们.map((c) => c.attributionChannelId ?? c.channelId)].filter((x): x is string => !!x))];
  const 认得 = new Set((await 分段查(渠道ids, (段) => prisma.channel.findMany({ where: { id: { in: 段 } }, select: { id: true } }))).map((c) => c.id));
  const 历任 = await 读历任([...认得], { entChannelTenure: prisma.entChannelTenure, entTenure: 读人员("渠道", "不限范围").entTenure });

  const 定过 = await 分段查(成交行.map((p) => p.id), (段) => prisma.entChannelCreditOk.findMany({ where: { projectId: { in: 段 } } }));
  const 确认表 = new Map(定过.map((d) => [`${d.projectId}:${d.visitId}`, { ok: d.ok, note: d.note, byUserId: d.byUserId, at: d.at.getTime() }]));

  const org = await 权限组织();
  const 会遮 = !!金额遮角色(org, 看的人.id);
  const 成交按客户 = 分组(成交行, (p) => p.customerId);
  const 访按客户 = 分组(访行, (v) => v.customerId);
  const 无效按客户 = 分组(无效们, (l) => l.customerId);
  const 公海按客户 = 分组(公海们, (l) => l.customerId);
  const 判按客户 = 分组(判定们, (v) => 项目客户.get(v.projectId)!);
  const 出: 名单行[] = [];

  for (const c of 客户们) {
    const 访渠道 = new Map<string, string>();
    const 来访: 渠道来访[] = [];
    // 第一次来访 = 建客户时带的渠道；没填渠道的不拼
    const 首 = c.attributionChannelId ?? c.channelId;
    if (首 && 认得.has(首)) {
      const id = `首次:${c.id}`;
      访渠道.set(id, 首);
      来访.push({ id, 时刻: c.createdAt.getTime(), 负责人Id: c.channelOwnerId, 状态: "新客户" });
    }
    const 释放访 = new Map<string, string>();
    for (const v of 访按客户.get(c.id) ?? []) {
      if (!认得.has(v.channelId)) continue;
      访渠道.set(v.id, v.channelId);
      if (v.releaseLogId) 释放访.set(v.releaseLogId, v.id);
      来访.push({ id: v.id, 时刻: v.at.getTime(), 负责人Id: v.channelOwnerId, 状态: 认状态(v.state), 收不回来: v.stuck, 不同号码: v.diffPhone, 合并核实时刻: v.mergedAt?.getTime() ?? null });
    }
    const 基: Omit<归属事实, "成交时刻"> = {
      来访,
      进公海: (公海按客户.get(c.id) ?? []).map((l) => ({ 时刻: l.at.getTime(), 原因: l.reason ?? "", 因来访Id: 释放访.get(l.id) })),
      判定: (判按客户.get(c.id) ?? []).flatMap((v) => (v.finalAt && (v.finalResult === "有效" || v.finalResult === "无效") ? [{ 时刻: v.finalAt.getTime(), 结果: v.finalResult as "有效" | "无效", 无效原因: v.invalidReason }] : [])),
      标无效时刻: (无效按客户.get(c.id) ?? []).map((l) => l.at.getTime()),
    };
    const 取历任 = (访: 渠道来访) => 历任.get(访渠道.get(访.id)!) ?? [];
    const 记过 = new Set<string>();
    const 单们 = (成交按客户.get(c.id) ?? [])
      .map((p) => ({ p, at: 算哪天(p.signDate, p.logs.map((l) => l.at).sort((a, b) => a.getTime() - b.getTime())[0] ?? p.createdAt).getTime() }))
      .sort((a, b) => a.at - b.at || a.p.id.localeCompare(b.p.id));
    // 末尾的 null：没成交的客户、最后一单之后的来访，贡献奖和小额奖照出
    for (const 单 of [...单们, null]) {
      const 果 = 判归属到人({ ...基, 成交时刻: 单?.at ?? null }, 取历任);
      if (单 && 果.来访Id) {
        const { p, at } = 单;
        const 看不到 = 会遮 && 项目金额遮(看的人, org, { ownerId: p.ownerId, creatorId: p.creatorId, pooledAt: p.pooledAt, 已加入: p.members.map((m) => m.userId) });
        const 钱 = 订单展示金额(p, 开);
        出.push({
          种类: "渠道提成", customerId: c.id, projectId: p.id, 给: 果.运营Id, 时刻: at, 因来访Id: 果.来访Id,
          理由: 果.运营Id || 果.理由.includes("由部门分配") ? 果.理由 : `由部门分配：${果.理由}`,
          ...(果.提示 ? { 提示: 果.提示 } : {}),
          要市场管理确认: false,
          金额: 看不到 ? null : [{ 币种: 钱.币种, 数: 钱.数 }, ...计入别币(p, 开)].filter((x) => x.数 > 0),
        });
      }
      for (const j of 果.奖) {
        // 贡献奖一位客户一次；小额奖一人一次；协助奖同一次来访只记一次
        const 键 = j.种类 === "贡献奖" ? j.种类 : j.种类 === "小额奖" ? `${j.种类}:${j.给}` : `${j.种类}:${j.因来访Id}`;
        if (记过.has(键)) continue;
        记过.add(键);
        const projectId = j.种类 === "协助奖" ? 单!.p.id : null;
        const 确认 = projectId ? 确认表.get(`${projectId}:${j.因来访Id}`) ?? null : undefined;
        出.push({
          种类: j.种类, customerId: c.id, projectId, 给: j.给, 时刻: j.时刻, 因来访Id: j.因来访Id,
          理由: 果.理由, 要市场管理确认: j.要市场管理确认 && !确认, 金额: null,
          ...(确认 === undefined ? {} : { 确认 }),
        });
      }
    }
  }
  return 出;
}
