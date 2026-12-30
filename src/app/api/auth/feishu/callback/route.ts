import { 是岗位账号 } from "@/lib/enterprise/finance-people";
import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { cookies } from "next/headers";
import { createSession } from "@/lib/auth";
import { 飞书登录凭据, 换飞书身份, 认飞书用户, 对外地址, 回调路径, 飞书登录出错 } from "@/packs/feishu/lib/feishu-login";
import { 站内路径 } from "@/lib/safe-next";
import { 状态Cookie, 状态Cookie选项, 去处Cookie } from "@/packs/feishu/ui/api/auth/feishu/state";
import { 包没装 } from "@/lib/packs-off";

/**
 * 飞书授权完回到这里：核 state → 用 code 换飞书身份 → 认成 CRM 账号 → 发会话进首页。
 * 出错一律回登录页带原因（feishu-<原因>），登录页说人话；URL 里不带姓名。
 * 入口存了 next 的：成功回那一页，失败把 next 带回登录页，再点一次还能回去。
 */
export async function GET(request: NextRequest) {
  if (包没装("飞书")) return new NextResponse(null, { status: 404 });
  const q = request.nextUrl.searchParams;
  const store = await cookies();
  const 存的 = store.get(状态Cookie)?.value ?? "";
  store.set(状态Cookie, "", { ...状态Cookie选项, maxAge: 0 });
  // Cookie 也可能被改过，取出来照样校验
  const 去处 = 站内路径(store.get(去处Cookie)?.value);
  store.set(去处Cookie, "", { ...状态Cookie选项, maxAge: 0 });
  const 没成 = (原因: string) => 跳(`/login?reason=feishu-${原因}${去处 ? `&next=${encodeURIComponent(去处)}` : ""}`);

  const 凭据 = await 飞书登录凭据();
  if (!凭据) return 没成("off");
  if (q.get("error")) return 没成("denied");
  const state = q.get("state") ?? "";
  const code = q.get("code") ?? "";
  if (!存的 || !同(存的, state)) return 没成("state");
  if (!code) return 没成("exchange");

  try {
    const 身份 = await 换飞书身份(code, 对外地址(request.headers) + 回调路径, 凭据);
    const 用户 = await 认飞书用户(身份);
    if (包没装("财务") && (await 是岗位账号(用户.id))) return 没成("nopack"); // 只有发货待办一页的人，这里没地方可去（T-1704）
    await createSession(用户.id);
  } catch (e) {
    if (e instanceof 飞书登录出错) return 没成(e.原因);
    throw e;
  }
  return 跳(去处 ?? "/dashboard");
}

function 同(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function 跳(location: string) {
  return new NextResponse(null, { status: 307, headers: { Location: location } });
}
