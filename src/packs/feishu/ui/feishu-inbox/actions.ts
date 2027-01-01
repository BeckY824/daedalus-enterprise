"use server";

/**
 * 飞书入站「待确认」两个动作（5.1 首通）：忽略、标为已看。只改入站表状态，不写跟进 / 客户记录。
 * 能力 feishu-inbound 关着时一律拒绝；可见范围见 packs/feishu/lib/feishu-inbox.ts。
 */
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { 搜客户, 取单条, 行拷平, type 入站动作, type 入站动作结果, type 入站行, type 挑客户结果 } from "@/packs/feishu/lib/feishu-inbox";
import { 页上再总结, type 再总结结果 } from "@/packs/feishu/lib/feishu-resummary";
import { 页上处理入站, 页上挑客户写入, 页上撤销, type 页撤结果 } from "@/packs/feishu/lib/feishu-page-flow";
import { 页上认售后, 页上可建项目, type 页售后 } from "@/packs/feishu/lib/feishu-page-after-sale";
import { 页上问联系人, 页上记进程, 刚记过一样的沟通, 刚记过一样的话, type 选联系人 } from "@/packs/feishu/lib/feishu-contact-pick"; import { 名字打过码, 按客户打过码 } from "@/lib/biz-core/name-mask";
import { 包停了, 包没装, 停用话 } from "@/lib/packs-off";

export async function 处理飞书入站(id: string, 动作: 入站动作): Promise<入站动作结果> {
  if (包没装("飞书")) return { ok: false as const, error: "这个版本没有开通飞书" };
  if (包停了("飞书")) return { ok: false as const, error: 停用话("飞书") };
  const me = await requireUser();
  if (me.视图由) return { ok: false, error: "视图模式下不能处理飞书消息" };
  const r = await 页上处理入站(me, id, 动作);
  if (r.ok) revalidatePath("/feishu-inbox");
  return r;
}

/** 写完带回这一行：打完码再拷平 */
async function 带回打过码<T extends object>(r: T, me: Parameters<typeof 取单条>[0], id: string, customerId: string): Promise<T & { 行: 入站行 | null }> {
  const 出 = await 按客户打过码({ ...r, 行: await 取单条(me, id).catch(() => null) }, customerId, true);
  return { ...出, 行: 出.行 && 行拷平(出.行) };
}

/** 发送人本人挑一位（本人看得见的）客户，把这条消息写成跟进。售后 = 点的是「记售后回访」钮（T-1381） */
export async function 挑客户写入飞书入站(id: string, customerId: string, 项目id?: string, 联系人id?: string, 再记?: boolean, 售后?: boolean): Promise<挑客户结果 & { 行?: 入站行 | null; 联系人?: 选联系人; 重复?: true; 售后?: 页售后; 建项目?: string }> {
  if (包没装("飞书")) return { ok: false as const, error: "这个版本没有开通飞书" };
  if (包停了("飞书")) return { ok: false as const, error: 停用话("飞书") };
  const me = await requireUser();
  if (me.视图由) return { ok: false, error: "视图模式下不能处理飞书消息" };
  const 项 = typeof 项目id === "string" ? 项目id : undefined;
  const 人 = typeof 联系人id === "string" && 联系人id ? 联系人id : undefined;
  const 认 = await 页上认售后(me, id, customerId, 项, 售后 === true);
  if (认 && "回" in 认) return 按客户打过码(认.回, customerId, true);
  const 套 = 认?.套(async (c) => (await import("@/app/(app)/dashboard/apply")).applyProposal(c), 人);
  // 沟通须有联系人（T-0727）：认不出是哪位的先把清单带回页上，和转发卡同一套判断
  const 查 = 人 ? null : await 页上问联系人(me, id, customerId, 项);
  const 问 = 套 ? 套.问(查) : 查;
  if (问) return 按客户打过码({ ok: false as const, error: 问.话, 联系人: 问.联系人 }, customerId, true);
  if (!再记 && await 刚记过一样的沟通(me, id, customerId, 项, 人)) return { ok: false, error: 刚记过一样的话, 重复: true };
  const r = await 页上挑客户写入(me, id, customerId, 套 ? { 写卡: 套.写卡 } : 人 ? { 写卡: async (c) => (await import("@/app/(app)/dashboard/apply")).applyProposal({ ...c, contactId: 人 } as typeof c) } : {}, 项);
  if (!r.ok) {
    if (套) return { ok: false, error: 套.换错(r.error) };
    const 建 = r.项目们 || r.项目已变 ? undefined : await 页上可建项目(me, customerId);
    return 建 ? { ...r, 建项目: 建 } : r;
  }
  revalidatePath("/feishu-inbox");
  // 带回这一行（客户 / 项目真名和链接、撤销钮剩余时间）：和列表同一套可见与打码，页上当场显示，不用刷新
  return 带回打过码(r, me, id, customerId);
}

/** 没有对接联系人的内部事：这条消息记成项目进程（T-0727） */
export async function 飞书入站记进程(id: string, customerId: string, 项目id: string, 再记?: boolean): Promise<{ ok: true; message: string; 行?: 入站行 | null } | { ok: false; error: string; 重复?: true }> {
  if (包没装("飞书")) return { ok: false as const, error: "这个版本没有开通飞书" };
  if (包停了("飞书")) return { ok: false as const, error: 停用话("飞书") };
  const me = await requireUser();
  const r = await 页上记进程(me, id, customerId, 项目id, {}, 再记 === true);
  if (!r.ok) return r;
  revalidatePath("/feishu-inbox");
  return 带回打过码(r, me, id, customerId);
}

/** 「撤销」：和飞书卡「撤销这条跟进」同一套判定（本人记的、10 分钟内、没被改过），服务端判，页上的钮只是入口 */
export async function 撤销飞书入站(id: string): Promise<页撤结果> {
  if (包没装("飞书")) return { ok: false as const, error: "这个版本没有开通飞书" };
  if (包停了("飞书")) return { ok: false as const, error: 停用话("飞书") };
  const me = await requireUser();
  if (me.视图由) return { ok: false, error: "视图模式下不能处理飞书消息" };
  const r = await 页上撤销(me, id);
  if (r.ok) revalidatePath("/feishu-inbox");
  return r;
}

export async function 搜飞书挑客户(q: string): Promise<{ id: string; name: string; 编号?: string; 归属?: "我的" | "同事" | "公海" }[]> {
  if (包没装("飞书")) return [];
  const me = await requireUser();
  return 名字打过码(await 搜客户(q, me)); // T-1099
}

/** 「再总结一次」：当时没总结出来的重出；已写入的走改正文的版本闸门，连点只跑一次 */
export async function 再总结飞书入站(id: string): Promise<再总结结果> {
  if (包没装("飞书")) return { ok: false, error: "这个版本没有开通飞书" };
  if (包停了("飞书")) return { ok: false as const, error: 停用话("飞书") };
  const me = await requireUser();
  if (me.视图由) return { ok: false, error: "视图模式下不能处理飞书消息" };
  const r = await 页上再总结(me, id);
  if (r.ok) revalidatePath("/feishu-inbox");
  return r;
}
