import { 丢掉这段 } from "@/lib/enterprise/recording/rec-db";
import { 先过, 回, 停付拒 } from "@/packs/coach/ui/api/coach-rec/common";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 丢掉正在录的这一段（11-22 录音点评 PR3：上滑取消、不到 1 秒）：前面拼好的段留着回待提交；一段都没有的整条放弃 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const me = await 先过(true);
  if (me instanceof Response) return me;
  const 停 = 停付拒();
  if (停) return 停;
  const 体 = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  return 回(await 丢掉这段(me, (await ctx.params).id, 体 && typeof 体 === "object" ? 体.令牌 : undefined));
}
