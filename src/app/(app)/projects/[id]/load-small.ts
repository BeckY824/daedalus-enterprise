// 项目详情的三格小取数（从 load.ts 挪出，代码不变，T-0747）
import { SessionUser } from "@/lib/auth";
import { 客户其他在推项目 } from "@/lib/enterprise/repeat-inquiry";
import { 客户在谁名下 } from "@/lib/enterprise/reply-overdue";
import { 放弃资格 } from "@/lib/enterprise/lead-giveup";
import { 放弃入口 } from "@/lib/enterprise/lead-giveup-core";
import { 补项目去 } from "@/lib/project/customer-detail-direct";

/**
 * 重复咨询「其他在推项目」那一格：看得到的那几个补上直达地址（补项目去，同 repeat-unbuilt.ts 待补建一栏），
 * 链接不先进 /projects/<id> 再跳客户页（跳转优化 PR-A：RedirectBoundary 那段约 130ms 空白）
 */
export async function 其他在推带去处(me: SessionUser, projectId: string, customerId: string) {
  const r = await 客户其他在推项目(projectId, customerId);
  return { ...r, 看得到: await 补项目去(me, r.看得到, (x) => x.id) };
}

/** 「该客户在 XXX 名下」那一格（超时未跟进自动转，11-17）：不用提示就不带这一格 */
export async function 客户名下提示(p: { id: string; ownerId: string; customer: { salesOwnerId: string; pool: unknown } }): Promise<{ 客户在谁名下?: string }> {
  const 名 = await 客户在谁名下(p);
  return 名 ? { 客户在谁名下: 名 } : {};
}

/** 「放弃（豁免）」入口（32H，lead-giveup.ts）：不给就不带这一格；给了带能不能点、为什么 */
export async function 放弃入口of(me: SessionUser, projectId: string): Promise<{ 放弃?: 放弃入口 }> {
  const r = await 放弃资格(me, projectId);
  return r ? { 放弃: { 可: r.可, 本月已用: r.本月已用, 次: r.次, ...(r.为什么 ? { 为什么: r.为什么 } : {}) } } : {};
}
