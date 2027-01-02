import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { 不在了 } from "@/lib/not-there";
import { 视图拒绝响应 } from "@/lib/biz-core/view-as";
import { 读体 } from "@/lib/attachment-body";
import { 附件上限字节, 超限说明, 读大小, 规整文件名 } from "@/lib/attachment-rules";
import { 附同意, 补同意图 } from "@/packs/finance/lib/board/price-db";
import { 包没装, 包停了, 停用话 } from "@/lib/packs-off";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * 低价同意截图（T-1056），一次一张，body = 图片原始字节。
 * 首张：POST ?projectId=&name=&moment=&amount=&currency=&reason=，建一条低价记录并回它的 记录号；
 * 后面的：POST ?projectId=&name=&logId=记录号。
 * 放在 /api 下：这里不经 proxy，大图不会被截断，也不受动作请求体上限。权限、大小、张数都在 price-db 里判。
 */
export async function POST(req: Request) {
  if (包没装("财务")) return new Response(null, { status: 404 });
  const 我 = await getCurrentUser();
  if (!我) return NextResponse.json({ error: "请先登录" }, { status: 401 });
  const 拒 = await 视图拒绝响应();
  if (拒) return 拒;
  if (包停了("财务")) return NextResponse.json({ ok: false, error: 停用话("财务") }, { status: 403 }); // 图和签好件存公共附件表（T-1906）
  const q = new URL(req.url).searchParams;
  const 名 = 规整文件名(q.get("name") ?? "");
  const 超 = 超限说明(名, Number(req.headers.get("content-length") ?? 0));
  if (超) return NextResponse.json({ error: 超 }, { status: 413 });
  const 体 = await 读体(req);
  if (!体) return NextResponse.json({ error: `「${名}」是空文件` }, { status: 400 });
  if ("超了" in 体) return NextResponse.json({ error: `「${名}」超过 ${读大小(附件上限字节)}，传不上去` }, { status: 413 });
  const 图 = { name: 名, mime: (req.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase(), 字节: 体 };
  const projectId = q.get("projectId") ?? "";
  const 记录号 = q.get("logId");
  try {
    const r = 记录号
      ? await 补同意图(我, projectId, 记录号, 图)
      : await 附同意(我, projectId, { moment: q.get("moment"), amount: Number(q.get("amount")), currency: q.get("currency"), reason: q.get("reason"), 图: [图] });
    if (r.ok) revalidatePath(`/projects/${projectId}`);
    return NextResponse.json(r, { status: r.ok ? 200 : 400 });
  } catch (e) {
    return NextResponse.json(不在了(e), { status: 400 });
  }
}
