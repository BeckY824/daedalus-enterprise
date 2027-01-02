import { NextResponse, type NextRequest } from "next/server";
import { 处理飞书事件请求, 预检飞书事件 } from "@/packs/feishu/lib/feishu-events";
import { 限量读 } from "@/packs/feishu/lib/feishu-read-body";
import { 包没装 } from "@/lib/packs-off";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * 飞书开放平台事件订阅回调（5.3 / 5.1）：
 *   - 验签（Setting entConn.feishu 的 encryptKey / verificationToken，不读环境变量；未配 503）
 *   - url_verification 原样返回 challenge
 *   - 事件按 event_id 幂等写入 InboundCommunicationIngest，只落库不处理
 * 停付飞书：底层已拦：处理飞书事件请求 里先问停没停，回 200 不写不发
 */
function 回应(body: Record<string, unknown>, status: number) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

const 超限 = () => 回应({ error: "请求体过大" }, 413);

export async function POST(req: NextRequest) {
  if (包没装("飞书")) return new Response(null, { status: 404 });
  // 先判开关与凭据，不满足直接 404 / 503，不读 body
  const 预检 = await 预检飞书事件();
  if ("响应" in 预检) return 回应(预检.响应.body, 预检.响应.status);
  let rawBody: string | null;
  try {
    rawBody = await 限量读(req);
  } catch {
    // 客户端中途断开 / 读流出错：是请求的问题，回 400，不当服务器错
    return 回应({ error: "请求体读取失败" }, 400);
  }
  if (rawBody === null) return 超限();
  const 结果 = await 处理飞书事件请求({ rawBody, headers: req.headers });
  return 回应(结果.body, 结果.status);
}
