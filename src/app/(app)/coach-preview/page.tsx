import "./coach-preview.css";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { 教练预览开着 } from "@/lib/enterprise/coach-preview";
import CoachPreviewView from "./CoachPreviewView";

export const dynamic = "force-dynamic";

/** 组织内教练预览（6.3）：开关没开就 404；页面只有示例数据，不读库不写库 */
export default async function CoachPreviewPage() {
  await requireUser();
  if (!教练预览开着()) notFound();
  return <CoachPreviewView />;
}
