"use server";

/**
 * 飞书入站「待确认」两个动作（5.1 首通）：忽略、标为已看。只改入站表状态，不写跟进 / 客户记录。
 * 能力 feishu-inbound 关着时一律拒绝；可见范围见 lib/enterprise/feishu-inbox.ts。
 */
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { 搜客户, 取单条, type 入站动作, type 入站动作结果, type 入站行, type 挑客户结果 } from "@/lib/enterprise/feishu-inbox";
import { 页上再总结, type 再总结结果 } from "@/lib/enterprise/feishu-resummary";
import { 页上处理入站, 页上挑客户写入, 页上撤销, type 页撤结果 } from "@/lib/enterprise/feishu-page-flow";

export async function 处理飞书入站(id: string, 动作: 入站动作): Promise<入站动作结果> {
  const me = await requireUser();
  if (me.视图由) return { ok: false, error: "视图模式下不能处理飞书消息" };
  const r = await 页上处理入站(me, id, 动作);
  if (r.ok) revalidatePath("/feishu-inbox");
  return r;
}

/** 发送人本人挑一位（本人看得见的）客户，把这条消息写成跟进 */
export async function 挑客户写入飞书入站(id: string, customerId: string, 项目id?: string): Promise<挑客户结果 & { 行?: 入站行 | null }> {
  const me = await requireUser();
  if (me.视图由) return { ok: false, error: "视图模式下不能处理飞书消息" };
  const r = await 页上挑客户写入(me, id, customerId, {}, typeof 项目id === "string" ? 项目id : undefined);
  if (!r.ok) return r;
  revalidatePath("/feishu-inbox");
  // 带回这一行（客户 / 项目真名和链接、撤销钮剩余时间）：和列表同一套可见与打码，页上当场显示，不用刷新
  return { ...r, 行: await 取单条(me, id).catch(() => null) };
}

/** 「撤销」：和飞书卡「撤销这条跟进」同一套判定（本人记的、10 分钟内、没被改过），服务端判，页上的钮只是入口 */
export async function 撤销飞书入站(id: string): Promise<页撤结果> {
  const me = await requireUser();
  if (me.视图由) return { ok: false, error: "视图模式下不能处理飞书消息" };
  const r = await 页上撤销(me, id);
  if (r.ok) revalidatePath("/feishu-inbox");
  return r;
}

export async function 搜飞书挑客户(q: string): Promise<{ id: string; name: string; 编号?: string; 归属?: "我的" | "同事" | "公海" }[]> {
  const me = await requireUser();
  return 搜客户(q, me);
}

/** 「再总结一次」：当时没总结出来的重出；已写入的走改正文的版本闸门，连点只跑一次 */
export async function 再总结飞书入站(id: string): Promise<再总结结果> {
  const me = await requireUser();
  if (me.视图由) return { ok: false, error: "视图模式下不能处理飞书消息" };
  const r = await 页上再总结(me, id);
  if (r.ok) revalidatePath("/feishu-inbox");
  return r;
}
