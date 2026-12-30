import { 录音进度 } from "@/lib/enterprise/recording/rec-db";
import { 先过, 回 } from "@/packs/coach/ui/api/coach-rec/common";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 进度（11-22 录音点评 PR2，续传用）：状态、已收到的片号和字节；只有录的人。开关关着也认（和 finish / drop 一样，12-13：本机清自己的过期片要先问这条还在不在），其余接口照旧 */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const me = await 先过(true, id);
  if (me instanceof Response) return me;
  return 回(await 录音进度(me, id));
}
