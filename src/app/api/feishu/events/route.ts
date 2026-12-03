import { type NextRequest } from "next/server";
import { 处理飞书回调 } from "@/lib/enterprise/feishu-bot-inbound";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 飞书测试应用事件订阅。验签、解密、challenge、按 event_id 记一次。不写业务数据。 */
export async function POST(req: NextRequest) {
  return 处理飞书回调(req, "event");
}
