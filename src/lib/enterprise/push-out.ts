/**
 * 底座给各功能包用的「往外推通知」（解耦，T-1713）：包里的文件不直接引飞书、也不引装配表，都从这里走。
 * 没装飞书时这几行记「没推」，规矩在 packs/push.ts
 */
import { 推通知们 as 外推几条 } from "@/packs/push";

export { 推送卡住分钟 } from "./notice-kinds";
export const 推通知们 = (ids: readonly string[]): Promise<void> => 外推几条(ids);
