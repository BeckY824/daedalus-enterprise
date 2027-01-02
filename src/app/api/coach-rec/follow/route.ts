import { getCurrentUser } from "@/lib/auth";
import { 读沟通录音入口, 贴纪要给界面, 通知录音不能填话 } from "@/lib/enterprise/follow-rec-entry";
import { 包没装 } from "@/lib/packs-off";
import { 停付拒 } from "@/packs/coach/ui/api/coach-rec/common";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const 回 = (体: object, 状态 = 200) => Response.json(体, { status: 状态, headers: { "Cache-Control": "no-store" } });

/**
 * 「新建沟通」AI 录入的录音、贴纪要（T-0519 单 3）。?projectId= 读能不能录和没保存的录音（开关关着 口 = null）；再带 frec= 是问通知里那条能不能填。
 * 切换视图时照样回话（写着为什么灰），所以不走 common.ts 的 先过；开关、权限、切换视图都在 follow-rec-entry.ts 里核
 */
export async function GET(req: Request) {
  if (包没装("教练")) return new Response(null, { status: 404 });
  const me = await getCurrentUser();
  if (!me) return 回({ error: "请先登录" }, 401);
  const q = new URL(req.url).searchParams, 号 = q.get("frec"), projectId = q.get("projectId");
  if (号 !== null) return 回({ 话: await 通知录音不能填话(me, projectId ?? "", 号) });
  return 回({ 口: await 读沟通录音入口(me, projectId) });
}

/** 贴纪要整理：{ projectId, 文 }。只回文字，不写库 */
export async function POST(req: Request) {
  if (包没装("教练")) return new Response(null, { status: 404 });
  const me = await getCurrentUser();
  if (!me) return 回({ error: "请先登录" }, 401);
  const 停 = 停付拒();
  if (停) return 停;
  const 体 = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const r = await 贴纪要给界面(me, 体?.projectId, 体?.文);
  return r.ok ? 回(r) : 回({ error: r.error }, 400);
}
