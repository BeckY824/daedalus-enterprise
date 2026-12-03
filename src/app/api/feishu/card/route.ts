import { type NextRequest } from "next/server";
import { 处理飞书回调 } from "@/lib/enterprise/feishu-bot-inbound";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 飞书测试应用卡片回调。同样 challenge 和验签，先只记录，回空对象。 */
export async function POST(req: NextRequest) {
  return 处理飞书回调(req, "card");
}
