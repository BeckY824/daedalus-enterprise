import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { 库忙错误 } from "@/lib/check-then-write";
import { 导入拒 } from "@/packs/finance/lib/recon-import";
import { 预览核对表, 确认核对表, 表大小上限, 表太大话 } from "@/packs/finance/lib/recon-page";
import { 包没装, 包停了, 停用话 } from "@/lib/packs-off";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * 开票页导入核对表（T-0611）：POST multipart/form-data
 *   做 = 预览，表 = 一个 .xlsx → 要改哪些格（不写库）
 *   做 = 确认，表 = 同一个文件，看过 / 摘要 / 看过固定 = 预览给的 → { 批次Id }，接着由页面分段写（invoicing/recon-actions.ts）
 * 走接口不走 server action：server action 只收 1 MB。文件只在这次请求的内存里，不存盘；报错和日志里不带表里的字。
 */
const 回 = (体: object, status = 200) => NextResponse.json(体, { status, headers: { "Cache-Control": "no-store" } });
const 字串们 = (v: FormDataEntryValue | null): string[] | null => {
  if (typeof v !== "string") return null;
  try { const x: unknown = JSON.parse(v); return Array.isArray(x) && x.every((s) => typeof s === "string") ? x : null; } catch { return null; }
};

export async function POST(req: Request) {
  if (包没装("财务")) return new Response(null, { status: 404 });
  const me = await getCurrentUser();
  if (!me) return 回({ error: "请先登录" }, 401);
  if (包停了("财务")) return 回({ error: 停用话("财务") }, 403); // 确认会写项目等公共表（T-1906）
  const 挡 = await 导入拒(me);
  if (挡) return 回({ error: 挡 }, 403);
  // 看过的格也在请求里，给它留一倍余量；真正的文件大小下面再判
  if (Number(req.headers.get("content-length") ?? 0) > 表大小上限 * 2) return 回({ error: 表太大话 }, 413);
  let 单: FormData;
  try { 单 = await req.formData(); } catch { return 回({ error: "没收到文件，请重新选一下" }, 400); }
  const 表 = 单.get("表"), 做 = 单.get("做");
  if (!表 || typeof 表 === "string") return 回({ error: "没收到文件，请重新选一下" }, 400);
  if (表.size > 表大小上限) return 回({ error: 表太大话 }, 413);
  try {
    const bytes = new Uint8Array(await 表.arrayBuffer());
    if (做 === "预览") {
      const r = await 预览核对表(me, bytes);
      return r.ok ? 回(r) : 回({ error: r.error }, 400);
    }
    const 看过 = 字串们(单.get("看过")), 看过固定 = 字串们(单.get("看过固定")), 摘要 = 单.get("摘要");
    if (做 !== "确认" || !看过 || !看过固定 || typeof 摘要 !== "string") return 回({ error: "这次提交不完整，请重新预览" }, 400);
    const r = await 确认核对表(me, bytes, { 看过, 摘要, 看过固定 });
    return r.ok ? 回(r) : 回({ error: r.error }, 400);
  } catch (e) {
    if (e instanceof 库忙错误) return 回({ error: "系统正忙，这次没写，请稍后再试" }, 503);
    console.error("开票页导入核对表出错", (e as { code?: string }).code ?? (e as Error).name);
    return 回({ error: "没能处理这张表，请稍后再试；还不行请找系统管理员" }, 500);
  }
}
