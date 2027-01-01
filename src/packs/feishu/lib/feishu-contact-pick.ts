/**
 * 飞书卡片选联系人 / 记为项目进程（T-0727）：判断就是 saveFollowUp 那道总闸，这里只在写之前先问一句，好把按钮摆出来。
 * 清单存在卡片态里，回调只带序号；写的时候总闸和写入链照样重核。都在发送人身份下调。
 */
import { 读项目, 读沟通原文, 读客户 } from "@/lib/pack-read";
import type { SessionUser } from "@/lib/auth";
import { 包库 } from "@/lib/pack-db";
import { 分段查 } from "@/lib/sql-chunk";
import { recordAudit } from "@/lib/audit";
import { 记项目进程 } from "@/lib/project/process-note";
import { 默认进程类型 } from "@/lib/project-core/process-note-words";
import { 联系人总闸 } from "@/lib/enterprise/follow-contact-gate";
import { 名字打码器 } from "@/lib/enterprise/name-mask";
import { 已记进程话 } from "@/lib/enterprise/follow-contact-gate-words";
import { 读草稿 } from "@/packs/feishu/lib/feishu-direct";
import { 飞书直写开着 } from "@/packs/feishu/lib/feishu-events";
import { 按总结文组 } from "@/packs/feishu/lib/feishu-summary";
import { 取本人判, 是本人的 } from "@/packs/feishu/lib/feishu-inbox";
import { 读卡片态, 存态, 画卡, 更新卡, type 卡片态, type 发卡依赖 } from "@/packs/feishu/lib/feishu-card-flow";

const prisma = 包库("飞书");

export type 选联系人 = { 客户id: string; 项们: { id: string; name: string }[]; 进程项目们: { id: string; name: string }[]; 项目id?: string };

export const 进程项目上限 = 3;

/** 要让人先定联系人 = 返回清单和那句话；不用问（认得出、不归总闸管、没可点的、这行不是待写）= null，照旧走写入链 */
export async function 要问联系人(我: SessionUser, 入站id: string, 客户id: string, 项目id?: string, 联系人上限 = 8): Promise<{ 联系人: 选联系人; 话: string; draftJson: string | null } | null> {
  const 行 = await prisma.inboundCommunicationIngest.findUnique({ where: { id: 入站id }, select: { status: true, draftJson: true } });
  if (行?.status !== "draft") return null;
  const 判 = await 联系人总闸(我, { customerId: 客户id, projectId: 项目id }, "OTHER");
  if (!判 || 判.ok) return null;
  const { 联系人们, 项目们 } = 判.缺联系人;
  if (!联系人们.length && !项目们.length) return null;
  // 卡上已经点过项目的，记进程只给那一个
  const 进程的 = 项目id && 项目们.some((p) => p.id === 项目id) ? 项目们.filter((p) => p.id === 项目id) : 项目们.slice(0, 进程项目上限);
  // 按钮上的字按看的人打（T-1193）：点了按编号办
  const 打 = await 名字打码器(我.id);
  const 打过 = (们: { id: string; name: string }[]) => 们.map((x) => ({ ...x, name: 打.名(x.name, 客户id) }));
  return { 联系人: { 客户id, 项们: 打过(联系人们.slice(0, 联系人上限)), 进程项目们: 打过(进程的), ...(项目id ? { 项目id } : {}) }, 话: 判.error, draftJson: 行.draftJson };
}

const 进程正文 = (态: Pick<卡片态, "要点" | "条">) => {
  const 原话 = (态.条 ?? []).map((x) => (x.文 ? `${x.谁}：${x.文}` : "")).filter(Boolean).join("\n");
  return [态.要点, 原话 && `聊天原文：\n${原话}`].filter(Boolean).join("\n\n");
};

/** 卡上和飞书消息页记进程共用：先占行再写，连点两下只记一条；入站行标「已看」（原文和附件还在飞书消息页，不丢） */
async function 记成进程(我: SessionUser, 入站id: string, 项: { id: string }, 内容: string, 来处: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const 占 = await prisma.inboundCommunicationIngest.updateMany({ where: { id: 入站id, status: "draft" }, data: { status: "seen" } });
  if (!占.count) return { ok: false, error: "这条消息刚刚处理过了" };
  const r = await 记项目进程(我, 项.id, { kind: 默认进程类型, content: 内容.slice(0, 5000) }).catch(() => ({ ok: false as const, error: "没记上，请稍后再点" }));
  if (!r.ok) {
    await prisma.inboundCommunicationIngest.updateMany({ where: { id: 入站id, status: "seen" }, data: { status: "draft" } });
    return { ok: false, error: r.error };
  }
  // 按钮上的名字可能打过码：审计按编号取原名
  const 原 = await 读项目("飞书").project.findUnique({ where: { id: 项.id }, select: { name: true } }).catch(() => null);
  await recordAudit({ user: 我, action: "create", entity: "EntProjectNote", entityId: r.id, summary: `在项目「${原?.name ?? ""}」记了一条项目进程（${来处}）` }).catch(() => null);
  return { ok: true };
}

/** 点卡上的「记为项目进程」：聊天原话和要点一起记进项目进程 */
export async function 卡上记进程(我: SessionUser, 入站id: string, 态: 卡片态, 客户id: string | null, 序: number | null): Promise<{ 态: 卡片态; 提示: string } | { 败: string }> {
  const 项 = 态.联系人 && 态.联系人.客户id === 客户id ? 态.联系人.进程项目们[序 ?? -1] : undefined;
  if (!项) return { 败: "选择无效，请重新点" };
  const r = await 记成进程(我, 入站id, 项, 进程正文(态), "飞书卡片");
  return r.ok ? { 态: { ...态, 终: "进程" }, 提示: 已记进程话 } : { 败: r.error };
}

