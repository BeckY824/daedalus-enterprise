import { getCurrentUser } from "@/lib/auth";
import { 拟回复 } from "@/app/(app)/customers/reply-actions";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * 贴聊天处拟一条回复草稿（T-0660）：{ 聊天, 要求? } → 拟回复 的结果。谁能用、打码、计量都在 拟回复 里判。
 * 走接口不走 server action：浏览器里 server action 一个一个排队，等模型的几秒会把「整理成表」挡在后面（同 /api/profile-suggest）
 */
export async function POST(req: Request) {
  if (!(await getCurrentUser())) return Response.json({ error: "请先登录" }, { status: 401 });
  const 体 = (await req.json().catch(() => null)) as { 聊天?: unknown; 要求?: unknown } | null;
  const r = await 拟回复({ 聊天: typeof 体?.聊天 === "string" ? 体.聊天 : "", 要求: typeof 体?.要求 === "string" ? 体.要求 : undefined })
    .catch(() => ({ ok: false as const, error: "没拟出来，请稍后再试" }));
  return Response.json(r, { headers: { "Cache-Control": "no-store" } });
}
