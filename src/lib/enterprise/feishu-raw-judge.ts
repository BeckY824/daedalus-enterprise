/**
 * 有效沟通按聊天原文判（242-1，E-1374）：飞书转来的跟进正文只放纪要，聊天原文存成附件「聊天原文.txt」；
 * 判有效沟通要拿到原文——这里把这类附件的文字读出来，交给 读沟通附件们 放进 沟通附件.原文。不加库表，只用现有附件。
 * 读不到文件（没传完 / 丢了）= 不带原文，照旧按纪要 + 附件判（推断：宁可放过，不误判成无效）。
 */
import { readFile } from "node:fs/promises";

export const 原文附件文件名 = "聊天原文.txt";
export const 是聊天原文附件 = (name: string | null | undefined): boolean => name === 原文附件文件名;
const 原文读上限 = 200_000;

export type 附件行 = { followUpId: string | null; id: string; name: string };
/** 读附件字节（可注入）：真实实现读磁盘附件文件，读不到回 null */
export type 读字节 = (附件id: string) => Promise<Uint8Array | null>;

export const 真读字节: 读字节 = async (id) => {
  try {
    const { 附件文件 } = await import("@/lib/biz-core/attachments");
    return await readFile(附件文件(id));
  } catch {
    return null;
  }
};

/** 跟进id → 聊天原文文字（只收「聊天原文.txt」；同一条多份取第一份读到的） */
export async function 读聊天原文们(行们: readonly 附件行[], 读: 读字节 = 真读字节): Promise<Map<string, string>> {
  const 出 = new Map<string, string>();
  for (const a of 行们) {
    if (!a.followUpId || !是聊天原文附件(a.name) || 出.has(a.followUpId)) continue;
    const b = await 读(a.id).catch(() => null);
    if (b) 出.set(a.followUpId, new TextDecoder().decode(b).slice(0, 原文读上限)); // 空文件 = ""（没内容）；读盘失败 = 不放进去（读不到）
  }
  return 出;
}
