"use server";
import { requireUser } from "@/lib/auth";
import { 核换公司 } from "@/lib/enterprise/change-company";

/** 建档时认出自己名下老客户、点「TA 换公司了」（T-1335）：只读，回能不能带和带的是谁；提交时事务前还会再核一遍 */
export async function 查能换公司(原客户id: string, 号: { 类型: string; 值: string }) {
  const me = await requireUser();
  const r = await 核换公司(me, 原客户id, { 企业号码: 号 });
  if (!r.ok) return { ok: false as const, error: r.error };
  const { id, name, position } = r.联系人;
  return { ok: true as const, 联系人: { id, name, position }, 原客户名: r.原.name };
}
