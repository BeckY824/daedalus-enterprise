import { NextResponse, type NextRequest } from "next/server";
import { 处理飞书事件请求, 预检飞书事件, 飞书事件最大字节 } from "@/lib/enterprise/feishu-events";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * 飞书开放平台事件订阅回调（5.3 / 5.1）：
 *   - 验签（Setting entConn.feishu 的 encryptKey / verificationToken，不读环境变量；未配 503）
 *   - url_verification 原样返回 challenge
 *   - 事件按 event_id 幂等写入 InboundCommunicationIngest，只落库不处理
 */
function 回应(body: Record<string, unknown>, status: number) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

const 超限 = () => 回应({ error: "请求体过大" }, 413);

/** 流式读 body，边读边计数，超限中止；返回 null 表示超限 */
async function 限量读(req: NextRequest): Promise<string | null> {
  const 声明 = Number(req.headers.get("content-length"));
  if (Number.isFinite(声明) && 声明 > 飞书事件最大字节) return null;
  if (!req.body) return "";
  const reader = req.body.getReader();
  const 块们: Uint8Array[] = [];
  let 总 = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    总 += value.byteLength;
    if (总 > 飞书事件最大字节) {
      await reader.cancel().catch(() => {});
      return null;
    }
    块们.push(value);
  }
  return Buffer.concat(块们).toString("utf8");
}

export async function POST(req: NextRequest) {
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
