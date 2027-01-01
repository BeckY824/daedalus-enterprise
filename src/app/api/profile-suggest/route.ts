import { getCurrentUser } from "@/lib/auth";
import { getBusiness } from "@/lib/business";
import { 有规矩 } from "@/lib/house-rules";
import { 视图拒绝响应 } from "@/lib/enterprise/view-as";
import { 沟通后补画像 } from "@/lib/project/follow-autofill";
import { 留草稿 } from "@/lib/enterprise/ai-draft-keep";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * 沟通保存后「补画像」取建议（D2，M-Agent-01）：{ projectId, followUpId } → { 卡: 项目卡 | null, 已填?: 已填回执 }。
 * 负责人本人刚记的沟通、付费项开着时空着的项直接填上（T-0814，lib/project/follow-autofill.ts），卡上只剩要改已有值的项。
 * 不走 Server Action：Next 在浏览器里把 Server Action 一个一个排队，等模型的十几秒会把同一标签页里的记沟通、改画像都挡在后面；
 * fetch 不排队。服务端等模型最多 15 秒（不重发、不修 JSON），取不到、没权限、模型没开一律回 { 卡: null }，不弹错；只有没登录回 401。
 * 谁能拿到卡由 取画像建议 判（项目负责人本人），确认仍走 改项目画像Action
 */
export async function POST(req: Request) {
  const 收到 = Date.now();
  const me = await getCurrentUser();
  if (!me) return Response.json({ error: "请先登录" }, { status: 401 });
  const 空 = () => Response.json({ 卡: null }, { headers: { "Cache-Control": "no-store" } });
  try {
    if (!有规矩("麦麦") || (await 视图拒绝响应())) return 空();
    const b = await getBusiness();
    if (b.projectMode !== true) return 空();
    const 体 = (await req.json().catch(() => null)) as { projectId?: unknown; followUpId?: unknown; 仅自动填?: unknown } | null;
    if (!体 || typeof 体 !== "object") return 空();
    const r = await 沟通后补画像(me, b, String(体.projectId ?? ""), String(体.followUpId ?? ""), 收到, 体.仅自动填 === true);
    if (r.卡) r.卡 = await 留草稿(me, r.卡);
    return Response.json(r, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return 空();
  }
}
