/**
 * 操作日志展开明细里的编号换成名字（T-1804）。只改下发给页面的这份，日志表不动。
 * 只认下面列出的字段，别处的长串不当编号；客户编号不查，客户名不会因此带出来。
 * 整页一起查：人、渠道、主渠道、交接单各一批，次数不随行数涨。
 */
import { prisma } from "@/lib/prisma";
import { 分段查 } from "@/lib/sql-chunk";
import { 渠道显示名 } from "@/lib/biz-core/channel-main-core";
import { 名字号打码 } from "@/lib/name-phone";

type 类 = "人" | "渠道" | "主渠道" | "交接";
const CUID = /^c[a-z0-9]{20,}$/;
/**
 * 放用户编号的格子，按键名收在这一处；记日志新添了放人的格子就加在这里。
 * 这些字段里放的一定是这一类编号：库里查不到就是删了
 */
const 人员格 = [
  "负责人", "原负责人", "新负责人", "留下负责人", "接手人", "原接手人", "接手方", "接手人id", "确认人", "原确认人", "确认人id",
  "撤销人", "改动的人", "配比例的人", "原勾的人", "原定的人", "发起人", "发起人id", "选线人", "裁定人", "同意人", "被评人", "前打分人",
  "录入人", "申请人", "交的人", "上传人", "客户主", "通知给", "给", "谁", "改挂", "贡献人id",
  "userId", "fromUserId", "toUserId", "byUserId", "ownerId", "salesOwnerId", "fromOwnerId", "toOwnerId", "holderId",
  "transferToId", "createdById", "authorId", "managerId", "dottedManagerId",
];
const 定字段: Record<string, 类> = {
  ...Object.fromEntries(人员格.map((k) => [k, "人"] as const)),
  渠道: "渠道", 渠道清单: "渠道", 主渠道: "主渠道", 主渠道清单: "主渠道", 交接: "交接",
};
/** 字段修改记录（{字段, 原值, 新值}）按字段的中文名认 */
const 改动字段: Record<string, 类> = { 销售负责人: "人", 渠道负责人: "人", 推荐渠道: "渠道" };
const 类名: Record<类, string> = { 人: "用户", 渠道: "渠道", 主渠道: "主渠道", 交接: "交接" };

type 换法 = (类: 类, id: string, 定: boolean) => string;

/** 走一遍明细，遇到编号字段里的编号就交给 换；换回来的是新值。上键 = 这个对象挂在哪个字段下 */
function 走(v: unknown, action: string, 换: 换法, 上键 = ""): unknown {
  if (Array.isArray(v)) return v.map((x) => 走(x, action, 换, 上键));
  if (!v || typeof v !== "object") return v;
  const o = v as Record<string, unknown>;
  const 改 = typeof o.字段 === "string" ? 改动字段[o.字段] : undefined;
  const 出: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(o)) {
    let 类 = 定字段[k];
    let 定 = true;
    // 有的设置记录拿人员编号当键（只看某人、教练带的人）
    const 号键 = CUID.test(k);
    if (改 && (k === "原值" || k === "新值")) 类 = 改;
    // from / to / 从 / 到：交接、岗位接任的记录里一定是人；别处也放项目、客户编号，认得出是人才换
    else if (k === "from" || k === "to" || k === "从" || k === "到") { 类 = "人"; 定 = action === "handover" || "登记于" in o || "改挂" in o || 上键 === "直属上级"; }
    // 这几个别的记录里也放项目、客户编号：认不出照旧
    else if (k === "对象" || k === "改回" || 号键) { 类 = "人"; 定 = false; }
    const 单 = (y: unknown) => (类 && typeof y === "string" && CUID.test(y) ? 换(类, y, 定) : 走(y, action, 换, k));
    // 已经另记了渠道名的清单不重复换
    const 记过名 = (k === "渠道清单" && "渠道名" in o) || (k === "主渠道清单" && "主渠道名" in o);
    let 键 = 号键 ? 换("人", k, false) : k;
    if (键 in 出) 键 = `${键}（${k.slice(-6)}）`; // 重名的两位不能并成一格
    出[键] = 记过名 ? x : Array.isArray(x) ? x.map(单) : 单(x);
  }
  return 出;
}

/** 有的设置记录整条明细就是一个人员编号或一串编号（市场成员、无主线索复核人）：认得出是人才换 */
function 走根(d: unknown, action: string, 换: 换法): unknown {
  const 单 = (y: unknown) => (typeof y === "string" && CUID.test(y) ? 换("人", y, false) : 走(y, action, 换));
  return Array.isArray(d) ? d.map(单) : 单(d);
}

export async function 日志认名字<T extends { action: string; detail: string | null }>(行们: T[]): Promise<T[]> {
  const 解 = 行们.map((r) => {
    try { return JSON.parse(r.detail ?? "null") as unknown; } catch { return null; }
  });
  const 要: Record<类, Set<string>> = { 人: new Set(), 渠道: new Set(), 主渠道: new Set(), 交接: new Set() };
  解.forEach((d, i) => 走根(d, 行们[i].action, (类, id) => (要[类].add(id), id)));
  if (!Object.values(要).some((s) => s.size)) return 行们;

  const 单们 = await 分段查([...要.交接], (段) => prisma.entHandover.findMany({ where: { id: { in: 段 } }, select: { id: true, fromUserId: true, toUserId: true } }));
  for (const h of 单们) 要.人.add(h.fromUserId).add(h.toUserId);
  const [人们, 渠道们, 主们] = await Promise.all([
    分段查([...要.人], (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } })),
    分段查([...要.渠道], (段) => prisma.channel.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } })),
    分段查([...要.主渠道], (段) => prisma.entChannelMain.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } })),
  ]);
  const 删了 = (类: 类, id: string) => `已删除的${类名[类]}（${id.slice(-6)}）`;
  const 人 = new Map(人们.map((u) => [u.id, u.name]));
  const 叫人 = (id: string) => 人.get(id) ?? 删了("人", id);
  const 名: Record<类, Map<string, string>> = {
    人,
    渠道: new Map(渠道们.map((c) => [c.id, 名字号打码(渠道显示名(c.name))])),
    主渠道: new Map(主们.map((m) => [m.id, 名字号打码(m.name)])),
    交接: new Map(单们.map((h) => [h.id, `${叫人(h.fromUserId)}交给${叫人(h.toUserId)}的交接`])),
  };
  return 行们.map((r, i) => {
    let 换过 = false;
    const d = 走根(解[i], r.action, (类, id, 定) => {
      const n = 名[类].get(id) ?? (定 ? 删了(类, id) : id);
      if (n !== id) 换过 = true;
      return n;
    });
    return 换过 ? { ...r, detail: JSON.stringify(d) } : r;
  });
}
