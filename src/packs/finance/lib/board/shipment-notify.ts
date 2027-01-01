/** 发货单的通知：发给谁、怎么发（shipment-db.ts 用） */
import { 查通知 } from "@/lib/pack-write/notice";
import { 到卡 } from "@/lib/project/proof-card";
import type { 组织 } from "@/lib/enterprise/org-core";
import { 是系统管理员 } from "@/lib/enterprise/permissions";
import { 能办, 指定人们 } from "@/lib/enterprise/finance-people";
import { 财务收件 } from "@/packs/finance/lib/board/finance-send";
import type { 指定人岗位 } from "@/lib/enterprise/finance-people-core";
import { notify } from "@/lib/enterprise/notify";
import { 读组织 } from "@/lib/enterprise/org";
import { 名字是号码, 通知里的客户名 } from "@/lib/enterprise/notice-mask";
import { 发货待办通知种类 } from "@/lib/enterprise/notice-kinds";
import type { 项目 } from "@/packs/finance/lib/board/shipment-write";
import { 发货卡落点, type 发货收 } from "@/lib/project/finance-board/states";
import { 发项目通知 } from "@/packs/finance/lib/board/owner-notify";
import { 包库 } from "@/lib/pack-db";

const prisma = 包库("财务");

const 管理员们 = (org: 组织 | null) => [...(org?.成员.keys() ?? [])].filter((id) => 是系统管理员({ id, role: "" }, org!));
/** 名单里此刻真办得了的（进名单后改成教练、设了「只看某人」的不算） */
const 能办的人 = (岗位: 指定人岗位, org: 组织 | null) => 指定人们(岗位, org).filter((id) => 能办(岗位, { id, role: "" }, org));
/** 名单空着、或里面没有一个办得了的，直接给系统管理员 */
export const 岗位人 = (岗位: 指定人岗位, org: 组织 | null) => { const x = 能办的人(岗位, org); return x.length ? x : 管理员们(org); };

export async function 发(p: 项目, 收: readonly string[], n: Parameters<typeof notify>[1]) {
  try { await 发项目通知(p, [...new Set(收)], n); } catch (e) { console.warn("[发货] 通知没发出：", e); }
}
/** 同一下既给负责人又给岗位时，岗位那条用这个键：去重按「人 + 键」，负责人兼发运的，同一个键后一条会被当重复丢掉（T-1428） */
export const 岗位键 = (key: string) => `${key}:岗`;
type 称呼用 = { id: string; name: string | null; shortName: string | null; customerNo: number | null };
/** 标题里的客户：没填名称的写编号，不留空引号 */
export const 发货叫客户 = (c: 称呼用 | null | undefined) => {
  if (!c) return "一位客户";
  const 名 = 通知里的客户名(c), 有名 = (c.name ?? "").trim() || (c.shortName ?? "").trim();
  return 有名 && !名字是号码(有名) ? `客户「${名}」` : 名;
};
/** 名单空着、由系统管理员代收时去哪设（T-1491） */
export const 去哪设话 = "到「设置」的「特殊职责」里加上人，以后就直接发给他们。";
/** 这个人是替哪几份名单代收的、为什么（没设人 / 设了但都办不了）；不是代收 = null。自己在另一份名单上办得了的不算代收 */
export const 代收因 = (userId: string, org: 组织 | null, 岗位们: readonly 发货收[]) => {
  const 岗 = (["生产", "发运"] as const).filter((k) => 岗位们.includes(k));
  const 空 = 岗.filter((k) => !能办的人(k, org).length);
  if (!空.length || !org || 岗.some((k) => 能办的人(k, org).includes(userId)) || !是系统管理员({ id: userId, role: "" }, org)) return null;
  return { 名: 空.map((k) => (k === "生产" ? "「生产管理名单」" : "「发运名单」")).join("和"), 没设: 空.every((k) => !指定人们(k, org).length) };
};
/** 正文：这次通知的岗位里有名单空着、由系统管理员代收的，写明为什么发给 TA、去哪设 */
export const 发货正文 = (userId: string, org: 组织 | null, 岗位们: readonly 发货收[]) => {
  const 因 = 代收因(userId, org, 岗位们);
  if (!因) return "请到「发货待办」处理。";
  return `${因.名}${因.没设 ? "还没有设人" : "里现在没有能办的人"}，所以先发给系统管理员。${去哪设话}这一单请到「发货待办」处理。`;
};
/** 岗位们 = 这次发给哪几个岗位（写原因用）；有「管理员」= 有人点了请代办，和名单空不空无关 */
export const 给岗位 = async (收: readonly string[], p: 项目, 事: string, key: string, 岗位们: readonly 发货收[]) => {
  const org = await 读组织();
  const 按正文 = new Map<string, string[]>();
  for (const id of new Set(收)) { const 文 = 岗位们.includes("管理员") ? "有人在项目页点了「请系统管理员代办」。请到「发货待办」处理。" : 发货正文(id, org, 岗位们); 按正文.set(文, [...(按正文.get(文) ?? []), id]); }
  for (const [body, 们] of 按正文) await 发(p, 们, { kind: 发货待办通知种类, title: `${发货叫客户(p.customer)}${事}`, body, link: "/shipping", key });
};
/** 叫车的单放行后告诉岗位（T-1714）：发运请叫车；名单里的生产（不兼发运）只知会。系统管理员代收的照旧收叫车那条 */
export async function 给叫车岗位(收: readonly string[], p: 项目, key: string, 岗位们: readonly 发货收[]) {
  const org = await 读组织();
  const 发运 = 岗位们.includes("发运") ? 岗位人("发运", org) : [];
  const 生产 = new Set(能办的人("生产", org).filter((id) => !发运.includes(id)));
  await 给岗位(收.filter((id) => !生产.has(id)), p, "可以发货了，请叫车", key, 岗位们);
  await 给岗位(收.filter((id) => 生产.has(id)), p, "可以发货了，发运会安排车", key, 岗位们);
}
/** 通知谁照发货表那一格。财务那一份带客户名、项目名，先过「能看项目」 */
export const 收件 = async (通知: readonly 发货收[], org: 组织 | null, p: 项目, 追款人?: string | null): Promise<string[]> => {
  const 财 = 通知.includes("财务") ? await 财务收件(org, 指定人们("财务", org), p.id) : [];
  return 通知.flatMap((谁) =>
    谁 === "负责人" ? [p.ownerId] : 谁 === "追款人" ? (追款人 ? [追款人] : []) : 谁 === "管理员" ? 管理员们(org) : 谁 === "财务" ? 财 : 岗位人(谁, org));
};
export const 给负责人 = (收: readonly string[], p: 项目, 事: string, key: string, body = "请到项目页查看。") =>
  发(p, 收, { kind: "财务待办", title: `项目「${p.name}」${事}`, body, link: 到卡(p.id, 发货卡落点), key });

