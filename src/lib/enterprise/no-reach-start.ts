/**
 * 还没到第一次提醒就记了「没联系上」的线索：首页那句截止按多给半小时以后算（T-1815）。
 * 和记沟通的说明、回执、起链以后的倒计时同一个算法（超时时限们），这里只把算好的时刻换上去，不另算一套
 */
import { 有效顺延们 } from "./no-reach";
import { 接手时刻, 超时时限们 } from "./reply-overdue";
import { 规则开着 } from "@/lib/biz-core/rules";

/** 改 结果 里有顺延的那几条；现在停着、没有钟点的挪进 停着 */
export async function 起链前按顺延(候选: readonly { id: string; ownerId: string }[], 结果: Map<string, Date>, 停着: Set<string> | undefined, 现在: Date): Promise<void> {
  const 有的 = 候选.filter((p) => 结果.has(p.id));
  if (!有的.length || !(await 规则开着("没联系上顺延"))) return;
  const 顺延们 = await 有效顺延们(有的, 现在);
  if (!顺延们.size) return;
  const 们: { id: string; 接手于: Date }[] = [];
  for (const p of 有的) if (顺延们.has(p.id)) 们.push({ id: p.id, 接手于: (await 接手时刻(p.id, p.ownerId)) ?? new Date(0) });
  for (const [id, 限] of await 超时时限们(们, 现在)) {
    if (限.种 !== "转走") continue; // 不会再转走的（转满次数）照原来的写
    if (限.截止) 结果.set(id, 限.截止);
    else { 结果.delete(id); 停着?.add(id); }
  }
}
