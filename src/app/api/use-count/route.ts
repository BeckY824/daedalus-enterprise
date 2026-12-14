import type { NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { 记当前人使用 } from "@/lib/enterprise/use-count";
import { 登记了 } from "@/lib/enterprise/use-count-registry";
import { 限流器 } from "@/lib/telemetry/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * 功能使用计数上报（1215A-15）：浏览器用 fetch keepalive POST {f: 功能名}，只认包里的 f。
 * 人只认服务端会话（记当前人使用）：未登录回 401、切换视图中、没登记的功能一律什么都不记；其余回 204，浏览器那头不等也不看。
 * 走 /api 而不是 server action：server action 排队执行、会和界面上真正的动作抢队，也可能带来整页刷新。
 * 包最多 256 字节（边读边数，不信 content-length，照 api/client-report）；每个人 10 分钟最多 240 条、整个进程每分钟 3000 条，超了回 429；不是企业版、写库失败都静默（记使用 自己吞错）
 */
const 空 = (status = 204) => new Response(null, { status, headers: { "Cache-Control": "no-store" } });

/** 包上限（字节） */
const 包上限 = 256;
/** 限流（照 api/client-report 用同一个限流器）：键 = 服务端认出的人；一个人 10 分钟 240 条，整个进程每分钟 3000 条 */
const 限 = ((globalThis as unknown as { __crmUseCountLimit?: 限流器 }).__crmUseCountLimit ??= new 限流器(240, 10 * 60_000, 3000));

/** 读请求体，超过上限回 null（边读边数，不先整个读进来；照 api/client-report/route.ts 读体） */
async function 读体(req: NextRequest, 上限: number): Promise<string | null> {
  const 声明 = Number(req.headers.get("content-length") ?? 0);
  if (Number.isFinite(声明) && 声明 > 上限) return null;
  if (!req.body) return "";
  const r = req.body.getReader();
  const 块: Uint8Array[] = [];
  let 长 = 0;
  for (;;) {
    const { done, value } = await r.read();
    if (done) break;
    长 += value.byteLength;
    if (长 > 上限) {
      await r.cancel().catch(() => null);
      return null;
    }
    块.push(value);
  }
  return Buffer.concat(块).toString("utf8");
}

export async function POST(req: NextRequest) {
  try {
    const me = await getCurrentUser();
    if (!me) return 空(401);
    if (!限.过(me.id)) return 空(429);
    const 体 = await 读体(req, 包上限).catch(() => null);
    if (体 === null) return 空(413);
    const j = JSON.parse(体) as { f?: unknown };
    if (!登记了(j.f)) return 空();
    await 记当前人使用(j.f);
  } catch {
    // 静默
  }
  return 空();
}
