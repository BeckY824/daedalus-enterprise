/** 企业版导入：主渠道占位来源落成真渠道（从 apply.ts 搬出来，行为不变） */
import type { Actor } from "../audit";
import { 落到渠道 } from "../enterprise/channel-main";
import { 是主渠道入口 } from "@/lib/biz-core/channel-main-core";
import type { 待写 } from "./types";
import type { 标量 } from "./values";

const 串 = (v: 标量): string | null => (v === null ? null : String(v));

/**
 * 来源认成「只有主渠道」的（清洗时记的占位 id main:…，report.ts 渠道索引）：正式写之前、在事务外面落成真渠道，
 * 和界面选来源、客户导入同一个 落到渠道（同一个主渠道只建一条，并发撞了回头读先到的那条，留痕记点导入 / 开同步的人）。
 * 落不成（试跑之后主渠道停用了、没了负责人、加了子渠道）：这条不挂渠道，同「试跑之后渠道被删了」，来源文字照存。
 * 续写时再调一次也没事：已经落过的按名字读回同一条
 */
export async function 落主渠道来源(计划: 待写[], 用户: Actor): Promise<void> {
  const 占位们 = new Set(计划.flatMap((w) => (w.实体 === "customer" && 是主渠道入口(串(w.值.channelId ?? null)) ? [String(w.值.channelId)] : [])));
  if (!占位们.size) return;
  const 落了 = new Map<string, string | null>();
  for (const id of 占位们) {
    const r = await 落到渠道(id, 用户);
    落了.set(id, r.ok ? r.id : null);
  }
  for (const w of 计划) {
    const id = w.实体 === "customer" ? 串(w.值.channelId ?? null) : null;
    if (!id || !落了.has(id)) continue;
    const 真 = 落了.get(id);
    if (真) w.值.channelId = 真;
    else delete w.值.channelId;
  }
}
