import { PrismaClient } from "@/generated/prisma";
const g = globalThis as unknown as { prisma?: PrismaClient };
const p = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL, log: [{ emit: "event", level: "query" }] });
let on = false;
(p as unknown as { $on: (e: string, f: (x: { duration: number; query: string }) => void) => void }).$on("query", (e) => { if (on) console.log(e.duration + "ms", e.query.replace(/\s+/g, " ").slice(0, Number(process.env.QLEN || 700))); });
g.prisma = p;
async function main() {
  const { 代某人跑 } = await import("@/lib/auth");
  const { 看板的人 } = await import("@/lib/project/board-member");
  const { 复盘沟通of } = await import("@/lib/project/review-tabs-db");
  const { 复盘概况of, 客户分布of, 按人异常of, 缺沟通of } = await import("@/lib/project/review-extras-db");
  const { 项目现在 } = await import("@/app/(app)/overview/project-stats");
  const { 唯一负责人 } = await import("@/lib/owners");
  const { 数已排除历史导入 } = await import("@/lib/enterprise/history-hide");
  const { dayjs } = await import("@/lib/utils");
  const u = await p.user.findFirst({ where: { email: { startsWith: process.argv[2] } }, select: { id: true, name: true, email: true, role: true, title: true } });
  const 用户 = u!;
  await 代某人跑(用户 as never, async () => {
    const 人 = await 看板的人(用户);
    on = true;
    const 钟 = dayjs("2026-12-10T12:00:00+08:00");
    const w = process.argv[3] ?? "talk";
    if (w === "talk") await 复盘沟通of(人.谁, { 段: "all", 页: 1, now: 钟 });
    if (w === "phone") await 复盘沟通of(人.谁, { 段: "all", 方式: "PHONE", 页: 2, now: 钟 });
    if (w === "miss") await 缺沟通of(人.谁, 用户 as never);
    if (w === "over") await 复盘概况of(人.谁, 用户 as never, "CNY", 钟);
    if (w === "now") await Promise.all([项目现在("CNY", 人.谁, null, 用户 as never), 唯一负责人(), 复盘概况of(人.谁, 用户 as never, "CNY", 钟), 客户分布of(人.谁), 数已排除历史导入(), 按人异常of(人.谁, 钟.toDate())]);
  });
  await p.$disconnect();
}
main();
