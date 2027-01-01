/** 能管项目、能改项目下一步时间（从 project/db 下沉，T-1798） */
import { 权限组织, type 组织 } from "@/lib/biz-core/org";
import { 能编辑项目 } from "@/lib/biz-core/permissions";
import { 视图中跳过 } from "@/lib/biz-core/view-as";
import { type 谁 } from "@/lib/project-core/db";

/**
 * 能改这个项目的内容（节点、尾款 / 验收、字段、沟通、组员）：权限在 lib/enterprise/permissions.ts 能编辑项目。
 * 企业版（11-01 只认业务角色）= 负责人本人且是销售 / 销售管理；总管理、上级只能看、转让（C2）。
 * 不是企业版照旧：负责人本人、老板、业务主管。在公海里的项目要改先领取。org 用 权限组织() 读（事务外）
 */
export function 能管项目(me: 谁, p: { ownerId: string; pooledAt?: Date | null }, org: 组织 | null): boolean {
  return 能编辑项目(me, p, org);
}
/**
 * 待办上直接改下一步时间（F-062）：能管项目，且不在公海、没有结局。
 * 公海、已结束的原话由 改项目下一步时间 另说。切换视图不在这里判（票不进这个同步函数），各加载页再与 视图中跳过 相与。
 * 售后阶段不另加限制：能管、不在公海、没结局就能改。
 */
export function 能改项目下一步时间(
  me: 谁,
  p: { ownerId: string; pooledAt?: Date | null; result?: string | null },
  org: 组织 | null,
): boolean {
  return 能管项目(me, p, org) && !p.pooledAt && !p.result;
}
