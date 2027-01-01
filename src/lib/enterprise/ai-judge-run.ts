/**
 * T-0532 保存后的 AI 复核任务：规则判软无效（凑字 / 敷衍短句 / 整词重复；开了短句送 AI 时加上太短）的沟通，事务提交后交 AI 复核一次，存结论，再按新结论重判无效标记和三态钟。
 * 为什么不在保存事务里调：AI 最长等几秒，不能占着库事务；保存先按规则判存下（无效标记照记），AI 回来再改。
 * 同一条沟通两人同时改：结论带正文指纹，以最后保存的正文为准（先发的 AI 回来指纹对不上，不算数）。
 */
import { 全进程一份 } from "@/lib/process-als";
import { prisma } from "@/lib/prisma";
import { 可送AI复核, 短句可送, type 无效沟通原因 } from "@/lib/biz-core/tri-state-quota";
import { 复核一条, 落AI复核, type 判官 } from "@/lib/biz-core/ai-judge";
import { 读沟通附件们, 存沟通后重算三态 } from "./tri-state-db"; import { 读占位词 } from "@/lib/biz-core/judge-words";
import { 记无效标记, 判一条 } from "./meaningless-dup";
import { 没联系上的沟通 } from "./no-reach";
import { AI可用, 当前模型名, 真判官 } from "./ai-judge-llm";

export type 复核结果 = "已复核" | "不用复核" | "没找到" | "AI没开" | "已复核过" | "正文已改";
export const 调度延迟毫秒 = 1500;
export const 找不到重试 = { 次数: 3, 间隔毫秒: 2000 };

/** 在 prisma 上跑一条：判官默认真判官；强制 = 已有结论也重判（指定编号的重判脚本用）；只看不写 = 空跑，不调 AI；短句送AI 不传就看词表 */
export async function AI复核并重判(followUpId: string, 选: { 判官?: 判官; 超时?: number; 强制?: boolean; 空跑?: boolean; 短句送AI?: boolean } = {}): Promise<{ 结果: 复核结果; 原因?: 无效沟通原因 | null; 结论?: string }> {
  if (!选.判官 && !(await AI可用())) return { 结果: "AI没开" };
  const f = await prisma.followUp.findUnique({
    where: { id: followUpId },
    select: { id: true, type: true, title: true, content: true, customerId: true, createdAt: true, source: { select: { followUpId: true } }, dup: { select: { followUpId: true } }, p2Pending: { select: { followUpId: true } } },
  });
  if (!f) return { 结果: "没找到" };
  const 词们 = await 读占位词(prisma);
  const 附件 = (await 读沟通附件们([followUpId], 词们)).get(followUpId);
  // 规则判（不带 AI 结论）：不是软判定的一律不送
  const { AI复核: _略, ...无AI附件 } = 附件 ?? {};
  const 原因 = 判一条(f, 词们, 无AI附件);
  // 已有结论的不再送；例外：太短上次没看成（未复核），可以再送
  if (附件?.AI复核 && !选.强制 && !(原因 === "太短" && 附件.AI复核 === "未复核")) return { 结果: "已复核过" };
  // 重复上一条是硬门槛：同一条又贴一遍，不送 AI（审后修 1）
  // 按飞书聊天原文判的（E-1374 纪要变长变短都不改结果）同样不送：纪要不能绕过原文
  if (f.dup || 无AI附件.原文 !== undefined || !原因 || !可送AI复核(原因, f.content, 短句可送(词们, f.createdAt, 选.短句送AI ?? 词们.短句送AI))) return { 结果: "不用复核", 原因 };
  // T-1372：按没联系上记的短句不送（只在「太短」时查）
  if (原因 === "太短" && (await 没联系上的沟通([followUpId])).size) return { 结果: "不用复核", 原因 };
  if (选.空跑) return { 结果: "已复核", 原因, 结论: "空跑，没调 AI" };
  // 只送这条沟通自己的正文（总控定，审后修 6）：飞书聊天原文不送出去，哪怕规则是按原文判的
  const 正文 = f.content ?? "";
  const 结论 = await 复核一条(正文, 选.判官 ?? 真判官, 选.超时, 原因);
  // 等 AI 的几秒里正文可能被改：落结论前重读指纹，对不上就不写（改的那一下自己会重判并再请复核）
  if (!(await 落AI复核(prisma, followUpId, 正文, 结论, 选.判官 ? null : await 当前模型名(), 原因))) return { 结果: "正文已改", 原因 };
  // 刚看完的不再请一次：太短的未复核可重送，不拦这里会一直转
  await 记无效标记(prisma, followUpId, 词们, { 不请复核: true });
  await 存沟通后重算三态(f.customerId);
  return { 结果: "已复核", 原因, 结论 };
}

type 调度 = (followUpId: string) => void;
let 调度函数: 调度 | null = null;
/** 测试注入：传函数 = 保存时调它（不走定时器）；传 null = 恢复默认 */
export const 设AI复核调度 = (f: 调度 | null): void => { 调度函数 = f; };

/** 保存时真的排了 AI 复核的编号：保存返回值据此带 AI复核中（取一次就删；留着不取的最多留 500 个） */
const 排过 = 全进程一份("排过@enterprise/ai-judge-run.ts", () => new Set<string>());
const 记排过 = (id: string): void => {
  if (排过.size >= 500) 排过.clear();
  排过.add(id);
};
/** 保存返回值里并进去：这条真的排了 AI 复核、且 AI 现在配置着，才带 AI复核中: true；其余一律不带 */
export async function AI复核中带(followUpId: string | null | undefined): Promise<{ AI复核中?: true }> {
  if (!followUpId || !排过.delete(followUpId)) return {};
  return (await AI可用()) ? { AI复核中: true } : {};
}

/** 保存时（落无效标记）规则判成软无效、还没复核结论时调：事务提交后再跑。测试环境默认不排（没注入就不动） */
export function 请AI复核(followUpId: string): void {
  if (调度函数) {
    记排过(followUpId);
    调度函数(followUpId);
    return;
  }
  if (process.env.NODE_ENV === "test") return;
  记排过(followUpId);
  const 跑 = (剩: number) => {
    const t = setTimeout(() => {
      AI复核并重判(followUpId).then((r) => { if (r.结果 === "没找到" && 剩 > 0) 跑(剩 - 1); }).catch((e) => console.warn("[AI复核] 失败（按规则判）：", e instanceof Error ? e.message : e));
    }, 剩 === 找不到重试.次数 ? 调度延迟毫秒 : 找不到重试.间隔毫秒);
    t.unref?.();
  };
  跑(找不到重试.次数);
}
