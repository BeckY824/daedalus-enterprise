import { 查可挂录音, 挂上录音 } from "@/lib/enterprise/follow-rec-attach";
import { 先过, 回, 停付拒 } from "@/packs/coach/ui/api/coach-rec/common";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 沟通上「没挂上的录音」（T-1427）：?ids=沟通编号,… 查；POST { followUpId, 录音id } 挂上。切换视图时两个都拒（先过） */
export async function GET(req: Request) {
  const me = await 先过();
  if (me instanceof Response) return me;
  const ids = (new URL(req.url).searchParams.get("ids") ?? "").split(",").filter(Boolean).slice(0, 200);
  const 出 = { ok: true as const, 们: await 查可挂录音(me, ids) };
  return 回(出);
}

export async function POST(req: Request) {
  const me = await 先过();
  if (me instanceof Response) return me;
  const 停 = 停付拒();
  if (停) return 停;
  const 体 = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  return 回(await 挂上录音(me, 体?.followUpId, 体?.录音id));
}
