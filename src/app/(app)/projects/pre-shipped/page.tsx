import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { 权限组织 } from "@/lib/enterprise/org";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 开通前可点的单 } from "@/packs/finance/lib/board/pre-shipped-list";
import PreShippedList from "@/packs/finance/ui/projects/pre-shipped/PreShippedList";
import "@/packs/finance/ui/shipping/ship-list.css";

export const dynamic = "force-dynamic";

/** 多个老单一起点「开通前已发货」（T-1056） */
export default async function PreShippedPage() {
  if (!财务板块开着()) notFound();
  const me = await requireUser();
  const 单们 = await 开通前可点的单(me, await 权限组织());
  return (
    <div className="wmod-page">
      <h1>开通前已发货</h1>
      <PreShippedList 单们={单们} />
    </div>
  );
}
