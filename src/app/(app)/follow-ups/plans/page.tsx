import { requireUser } from "@/lib/auth";
import PlansView from "./PlansView";
import { 补计划详情 } from "./plan-rows";
import { 改项目下一步时间 } from "@/app/(app)/projects/actions";
import { 取计划页属性, type 计划页参数 } from "./load";

export const dynamic = "force-dynamic";

export default async function PlansPage({
  searchParams = Promise.resolve({}),
}: {
  /** customer：从某位客户带过来的，「新建计划」预填他；new=1：进来就把新建框打开；n：每组摆几条（lib/plans-groups.ts） */
  searchParams?: Promise<计划页参数>;
}) {
  const me = await requireUser();
  const sp = await searchParams;
  const 属性 = await 取计划页属性(me, sp);
  // 取数在 load.ts（客户页右侧抽屉共用）；函数型 prop 在这里补
  return <PlansView {...属性} {...(sp.when === "逾期" || sp.when === "今天" ? { 直达: sp.when } : {})} 存下一步={改项目下一步时间} {...(属性.每组 || 属性.项目轻 ? { 补详情: 补计划详情 } : {})} />;
}
