import { 放弃录音 } from "@/lib/enterprise/recording/rec-db";
import { 先过, 回, 停付拒 } from "@/packs/coach/ui/api/coach-rec/common";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 放弃 / 删掉（11-22 录音点评 PR2）：只有录的人；已传的片、文件当场删；已经放弃的当成功。体里带 只删草稿 的，已经挂上沟通的不删 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const me = await 先过(true);
  if (me instanceof Response) return me;
  const 停 = 停付拒();
  if (停) return 停;
  const 体 = (await req.json().catch(() => null)) as { 只删草稿?: unknown } | null;
  return 回(await 放弃录音(me, (await ctx.params).id, 体?.只删草稿 === true));
}
