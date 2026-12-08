/**
 * 组织读取跨请求缓存（11-28 提速 F2，src/lib/enterprise/org.ts 读组织 + market-db.ts 读市场成员们，
 * 经 request-memo.ts 跨请求记住）。钉的是：
 * - 没人写：连读几次只发一轮 SQL（组织 4 句、市场成员 2 句），命中前后的组织内容逐项一样（对拍现读）
 * - 写后下一次读就是新的：改业务角色、停用、拖部门、改上下级、改设置键（回收站副手 / 线索分配开关 / 市场部门键）——本进程写
 * - 同样的写由另一个进程做（子进程 node:sqlite 直接写库文件，本进程的客户端不知情）也下一次就变
 * - 拿不到库指纹：不跨请求记，每次现读（权限不能晚几秒）
 * - 读失败不记；同时来的几次读共用一次
 * - 条目最长活 120 秒（指纹不变也强制现读）；测试环境缓存出的共用对象深冻结，原地改会抛错
 * 「当前用户」那一句（getSessionUser）不走这个缓存，本文件不涉及。
 * vitest.config 默认 CRM_CROSS_REQ_CACHE=0，本文件 beforeAll 里打开
 * 用拷出来的一份库（绝对路径、WAL），不碰共用的测试库。
 * 基准：F2_BENCH=1 时打印改前改后同一段（读 N 次组织 + 市场成员）的 SQL 句数和耗时
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import { spawnSync } from "node:child_process";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-org-cache-"));
  const 原连接串 = process.env.DATABASE_URL;
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "O.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "O.db-wal"));
  process.env.DATABASE_URL = `file:${path.join(dir, "O.db")}`;
  return { dir, 库: path.join(dir, "O.db"), 原连接串 };
});

const 记 = vi.hoisted(() => ({ 开: false, 句: [] as string[], 们: new Set<{ $queryRawUnsafe: (sql: string) => Promise<unknown> }>() }));
vi.mock("@/generated/prisma", async (原) => {
  const m = await 原<typeof import("@/generated/prisma")>();
  class 记数Client extends m.PrismaClient {
    async $disconnect() {
      记.们.delete(this as never);
      return super.$disconnect();
    }
    constructor(o: ConstructorParameters<typeof m.PrismaClient>[0] = {}) {
      super({ ...o, log: [{ emit: "event", level: "query" }, ...((o?.log as never[]) ?? [])] } as never);
      (this as unknown as { $on: (e: string, f: (x: { query: string }) => void) => void }).$on("query", (e) => { if (记.开) 记.句.push(e.query); });
      记.们.add(this as never);
    }
  }
  return { ...m, PrismaClient: 记数Client };
});

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { 关读通道 } from "@/lib/read-pool";
import { 库指纹 } from "@/lib/home-cache";
import { 等日志齐 } from "./query-log";
import { 读组织 } from "@/lib/enterprise/org";
import { 读市场成员们 } from "@/lib/enterprise/market-db";
import { 市场部门key, 市场成员key } from "@/lib/enterprise/market";
import { 回收站副手键 } from "@/lib/enterprise/org-core";
import { 规则 } from "@/lib/enterprise/rules-table";
import { 忘掉跨请求记住的, 跨请求记住, 跨请求最长毫秒 } from "@/lib/request-memo";

const 原环境 = { ...process.env };
let 老板 = "", 小王 = "", 小李 = "", 部门A = "", 部门B = "";

/** 另一个进程直接写库文件（本进程的 Prisma 连接不知情） */
function 子进程写(sql: string): void {
  const 码 = `const { DatabaseSync } = require("node:sqlite"); const d = new DatabaseSync(process.argv[1]); d.exec("PRAGMA busy_timeout=5000"); d.exec(process.argv[2]); d.close();`;
  const r = spawnSync(process.execPath, ["-e", 码, 临时.库, sql], { encoding: "utf8" });
  expect(r.status, r.stderr).toBe(0);
}

/** 数一轮里查 User / EntMember / EntDept / Setting 的 SQL 条数 */
async function 数句(跑: () => Promise<unknown>): Promise<number> {
  记.开 = true;
  for (const c of 记.们) await 等日志齐(c, 记.句);
  记.句.length = 0;
  await 跑();
  for (const c of 记.们) await 等日志齐(c, 记.句);
  记.开 = false;
  return 记.句.filter((q) => /FROM `main`\.`(User|EntMember|EntDept|Setting)`/.test(q)).length;
}

