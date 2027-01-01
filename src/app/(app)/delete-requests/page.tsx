import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { 权限组织 } from "@/lib/biz-core/org";
import { 读处理页, 读可改类别 } from "./load";
import { 同意删除, 拒绝删除, 撤回我的删除申请 } from "@/actions/delete-request-actions";
import DeleteRequestsView from "./DeleteRequestsView"; import { 名字打码页 } from "@/lib/biz-core/name-mask";

export const dynamic = "force-dynamic";

/** 删除申请（T-1025）：系统管理员处理，只读「管理员」只看；其余人看自己提的。通知链到这里；开关关着没有这一页 */
export default 名字打码页(async function DeleteRequestsPage() {
  const me = await requireUser();
  const org = await 权限组织();
  const 数 = await 读处理页(me, org, new Date());
  if (!数) notFound();
  return <DeleteRequestsView {...数} 类别现状={await 读可改类别(me, org, 数.待处理 ?? [])} 动作={{ 同意: 同意删除, 拒绝: 拒绝删除, 撤回: 撤回我的删除申请 }} />;
});
