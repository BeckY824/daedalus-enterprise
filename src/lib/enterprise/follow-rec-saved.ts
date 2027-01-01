/**
 * 已保存的沟通录音（T-0519 单 1b）：谁能听、看文字、删，和存 / 删之后重判有效。
 * 看和听 = 能看这条沟通附件的人，删 = 本人保存后 30 分钟内、系统管理员：都走附件那一份判定（api/attachments/access.ts），录音当作者传的附件、保存时刻当上传时刻，不另写规则。
 * 不看开关：开关关掉以后，已保存的照常能听、能删。
 */
import { prisma, defaultClient } from "@/lib/prisma";
import { 主题写, 看全部 } from "@/lib/team-scope";
import { recordAudit } from "@/lib/audit";
import { 认附件父记录 } from "@/lib/biz-core/attach-parent-enroll";
import { 读组织 } from "@/lib/biz-core/org";
import { 给人看的文件名, 给人看的文字 } from "./recording/rec";
import { 文件名打码 } from "@/lib/biz-core/notice-mask";
import { 公海附件名, 附件客户在公海 } from "@/lib/biz-core/pool-attach-name";
import { 公海文字打码 } from "@/lib/biz-core/phone-mask";
import { 删录音文件 } from "./recording/rec-store";
import { 读录音, 读项目, 不行, 记音频已删, type 人, type 结果 } from "./recording/rec-db";
import { 记无效标记 } from "./meaningless-dup";
import { 附件落库后重算停表 } from "./reply-overdue";
import { 存沟通后重算三态 } from "./tri-state-db";

type 录音库行 = NonNullable<Awaited<ReturnType<typeof 读录音>>>;
export type 已存录音 = 录音库行 & { followUpId: string };
export const 是已存沟通录音 = (r: 录音库行 | null): r is 已存录音 => !!r && r.purpose === "沟通" && !!r.followUpId;

export const 认已存录音 = (r: 已存录音, 要改: false | "删") =>
  认附件父记录({ opportunityId: null, leadId: null, contactId: null, projectId: null, followUpId: r.followUpId, userId: r.authorId, createdAt: r.endedAt ?? r.createdAt }, 要改);

/** 能不能听：声音还在、看得到这条沟通的附件 */
export async function 能听已存录音(r: 已存录音): Promise<boolean> {
  return !r.deletedAt && !r.audioPurgedAt && !("错" in (await 认已存录音(r, false)));
}

export type 已存录音给界面 = { 用途: "沟通"; id: string; followUpId: string; status: string; 文件名: string | null; 时长毫秒: number | null; 转写: string | null; 能听: boolean; 声音已删: boolean; 能删: boolean; /** 转写出错、没有文字（和录音里本来没话分开写） */ 没转成: boolean };
/** 看文字（GET :id/status）：看得到这条沟通附件的人；教练看到的号码打码。客户在公海、或只给本人看自己传的：转写、文件名打码，判断同附件文件名（api/attachments/[id]/route.ts） */
export async function 看已存录音(me: 人, r: 已存录音): Promise<结果<{ 录音: 已存录音给界面 }>> {
  const 父 = await 认已存录音(r, false);
  if (r.deletedAt || "错" in 父) return 不行("找不到这条录音", 404);
  const [org, p, 删, 在公海] = await Promise.all([读组织(), 读项目(r.projectId), 认已存录音(r, "删"), 附件客户在公海({ followUpId: r.followUpId })]);
  const 打码 = !!父.只本人传的 || 在公海;
  const 名 = 给人看的文件名(r.fileName, me, org, p);
  return { ok: true, 录音: {
    用途: "沟通", id: r.id, followUpId: r.followUpId, status: r.status, 文件名: 名 && 公海附件名(名, 打码), 时长毫秒: r.durationMs,
    转写: 公海文字打码(给人看的文字(r.transcript, me, org, p), 打码), 没转成: !r.transcript && !!r.error, 能听: !r.audioPurgedAt && !!r.audioPath, 声音已删: !!r.audioPurgedAt, 能删: !("错" in 删),
  } };
}

/** 贴纪要留下的原文下载时的文字：打码和录音转写同一把尺（教练看到的号码打码；客户在公海、只给本人看自己传的也打）。能不能看由调用方先认过 */
export async function 纪要原文给人看(me: 人, followUpId: string, 文: string, 打码: boolean): Promise<string> {
  const f = await 看全部(() => prisma.followUp.findUnique({ where: { id: followUpId }, select: { projectNode: { select: { projectId: true } } } }));
  const [org, p] = await Promise.all([读组织(), f?.projectNode ? 读项目(f.projectNode.projectId) : null]);
  return 公海文字打码(给人看的文字(文, me, org, p), 打码) ?? "";
}

/** 录音挂上 / 删掉以后，这条沟通算不算有效重判（同附件落库、删附件后那几步）；出错都吞，录音已经存好 / 删好了 */
export async function 沟通录音变后重判(followUpId: string, 删了: boolean): Promise<void> {
  await 记无效标记(prisma, followUpId).catch(() => null);
  await 附件落库后重算停表(followUpId, new Date(), 删了);
  await 看全部(() => prisma.followUp.findUnique({ where: { id: followUpId }, select: { customerId: true } }))
    .then((f) => 存沟通后重算三态(f?.customerId)).catch((e) => console.error("沟通录音变动后重算三态失败", e));
}

/** 主动删（POST :id/abandon）：行留着标已删，文件当场删（删不掉的由清理一轮兜底） */
export async function 删已存录音(me: 人, r: 已存录音): Promise<结果> {
  if ("错" in (await 认已存录音(r, false))) return 不行("找不到这条录音", 404);
  if (r.deletedAt) return { ok: true };
  const 权 = await 认已存录音(r, "删");
  if ("错" in 权) return 不行(权.错, 权.状态);
  const 改 = await 主题写(() => defaultClient.entCoachRecording.updateMany({ where: { id: r.id, followUpId: r.followUpId, deletedAt: null }, data: { deletedAt: new Date() } }));
  if (改.count !== 1) return { ok: true };
  if (await 删录音文件(r).then(() => true, () => false)) await 记音频已删(r.id);
  await 沟通录音变后重判(r.followUpId, true);
  await recordAudit({ user: me, action: "delete", entity: "EntCoachRecording", entityId: r.id, summary: `删了${权.叫法}的${r.fileName ? `录音文件「${文件名打码(r.fileName)}」` : "录音"}${权.删依据 ? `，${权.删依据}删` : ""}` });
  return { ok: true };
}
