import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 名字打码器, 教练文字打码 } from "@/lib/enterprise/name-mask";
import { 公海文字打码 } from "@/lib/enterprise/phone-mask";
import { 公海名打码 } from "@/lib/pool-phone-mask";
import { 同组, type 看到值 } from "@/lib/project-core/edit-seen";

export type 撞格 = { 键们: string[]; 名: string; 话: string; 谁: string | null };
export type 撞了 = { 格: 撞格[]; 现: 看到值 };

const 长话 = (s: string) => (s.length > 60 ? `${s.slice(0, 60)}…` : s);

/**
 * 撞上以后告诉本人：哪一格、现在是什么、谁改的。现值按页面同一套打码给（公海客户的号码、项目名按看的人打码）。
 * 谁改的从操作日志认（编辑项目那行「改了A、B」），认不出就不写名字。
 */
export async function 说撞车(
  me: { id: string }, projectId: string, 撞: { 键: string[]; 现: 看到值; 在公海: boolean }, 字段名: Record<string, string>,
): Promise<{ error: string; 撞: 撞了 }> {
  const 现: 看到值 = { ...撞.现 };
  const 文 = ["remark", "painPoints", "dealDemand"].filter((k) => typeof 现[k] === "string");
  if (文.length || typeof 现.name === "string") {
    const 客 = (await prisma.project.findUnique({ where: { id: projectId }, select: { customerId: true } }))?.customerId, 打 = await 名字打码器(me.id);
    // 备注、需求、痛点：公海的、教练看别人客户的都打，和项目页一样
    for (const k of 文) 现[k] = 教练文字打码(打, 公海文字打码(现[k] as string, 撞.在公海), 客 ?? "");
    if (typeof 现.name === "string") 现.name = 打.名(公海名打码(现.name, 撞.在公海), 客);
  }
  const 记 = await 看全部(() => prisma.auditLog.findMany({
    where: { entity: "Project", entityId: projectId, action: "update", summary: { startsWith: "编辑项目" } },
    orderBy: { at: "desc" }, take: 30, select: { userName: true, summary: true },
  }));
  const 格: 撞格[] = [];
  for (const k of 撞.键) {
    if (格.some((g) => g.键们.includes(k))) continue;
    const 键们 = 同组(k).filter((x) => 撞.键.includes(x));
    const 名 = 字段名[k === "业务线" ? "bizLine" : k] ?? k;
    // 整组的叫法都找（金额一组里只改币种时日志写的是「币种」）
    const 叫法 = 同组(k).map((x) => 字段名[x === "业务线" ? "bizLine" : x] ?? x);
    const 谁 = 记.find((r) => r.summary.slice(r.summary.lastIndexOf("：改了") + 3).split("、").some((x) => 叫法.includes(x)))?.userName ?? null;
    格.push({ 键们, 名, 谁, 话: 长话(await 现值话(键们, 现, me.id, 撞.在公海)) });
  }
  const 说 = 格.map((g) => `${g.名}（${g.谁 ? `${g.谁}改过，` : "别人改过，"}现在是「${g.话}」）`).join("、");
  return { error: `这次没保存：${说}`, 撞: { 格, 现 } };
}

async function 现值话(键们: string[], 现: 看到值, 看的人: string, 在公海: boolean): Promise<string> {
  const 字 = 键们.map((k) => 现[k]).filter((v) => v != null && v !== "");
  if (!字.length) return "—";
  const id = String(字[0]);
  if (键们[0] === "ownerId") return (await prisma.user.findUnique({ where: { id }, select: { name: true } }))?.name ?? "—";
  if (键们[0] === "contactId") {
    const c = await prisma.contact.findUnique({ where: { id }, select: { name: true, customerId: true } });
    return (c?.name && (await 名字打码器(看的人)).名(公海名打码(c.name, 在公海), c.customerId)) || "另一位联系人";
  }
  if (键们[0] === "channelId") return (await prisma.channel.findUnique({ where: { id }, select: { name: true } }))?.name || "另一个渠道";
  return 字.join(" ");
}
