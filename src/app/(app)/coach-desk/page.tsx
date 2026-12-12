import "./coach-desk.css";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { 读教练台 } from "@/lib/enterprise/coach-desk-db";
import CoachDeskView from "./CoachDeskView";

export const dynamic = "force-dynamic";

/** 主管工作台（6.3）：功能开关关着、不是企业版、没资格看的人都是 404（不暴露页面存在） */
export default async function CoachDeskPage() {
  const me = await requireUser();
  const 数据 = await 读教练台(me);
  if (!数据) notFound();
  return <CoachDeskView 数据={数据} />;
}
