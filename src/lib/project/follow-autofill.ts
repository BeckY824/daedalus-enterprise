/**
 * T-0814：项目负责人本人记完沟通，系统把画像里空着的项直接填上（付费项「自动填入字段」），必填齐了推一格（「自动推进」）。
 * 改已有值不直接写：另出建议卡、默认不勾，点确认才写。条件全在服务端判；任何一步出错都只当没填，沟通早就存好了。
 * 只由 /api/profile-suggest 调（项目页、客户页选项目记沟通存好后请的那一下；路由已挡切换视图和没开项目模式）。
 * 不看「写入前确认」（那是粘贴聊天入口的开关）。
 */
import { prisma } from "@/lib/prisma";
import { 有规矩 } from "@/lib/house-rules";
import { 视图中跳过 } from "@/lib/enterprise/view-as";
import { 做项目卡, type 项目卡撤销, type 画像回执项 } from "@/lib/agent/apply-project";
import { 自动填入开着, 自动推进开着 } from "@/lib/agent/paste-autofill";
import type { 项目卡 } from "@/lib/agent/project-proposals";
import type { BusinessConfig } from "@/lib/business-config";
import { 取画像建议, 原话在 } from "./profile-suggest";
import { 有记号 } from "./follow-autofill-mark";
import { 读放权档, 推进问 } from "@/lib/project/ai-level";
import { 项目不在公海 } from "@/lib/project/pool-cond";

/** 只填刚记的沟通：记下到收到请求超过这么久的，照旧只出建议卡 */
export const 直写时限毫秒 = 10 * 60_000;

type 画像卡 = Extract<项目卡, { kind: "project_profile" }>;
type 我 = { id: string; name: string; role: string };
export type 已填回执 = { /** 常规自动：必填齐了、没代推，问一句（T-0662） */ 问?: string; 项目: string; 项目名: string; 画像项: 画像回执项[]; /** 带推进时不能整条撤 */ 可撤: boolean; /** 推到了哪个节点（没推不带） */ 推进?: string; /** 撤回号：回执 × 掉后刷新不再出凭它认 */ 号?: string; /** 等模型时节点变了，只填没推 */ 节点变了?: true; 撤销?: 项目卡撤销 };
export type 补画像结果 = { 卡: 画像卡 | null; 已填?: 已填回执 };

/** 能直接写时回沟通原文，否则 null：授权含且开关开、本人刚记的沟通（不是售后回访）、挂在本人负责且不在公海的这个项目上 */
async function 能直接写(me: 我, projectId: string, followUpId: string, 收到: number): Promise<string | null> {
  if (!有规矩("跟进") || !projectId || !followUpId || !自动填入开着() || (await 视图中跳过()) || (await 读放权档(projectId)) === "每步都问") return null;
  const 沟通 = await prisma.followUp.findFirst({
    where: { id: followUpId, ownerId: me.id, afterSale: false, createdAt: { gte: new Date(收到 - 直写时限毫秒) }, projectNode: { projectId, project: { ownerId: me.id, ...项目不在公海 } } },
    select: { content: true },
  });
  return 沟通?.content ?? null;
}

export async function 沟通后补画像(me: 我, b: BusinessConfig, projectId: string, followUpId: string, 收到 = Date.now(), 仅自动填 = false): Promise<补画像结果> {
  // T-1355 接上的入口：开关关着时和接上之前一样，不请模型、不出卡
  if (仅自动填 && !自动填入开着()) return { 卡: null };
  const 原文 = await 能直接写(me, projectId, followUpId, 收到);
  const 直写 = 原文 !== null;
  // 这条沟通已经写过：重发不再调模型、不重复写
  if (直写 && (await 有记号(followUpId)).有) return { 卡: null };
  // 节点要在发给模型之前记下：等的时候有人推过或退过，这次只填不推
  const 原节点 = 直写 ? await prisma.project.findUnique({ where: { id: projectId }, select: { phase: true, node: true } }) : null;
  const { 卡 } = await 取画像建议(me, projectId, followUpId, 直写);
  if (!卡 || !直写) return { 卡 };
  const 直填 = (c: 画像卡["条们"][number]) => !c.覆盖 && 原话在(原文, c.来源);
  const 空项 = 卡.条们.filter(直填).map((c) => ({ ...c, 勾: true }));
  // 剩下的给人确认：要改已有值的默认不勾；原话对不上的空项照建议卡原样
  const 余项 = 卡.条们.filter((c) => !直填(c)).map((c) => (c.覆盖 ? { ...c, 勾: false } : c));
  const 余卡: 画像卡 | null = 余项.length ? { ...卡, 条们: 余项 } : null;
  if (!空项.length) return { 卡: 余卡 };
  try {
    // 企业版常规自动一律不代推（T-0662），齐了只问一句
    const 档 = await 读放权档(projectId);
    if (档 === "每步都问") return { 卡 }; // 等模型时改的档：不写，整张建议卡给人点
    const r = await 做项目卡({ ...卡, 条们: 空项 }, me, b, { 来源: "沟通自动填", ...(!档 && 自动推进开着() ? {} : { 不推进: true }), ...(原节点 ? { 原节点 } : {}) });
    if (r.ok && r.画像项?.length) {
      const 节点 = r.推进 ? (await prisma.project.findUnique({ where: { id: projectId }, select: { node: true } }))?.node : undefined;
      const 问 = 档 && !r.节点变了 && (await 推进问(me, projectId)) || undefined;
      return { 卡: 余卡, 已填: { ...(问 ? { 问 } : {}), 项目: projectId, 项目名: 卡.targetName, 画像项: r.画像项, 可撤: !!r.撤销, ...(节点 ? { 推进: 节点 } : {}), ...(r.号 ? { 号: r.号 } : {}), ...(r.节点变了 ? { 节点变了: r.节点变了 } : {}), ...(r.撤销 ? { 撤销: r.撤销 } : {}) } };
    }
  } catch (e) {
    console.warn("[沟通自动填] 没写成（已忽略，不影响沟通）：", (e as Error | null)?.name ?? "未知错误");
  }
  // 沟通在等模型时被撤销了：整张卡都不出
  if (!(await prisma.followUp.findFirst({ where: { id: followUpId, deletedAt: null }, select: { id: true } }))) return { 卡: null };
  // 没写成：并发的另一次写过了就只剩覆盖项；否则整张建议卡照旧给人确认
  return { 卡: (await 有记号(followUpId)).有 ? 余卡 : 卡 };
}
