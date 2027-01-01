/**
 * 候选客户的一行标签（飞书选人卡、首页 AI 确认卡共用，T-0389 / T-0392）。
 * 取库里现成的、走调用人带范围的 prisma（看不见的客户读不出来）。
 */
import { prisma } from "@/lib/prisma";
import { 客户编号显示 } from "@/lib/customer-no";
import { 负责人显示名 } from "@/lib/pool";
import { 在公海的客户们, 公海名打码 } from "@/lib/biz-core/phone-mask";
import { 别线公海客户们 } from "@/lib/biz-core/pool-line-view";
import type { 谁 } from "@/lib/biz-core/permissions";
import { 名字打码器 } from "@/lib/biz-core/name-mask";

const 按钮宽 = 34;
/**
 * 选人卡候选按钮文字：「客户名 · NO.编号」，再带负责人 / 最近跟进日里分得开的一项（取库里现成的、发送人看得到的，没有就不写）。
 * 太长只截客户名（加「…」），编号和区分项完整。公海里整串是号码的客户名照旧打码。
 * me 必填（漏传在类型检查就报错）：「公海按业务线」开着时，别线公海客户只回客户名（不带编号、负责人、跟进日；E-881 一），名字过长同样按 34 宽截断
 */
export async function 候选按钮文们(ids: string[], me: 谁): Promise<string[]> {
  const 出: string[] = [];
  const 公海 = await 在公海的客户们(ids);
  const 别线 = await 别线公海客户们(me, ids, 公海);
  const 打 = await 名字打码器(me.id); // 飞书选人卡直接下发：看不到完整号的人，名字里的号打码（T-1099）
  for (const id of ids) {
    const c = await prisma.customer.findUnique({ where: { id }, select: { name: true, customerNo: true, salesOwner: { select: { name: true } } } }).catch(() => null);
    if (!c) {
      出.push("该客户");
      continue;
    }
    if (别线.has(id)) {
      const 名 = [...打.名(公海名打码(c.name, true), id)];
      出.push(名.length > 按钮宽 ? `${名.slice(0, 按钮宽 - 1).join("")}…` : 名.join(""));
      continue;
    }
    const 日 = await prisma.followUp.findFirst({ where: { customerId: id, deletedAt: null }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }).catch(() => null);
    const 区分 = [c.salesOwner?.name ? `负责人${负责人显示名(c.salesOwner.name)}` : "", 日 ? `跟进${new Date(日.createdAt.getTime() + 8 * 3600_000).toISOString().slice(5, 10)}` : ""].filter(Boolean);
    const 尾 = ` · ${客户编号显示({ id, customerNo: c.customerNo })}${区分.length ? ` · ${区分[0]}` : ""}`;
    const 名 = 打.名(公海名打码(c.name, 公海.has(id)), id);
    const 留 = Math.max(4, 按钮宽 - [...尾].length);
    出.push(`${[...名].length > 留 ? `${[...名].slice(0, 留 - 1).join("")}…` : 名}${尾}`);
  }
  return 出;
}

