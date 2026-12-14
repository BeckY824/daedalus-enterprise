import type { NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { 记当前人使用 } from "@/lib/enterprise/use-count";
import { 登记了 } from "@/lib/enterprise/use-count-registry";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * 功能使用计数上报（1215A-15）：浏览器用 fetch keepalive POST {f: 功能名}，只认包里的 f。
 * 人只认服务端会话（记当前人使用）：未登录回 401、切换视图中、没登记的功能一律什么都不记；其余回 204，浏览器那头不等也不看。
 * 走 /api 而不是 server action：server action 排队执行、会和界面上真正的动作抢队，也可能带来整页刷新。
 * 包最多 256 字节；不是企业版、写库失败都静默（记使用 自己吞错）
 */
const 空 = () => new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });

export async function POST(req: NextRequest) {
  try {
    if (!(await getCurrentUser())) return new Response(null, { status: 401, headers: { "Cache-Control": "no-store" } });
    const 体 = await req.text();
    if (体.length > 256) return 空();
    const j = JSON.parse(体) as { f?: unknown };
    if (!登记了(j.f)) return 空();
    await 记当前人使用(j.f);
  } catch {
    // 静默
  }
  return 空();
}
