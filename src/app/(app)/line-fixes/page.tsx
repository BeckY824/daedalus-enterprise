import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { 待确认的分错线 } from "@/lib/enterprise/line-fix";
import { 名字打码页 } from "@/lib/enterprise/name-mask";
import LineFixesView from "./LineFixesView";

export const dynamic = "force-dynamic";

/** 谁看得到哪几行由服务端定；按钮只给市场管理和系统管理员 */
export default 名字打码页(async function LineFixesPage() {
  const me = await requireUser();
  const 行们 = await 待确认的分错线(me);
  if (!行们) notFound();
  return <LineFixesView 行们={me.视图由 ? 行们.map((r) => ({ ...r, 能处理: false })) : 行们} />;
});
