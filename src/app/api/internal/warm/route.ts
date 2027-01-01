import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { 装载预热模块 } from "@/lib/enterprise/warm-modules";
import { 是本机预热请求, 预热占位, 预热收尾 } from "@/lib/warm-guard";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * 轮换重启后的预热（T-0629，守门见 lib/warm-guard.ts）：只对本机直连开放，只把缓存装起来。
 * 做的事都是只读查询（客户列表一页、客户详情一条、项目一页、用户数），不带登录人、不写任何东西；
 * 回的只有各步耗时和成功与否。登录页等需要走页面渲染的路由，由部署脚本自己 curl 一遍（脚本里有清单）。
 */
export async function POST(request: Request) {
  if (!是本机预热请求(request.headers)) return new NextResponse(null, { status: 404 });
  const 原因 = 预热占位();
  if (原因) return NextResponse.json({ ok: true, skipped: 原因 }, { status: 202, headers: { "Cache-Control": "no-store" } });
  const 各步: Record<string, { ms: number; ok: boolean }> = {};
  const 跑 = async (名: string, f: () => Promise<unknown>) => {
    const t0 = Date.now();
    try { await f(); 各步[名] = { ms: Date.now() - t0, ok: true }; }
    catch { 各步[名] = { ms: Date.now() - t0, ok: false }; }
  };
  try {
    await 跑("ping", () => prisma.$queryRaw`SELECT 1`);
    await 跑("users", () => prisma.user.count());
    await 跑("customers-list", () => prisma.customer.findMany({ take: 20, orderBy: { createdAt: "desc" }, select: { id: true, name: true, createdAt: true } }));
    await 跑("customers-count", () => prisma.customer.count());
    await 跑("customer-detail", () => prisma.customer.findFirst({ orderBy: { createdAt: "desc" } }));
    await 跑("projects-list", () => prisma.project.findMany({ take: 20, orderBy: { createdAt: "desc" }, select: { id: true, createdAt: true } }));
    const 模块 = await 装载预热模块();
    for (const [k, v] of Object.entries(模块)) 各步[`module:${k}`] = v;
  } finally {
    预热收尾();
  }
  const ok = Object.values(各步).every((s) => s.ok);
  return NextResponse.json({ ok, steps: 各步 }, { status: ok ? 200 : 500, headers: { "Cache-Control": "no-store" } });
}
