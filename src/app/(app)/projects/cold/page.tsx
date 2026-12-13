import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getBusiness } from "@/lib/business";
import { 企业版 } from "@/lib/enterprise/switch";
import { 新功能开着 } from "@/lib/capability";
import { 冷项目三选一开关 } from "@/lib/enterprise/cold-choice";
import { 读冷项目列表 } from "@/lib/enterprise/cold-choice-list";
import ColdListView from "./ColdListView";

export const dynamic = "force-dynamic";

/**
 * 冷项目列表（1213A-cold180，E-990 三）：到了「三选一」这一档、还在等负责人选的冷项目。每日汇总里「等你选 / 继续跟已用完 / 选择结果」的链接直达这里。
 * 负责人看自己的、上级看下属、条线总管理看本线（范围见 lib/enterprise/cold-choice-list.ts，沿用现有可见口径）；
 * 开关（冷项目三选一开关）没开、项目模式没开、不是企业版：这一页不存在（404）。
 */
export default async function ColdProjectsPage() {
  const me = await requireUser();
  if (!企业版() || !新功能开着(冷项目三选一开关) || (await getBusiness()).projectMode !== true) notFound();
  return <ColdListView 行们={await 读冷项目列表(me)} />;
}