const 成员 = async (id: string) => (await 读组织()).成员.get(id);

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  delete process.env.MULTI_TENANT;
  delete process.env.CRM_CROSS_REQ_CACHE;
  for (const t of ["Setting", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe('DELETE FROM "User" WHERE email LIKE \'oc-%\'');
  await raw.$queryRawUnsafe("PRAGMA journal_mode = WAL");
  老板 = (await raw.user.create({ data: { email: "oc-boss@x.com", name: "老板", password: "x", role: "ADMIN" } })).id;
  小王 = (await raw.user.create({ data: { email: "oc-w@x.com", name: "小王", password: "x", role: "USER" } })).id;
  小李 = (await raw.user.create({ data: { email: "oc-l@x.com", name: "小李", password: "x", role: "USER" } })).id;
  部门A = (await raw.entDept.create({ data: { name: "销售一部" } })).id;
  部门B = (await raw.entDept.create({ data: { name: "市场部" } })).id;
  await raw.entMember.create({ data: { userId: 老板, bizRole: "director" } });
  await raw.entMember.create({ data: { userId: 小王, bizRole: "sales", deptId: 部门A } });
  await raw.entMember.create({ data: { userId: 小李, bizRole: "sales", deptId: 部门A } });
});

beforeEach(() => {
  process.env.CRM_ENTERPRISE = "1";
  忘掉跨请求记住的();
});

