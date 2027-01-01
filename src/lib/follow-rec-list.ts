/**
 * 沟通列表上的已存录音（T-0519 单 3）：一批沟通编号一次查出来，拼成附件那种行，交给 lib/biz-core/attachments.ts 沟通附件们。
 * 不另判权限：调用方给的编号都先过了「能看这条沟通的附件」，只给本人的那几处按 传的人 滤、删钮按 附件带删权 算（录音当作者传的附件、保存时刻当上传时刻）；
 * 真要听、看文字、删时，接口再走 follow-rec-saved.ts 判一次。转写文字、原文件名不放进行里，点开才取（教练看到的要打码）。不看开关：关了以后已存的照样列。
 */
import { defaultClient } from "@/lib/prisma";
import { 分段查 } from "@/lib/sql-chunk";
import { getSetting } from "@/lib/settings";
import type { 附件 } from "@/lib/attachment-rules";

/** 沟通录音开关的设置键（这里放着、follow-rec.ts 转出：那边引的东西多，附件这条链不引它） */
export const 沟通录音开关键 = "enterprise.followRec.on";

export async function 沟通录音行们(followUpIds: string[]): Promise<{ followUpId: string; 行: 附件 }[]> {
  if (!followUpIds.length) return []; // 不判版本：沟通录音只有企业版会写进来
  // 开关从没设过 = 从来录不出沟通录音（开始录要开关开着）：不查。走设置缓存，不多一句；开过又关掉的值还在，已存的照样列
  if ((await getSetting(沟通录音开关键)) === null) return [];
  const 们 = await 分段查(followUpIds, (段) => defaultClient.entCoachRecording.findMany({ where: { followUpId: { in: 段 }, purpose: "沟通", deletedAt: null },
    orderBy: { createdAt: "asc" },
    select: { id: true, followUpId: true, authorId: true, bytes: true, durationMs: true, audioPath: true, audioPurgedAt: true, createdAt: true, endedAt: true },
  }));
  return 们.flatMap((r) => (r.followUpId ? [{ followUpId: r.followUpId, 行: {
    id: r.id, name: "沟通录音", mime: "audio/mp4", size: r.bytes ?? 0, width: null, height: null,
    createdAt: (r.endedAt ?? r.createdAt).toISOString(), 有文件: !!r.audioPath && !r.audioPurgedAt, 传的人: r.authorId,
    录音: { 时长毫秒: r.durationMs, 声音已删: !!r.audioPurgedAt },
  } }] : []));
}
