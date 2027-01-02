import { 接着录 } from "@/lib/enterprise/recording/rec-db";
import { 拦点评, 先过, 回, 停付拒 } from "@/packs/coach/ui/api/coach-rec/common";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 再按住补一段（11-22 录音点评 PR3）：只有录的人；录的、待提交 → 上传中，下一段从 段数 + 1 传 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const me = await 先过();
  if (me instanceof Response) return me;
  const 停 = 停付拒();
  if (停) return 停;
  const 拦 = await 拦点评(me, { 录音: (await ctx.params).id });
  if (拦) return 拦;
  const 体 = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  return 回(await 接着录(me, (await ctx.params).id, 体 && typeof 体 === "object" ? 体.令牌 : undefined));
}
