import { NextResponse, type NextRequest } from "next/server";
import { 验飞书请求, 飞书入站能力开着 } from "@/packs/feishu/lib/feishu-events";
import { 限量读 } from "@/packs/feishu/lib/feishu-read-body";
import { 回调密钥 } from "@/packs/feishu/lib/feishu-notice-card";
import { 处理通知卡点击 } from "@/packs/feishu/lib/feishu-notice-click";
import { 推送凭据 } from "@/packs/feishu/lib/feishu-push";
import { 包停了, 包没装, 停用话 } from "@/lib/packs-off";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * 飞书提醒卡的按钮回调（T-0468，通知应用甲）：只接 url_verification 和 card.action.trigger，别的事件回 200 不处理，任何内容都不落库。
 * 凭据 = 环境变量 ENT_FEISHU_APP_ENCRYPT_KEY / ENT_FEISHU_APP_VERIFICATION_TOKEN + 推送用的 app_id，缺一项 503。
 * 收微信聊天的机器人（乙）走 /api/feishu/events，两边凭据不通用。
 */
const 回应 = (body: Record<string, unknown>, status: number) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(req: NextRequest) {
  if (包没装("飞书")) return new Response(null, { status: 404 });
  if (!飞书入站能力开着()) return 回应({ error: "此版本未开放" }, 404);
  const 密 = 回调密钥();
  const appId = 密 ? (await 推送凭据())?.appId : null;
  if (!密 || !appId) return 回应({ error: "未配置飞书提醒卡回调凭据" }, 503);
  let rawBody: string | null;
  try {
    rawBody = await 限量读(req);
  } catch {
    return 回应({ error: "请求体读取失败" }, 400);
  }
  if (rawBody === null) return 回应({ error: "请求体过大" }, 413);
  const 验 = 验飞书请求({ ...密, appId }, { rawBody, headers: req.headers }, { 只收新版: true });
  if (!("事件" in 验)) return 回应(验.body, 验.status);
  const 头 = 验.事件.header as { event_type?: unknown } | undefined;
  if (头?.event_type !== "card.action.trigger") return 回应({ code: 0, msg: "ignored" }, 200);
  if (包停了("飞书")) return 回应({ toast: { type: "error", content: 停用话("飞书") } }, 200); // 写的是底座的计划表，prisma 那层停用拦不管（T-1813）
  try {
    return 回应(await 处理通知卡点击(验.事件), 200);
  } catch (e) {
    console.error(`[feishu-notice-card] 回调出错 ${e instanceof Error ? e.name : ""}`);
    return 回应({ toast: { type: "error", content: "处理出错，请稍后再点" } }, 200);
  }
}
