"use server";

/**
 * 「挂靠申请」页上重复咨询两张卡的键（E-850）：负责人二选一（自己继续跟 / 邀请项目组员协同）、审批人批准 / 拒绝 30 天内第二次新建。
 * 和别的改数据同一道挡：没业务角色、只读管理员不行；归属校验在 lib（待办只能给负责人本人选、审批只能当前审批人批）。
 */
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { 不在了 } from "@/lib/not-there";
import { 有规矩 } from "@/lib/house-rules";
import { 权限组织 } from "@/lib/enterprise/org";
import { 没设业务角色, 只读角色, 只读话of } from "@/lib/enterprise/permissions";
import { 选重复咨询待办, 审二次新建 } from "@/lib/enterprise/repeat-inquiry-v1";
import { 挂靠页 } from "@/lib/enterprise/attach-approval";
import { 重复办结 } from "@/lib/enterprise/notice-settle";

type 结果 = { ok: true } | { ok: false; error: string };

async function 进门() {
  const me = await requireUser();
  if (!有规矩("查重合并")) return { 过: false as const, 错: "企业版才有重复咨询待办" };
  const org = await 权限组织();
  if (!org || 没设业务角色(org, me.id)) return { 过: false as const, 错: "你还没有业务角色，不能改数据，请找总管理设置" };
  if (只读角色(me, org)) return { 过: false as const, 错: 只读话of(me, org) };
  return { 过: true as const, me, org };
}

/** 选「自己继续跟」（邀请 不传）或「邀请协同」（邀请 = 同事 id，必须是有业务角色的同事） */
export async function 选待办(待办id: string, 邀请?: string | null): Promise<结果> {
  try {
    const g = await 进门();
    if (!g.过) return { ok: false, error: g.错 };
    const 邀请人 = 邀请 ? String(邀请) : null;
    const 选 = 邀请人 ? { 邀请: 邀请人 } : { 自己跟: true as const };
    if (邀请人 && !g.org.成员.get(邀请人)?.bizRole) return { ok: false, error: "请选一位在职同事" };
    const r = await 选重复咨询待办(g.me, String(待办id ?? ""), 选);
    if (r.ok) await 重复办结(String(待办id));
    if (r.ok) revalidatePath(挂靠页);
    return r;
  } catch (e) { return 不在了(e); }
}

export async function 审二次新建申请(审批id: string, 批: boolean, 原因?: string, 附言?: string): Promise<结果> {
  try {
    const g = await 进门();
    if (!g.过) return { ok: false, error: g.错 };
    const r = await 审二次新建(g.me, String(审批id ?? ""), !!批, String(原因 ?? ""), String(附言 ?? ""));
    if (r.ok) revalidatePath(挂靠页);
    return r;
  } catch (e) { return 不在了(e); }
}
