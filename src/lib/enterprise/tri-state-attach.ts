/**
 * 判有效沟通要看的「这条沟通带什么」：附件类型（E-843）+ 飞书转来的聊天原文（242-1 / 261-4）。
 * 从 tri-state-db 拆出（行数基线）；tri-state-db 仍再导出这两个函数，旧调用方不用改。
 *
 * 聊天原文的来源（261-4）：先按 followUpId 取入站行 draftJson 里的原文（删附件、文件丢、没挂上、员工自传同名文件都不影响），
 * 取不到才读附件「聊天原文.txt」。空文件 = 没内容（不算有效）；读盘失败 = 读不到（按算有效）。批量判一次取齐、不逐条查库。
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 登记读沟通附件 } from "@/lib/biz-core/follow-attach-enroll";
import { 读聊天原文们, 是聊天原文附件, 真读字节, type 读字节 } from "./feishu-raw-judge";
import { 读AI复核们 } from "@/lib/biz-core/ai-judge";
import { 压短句连续, type 认真行 } from "@/lib/biz-core/short-streak";
import { 读占位词 } from "@/lib/biz-core/judge-words"; import { 分段查 } from "@/lib/biz-core/chunk-400";
import { 有内容的沟通, 附件认法, type 判定词表, type 沟通附件 } from "@/lib/biz-core/tri-state-quota";

/** 入站行没传（旧调用方的窄 db）就用全局 prisma 读：入站原文是早已提交的数据，不受事务影响 */
type 库 = Pick<Prisma.TransactionClient, "attachment"> & Partial<Pick<Prisma.TransactionClient, "entFollowAiJudge" | "entCoachRecording" | "followUp">> & Partial<Pick<Prisma.TransactionClient, "inboundCommunicationIngest">>;

const 入站原文 = (draftJson: string | null): string => {
  try { const t = JSON.parse(draftJson ?? "null") as { 文?: unknown; 总结?: unknown } | null; return typeof t?.总结 === "string" && typeof t.文 === "string" ? t.文 : ""; } catch { return ""; }
};

/** E-843：这些沟通带什么附件（录音 / 通话记录 = audio 类、图片）+ 聊天原文。附件是保存后才传的，所以计时链每次判有效都现查。db 默认全局 prisma；事务里要传事务的 db（E-864） */
export async function 读沟通附件们(ids: readonly string[], 词: 判定词表, db: 库 = prisma, 读: 读字节 = 真读字节, 原样 = false): Promise<Map<string, 沟通附件>> {
  const 出 = new Map<string, 沟通附件>();
  if (!ids.length) return 出;
  const 全 = [...new Set(ids)];
  const [行们, 入站们] = await Promise.all([
    分段查(全, (段) => db.attachment.findMany({ where: { followUpId: { in: 段 } }, select: { id: true, followUpId: true, mime: true, tag: true, name: true } })),
    分段查(全, (段) => (db.inboundCommunicationIngest ?? prisma.inboundCommunicationIngest).findMany({ where: { followUpId: { in: 段 } }, select: { followUpId: true, draftJson: true } })),
  ]);
  const 入站文 = new Map<string, string>();
  for (const r of 入站们) { const 文 = r.followUpId ? 入站原文(r.draftJson) : ""; if (r.followUpId && 文.trim() && !入站文.has(r.followUpId)) 入站文.set(r.followUpId, 文); }
  // 入站行有原文的跟进不再读附件文件
  const 原文们 = await 读聊天原文们(行们.filter((a) => !a.followUpId || !入站文.has(a.followUpId)), 读);
  for (const a of 行们) {
    if (!a.followUpId) continue;
    const x = 出.get(a.followUpId) ?? {};
    if (词.首条) x[附件认法(a)] = true;
    if (!入站文.has(a.followUpId) && 是聊天原文附件(a.name) && !原文们.has(a.followUpId)) x.原文读不到 = true; // 248：读盘失败按算有效
    出.set(a.followUpId, x);
  }
  // T-0519：保存过的沟通录音直接算录音，声音到期删了（audioPurgedAt）照算，主动删的（deletedAt）不算；窄 db 没带这张表就用全局 prisma
  if (词.首条) {
    const 录音们 = await 分段查(全, (段) => (db.entCoachRecording ?? prisma.entCoachRecording).findMany({ where: { followUpId: { in: 段 }, purpose: "沟通", deletedAt: null }, select: { followUpId: true } }));
    for (const r of 录音们) if (r.followUpId) 出.set(r.followUpId, { ...出.get(r.followUpId), 录音通话: true });
  }
  for (const [id, 文] of 入站文) { const x = 出.get(id) ?? {}; x.原文 = 文; delete x.原文读不到; 出.set(id, x); }
  for (const [id, 文] of 原文们) { const x = 出.get(id); if (x) { x.原文 = 文; delete x.原文读不到; } } // 空文件 = 原文 ""：没内容，不算有效
  // T-0532：规则判凑字 / 敷衍的 AI 复核结论（正文指纹对得上才算）；窄 db 没带这张表就用全局 prisma
  const 认真们: 认真行[] = [];
  for (const [id, 结] of await 读AI复核们(全, { entFollowAiJudge: (db.entFollowAiJudge ?? prisma.entFollowAiJudge) as never }, (f) => 认真们.push(f))) 出.set(id, { ...出.get(id), AI复核: 结 });
  if (!原样) await 压短句连续(出, 认真们, 词, db, (们) => 读沟通附件们(们, 词, db, 读, true));
  for (const [id, x] of [...出]) if (!Object.keys(x).length) 出.delete(id);
  return 出;
}

/**
 * 附件挂完后补记首次有效（248）：飞书是先写跟进、后挂「聊天原文.txt」，写的时候纪要短 = 无效，挂完按原文判才有效。
 * 带原文判有效、不带附件判无效、还没记过 → 记现在为首次有效，返回 true。已记过 / 本来就有效 / 仍无效 = false
 */
export async function 补记首次有效(
  db: Pick<Prisma.TransactionClient, "setting" | "followUpSource" | "entFollowUpFirstValid" | "followUp" | "attachment">,
  followUpId: string, 现在: Date = new Date(),
): Promise<boolean> {
  if (await db.entFollowUpFirstValid.findUnique({ where: { followUpId }, select: { followUpId: true } })) return false;
  const f = await db.followUp.findUnique({ where: { id: followUpId }, select: { content: true, createdAt: true } });
  if (!f) return false;
  const 词们 = await 读占位词(db);
  const AI生成 = !!(await db.followUpSource.findUnique({ where: { followUpId }, select: { followUpId: true } }));
  const 附件 = (await 读沟通附件们([followUpId], 词们, db)).get(followUpId);
  if (!附件) return false;
  const 判 = (a?: typeof 附件) => 有内容的沟通(f.content, { 占位词: 词们, AI生成, 写入: f.createdAt, 附件: a });
  if (!判(附件) || 判(undefined)) return false;
  await db.entFollowUpFirstValid.upsert({ where: { followUpId }, create: { followUpId, at: 现在 }, update: {} });
  return true;
}

// 开机登记（T-1909）：biz-core 的「历史待补」判定经登记口读附件
登记读沟通附件((ids, 词, db) => 读沟通附件们(ids, 词, db as 库 | undefined));