type 退回单 = { id: string; seq: number | null };
const 退回键 = (单: 退回单, 记于: Date) => `ship-returned:${单.id}:${记于.getTime()}`;
const 批叫法 = (单: 退回单) => (单.seq ? `第 ${单.seq} 批` : "这一批");
/** 记了客户退回（T-1717）：生产、发运两份名单里的人各一条，只看；记的人自己不发。和给岗位一样不按打不打得开项目过滤（岗位账号只看得到发货页），链接到发货页。键带记的时刻，去掉后重记照发 */
export async function 告诉退回(我: string, 单: 退回单, p: 项目, 因: string, 记于: Date) {
  try {
    const org = await 读组织();
    const 人 = [...new Set([...岗位人("生产", org), ...岗位人("发运", org)])].filter((id) => id !== 我);
    for (const id of 人) {
      const 代 = 代收因(id, org, ["生产", "发运"]);
      const 话 = 代 ? `${代.名}${代.没设 ? "还没有设人" : "里现在没有能办的人"}，所以先发给系统管理员。${去哪设话}` : "";
      await 发(p, [id], { kind: 发货待办通知种类, title: `${发货叫客户(p.customer)}把货退回来了`, body: `${批叫法(单)}，原因：${因.replace(/[\s。．.！!？?；;，,、…~～]+$/, "")}。${话}`, link: "/shipping", key: 退回键(单, 记于) });
    }
  } catch (e) { console.warn("[发货] 退回通知没发出：", e); }
}
/** 去掉客户退回（记错了）：没读、飞书也没推出去的删掉；读过的、飞书已推或正在推的收不回，再告诉一声不用收货 */
export async function 告诉退回记错(我: string, 单: 退回单, p: 项目, 记于: Date, 现在: Date) {
  try {
    const dedupeKey = 退回键(单, 记于);
    await prisma.entNotice.deleteMany({ where: { dedupeKey, readAt: null, feishuStatus: { notIn: ["已推", "推送中"] } } });
    const 看过 = (await 查通知("财务", prisma, { where: { dedupeKey }, select: { userId: true } })).map((n) => n.userId).filter((id) => id !== 我);
    await 发(p, 看过, { kind: 发货待办通知种类, title: "刚才那条客户退回记错了，不用收货", body: `${发货叫客户(p.customer)}${批叫法(单)}。`, link: "/shipping", key: `ship-return-undone:${单.id}:${现在.getTime()}` });
  } catch (e) { console.warn("[发货] 退回记错的通知没发出：", e); }
}
