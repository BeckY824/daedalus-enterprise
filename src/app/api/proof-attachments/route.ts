import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { 附件上限字节, 超限说明, 规整文件名, 读大小 } from "@/lib/attachment-rules";
import { 读体 } from "@/lib/attachment-body";
import { 视图拒绝响应 } from "@/lib/biz-core/view-as";
import { 传凭证附件 } from "@/packs/finance/lib/proof-db";
import { 凭证不收说明 } from "@/lib/biz-core/proof-card";
import { 包没装, 包停了, 停用话 } from "@/lib/packs-off";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * 回款凭证 / 发票附件上传（金额第二刀 B2 单）。
 *   POST ?paymentId=|invoiceId=&name=  body = 文件原始字节，Content-Type = 文件类型
 * 只收图片和 PDF；大小上限沿用项目附件的 附件上限字节；鉴权、已确认锁住、每条最多个数都在 传凭证附件（服务端判）。
 * 取文件、删除走现有 /api/attachments/[id]（凭证鉴权已接在里面）。
 */
const 不存 = { "Cache-Control": "no-store" };
const 编号 = (s: string | null): s is string => !!s && /^[\w-]{1,64}$/.test(s);

export async function POST(req: Request) {
  if (包没装("财务")) return new Response(null, { status: 404 });
  const 我 = await getCurrentUser();
  if (!我) return NextResponse.json({ error: "请先登录" }, { status: 401, headers: 不存 });
  const 拒 = await 视图拒绝响应();
  if (拒) return 拒;
  if (包停了("财务")) return NextResponse.json({ error: 停用话("财务") }, { status: 403, headers: 不存 }); // 凭证写的是公共附件表，prisma 那层停用拦不管（T-1906）
  const q = new URL(req.url).searchParams;
  const 回款 = q.get("paymentId");
  const 发票 = q.get("invoiceId");
  if ((回款 === null) === (发票 === null) || !编号(回款 ?? 发票)) return NextResponse.json({ error: "参数不对" }, { status: 400, headers: 不存 });
  const 名 = 规整文件名(q.get("name") ?? "");
  const mime = (req.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  const 不收 = 凭证不收说明(名, mime);
  if (不收) return NextResponse.json({ error: 不收 }, { status: 415, headers: 不存 });
  const 超 = 超限说明(名, Number(req.headers.get("content-length") ?? 0));
  if (超) return NextResponse.json({ error: 超 }, { status: 413, headers: 不存 });
  const 体 = await 读体(req);
  if (!体) return NextResponse.json({ error: `「${名}」是空文件` }, { status: 400, headers: 不存 });
  if ("超了" in 体) return NextResponse.json({ error: `「${名}」超过 ${读大小(附件上限字节)}，传不上去` }, { status: 413, headers: 不存 });
  const r = await 传凭证附件({ ...我, name: 我.name }, 回款 !== null ? { paymentId: 回款 } : { invoiceId: 发票! }, { name: 名, mime: mime || "application/octet-stream", 字节: 体 });
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400, headers: 不存 });
  return NextResponse.json({ 附件: { id: r.附件.id, name: r.附件.name, mime: r.附件.mime, size: r.附件.size } }, { headers: 不存 });
}
