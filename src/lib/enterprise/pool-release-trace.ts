/**
 * 放回公海的两类留痕（客户 E-628 四 / E-615 一，12-02 上线）。都只标、只记，不拦：
 *  1. 管理员代放回：放回的人不是原负责人（上级、总管理、系统管理员只能是这种），记操作人、原负责人、原因；
 *  2. 2 分钟内放回：放回前 2 分钟内，原负责人或放回的人刚改过这位客户的联系人（E-628 原话「改联系人后 2 分钟内放回」）——打一个标记。
 * 写法：每个符合的客户 / 项目写一行 action=update 的操作日志，detail 用 [{字段, 原值, 新值}]，第一格字段固定「放回公海」（项目历史按它认这一种）。
 * 客户那一行在历史变更页（改动行们）直接显示，项目那一行在项目历史页显示；操作日志页看 summary。
 *
 * 「改过联系人」认这几种（都是 2 分钟窗口内、原负责人或放回的人做的）：
 *   - 改联系人 / 设为主号 / 改仅项目联系人：Contact 日志带「改前」（改前改后一样的不写「改前」，不算）
 *   - 删联系人、把联系人从客户上移出：Contact 日志 detail 里带 所属客户id（删号再放回正是最该抓的）
 *   - 解除挂靠、换主客户：写在 Customer 日志上，按摘要认（换主客户另认 detail 的 原主客户id）
 */
import { prisma } from "@/lib/prisma";
import { recordAudit, type Actor } from "@/lib/audit";
import { 看全部 } from "@/lib/team-scope";
import { 企业版 } from "./switch"; import { 退放 } from "@/lib/enterprise/pool-word";

export const 快速放回毫秒 = 2 * 60 * 1000;
export const 标记改联系人 = "改联系人后 2 分钟内退回";
/** 非企业版写的、和企业版改字（T-0947）前写进库的旧标记：旧记录照原样显示 */
export const 标记改联系人旧 = "改联系人后 2 分钟内放回";
/** 留痕那一行 detail 第一格的字段名：项目历史页按它认「放回留痕」，不把别的 Project update 日志放进来 */
export const 放回留痕字段 = "放回公海";
/** 同上，SQL / contains 用 */
export const 放回留痕标识 = `"字段":"${放回留痕字段}"`;

export type 放回对象 = { 类: "Customer" | "Project"; id: string; 客户id: string; 原负责人: string | null; 名?: string | null };

const 挂靠改动摘要 = /解除挂靠|解除关联|的主客户从/; // 旧日志写「解除挂靠」，新日志写「解除关联」，两种都认

/**
 * 一次取齐（批量放回不按客户逐个查）：这批客户的联系人、窗口内相关人的 Contact 日志和 Customer 挂靠日志各一条查询。
 * 返回 判(对象, 操作人) → 是否改过联系人；项目和它的客户同一个客户id，共用同一份结果
 */
