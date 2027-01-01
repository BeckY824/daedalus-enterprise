/**
 * 贴会议纪要整理（T-0519 单 2，给「新建沟通」AI 录入用）：只出纪要文字，不写沟通、不存附件；界面拿去填进弹窗，本人改好再存。
 * 和录音共用沟通录音开关、共用「能在这个项目记沟通」；录音空间满了不影响这里。用量、点数记在本人名下。
 */
import { recordAiUse } from "@/lib/ai-usage";
import { consumeUserAiQuota } from "@/lib/ai-quota";
import { AI沟通纪要, 纪要字数上限, 太长话, 太长错, 纪要正文字数 } from "./follow-rec-summary";
import { 回的不对错, 最少可总结字数 } from "./recording/rec-summary";
import { 不能录沟通话, 沟通录音开着, 沟通录音没开放话 } from "./follow-rec";
import { 读组织 } from "@/lib/biz-core/org";
import { 正在切换视图 } from "@/lib/biz-core/view-as";
import type { 人 } from "./recording/rec-db";

export async function 贴纪要整理(me: 人, 输入: { projectId?: unknown; 文?: unknown }): Promise<{ ok: true; 纪要: string } | { ok: false; error: string }> {
  const 不 = (error: string) => ({ ok: false as const, error });
  if (!(await 沟通录音开着())) return 不(沟通录音没开放话);
  if (await 正在切换视图()) return 不("切换视图时不能整理");
  if (typeof 输入.projectId !== "string" || !输入.projectId) return 不("先选好项目");
  const 不能 = await 不能录沟通话(me, 输入.projectId, await 读组织());
  if (不能) return 不(不能.replace("，录不了音", ""));
  const 文 = typeof 输入.文 === "string" ? 输入.文.trim() : "";
  if (文.length > 纪要字数上限) return 不(`${太长话("会议纪要")}，请删短一些或分两次贴`);
  if (纪要正文字数(文) < 最少可总结字数) return 不(`内容太短（不到 ${最少可总结字数} 字），请直接写进沟通内容`);
  const 等 = consumeUserAiQuota(me);
  if (等 !== null) return 不(`操作太频繁，${等} 秒后再试`);
  const 记 = () => recordAiUse(me, "followSum", "会议纪要整理", 输入.projectId as string).catch(() => {});
  try {
    const 果 = await AI沟通纪要(文, "会议纪要", { 用户: me.id });
    if (果.调了) await 记();
    return 果.纪要 ? { ok: true, 纪要: 果.纪要 } : 不("看不出谈了什么，请自己写");
  } catch (e) {
    if (e instanceof 回的不对错) await 记();
    if (e instanceof 太长错) return 不(e.message);
    console.warn(`[会议纪要整理] 出错：${e instanceof Error ? e.message.slice(0, 200) : e}`);
    return 不(e instanceof Error && /[\u4e00-\u9fa5]/.test(e.message) ? e.message.replace(/（模型 [^）]*）/g, "").slice(0, 80) : "AI 没回话，稍后再试");
  }
}
