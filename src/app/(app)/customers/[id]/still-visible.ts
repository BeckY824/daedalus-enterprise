/** 转走之后我还打不打得开这位的客户页（T-1757）：同 page.tsx——看得到客户，或项目模式下有自己负责项目的受限详情 */
import type { SessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { 企业版只用项目 } from "@/lib/enterprise/project-only";
import { 读受限客户详情 } from "./restricted";

export async function 还看得到这位(me: SessionUser, id: string): Promise<boolean> {
  try {
    if (await prisma.customer.count({ where: { id } })) return true;
    return (await 企业版只用项目()) && !!(await 读受限客户详情(me, id, null));
  } catch (e) {
    // 已经转成了：查不出不能把这一下报成失败，当还看得到（页面照旧刷新）
    console.warn("[转让] 查还看不看得到失败：", id, e);
    return true;
  }
}