async function 快速判定(们: readonly 放回对象[], 操作人: string, 现在: Date): Promise<(o: 放回对象) => boolean> {
  const 起 = new Date(+现在 - 快速放回毫秒);
  const 客户ids = [...new Set(们.map((o) => o.客户id))];
  const 人们 = [...new Set([操作人, ...们.map((o) => o.原负责人).filter((x): x is string => !!x)])];
  const 联系人们 = await 看全部(() => prisma.contact.findMany({ where: { customerId: { in: 客户ids } }, select: { id: true, customerId: true } }));
  const 联系人属于 = new Map<string, string>(联系人们.map((c) => [c.id, c.customerId]));
  // 上界多留 1 秒：库里的时间是引擎打的，和这边的时钟差几毫秒也不能把刚写的日志挡在外面
  const 窗 = { at: { gte: 起, lte: new Date(+现在 + 1000) }, userId: { in: 人们 } };
  const [联系人日志, 挂靠日志] = await Promise.all([
    看全部(() => prisma.auditLog.findMany({ where: { entity: "Contact", action: { in: ["update", "delete"] }, ...窗 }, select: { entityId: true, userId: true, action: true, detail: true } })),
    看全部(() => prisma.auditLog.findMany({ where: { entity: "Customer", action: "update", OR: [{ entityId: { in: 客户ids } }, { summary: { contains: "的主客户从" } }], ...窗 }, select: { entityId: true, userId: true, summary: true, detail: true } })),
  ]);
  // 客户id → 做过改动的人们
  const 改过 = new Map<string, Set<string>>();
  const 记 = (客户: string | null | undefined, 人: string | null) => {
    if (!客户 || !人) return;
    if (!改过.has(客户)) 改过.set(客户, new Set());
    改过.get(客户)!.add(人);
  };
  for (const l of 联系人日志) {
    const d = l.detail ?? "";
    let 客户: string | undefined;
    if (d.includes("所属客户id")) {
      try { 客户 = (JSON.parse(d) as { 所属客户id?: string }).所属客户id; } catch { /* 不是 JSON 就不认 */ }
    }
    if (!客户 && l.action === "update" && d.includes("改前") && l.entityId) 客户 = 联系人属于.get(l.entityId);
    记(客户, l.userId);
  }
  for (const l of 挂靠日志) {
    if (!挂靠改动摘要.test(l.summary)) continue;
    记(l.entityId, l.userId);
    // 换主客户的日志记在新客户上，原客户也要认（换走后又放回原客户）
    if (l.detail?.includes("原主客户id")) {
      try { 记((JSON.parse(l.detail) as { 原主客户id?: string }).原主客户id, l.userId); } catch { /* 不是 JSON 就不认 */ }
    }
  }
  return (o) => {
    const 人们 = 改过.get(o.客户id);
    return !!人们 && (人们.has(操作人) || (!!o.原负责人 && 人们.has(o.原负责人)));
  };
}

/**
 * 放回成功之后调（事务外）。返回被判成代放回的 id（主日志 detail 里带上），客户、项目分开数。
 * 原负责人空（公海占位、没人负责）不算代放回
 */
export async function 记放回留痕(操作人: Actor, 们: readonly 放回对象[], 原因: string | null, 现在: Date = new Date()): Promise<{ 代放回: string[]; 代放回客户: number; 代放回项目: number }> {
  const 代放回: string[] = [];
  let 客户数 = 0, 项目数 = 0;
  const 出 = () => ({ 代放回, 代放回客户: 客户数, 代放回项目: 项目数 });
  if (!们.length) return 出();
  const 要名 = [...new Set(们.map((o) => o.原负责人).filter((x): x is string => !!x))];
  const 名 = new Map((要名.length ? await 看全部(() => prisma.user.findMany({ where: { id: { in: 要名 } }, select: { id: true, name: true } })) : []).map((u) => [u.id, u.name]));
  const 判 = await 快速判定(们, 操作人.id, 现在).catch(() => (() => false) as (o: 放回对象) => boolean);
  const 退 = 退放(); // 第一格字段（放回留痕字段）是查询用的键，两版都不改
  for (const o of 们) {
    const 代 = !!o.原负责人 && o.原负责人 !== 操作人.id;
    if (代) { 代放回.push(o.id); if (o.类 === "Customer") 客户数++; else 项目数++; }
    const 标 = 判(o) ? [企业版() ? 标记改联系人 : 标记改联系人旧] : [];
    if (!代 && !标.length) continue;
    const 原名 = o.原负责人 ? 名.get(o.原负责人) ?? "已不在的成员" : "（没有）";
    const 行们 = [
      { 字段: 放回留痕字段, 原值: `负责人 ${原名}`, 新值: "公海" },
      ...(代 ? [{ 字段: `代${退}`, 原值: `原负责人 ${原名}`, 新值: `操作人 ${操作人.name}` }] : []),
      ...(原因 ? [{ 字段: `${退}原因`, 原值: "（空）", 新值: 原因 }] : []),
      ...标.map((t) => ({ 字段: "标记", 原值: "（空）", 新值: t })),
    ];
    await recordAudit({
      user: 操作人, action: "update", entity: o.类, entityId: o.id,
      summary: `${标.length ? `${标.join("、")}：` : ""}${代 ? `${操作人.name} 代 ${原名} ` : ""}${退}公海${o.名 ? `「${o.名}」` : ""}`,
      detail: 行们,
    });
  }
  return 出();
}
