/**
 * 公海分组数缓存跨进程（提速第 2 批 PR-E，lib/enterprise/pool-count-cache.ts 按库指纹作废）：
 *   两层判定（第 2 版，保证写密时不比改前差）：
 *   - 0–3 秒：照改前，命中就用、不看指纹：别的进程（子进程用 node:sqlite 直写）3 秒内的写看不到是预期；
 *   - 3–30 秒：指纹没变才用（命中不发 SQL），变了重查；
 *   - 拿不到库指纹（库路径不是绝对路径）：只有 3 秒那层；显式给的存活（下拉 60 秒）照旧、不看指纹；
 *   - 写密时不比改前多查：每页一写，3 秒内全命中，句数 = 一次；
 *   - 全库客户数 / 未删公海数 接进了缓存：命中时 0 句，写后下一次读新值。
 * 用拷出来的一份库、显式单连接，库指纹读的是 DATABASE_URL，所以在 import 之前把它指到这份拷贝；库切成 WAL（指纹读的是 -shm 头）。
 */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-poolfp-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  const 原库 = process.env.DATABASE_URL;
  process.env.DATABASE_URL = `file:${path.join(dir, "A.db")}`;
  return { dir, 原库, 句: [] as string[] };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1`, log: [{ emit: "event", level: "query" }] });
  (raw as unknown as { $on: (e: string, f: (x: { query: string }) => void) => void }).$on("query", (e) => 临时.句.push(e.query));
  return { prisma: 加上限定(raw), defaultClient: raw };
});

import { defaultClient as raw } from "@/lib/prisma";
import { 等日志齐 } from "./query-log";
import { 缓存分组数, 测试里开公海分组缓存 } from "@/lib/enterprise/pool-count-cache";
import { 未删公海数, 全库客户数 } from "@/lib/scope-sql";
import { 库指纹 } from "@/lib/home-cache";

const 库 = () => path.join(临时.dir, "A.db");

/** 另一个进程写库：node:sqlite 直连，不经本进程的限定层 */
function 子进程写(sql: string) {
  execFileSync(process.execPath, ["-e", `const {DatabaseSync}=require("node:sqlite");const d=new DatabaseSync(process.argv[1]);d.exec(process.argv[2]);d.close();`, 库(), sql], { stdio: "pipe" });
}

let n = 0;
async function 建客户() {
  const c = await raw.customer.create({ data: { name: `QA-fp-${++n}`, phone: `1370000${String(n).padStart(4, "0")}`, salesOwnerId: "fp-u" } });
  return c.id;
}

beforeAll(async () => {
  delete process.env.CRM_ENTERPRISE;
  await raw.$queryRawUnsafe("PRAGMA journal_mode=WAL");
  for (const t of ["CustomerPool", "Customer", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.user.create({ data: { id: "fp-u", email: "fp-u@x.com", name: "fp", password: "x", role: "SALES" } });
  测试里开公海分组缓存(true);
});
afterEach(() => {
  vi.useRealTimers();
  process.env.DATABASE_URL = `file:${库()}`;
  测试里开公海分组缓存(true);
});
afterAll(async () => {
  测试里开公海分组缓存(false);
  await raw.$disconnect();
  process.env.DATABASE_URL = 临时.原库;
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

describe("公海分组数缓存按库指纹跨进程作废", () => {
  it("前提：这份拷贝是 WAL、拿得到库指纹；子进程提交一笔后指纹变", () => {
    const a = 库指纹();
    expect(a).not.toBeNull();
    子进程写(`INSERT INTO "Setting"(key,value,updatedAt) VALUES ('fp-probe','1',${Date.now()}) ON CONFLICT(key) DO UPDATE SET value=value||'x'`);
    expect(库指纹()).not.toBe(a);
  });

  it("未删公海数：子进程把客户放进公海 → 本进程下一次就是新值；没人写时命中、一句 SQL 都不发", async () => {
    const id = await 建客户();
    vi.useFakeTimers({ toFake: ["Date"] });
    expect(await 未删公海数()).toBe(0);
    临时.句.length = 0;
    expect(await 未删公海数()).toBe(0);
    await 等日志齐(raw, 临时.句);
    expect(临时.句.length).toBe(0);
    子进程写(`INSERT INTO "CustomerPool"(customerId,reason,at) VALUES ('${id}','手动',${Date.now()})`);
    expect(await 未删公海数()).toBe(1); // 这句 0–3 秒也比指纹：别的进程写了就现数（和 main 一样不陈旧）
    子进程写(`DELETE FROM "CustomerPool" WHERE customerId='${id}'`);
    vi.advanceTimersByTime(3_100);
    expect(await 未删公海数()).toBe(0);
  });

  it("全库客户数：子进程删一位客户 → 下一次就少一位；命中时 0 句", async () => {
    const id = await 建客户();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.advanceTimersByTime(31_000); // 躲开上一条留下的缓存
    const 前 = await 全库客户数();
    临时.句.length = 0;
    expect(await 全库客户数()).toBe(前);
    await 等日志齐(raw, 临时.句);
    expect(临时.句.length).toBe(0);
    子进程写(`DELETE FROM "Customer" WHERE id='${id}'`);
    expect(await 全库客户数()).toBe(前 - 1); // 3 秒内也现数
  });

  it("别的进程写入后 3 秒内读到新数：全库客户数、未删公海数各一次", async () => {
    const id = await 建客户();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.advanceTimersByTime(31_000);
    const 前 = await 全库客户数();
    const 公前 = await 未删公海数();
    vi.advanceTimersByTime(500);
    子进程写(`INSERT INTO "CustomerPool"(customerId,reason,at) VALUES ('${id}','手动',${Date.now()})`);
    expect(await 未删公海数()).toBe(公前 + 1);
    子进程写(`DELETE FROM "CustomerPool" WHERE customerId='${id}'`);
    子进程写(`DELETE FROM "Customer" WHERE id='${id}'`);
    vi.advanceTimersByTime(500);
    expect(await 全库客户数()).toBe(前 - 1);
    expect(await 未删公海数()).toBe(公前);
  });

  it("3–30 秒：指纹没变 29 秒仍命中、31 秒重查；指纹变了 3 秒后就重查；显式 60 秒的下拉值照旧", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    let 次 = 0;
    const 查 = async () => ++次;
    await 缓存分组数("TTL", [], 查);
    vi.advanceTimersByTime(29_000);
    expect(await 缓存分组数("TTL", [], 查)).toBe(1);
    vi.advanceTimersByTime(2_000);
    expect(await 缓存分组数("TTL", [], 查)).toBe(2);
    // 3 秒内别的进程写了：照旧用旧的；过了 3 秒指纹变了：重查
    子进程写(`INSERT INTO "Setting"(key,value,updatedAt) VALUES ('fp-ttl','1',${Date.now()}) ON CONFLICT(key) DO UPDATE SET value=value||'x'`);
    expect(await 缓存分组数("TTL", [], 查)).toBe(2);
    vi.advanceTimersByTime(3_100);
    expect(await 缓存分组数("TTL", [], 查)).toBe(3);
    await 缓存分组数("D", [], 查, 60_000);
    vi.advanceTimersByTime(59_000);
    expect(await 缓存分组数("D", [], 查, 60_000)).toBe(4);
  });

  it("写密时不比改前多查：每页一写（别的进程），3 秒内同一句只查一次；取指纹也不发（近层不读指纹）", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.advanceTimersByTime(31_000);
    let 次 = 0;
    const 查 = async () => ++次;
    for (let i = 0; i < 20; i++) {
      子进程写(`INSERT INTO "Setting"(key,value,updatedAt) VALUES ('fp-dense','1',${Date.now()}) ON CONFLICT(key) DO UPDATE SET value=value||'x'`);
      await 缓存分组数("DENSE", [], 查);
      vi.advanceTimersByTime(100);
    }
    expect(次).toBe(1);
  });

  it("拿不到库指纹（库路径不是绝对路径）：退回 3 秒，3 秒内即使别的进程写了也用旧的，过了重查", async () => {
    process.env.DATABASE_URL = "file:relative.db";
    expect(库指纹()).toBeNull();
    vi.useFakeTimers({ toFake: ["Date"] });
    let 次 = 0;
    const 查 = async () => ++次;
    await 缓存分组数("NOFP", [], 查);
    vi.advanceTimersByTime(2_900);
    expect(await 缓存分组数("NOFP", [], 查)).toBe(1);
    vi.advanceTimersByTime(200);
    expect(await 缓存分组数("NOFP", [], 查)).toBe(2);
  });

  it("本进程经限定层的写照旧马上作废（交互式事务那条路不靠指纹）", async () => {
    const { prisma } = await import("@/lib/prisma");
    process.env.CRM_ENTERPRISE = "1";
    let 次 = 0;
    const 查 = async () => ++次;
    await 缓存分组数("SELF", [], 查);
    await prisma.setting.upsert({ where: { key: "fp-self" }, update: { value: "2" }, create: { key: "fp-self", value: "1" } });
    expect(await 缓存分组数("SELF", [], 查)).toBe(2);
    delete process.env.CRM_ENTERPRISE;
  });
});