afterAll(async () => {
  await 关读通道();
  await raw.$disconnect();
  process.env.DATABASE_URL = 临时.原连接串;
  for (const k of ["CRM_ENTERPRISE", "DESKTOP_LOCAL", "MULTI_TENANT", "CRM_CROSS_REQ_CACHE"]) {
    if (原环境[k] === undefined) delete process.env[k];
    else process.env[k] = 原环境[k];
  }
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

describe("读组织 跨请求缓存：没人写时只读一轮", () => {
  it("连读 20 次：第一次 4 句（User/EntMember/EntDept/Setting），之后 0 句；内容和现读逐项一样", async () => {
    expect(库指纹()).not.toBeNull();
    const 第一 = await 数句(() => 读组织());
    expect(第一).toBe(4);
    const 后 = await 数句(async () => { for (let i = 0; i < 20; i++) await 读组织(); });
    expect(后).toBe(0);
    // 对拍：不走缓存现读一份，成员 / 部门 / 名单逐项一样
    const 缓存的 = await 读组织();
    忘掉跨请求记住的();
    const 现读 = await 读组织();
    expect(现读).not.toBe(缓存的);
    const 样 = (o: typeof 现读) => JSON.stringify({ 成员: [...o.成员], 部门: [...o.部门], 副手: [...(o.回收站副手 ?? [])], 开: o.线索分配开着, 停: [...(o.停用的 ?? [])] });
    expect(样(缓存的)).toBe(样(现读));
  });

  it("读市场成员们：两条设置键（Prisma 把并发的两个 findUnique 合成 1 句）第一次 1 句，之后 0 句", async () => {
    const org = await 读组织();
    const 第一 = await 数句(() => 读市场成员们(org));
    expect(第一).toBe(1);
    expect(await 数句(async () => { for (let i = 0; i < 10; i++) await 读市场成员们(org); })).toBe(0);
  });

  it("读失败不记，下一次现读；同时来的几次读共用一次", async () => {
    let 读了 = 0;
    await expect(跨请求记住("t-失败", async () => { 读了++; throw new Error("坏了"); })).rejects.toThrow("坏了");
    expect(await 跨请求记住("t-失败", async () => { 读了++; return 7; })).toBe(7);
    expect(读了).toBe(2);
    let 并 = 0;
    const [a, b, c] = await Promise.all([1, 2, 3].map(() => 跨请求记住("t-并发", async () => { 并++; await new Promise((r) => setTimeout(r, 20)); return {}; })));
    expect(并).toBe(1);
    expect(a).toBe(b);
    expect(b).toBe(c);
  });
});

describe("写后下一次读就是新的（本进程写）", () => {
  it("改业务角色", async () => {
    expect((await 成员(小王))?.bizRole).toBe("sales");
    await prisma.entMember.update({ where: { userId: 小王 }, data: { bizRole: "sales_mgr" } });
    expect((await 成员(小王))?.bizRole).toBe("sales_mgr");
    await prisma.entMember.update({ where: { userId: 小王 }, data: { bizRole: "sales" } });
    expect((await 成员(小王))?.bizRole).toBe("sales");
  });

  it("停用 / 启用", async () => {
    expect((await 读组织()).停用的?.has(小李) ?? false).toBe(false);
    await prisma.user.update({ where: { id: 小李 }, data: { active: false } });
    expect((await 读组织()).停用的?.has(小李)).toBe(true);
    await prisma.user.update({ where: { id: 小李 }, data: { active: true } });
    expect((await 读组织()).停用的?.has(小李) ?? false).toBe(false);
  });

  it("拖部门、改直属上级", async () => {
    expect((await 成员(小王))?.deptId).toBe(部门A);
    await prisma.entMember.update({ where: { userId: 小王 }, data: { deptId: 部门B, managerId: 老板 } });
    const m = await 成员(小王);
    expect(m?.deptId).toBe(部门B);
    expect(m?.managerId).toBe(老板);
    await prisma.entMember.update({ where: { userId: 小王 }, data: { deptId: 部门A, managerId: null } });
    expect((await 成员(小王))?.deptId).toBe(部门A);
  });

  it("改设置键：回收站副手、线索分配开关、市场部门键", async () => {
    expect((await 读组织()).回收站副手?.has(小王) ?? false).toBe(false);
    await prisma.setting.upsert({ where: { key: 回收站副手键 }, update: { value: JSON.stringify([小王]) }, create: { key: 回收站副手键, value: JSON.stringify([小王]) } });
    expect((await 读组织()).回收站副手?.has(小王)).toBe(true);

    const 开前 = (await 读组织()).线索分配开着;
    await prisma.setting.upsert({ where: { key: 规则.线索分配.key }, update: { value: JSON.stringify(!开前) }, create: { key: 规则.线索分配.key, value: JSON.stringify(!开前) } });
    expect((await 读组织()).线索分配开着).toBe(!开前);

    // E-858 起市场成员只按业务角色认：设置键（逐人 / 部门）写了也不起作用，改业务角色才变
    expect((await 读市场成员们(await 读组织())).has(小王)).toBe(false);
    await prisma.setting.upsert({ where: { key: 市场成员key }, update: { value: JSON.stringify([小王]) }, create: { key: 市场成员key, value: JSON.stringify([小王]) } });
    await prisma.setting.upsert({ where: { key: 市场部门key }, update: { value: JSON.stringify([部门A]) }, create: { key: 市场部门key, value: JSON.stringify([部门A]) } });
    expect((await 读市场成员们(await 读组织())).has(小王)).toBe(false);
    expect((await 读市场成员们(await 读组织())).has(小李)).toBe(false);
    await prisma.entMember.update({ where: { userId: 小王 }, data: { bizRole: "channel_ops" } });
    expect((await 读市场成员们(await 读组织())).has(小王)).toBe(true);
    await prisma.entMember.update({ where: { userId: 小王 }, data: { bizRole: "sales" } });
  });
});

describe("另一个进程写库文件，本进程下一次读就变（靠库指纹）", () => {
  it("改角色 / 停用 / 部门 / 上级 / 设置键", async () => {
    await 读组织();
    await 读市场成员们(await 读组织());
    const 起 = 库指纹();
    子进程写(`UPDATE EntMember SET bizRole='sales_mgr', managerId='${老板}' WHERE userId='${小李}'; UPDATE User SET active=0 WHERE id='${小王}'; UPDATE EntMember SET deptId='${部门B}' WHERE userId='${小王}'`);
    expect(库指纹()).not.toBe(起);
    const org = await 读组织();
    expect(org.成员.get(小李)?.bizRole).toBe("sales_mgr");
    expect(org.成员.get(小李)?.managerId).toBe(老板);
    expect(org.停用的?.has(小王)).toBe(true);
    expect(org.成员.has(小王)).toBe(false); // 停用的人不在成员里

    子进程写(`DELETE FROM Setting WHERE key='${市场成员key}'; DELETE FROM Setting WHERE key='${市场部门key}'; INSERT INTO Setting(key,value,updatedAt) VALUES('${市场成员key}','${JSON.stringify([小李])}', CURRENT_TIMESTAMP)`);
    // E-858：逐人设的市场成员不再起作用，小李是销售管理、不算
    expect([...(await 读市场成员们(await 读组织()))]).toEqual([]);
    子进程写(`UPDATE User SET active=1 WHERE id='${小王}'; UPDATE EntMember SET bizRole='sales', managerId=NULL WHERE userId='${小李}'`);
    const 回 = await 读组织();
    expect(回.停用的?.has(小王) ?? false).toBe(false);
    expect(回.成员.get(小李)?.bizRole).toBe("sales");
    expect(回.成员.get(小王)?.deptId).toBe(部门B); // 启用回来，子进程改的部门也在
  });
});

describe("拿不到库指纹：不跨请求记，每次现读", () => {
  it("相对路径库：读几次发几轮", async () => {
    const 原 = process.env.DATABASE_URL;
    try {
      process.env.DATABASE_URL = "file:./relative.db"; // 相对路径 → 指纹 null
      expect(库指纹()).toBeNull();
      let 读了 = 0;
      const 读 = async () => ++读了;
      await 跨请求记住("t-无指纹", 读);
      await 跨请求记住("t-无指纹", 读);
      await 跨请求记住("t-无指纹", 读);
      expect(读了).toBe(3);
    } finally {
      process.env.DATABASE_URL = 原;
    }
  });

  it("托管版（MULTI_TENANT=1）：不缓存，读几次发几轮", async () => {
    try {
      process.env.MULTI_TENANT = "1";
      let 读了 = 0;
      const 读 = async () => ++读了;
      await 跨请求记住("t-托管", 读);
      await 跨请求记住("t-托管", 读);
      await 跨请求记住("t-托管", 读);
      expect(读了).toBe(3);
    } finally {
      delete process.env.MULTI_TENANT;
    }
  });

  it("CRM_CROSS_REQ_CACHE=0：不缓存，读几次发几轮；去掉开关又缓存", async () => {
    try {
      process.env.CRM_CROSS_REQ_CACHE = "0";
      expect(库指纹()).not.toBeNull(); // 指纹本身是有的，是开关关的
      let 读了 = 0;
      const 读 = async () => ++读了;
      await 跨请求记住("t-关", 读);
      await 跨请求记住("t-关", 读);
      await 跨请求记住("t-关", 读);
      expect(读了).toBe(3);
    } finally {
      delete process.env.CRM_CROSS_REQ_CACHE;
    }
    let 次 = 0;
    await 跨请求记住("t-开", async () => ++次);
    await 跨请求记住("t-开", async () => ++次);
    expect(次).toBe(1);
  });
});

describe("时限兜底与共用对象防改", () => {
  it("指纹没变也只记 120 秒：到时强制现读", async () => {
    const 起 = Date.now();
    const spy = vi.spyOn(Date, "now");
    try {
      spy.mockReturnValue(起);
      let 读了 = 0;
      const 读 = async () => ++读了;
      await 跨请求记住("t-时限", 读);
      spy.mockReturnValue(起 + 跨请求最长毫秒 - 1);
      await 跨请求记住("t-时限", 读);
      expect(读了).toBe(1);
      spy.mockReturnValue(起 + 跨请求最长毫秒);
      await 跨请求记住("t-时限", 读);
      expect(读了).toBe(2);
      await 跨请求记住("t-时限", 读); // 刷新后又记 120 秒
      expect(读了).toBe(2);
    } finally {
      spy.mockRestore();
    }
  });

  it("缓存出的组织是共用的同一份，测试环境下原地改会抛错", async () => {
    const a = await 读组织();
    const b = await 读组织();
    expect(b).toBe(a);
    expect(Object.isFrozen(a)).toBe(true);
    expect(() => a.成员.set("x", {} as never)).toThrow();
    expect(() => a.成员.clear()).toThrow();
    expect(() => {
      (a as unknown as Record<string, unknown>).线索分配开着 = true;
    }).toThrow();
    const 人 = a.成员.values().next().value;
    expect(() => {
      (人 as unknown as { bizRole: string }).bizRole = "x";
    }).toThrow();
    expect(a.成员.size).toBeGreaterThan(0);
  });
});

describe.runIf(process.env.F2_BENCH === "1")("基准", () => {
  it("每个请求读 3 次组织 + 2 次市场成员，共 300 个请求（请求内的重复本测试不去重，等于最坏）", async () => {
    const t0 = performance.now();
    const 句 = await 数句(async () => {
      for (let i = 0; i < 300; i++) {
        const org = await 读组织();
        await 读市场成员们(org);
      }
    });
    const ms = performance.now() - t0;
    process.stderr.write(`[F2_BENCH] 300 轮（组织+市场成员）: SQL ${句} 句, ${ms.toFixed(0)} ms, 每轮 ${(ms / 300).toFixed(2)} ms\n`);
  });
});
