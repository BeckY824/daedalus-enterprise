/**
 * 企业版压测补四页的数据（公海、渠道、设置、复盘沟通）。在 enterprise-seed.ts（可再加 enterprise-org-seed.ts）造好的库上再加一层，
 * 原来那些一行不改；enterprise-p95.mjs --pages4 时自己调它，seed.json 里记 pages4: true，同一份库只加一次。
 *
 * 条数按 SCALE 走（1 倍 = 1 万客户），级别向客户列表看齐：
 *   - 项目：每 5 位客户 1 个（SCALE 1 = 2000 个），每个 2 条沟通（挂节点，FollowUpProject）= 4000 条 → 复盘沟通页；
 *     其中每 50 位 1 个放进公海（pooledAt）→ 公海页的项目行
 *   - 公海客户：每 10 位客户里第 3 位入池（i % 10 = 3，SCALE 1 = 1000 位）；和 org-seed 的 i % 25 = 0 不重叠，先跑哪个都行
 *   - 渠道：100 × SCALE 个，客户（i % 7 != 0）和项目都挂上渠道，每个渠道 3 笔投入 → 渠道页
 *   - 操作日志：2 × 客户数 条（散在过去 90 天）+ 300 条导出 → 设置页的操作日志、导出日志
 * 项目、沟通、公海都按客户 i 定，负责人跟客户走（客户 i 归第 i % 30 个人）。时间以运行时刻为基准、只算相对天数，不写死日历日期。
 *   DATABASE_URL=file:<crm.db> SCALE=1 OUT=<seed.json 所在目录里的任一文件，只取目录> npx tsx scripts/perf/enterprise-pages4-seed.ts
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { PrismaClient } from "../../src/generated/prisma";

const p = new PrismaClient();
const SCALE = Number(process.env.SCALE ?? 1);
const N = Math.round(10_000 * SCALE);
const 种子文件 = join(dirname(process.env.OUT ?? "people.json"), "seed.json");
const 天 = 86_400_000;
const 时 = 3_600_000;
const 批 = 1000;
const 人 = (i: number) => `perf-u${String(i % 30).padStart(2, "0")}`;

async function main() {
  const 种子 = JSON.parse(readFileSync(种子文件, "utf8"));
  if (种子.pages4) throw new Error("这份库已经加过四页的数据");
  if ((await p.customer.count()) < N) throw new Error("库里客户数和 SCALE 对不上：先跑 enterprise-seed.ts");
  const 现在 = Date.now();

  // 渠道
  const 渠道数 = 100 * SCALE;
  for (let b = 0; b < 渠道数; b += 批) {
    const 这批 = Array.from({ length: Math.min(渠道数, b + 批) - b }, (_, j) => b + j);
    await p.channel.createMany({ data: 这批.map((k) => ({ id: `perf-ch${k}`, name: `渠道${k}|来源${k % 9}`, platform: `渠道${k}`, attr: "线上", channelOwnerId: 人(k), active: k % 10 !== 9, createdAt: new Date(现在 - (k % 300) * 天) })) });
    await p.entChannelInvest.createMany({ data: 这批.flatMap((k) => [0, 1, 2].map((m) => ({ channelId: `perf-ch${k}`, amount: 1000 + k * 13 + m * 500, date: new Date(现在 - ((k * 3 + m * 20) % 200) * 天), userId: 人(k), kind: m === 2 ? "充值" : "消耗" }))) });
  }
  // 客户挂渠道（原生 SQL 一句：id 是 perf-c<i>，i % 7 != 0 的挂 perf-ch<i % 渠道数>）
  await p.$executeRawUnsafe(`UPDATE "Customer" SET "channelId" = 'perf-ch' || (CAST(substr("id", 7) AS INTEGER) % ${渠道数}) WHERE "id" LIKE 'perf-c%' AND (CAST(substr("id", 7) AS INTEGER) % 7) != 0`);

  // 项目 + 沟通（每 5 位客户 1 个）
  const 项目们 = Array.from({ length: Math.floor(N / 5) }, (_, k) => k * 5);
  for (let b = 0; b < 项目们.length; b += 批) {
    const 这批 = 项目们.slice(b, b + 批);
    await p.project.createMany({
      data: 这批.map((i) => ({
        id: `perf-p${i}`, name: `项目 ${i} 号`, customerId: `perf-c${i}`, ownerId: 人(i), creatorId: 人(i),
        channelId: i % 7 ? `perf-ch${i % 渠道数}` : null,
        pooledAt: i % 50 === 0 ? new Date(现在 - (i % 60) * 天) : null,
        createdAt: new Date(现在 - (i % 120) * 天),
      })),
    });
    await p.followUp.createMany({
      data: 这批.flatMap((i) => [0, 1].map((k) => ({ id: `perf-pf${i}-${k}`, type: "PHONE", title: "项目沟通", content: "和客户对了报价、交期和打样安排，对方说本周内回复。", status: "已完成", customerId: `perf-c${i}`, ownerId: 人(i), occurredAt: new Date(现在 - ((i * 2 + k) % 2000) * 时) }))),
    });
    await p.followUpProject.createMany({ data: 这批.flatMap((i) => [0, 1].map((k) => ({ followUpId: `perf-pf${i}-${k}`, projectId: `perf-p${i}`, node: "潜客培育" }))) });
  }

  // 公海客户：i % 10 = 3，已在池里的跳过
  const 池里 = new Set((await p.customerPool.findMany({ select: { customerId: true } })).map((r) => r.customerId));
  const 进池 = Array.from({ length: Math.floor(N / 10) }, (_, k) => k * 10 + 3).filter((i) => !池里.has(`perf-c${i}`));
  for (let b = 0; b < 进池.length; b += 批) {
    await p.customerPool.createMany({ data: 进池.slice(b, b + 批).map((i) => ({ customerId: `perf-c${i}`, reason: "自动", at: new Date(现在 - (i % 90) * 天) })) });
  }

  // 操作日志
  const 日志数 = 2 * N;
  const 动作 = ["update", "create", "assign", "delete"];
  for (let b = 0; b < 日志数; b += 批) {
    await p.auditLog.createMany({
      data: Array.from({ length: Math.min(日志数, b + 批) - b }, (_, j) => {
        const k = b + j;
        return { userId: 人(k), userName: `perf-${k % 30}`, action: 动作[k % 4], entity: "Customer", entityId: `perf-c${k % N}`, summary: `改了客户 ${k % N} 号的跟进状态`, at: new Date(现在 - (k % 90) * 天 - (k % 24) * 时) };
      }),
    });
  }
  await p.auditLog.createMany({ data: Array.from({ length: 300 }, (_, k) => ({ userId: 人(k), userName: `perf-${k % 30}`, action: "export", entity: "Customer", summary: "导出客户名单", at: new Date(现在 - (k % 60) * 天) })) });

  const 造了 = { channels: await p.channel.count(), projects: await p.project.count(), projectTalks: await p.followUpProject.count(), pool: await p.customerPool.count(), pooledProjects: await p.project.count({ where: { pooledAt: { not: null } } }), auditLogs: await p.auditLog.count() };
  writeFileSync(种子文件, JSON.stringify({ ...种子, pages4: true, pages4Counts: 造了 }));
  console.log(JSON.stringify(造了));
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => p.$disconnect());
