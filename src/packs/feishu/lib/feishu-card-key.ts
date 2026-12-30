/**
 * applyProposal 防「同一张卡确认两次」的占位键（1217e）：平时 = 「谁 + 卡的内容」（和原来一个字不差）；
 * 从飞书消息写入时（写入记号 在上下文里、且是同一个人）再带上这条飞书消息的编号——
 * 两条不同的消息给同一位客户写没读出文字的原件，占位正文一样，不能互相当成重复拦下；同一条消息再点一次，键还是同一个，照旧拦。
 */
import type { Proposal } from "@/lib/agent/proposals";
import { 写入记号 } from "@/packs/feishu/lib/feishu-write-mark";

export function 卡键of(用户id: string, 卡: Proposal): string {
  const 记 = 写入记号.getStore();
  const 飞书 = 记 && 记.用户id === 用户id ? `飞书${记.入站id}:` : "";
  return `${用户id}:${飞书}${JSON.stringify({ ...卡, 现值: undefined })}`;
}
