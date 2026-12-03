import { NextResponse, type NextRequest } from "next/server";
import { 处理飞书事件请求 } from "@/lib/enterprise/feishu-events";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * 飞书开放平台事件订阅回调（5.3 / 5.1）：
 *   - 验签（Setting entConn.feishu 的 encryptKey / verificationToken 或环境变量兜底；未配 503）
 *   - url_verification 原样返回 challenge
 *   - 事件按 event_id 幂等写入 InboundCommunicationIngest，只落库不处理
 */
export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const 结果 = await 处理飞书事件请求({ rawBody, headers: req.headers });
  return NextResponse.json(结果.body, {
    status: 结果.status,
    headers: { "Cache-Control": "no-store" },
  });
}
