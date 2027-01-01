/**
 * 「飞书消息」页记售后回访（T-1381）：客户只有交付结清的项目能记时，页上列出这些项目让人点，点了记成售后回访。
 * 规矩和飞书卡同一套（只有一个也不自动记、点时按现在的项目重判），页上放得下就全列。能不能记仍由 saveFollowUp 再核。
 */
import { 读客户 } from "@/lib/pack-read";
import type { SessionUser } from "@/lib/auth";
import type { ApplyResult } from "@/app/(app)/dashboard/apply";
import type { Proposal } from "@/lib/agent/proposals";
import { 包库 } from "@/lib/pack-db";
import { 可记沟通项目们 } from "@/lib/biz-core/follow-needs-project";
import { 有规矩 } from "@/lib/house-rules";
import { 取本人判, 是本人的, type 挑客户结果 } from "@/packs/feishu/lib/feishu-inbox";
import { 项目钮字 } from "@/packs/feishu/lib/feishu-card";
import { 判项目, 飞书记不了话 } from "@/packs/feishu/lib/feishu-project-pick";
import { 套写卡, 售后项目变了话 } from "@/packs/feishu/lib/feishu-after-sale";

const prisma = 包库("飞书");

export const 页上只有交付话 = "这位客户只有已交付的项目，点下面的项目记售后回访";

export type 页售后 = { 项们: { id: string; 字: string }[] };

/** 这一行是我待写的、客户我看得到，才往下判；别的情况交给 挑客户写入 照现有的话回 */
async function 能判(我: SessionUser, 入站id: string, 客户id: string): Promise<boolean> {
  if (!有规矩("飞书") || typeof 入站id !== "string" || !入站id || typeof 客户id !== "string" || !客户id) return false;
  const 行 = await prisma.inboundCommunicationIngest.findFirst({ where: { id: 入站id, channel: "feishu", status: "draft" }, select: { senderExternalId: true, draftJson: true } });
  if (!行 || !是本人的(行, await 取本人判(我.id), 我.id)) return false;
  return !!(await 读客户("飞书").customer.findUnique({ where: { id: 客户id }, select: { id: true } }));
}

/**
 * 写之前先认：回 = 这次不写，原样回给页上；套 = 点的是售后项目、照写但套上售后回访标记；null = 有在推项目等，照旧
 */
export async function 页上认售后(我: SessionUser, 入站id: string, 客户id: string, 项目id: string | undefined, 点售后: boolean): Promise<{ 回: Extract<挑客户结果, { ok: false }> & { 售后?: 页售后 } } | { 套: (写卡: (c: Proposal) => Promise<ApplyResult>, 联系人id?: string) => ReturnType<typeof 套写卡> } | null> {
  if (!(await 能判(我, 入站id, 客户id))) return null;
  const 们 = await 可记沟通项目们(我, 客户id);
  const 只售后 = !们.可记.length && 们.售后.length > 0;
  if (!点售后 && !只售后) return null;
  const 项们 = 们.售后.map((p) => ({ id: p.id, 名: p.name, 辅: "", ...(p.建 ? { 建: p.建 } : {}) }));
  const 列: 页售后 = { 项们: 项们.map((p) => ({ id: p.id, 字: 项目钮字(p, 项们, 200) })) };
  if (!点售后) return { 回: { ok: false, error: 页上只有交付话, 售后: 列 } };
  if (只售后 && 项们.some((p) => p.id === 项目id)) {
    const 存 = { 种: "多个" as const, 选: { 客户id: 客户id, 项们, 更多: 0, 出卡于: 0, 售后: true as const } };
    return { 套: (写卡, 联系人id) => 套写卡(写卡, 存, 项目id, 联系人id) };
  }
  // 点之前项目变了（撤回交付、新建了在推项目等）：不写，说原因，刷出现在的项目
  if (只售后) return { 回: { ok: false, error: 售后项目变了话, 售后: 列 } };
  const 空话 = 们.可记.length ? undefined : (await 飞书记不了话(我, 客户id)) || undefined;
  return { 回: { ok: false, error: 售后项目变了话, 项目们: 们.可记, 项目已变: true, ...(空话 ? { 空话 } : {}) } };
}

/** 没写成、是因为还没有项目、我又能给 TA 建：回客户 id，页上在话后给「去建项目」 */
export async function 页上可建项目(我: SessionUser, 客户id: string, 现在: number = Date.now()): Promise<string | undefined> {
  const 判 = await 判项目(我, 客户id, 现在).catch(() => null);
  return 判?.种 === "不能" ? 判.建客户 : undefined;
}