const 页上无权话 = "这条消息不存在或你无权处理";

export const 刚记过一样的话 = "刚记过一样的一条";
const 一样的窗毫秒 = 10 * 60_000;

/** 飞书消息页写沟通前问一句：10 分钟内，我的另一条内容一样的消息已经记到同一客户同一联系人上（只提醒，确认了照记） */
export async function 刚记过一样的沟通(我: SessionUser, 入站id: string, 客户id: string, 项目id?: string, 联系人id?: string, 现在: Date = new Date()): Promise<boolean> {
  const 行 = await 页上核(我, 入站id, 客户id);
  const 文 = 行 ? 读草稿(行.draftJson)?.文.trim() : "";
  if (!行 || !文) return false;
  const 起 = new Date(现在.getTime() - 一样的窗毫秒);
  const 别 = await prisma.inboundCommunicationIngest.findMany({
    where: { id: { not: 入站id }, channel: "feishu", status: "confirmed", customerId: 客户id, senderExternalId: 行.senderExternalId, updatedAt: { gte: 起 }, followUpId: { not: null } },
    select: { followUpId: true, draftJson: true }, orderBy: { updatedAt: "desc" }, take: 50,
  });
  const ids = 别.filter((x) => 读草稿(x.draftJson)?.文.trim() === 文).map((x) => x.followUpId!);
  if (!ids.length) return false;
  const 判 = 联系人id ? null : await 联系人总闸(我, { customerId: 客户id, projectId: 项目id }, "OTHER");
  const 联系人 = 联系人id ?? (判?.ok ? 判.contactId : null);
  return (await 分段查(ids, (段) => 读沟通原文("飞书").followUp.findMany({ where: { id: { in: 段 }, contactId: 联系人, deletedAt: null, createdAt: { gte: 起 } }, select: { id: true }, take: 1 }))).length > 0;
}

/** 飞书消息页：这条是不是我的、客户我看不看得到（要问联系人 本身不核，卡上那条路回调里核过了） */
async function 页上核(我: SessionUser, 入站id: string, 客户id: string) {
  if ((我 as { 视图由?: unknown }).视图由 || typeof 入站id !== "string" || !入站id || typeof 客户id !== "string" || !客户id) return null;
  const 行 = await prisma.inboundCommunicationIngest.findFirst({ where: { id: 入站id, channel: "feishu" }, select: { senderExternalId: true, draftJson: true } });
  if (!行 || !是本人的(行, await 取本人判(我.id), 我.id)) return null;
  return (await 读客户("飞书").customer.findUnique({ where: { id: 客户id }, select: { id: true } })) ? 行 : null;
}

/** 飞书消息页点「写入」、还没点联系人时先问一句（和转发卡同一套判断）；null = 不用问，照旧写 */
export async function 页上问联系人(我: SessionUser, 入站id: string, 客户id: string, 项目id?: string) {
  return (await 页上核(我, 入站id, 客户id)) ? 要问联系人(我, 入站id, 客户id, 项目id, 200) : null;
}

/** 飞书消息页点「记为项目进程」：项目只认总闸此刻给得出的；记完卡片一并改成已记进程 */
export async function 页上记进程(我: SessionUser, 入站id: string, 客户id: string, 项目id: string, 依赖: 发卡依赖 = {}, 再记 = false, 现在: Date = new Date()): Promise<{ ok: true; message: string } | { ok: false; error: string; 重复?: true }> {
  // 和这一页别的动作同一道门：功能没开、切换视角时都不写
  if (!飞书直写开着()) return { ok: false, error: "此功能未开放" };
  if ((我 as { 视图由?: unknown }).视图由) return { ok: false, error: "视图模式下不能处理飞书消息" };
  const 行 = await 页上核(我, 入站id, 客户id);
  if (!行) return { ok: false, error: 页上无权话 };
  const 判 = await 联系人总闸(我, { customerId: 客户id, projectId: 项目id }, "OTHER");
  const 项 = 判 && !判.ok ? 判.缺联系人.项目们.find((p) => p.id === 项目id) : undefined;
  if (!项) return { ok: false, error: "这个项目现在记不了进程，请刷新看看" };
  const 态 = 读卡片态(行.draftJson);
  const 草 = 读草稿(行.draftJson);
  const 内容 = (态 && 进程正文(态)) || (草?.文 ? 按总结文组(草.总结, 草.文) : "");
  if (!内容) return { ok: false, error: "这条消息没有读出内容，请到项目里记进程" };
  const 一样 = 再记 ? null : await 读沟通原文("飞书").entProjectNote.findFirst({ where: { projectId: 项.id, ownerId: 我.id, content: 内容.slice(0, 5000).trim(), createdAt: { gte: new Date(现在.getTime() - 一样的窗毫秒) } }, select: { id: true } });
  if (一样) return { ok: false, error: 刚记过一样的话, 重复: true };
  const r = await 记成进程(我, 入站id, 项, 内容, "飞书消息页");
  if (!r.ok) return r;
  if (态 && !态.终) {
    const 新 = { ...态, 终: "进程" as const };
    await 存态(入站id, 新).then(() => 更新卡(新, 画卡(新), 依赖)).catch((e: unknown) => console.warn(`[feishu-contact-pick] 记进程后改卡没做完 id=${入站id} ${e instanceof Error ? e.message : ""}`));
  }
  return { ok: true, message: 已记进程话 };
}
