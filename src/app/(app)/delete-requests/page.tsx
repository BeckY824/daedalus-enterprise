import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { 权限组织 } from "@/lib/enterprise/org";
import { 读处理页 } from "./load";
import { 同意删除, 拒绝删除, 撤回我的删除申请 } from "./actions";
import DeleteRequestsView from "./DeleteRequestsView";

export const dynamic = "force-dynamic";

/** 删除申请（T-1025）：系统管理员处理，只读「管理员」只看；其余人看自己提的。通知链到这里；开关关着没有这一页 */
export default async function DeleteRequestsPage() {
  const me = await requireUser();
  const 数 = await 读处理页(me, await 权限组织(), new Date());
  if (!数) notFound();
  return <DeleteRequestsView {...数} 动作={{ 同意: 同意删除, 拒绝: 拒绝删除, 撤回: 撤回我的删除申请 }} />;
}
