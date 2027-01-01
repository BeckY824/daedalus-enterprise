/** 记沟通时录音 / 传录音 / 贴纪要（T-0519 单 3）给界面用的三步（走 /api/coach-rec/follow）；保存仍走 记项目沟通Action（带录音id），这里不写沟通 */
import { defaultClient } from "@/lib/prisma";
import { 停用话, 包停了 } from "@/lib/packs-off";
import { 贴纪要整理 } from "./follow-rec-paste";
import { 会议纪要原文名 } from "./follow-rec-summary";
import { 不能录沟通话, 沟通录音开着 } from "./follow-rec";
import { 不让新录话 } from "./recording/rec-storage";
import { 没配好话 } from "@/lib/ai-tab-name";
import { 我的录音草稿, 录音可用, type 人, type 录音给界面 } from "./recording/rec-db";
import { 草稿保留天, 是录音编号 } from "@/lib/biz-core/rec-words";
import { 读组织 } from "@/lib/biz-core/org";
import { 正在切换视图 } from "@/lib/biz-core/view-as";
import { 页面停用清理 } from "./recording/rec-keep-old";

export type 沟通录音入口 = { 账号: string; /** 不能记这个项目 / 切换视图：三种都灰 */ 不能: string | null; /** 没配转写、空间满了：只灰录音两项 */ 录音不能: string | null; 草稿们: 录音给界面[]; /** 开关关着但本人留着草稿：只能看和删 */ 已关?: true; /** 停用清理设置开着（T-1150）：这些草稿不会自动删 */ 留旧?: true };

/** 开关关着且没有本人草稿 = null，界面什么都不摆。没选项目也问（只为知道开没开） */
export async function 读沟通录音入口(me: 人, projectId: string | null): Promise<沟通录音入口 | null> {
  // 停着教练（T-1813）：草稿也写不进去，整块不摆
  if (包停了("教练")) return null;
  if (!(await 沟通录音开着())) {
    const 留着 = typeof projectId === "string" && projectId ? await 我的录音草稿(me, projectId, "沟通") : [];
    return 留着.length ? { 账号: me.id, 已关: true, ...(await 页面停用清理() ? { 留旧: true as const } : {}), 不能: null, 录音不能: null, 草稿们: 留着 } : null;
  }
  if (typeof projectId !== "string" || !projectId) return { 账号: me.id, 不能: "先选好项目", 录音不能: null, 草稿们: [] };
  const 不能 = (await 正在切换视图()) ? "切换视图时不能录音、整理" : await 不能录沟通话(me, projectId, await 读组织());
  if (不能) return { 账号: me.id, 不能, 录音不能: null, 草稿们: [] };
  const 录音不能 = (await 录音可用("沟通")) ? await 不让新录话("沟通") : 没配好话;
  return { 账号: me.id, 不能: null, 录音不能, 草稿们: await 我的录音草稿(me, projectId, "沟通") };
}

export async function 贴纪要给界面(me: 人, projectId: unknown, 文: unknown): Promise<{ ok: true; 纪要: string; 原文名: string } | { ok: false; error: string }> {
  const r = await 贴纪要整理(me, { projectId, 文 });
  return r.ok ? { ...r, 原文名: 会议纪要原文名 } : r;
}

/** 点「整理好了」通知进来：能填 = null，不能 = 一句人话。别人的和编号不存在说同一句，不透露有没有这条 */
export async function 通知录音不能填话(me: 人, projectId: string, 号: string): Promise<string | null> {
  if (包停了("教练")) return 停用话("教练");
  if (!(await 沟通录音开着())) return "沟通录音现在没开放";
  if (await 正在切换视图()) return "切换视图时打不开录音，请先退出切换视图";
  const r = 是录音编号(号) ? await defaultClient.entCoachRecording.findUnique({
    where: { id: 号 }, select: { authorId: true, projectId: true, purpose: true, status: true, followUpId: true, startedAt: true, deletedAt: true },
  }) : null;
  if (!r || r.authorId !== me.id || r.projectId !== projectId || r.purpose !== "沟通") return "这条录音不是你录的，或者已经不在了，只有录的人能打开";
  if (r.followUpId) return "这条录音已经存成沟通了，在沟通记录里看";
  if (r.deletedAt || r.status === "已放弃") {
    // 停用清理开着时草稿会放过 7 天，这时收掉的多半是本人删的，不说自动删
    const 到期 = !!r.deletedAt && r.deletedAt.getTime() - r.startedAt.getTime() >= 草稿保留天 * 86_400_000 && !(await 页面停用清理());
    return 到期 ? `这条录音放满 ${草稿保留天} 天没保存，已经自动删了` : "这条录音已经放弃了，要记的话请重新录或直接写";
  }
  return await 不能录沟通话(me, projectId, await 读组织());
}
