import { NextResponse } from "next/server";
import { version } from "../../../../package.json";
import { 处理, type 请求 } from "@/lib/mcp/rpc";
import { 认令牌 } from "@/lib/mcp/token";
import { 以谁的身份 } from "@/lib/enterprise/visibility";
import { multiTenant } from "@/lib/tenant/context";
import { 认钥匙 } from "@/lib/mcp/ent-keys";
import { 代某人跑, type SessionUser } from "@/lib/auth";
import { 有规矩 } from "@/lib/house-rules";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * MCP 端点（streamable HTTP）。**别人的 agent 从这儿连进来。**
 *
 * 我们一直在做的是「我们去调模型」；这条是反过来的：Claude Code / Codex /
 * Claude 桌面端把这个 CRM 当成一个工具箱，用**他们自己的**订阅和模型来查。
 * 对一人公司那个人群意义最大——他多半已经在付 Claude 或 ChatGPT 的钱，
 * 而数据一步都不出他的机器。
 *
 * 接法（在「设置 → AI 接入」里能直接复制这一条）：
 *
 *     claude mcp add --transport http daedalus http://127.0.0.1:<端口>/api/mcp \
 *       --header "Authorization: Bearer <令牌>"
 *
 * 三条边界：
 *   - **只读**：开出去的是九个查询工具，写入一律没有（见 lib/mcp/tools.ts 的说明）
 *   - **要令牌**：`Authorization: Bearer`，在「设置 → AI 接入」里生成，重新生成即作废旧的。
 *     令牌不放地址栏——地址会进历史、进日志、进别人的截图
 *   - **托管版不开**：那边是多租户，一个 URL 背后有好几个工作区，
 *     而这条协议里没有工作区这个概念。它是给桌面端和自部署的
 */

const 拒绝 = (status: number, message: string) =>
  NextResponse.json({ jsonrpc: "2.0", id: null, error: { code: -32001, message } }, { status });

export async function POST(req: Request) {
  if (multiTenant()) return 拒绝(404, "托管版不提供 MCP 接口");

  const 头 = req.headers.get("authorization") ?? "";
  const 给的 = 头.toLowerCase().startsWith("bearer ") ? 头.slice(7).trim() : null;
  let who: { id: string; name: string } | null = null;
  // 企业版：按钥匙主人的身份跑，页面和 X³ 里认人的地方（字段权限、号码打码等）认到的都是他
  let 本人: SessionUser | null = null;
  if (有规矩("对外接口")) {
    const 认 = await 认钥匙(给的);
    if (!认.ok && 认.原因) return 拒绝(403, 认.原因);
    if (认.ok) who = 本人 = 认.who;
  } else who = await 认令牌(给的);
  if (!who) return 拒绝(401, `要一个有效的 MCP 令牌：在「${有规矩("对外接口") ? "设置 → 个人资料 → 接外部 AI 工具" : "设置 → AI 接入"}」里生成，用 Authorization: Bearer 带上`);
  const 身份 = who;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "不是合法的 JSON" } }, { status: 400 });
  }

  // 批量请求：协议允许一次发一个数组，逐条处理，通知不产出回应
  const 多条 = Array.isArray(body);
  const 消息 = (多条 ? body : [body]) as 请求[];
  const 回应们 = [];
  for (const m of 消息) {
    if (!m || typeof m !== "object" || m.jsonrpc !== "2.0" || typeof m.method !== "string") {
      回应们.push({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "不是合法的 JSON-RPC 消息" } });
      continue;
    }
    // 企业版按组织看客户：令牌不走 cookie，这里告诉限定层是谁（别处这一句没作用）
    const 跑 = () => 以谁的身份(身份.id, () => 处理(m, 身份, version));
    const r = await (本人 ? 代某人跑(本人, 跑) : 跑());
    if (r) 回应们.push(r);
  }

  // 全是通知：按协议回 202，不带正文
  if (回应们.length === 0) return new NextResponse(null, { status: 202 });
  return NextResponse.json(多条 ? 回应们 : 回应们[0], { headers: { "Cache-Control": "no-store" } });
}

/**
 * 客户端会开一条 GET 来收服务端主动发的消息。我们没有要主动说的话，
 * 按协议回 405 让它别等——回 200 挂着一条空流，对面会一直以为还有下文。
 */
export function GET() {
  return new NextResponse(null, { status: 405, headers: { Allow: "POST" } });
}
