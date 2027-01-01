/**
 * 归档导入冲突列表按公海打码（T-1605）：只改给页面看的返回值，库里和 定冲突 用的原值不动。
 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "../team-scope";
import { 分段查 } from "../sql-chunk";
import { 公海名打码, 公海文字打码, 联系方式脱敏, 在公海的客户们 } from "@/lib/biz-core/phone-mask";

type 行 = { entity: string; targetId: string };
const 名字键 = new Set(["name", "title", "shortName"]);
const 号键 = new Set(["phone", "landline", "whatsapp", "fax", "wechat", "email"]);

/** 冲突行 → 所属客户；本地已删、查不到的不在表里 */
async function 所属客户(们: readonly 行[]): Promise<Map<string, string | null>> {
  const 出 = new Map<string, string | null>();
  const 号 = (e: string) => 们.filter((c) => c.entity === e).map((c) => c.targetId);
  const 收 = (e: string, 行们: { id: string; customerId: string | null }[]) => { for (const r of 行们) 出.set(`${e}:${r.id}`, r.customerId); };
  const 选 = { id: true, customerId: true } as const;
  await 看全部(async () => {
    收("customer", (await 分段查(号("customer"), (段) => prisma.customer.findMany({ where: { id: { in: 段 } }, select: { id: true } }))).map((r) => ({ id: r.id, customerId: r.id })));
    收("contact", await 分段查(号("contact"), (段) => prisma.contact.findMany({ where: { id: { in: 段 } }, select: 选 })));
    收("lead", await 分段查(号("lead"), (段) => prisma.lead.findMany({ where: { id: { in: 段 } }, select: 选 })));
    收("followup", await 分段查(号("followup"), (段) => prisma.followUp.findMany({ where: { id: { in: 段 } }, select: 选 })));
    // 企业版的商机行写成项目，两张表都找
    收("opportunity", await 分段查(号("opportunity"), (段) => prisma.opportunity.findMany({ where: { id: { in: 段 } }, select: 选 })));
    收("opportunity", await 分段查(号("opportunity"), (段) => prisma.project.findMany({ where: { id: { in: 段 } }, select: 选 })));
  });
  return 出;
}

type 条 = { 名称: string; 字段: Record<string, Record<"原系统" | "我们" | "上次", unknown>>; 说明?: string };

/** 每一行按不按公海打码：所属记录查不到（彻底删了、编号对不上）、所属客户不在了（进了回收站）按公海算；查得到但没挂客户的线索不算 */
async function 按公海(行们: readonly 行[]): Promise<boolean[]> {
  const 客户 = await 所属客户(行们);
  const ids = [...new Set([...客户.values()].filter((x): x is string => !!x))];
  const 公海 = await 在公海的客户们(ids);
  const 在 = new Set((await 看全部(() => 分段查(ids, (段) => prisma.customer.findMany({ where: { id: { in: 段 }, deletedAt: null }, select: { id: true } })))).map((r) => r.id));
  return 行们.map((r) => {
    const 键 = `${r.entity}:${r.targetId}`;
    const 主 = 客户.get(键);
    return !客户.has(键) || (!!主 && (公海.has(主) || !在.has(主)));
  });
}

/** 沟通的名称、标题是一句话（可能就是内容前几个字），夹在里面的号也打；别的名字只打整串是号的 */
const 打名字 = <T extends string | null | undefined>(entity: string, v: T, 打: boolean): T =>
  entity === "followup" ? 公海文字打码(v, 打) : (公海名打码(v, 打) as T);

/** 条目 和 行们 一一对应 */
export async function 冲突打码<T extends 条>(行们: readonly 行[], 条目: T[]): Promise<T[]> {
  const 要打 = await 按公海(行们);
  const 联系 = 联系方式脱敏((p) => p, true);
  return 条目.map((x, i) => {
    const { entity } = 行们[i];
    const 在公海 = 要打[i];
    const 打 = (k: string, v: unknown) => {
      if (typeof v !== "string" || k.endsWith("Id")) return v;
      if (名字键.has(k)) return 打名字(entity, v, 在公海);
      if (!在公海) return v;
      return 号键.has(k) ? 联系(k, v) : 公海文字打码(v, true);
    };
    return {
      ...x,
      名称: 打名字(entity, x.名称, 在公海),
      字段: Object.fromEntries(Object.entries(x.字段).map(([k, v]) => [k, { 原系统: 打(k, v.原系统), 我们: 打(k, v.我们), 上次: 打(k, v.上次) }])),
      ...(x.说明 ? { 说明: 公海文字打码(x.说明, 在公海) } : {}),
    };
  });
}

/** 定冲突 没定成的明细：返回给弹窗、记操作日志之前过同一套打码 */
export async function 没定打码<T extends { 冲突Id: string; 名称?: string }>(没定: T[]): Promise<T[]> {
  const 行们 = await 分段查(没定.map((x) => x.冲突Id), (段) => prisma.entConflict.findMany({ where: { id: { in: 段 } }, select: { id: true, entity: true, targetId: true } }));
  const 要打 = await 按公海(行们);
  const 表 = new Map(行们.map((r, i) => [r.id, { entity: r.entity, 打: 要打[i] }]));
  return 没定.map((x) => {
    const r = 表.get(x.冲突Id);
    return r && x.名称 ? { ...x, 名称: 打名字(r.entity, x.名称, r.打) } : x;
  });
}
