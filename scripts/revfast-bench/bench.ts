/**
 * 复盘沟通 / 复盘数据 取数测速 + 对账（只读，库用 DATABASE_URL 指的那份副本）。
 * 用法：CRM_ENTERPRISE=1 DATABASE_URL=file:<副本> TZ=Asia/Shanghai npx tsx scripts/revfast-bench/bench.ts <登录名前缀> [次数=5] [out.json]
 * 输出：每步中位毫秒、查询条数，以及每步结果的指纹（改前改后对账用）。不打印任何姓名 / 号码。
 */
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { PrismaClient } from "@/generated/prisma";

const g = globalThis as unknown as { prisma?: PrismaClient };
const 日志: { ms: number }[] = [];
const p = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL, log: [{ emit: "event", level: "query" }] });
(p as unknown as { $on: (e: string, f: (x: { duration: number }) => void) => void }).$on("query", (e) => 日志.push({ ms: e.duration }));
g.prisma = p;
(globalThis as unknown as { pragmasApplied?: boolean }).pragmasApplied = true;

const 指纹 = (v: unknown) => createHash("sha1").update(JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? String(x) : x))).digest("hex").slice(0, 12);

async function main() {
  const [前缀, 次数s, 出] = process.argv.slice(2);
  const 次数 = Number(次数s || 5);
  const { 代某人跑 } = await import("@/lib/auth");
  const { 看板的人 } = await import("@/lib/project/board-member");
  const { 复盘沟通of } = await import("@/lib/project/review-tabs-db");
  const { 缺沟通of, 复盘概况of, 客户分布of, 按人异常of } = await import("@/lib/project/review-extras-db");
  const { 项目现在, 项目一段, 数据页批次 } = await import("@/app/(app)/overview/project-stats");
  const { 唯一负责人 } = await import("@/lib/owners");
  const { 生效组织规则 } = await import("@/lib/project/org-rules-store");
  const { 统计按未收窄范围算 } = await import("@/lib/enterprise/coach-scope-stats");
  const { 读统计起算日 } = await import("@/lib/enterprise/stats-start");
  const { 数已排除历史导入 } = await import("@/lib/enterprise/history-hide");
  const { 范围含六万批, 批次参数 } = await import("@/lib/project/import-batch");
  const { dayjs } = await import("@/lib/utils");
  const { 读日期段, 日期段界, 日期段粒度 } = await import("@/lib/custom-date-range");

  const u = await p.user.findFirst({ where: { email: { startsWith: 前缀 } }, select: { id: true, name: true, email: true, role: true, title: true } });
  if (!u) throw new Error("没有这个登录名");
  const 用户 = { id: u.id, name: u.name, email: u.email, role: u.role, title: u.title };
  const 钟 = dayjs("2026-12-10T12:00:00+08:00"); // 固定钟（测速用，不依赖今天）
  const 本月 = { from: 钟.startOf("month").toDate(), to: 钟.endOf("month").toDate() };
  const 本年 = { from: 钟.startOf("year").toDate(), to: 钟.endOf("year").toDate() };
  const 区间 = 读日期段("2026-11-01", "2026-11-30");

  const 结果: Record<string, { 中位ms: number; 查询数: number; 指纹: string }> = {};
  const 量 = async (名: string, f: () => Promise<unknown>) => {
    const 时: number[] = []; let 条 = 0; let 印 = "";
    for (let i = 0; i < 次数; i++) {
      日志.length = 0;
      const t = performance.now();
      const r = await f();
      时.push(performance.now() - t);
      条 = 日志.length;
      if (i === 0) 印 = 指纹(r);
    }
    时.sort((a, b) => a - b);
    结果[名] = { 中位ms: Math.round(时[Math.floor(时.length / 2)]), 查询数: 条, 指纹: 印 };
  };

  await 代某人跑(用户, async () => {
    const 人 = await 看板的人(用户);
    const 范围 = 人.谁;
    const 谁 = 范围;
    await 量("沟通·全部", () => 复盘沟通of(谁, { 段: "all", 页: 1, now: 钟 }));
    await 量("沟通·近30天", () => 复盘沟通of(谁, { 段: "30", 页: 1, now: 钟 }));
    await 量("沟通·自定义11月", () => 复盘沟通of(谁, { 段: "custom", 区间, 页: 1, now: 钟 }));
    await 量("沟通·电话", () => 复盘沟通of(谁, { 段: "all", 方式: "PHONE", 页: 2, now: 钟 }));
    await 量("沟通·缺沟通", () => 缺沟通of(范围, 用户 as never));
    await 量("数据·现在", () => 统计按未收窄范围算(() => Promise.all([项目现在("CNY", 范围, null, 用户 as never), 唯一负责人(), 复盘概况of(范围, 用户 as never, "CNY", 钟), 生效组织规则(), 客户分布of(范围), 数已排除历史导入(), 按人异常of(范围, 钟.toDate())])));
    await 量("数据·现在/项目现在", () => 项目现在("CNY", 范围, null, 用户 as never));
    await 量("数据·现在/概况", () => 复盘概况of(范围, 用户 as never, "CNY", 钟));
    await 量("数据·现在/客户分布", () => 客户分布of(范围));
    await 量("数据·现在/按人异常", () => 按人异常of(范围, 钟.toDate()));
    await 量("数据·现在/已排除历史", () => 数已排除历史导入());
    await 量("数据·本月", () => 统计按未收窄范围算(() => Promise.all([项目一段(本月.from, 本月.to, "day", "CNY", 范围, null, 用户 as never), 按人异常of(范围, 钟.toDate())])));
    await 量("数据·本年", () => 统计按未收窄范围算(() => Promise.all([项目一段(本年.from, 本年.to, "month", "CNY", 范围, null, 用户 as never)])));
    const b = 日期段界(区间);
    await 量("数据·自定义11月", () => 统计按未收窄范围算(() => Promise.all([项目一段(b.from, b.to, 日期段粒度(区间), "CNY", 范围, null, 用户 as never)])));
    await 量("数据·批次下拉", () => 数据页批次(人.全看, undefined));
    void 读统计起算日; void 范围含六万批; void 批次参数;
  });
  if (出) writeFileSync(出, JSON.stringify(结果, null, 1));
  console.log(前缀.replace(/@.*/, ""), JSON.stringify(结果));
  await p.$disconnect();
}
main().catch((e) => { console.error(String(e?.message ?? e).slice(0, 600)); process.exit(1); });
