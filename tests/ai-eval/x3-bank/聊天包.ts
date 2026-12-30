/** 飞书题的转发消息：员工真实转发的微信聊天记录包（压缩包里一份 聊天记录.txt）。按昵称定客户只走这条路，纯文本走不到 */
import { strToU8, zipSync } from "fflate";
import type { 题 } from "./判分";
import { 基准 } from "./时钟";

export function 聊天包(聊: NonNullable<题["飞书"]>, n: number) {
  // 聊天时间取基准当天（时钟钉在基准 10 点）：「下周五」这类说法按它推算
  const 天 = `${基准.getFullYear()}年${基准.getMonth() + 1}月${基准.getDate()}日`;
  const 文 = 聊.map(([谁, 话], i) => `·${谁}\n${天} 09:${String(i % 60).padStart(2, "0")}\n${话}\n`).join("\n");
  const 包 = zipSync({ "聊天记录.txt": strToU8(文) });
  const rawContent = JSON.stringify({ event: { message: { message_id: `om_${n}`, message_type: "file", create_time: String(Date.now()), content: JSON.stringify({ file_key: "k", file_name: "聊天.zip" }) } } });
  return { 文, rawContent, 接口: { 取消息: async () => [], 取资源: async () => 包 } };
}
