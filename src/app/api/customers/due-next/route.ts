import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { 记得了沟通的 } from "@/lib/enterprise/customer-due";
import { 接力抬头, 仅项目待跟ids } from "@/lib/enterprise/customer-due-list";
import { 能力 } from "@/lib/capability";
import { 客户筛选条件 } from "@/lib/enterprise/customer-list-query";
import { 查询串of, 客户列表取页 } from "@/app/(app)/customers/[id]/adjacent";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * 「填完一位，接着填下一位」（T-1073）。只给本人的、记得了沟通的 id：
 *   GET ?href=「我待跟的」列表地址 → { ids }：这张列表的全部客户，照列表当前排序、跨页
 *   GET（不带 href）→ { ids }：现在还到期的客户（customer-due.ts）
 *   GET ?count=1 → { 数 }：「我待跟的」后面的个数，按客户算：列表里的（不套别的筛选）加「仅项目」小列表里到期的
 *   GET ?one=客户id → { 抬头 }：这一位原定做什么、上次说到哪（customer-due-list.ts 接力抬头），看不到这位给 null
 */
export async function GET(req: NextRequest) {
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "未登录" }, { status: 401 });
  const 回 = (ids: string[]) => NextResponse.json({ ids }, { headers: { "Cache-Control": "no-store" } });
  if (req.nextUrl.searchParams.has("count")) {
    // 两边不重：「仅项目」只收列表里看不到的客户
    const [列, 仅] = await Promise.all([prisma.customer.count({ where: await 客户筛选条件({ scope: "due" }) }), 仅项目待跟ids(me)]);
    return NextResponse.json({ 数: 列 + 仅.length }, { headers: { "Cache-Control": "no-store" } });
  }
  const one = req.nextUrl.searchParams.get("one");
  if (one !== null) return NextResponse.json({ 抬头: 能力("follow-perm") ? await 接力抬头(me, one) : null }, { headers: { "Cache-Control": "no-store" } });
  const href = req.nextUrl.searchParams.get("href");
  if (href === null) {
    const 行 = await prisma.customer.findMany({ where: await 客户筛选条件({ scope: "due" }), select: { id: true } });
    return 回(await 记得了沟通的(me, 行.map((c) => c.id)));
  }
  const raw = 查询串of(href);
  if (href.length > 4000 || href.split("?")[0] !== "/customers" || raw.scope !== "due") return 回([]);
  const 取页 = await 客户列表取页({ ...raw, pageSize: "100" });
  if (!取页) return 回([]);
  const ids: string[] = [];
  for (let p = 1; ; p++) {
    const 页 = await 取页(p);
    ids.push(...页.ids);
    if (!页.还有下页) return 回(await 记得了沟通的(me, ids));
  }
}
