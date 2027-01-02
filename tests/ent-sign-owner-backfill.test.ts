/** 旧订单补记签约负责人脚本（T-1487）：scripts/ent-sign-owner-backfill.ts。跑在用例库上，数据都是编的 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { 无负责人占位邮箱 } from "@/lib/pool";
import { 签约算这些人的 } from "@/lib/project/sign-stats-db";
import { resetDb } from "./reset";
import { 北京日期, 北京时刻 } from "./helpers/beijing-date";

let 目录 = "", 包 = "";
let 甲 = "", 乙 = "", 停用 = "", 占位 = "", 客 = "";
const 库 = path.resolve(__dirname, "../prisma/test.db");
const 建人 = async (name: string, d: object = {}) => (await prisma.user.create({ data: { email: `${name}@x`, name, title: "", role: "SALES", password: "x", ...d } })).id;
const 造 = async (d: Record<string, unknown> = {}) => (await prisma.project.create({ data: {
  name: "编的项目", customerId: 客, ownerId: 甲, creatorId: 甲, bizLine: "内贸", phase: "订单", node: "生产备货", amount: 100, ...d,
} as never })).id;
const 跑 = (args: string[] = []) => spawnSync(process.execPath, [包, 库, ...args], { encoding: "utf8", env: { ...process.env, CONFIRM: "yes" } });
const 批 = () => ["--approver", "测试批准人", "--basis", "E-1303", "--backup-dir", path.join(目录, "bak")];
const 写 = (n: number) => 跑(["--write", "--expect-rows", String(n), ...批()]);
const 撤 = (号: string) => 跑(["--undo", 号, ...批()]);
const 号of = (out: string) => /批次号：(\S+)/.exec(out)![1];
const 记 = async () => Object.fromEntries((await prisma.project.findMany({ select: { id: true, signOwnerId: true } })).map((p) => [p.id, p.signOwnerId]));
const 签约数 = (人: string) => prisma.project.count({ where: { AND: [签约算这些人的(人), { phase: "订单" }] } });
const 日志数 = () => prisma.auditLog.count({ where: { entity: "Project" } });

beforeAll(async () => {
  目录 = mkdtempSync(path.join(tmpdir(), "ent-sign-owner-"));
  包 = path.join(目录, "s.cjs");
  await build({ entryPoints: [path.resolve(__dirname, "../scripts/ent-sign-owner-backfill.ts")], bundle: true, platform: "node", format: "cjs", target: "node22", outfile: 包, logLevel: "silent" });
});
beforeEach(async () => {
  await resetDb();
  甲 = await 建人("甲");
  乙 = await 建人("乙");
  停用 = await 建人("停用", { active: false });
  占位 = await 建人("占位", { email: 无负责人占位邮箱, active: false });
  客 = (await prisma.customer.create({ data: { name: "编的客户", phone: "", salesOwnerId: 甲 } })).id;
});
afterAll(async () => { if (目录) rmSync(目录, { recursive: true, force: true }); await prisma.$disconnect(); });

/** 库文件和还没并回去的日志文件的指纹 */
const 库指纹 = () => [库, `${库}-wal`].map((f) => existsSync(f) ? createHash("sha256").update(readFileSync(f)).digest("hex") : "");
const 备份们 = () => existsSync(path.join(目录, "bak")) ? readdirSync(path.join(目录, "bak")).sort() : [];
/** 写一批，之后一单进出过订单、一单值变了、一单只是转手 */
async function 写后变过() {
  const p = await 各一单();
  const 进出 = await 造();
  const 改值 = await 造();
  const r = 写(4);
  expect(r.status, r.stdout + r.stderr).toBe(0);
  await prisma.projectNodeLog.create({ data: { projectId: 进出, fromPhase: "商机", toPhase: "订单", toNode: "生产备货", userId: 甲, at: 北京时刻(北京日期(1)) } });
  await prisma.project.update({ where: { id: 改值 }, data: { signOwnerId: 乙 } });
  await prisma.project.update({ where: { id: p.名下 }, data: { ownerId: 乙 } });
  return 号of(r.stdout);
}

/** 每种格子各一单 */
async function 各一单() {
  return {
    名下: await 造(),
    停用的: await 造({ ownerId: 停用, amount: 7, currency: "USD" }),
    公海: await 造({ ownerId: 占位, pooledAt: 北京时刻("2000-01-01") }),
    没人: await 造({ ownerId: "" }),
    占位的: await 造({ ownerId: 占位 }),
    记过: await 造({ ownerId: 乙, signOwnerId: 甲 }),
    删了: await 造({ deletedAt: 北京时刻("2000-01-01") }),
    商机: await 造({ phase: "商机" }),
  };
}

describe("旧订单补记签约负责人", () => {
  it("空跑只出数不写；公海、没负责人、占位账号跳过并单独计数", async () => {
    await 各一单();
    const 前 = await 记();
    const r = 跑();
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toContain("要写 2 单");
    expect(r.stdout).toContain(`负责人 ${甲}：1 单`);
    expect(r.stdout).toContain(`负责人 ${停用}：1 单`);
    expect(r.stdout).toContain(`跳过：在公海 1，没负责人 1，占位账号 1`);
    expect(r.stdout).toContain("CNY 100.00，USD 7.00");
    expect(await 记()).toEqual(前);
    expect(await 日志数()).toBe(0);
  });
  it("行数对不上就停；写只动该写的；重跑 0 行；转手后签约数不变", async () => {
    const p = await 各一单();
    const 前 = await 记();
    const 错 = 写(3);
    expect(错.status).toBe(1);
    expect(await 记()).toEqual(前);
    expect(await 日志数()).toBe(0);
    const 数前 = [await 签约数(甲), await 签约数(停用)];
    const 时 = (await prisma.project.findUniqueOrThrow({ where: { id: p.名下 } })).updatedAt;
    const r = 写(2);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(await 记()).toEqual({ ...前, [p.名下]: 甲, [p.停用的]: 停用 });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: p.名下 } })).updatedAt).toEqual(时);
    expect([await 签约数(甲), await 签约数(停用)]).toEqual(数前);
    const 条 = await prisma.auditLog.findMany({ where: { entity: "Project" } });
    expect(条.map((l) => l.entityId).sort()).toEqual([p.名下, p.停用的].sort()); // 一单一条
    for (const l of 条) {
      expect([l.userId, l.userName]).toEqual(["system", "Becky（服务方）"]);
      expect(JSON.parse(l.detail ?? "{}")).toMatchObject({ 批次: 号of(r.stdout), 字段: "signOwnerId", 改前: null, 改后: l.entityId === p.名下 ? 甲 : 停用 });
    }
    const 重 = 写(0);
    expect(重.status, 重.stdout + 重.stderr).toBe(0);
    expect(重.stdout).toContain("没有要写的");
    expect(await 日志数()).toBe(2);
    await prisma.project.updateMany({ where: { id: { in: [p.名下, p.停用的] } }, data: { ownerId: 乙 } });
    expect([await 签约数(甲), await 签约数(停用)]).toEqual(数前);
  });
  it("撤回只清本批写的、之后没再变的；再撤一次不动", async () => {
    const p = await 各一单();
    const 进出 = await 造();
    const 改值 = await 造();
    const 前 = await 记();
    const r = 写(4);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    // 写后：一单划出又进回订单（值一样也不清），一单值变了，一单只是转手（照清）
    await prisma.projectNodeLog.create({ data: { projectId: 进出, fromPhase: "商机", toPhase: "订单", toNode: "生产备货", userId: 甲, at: 北京时刻(北京日期(1)) } });
    await prisma.project.update({ where: { id: 改值 }, data: { signOwnerId: 乙 } });
    await prisma.project.update({ where: { id: p.名下 }, data: { ownerId: 乙 } });
    const u = 撤(号of(r.stdout));
    expect(u.status, u.stdout + u.stderr).toBe(0);
    expect(u.stdout).toContain("清空 2 单，跳过 2 单");
    expect(u.stdout).toContain("其中 1 单写后转过手");
    expect(await 记()).toEqual({ ...前, [进出]: 甲, [改值]: 乙 });
    expect(撤(号of(r.stdout)).stdout).toContain("清空 0 单，跳过 4 单");
    expect(await 日志数()).toBe(6);
    expect(撤("sign-owner-nothing").status).toBe(1);
  });
  it("撤回空跑只出数：库一个字节不变、不备份、不记审计", async () => {
    const 号 = await 写后变过();
    const 前 = { 指纹: 库指纹(), 备份: 备份们(), 记: await 记(), 日志: await 日志数() };
    // 不带 CONFIRM、批准人、依据也能出数
    const r = spawnSync(process.execPath, [包, 库, "--undo", 号, "--dry", "--backup-dir", path.join(目录, "bak")], { encoding: "utf8", env: { ...process.env, CONFIRM: "" } });
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toContain("撤回空跑：要清 2 单，跳过 2 单；其中 1 单写后转过手");
    expect(r.stdout).toContain("空跑，什么都没写");
    expect({ 指纹: 库指纹(), 备份: 备份们(), 记: await 记(), 日志: await 日志数() }).toEqual(前);
    expect(跑(["--undo", "sign-owner-nothing", "--dry"]).status).toBe(1);
  });
  it("空跑之后真撤，清和跳过的数字相同", async () => {
    const 号 = await 写后变过();
    const 数 = (out: string) => [/清(?:空)? (\d+) 单/.exec(out)?.[1], /跳过 (\d+) 单/.exec(out)?.[1], /其中 (\d+) 单写后转过手/.exec(out)?.[1]];
    const 试 = 跑(["--undo", 号, "--dry"]);
    expect(试.status, 试.stdout + 试.stderr).toBe(0);
    const 真 = 撤(号);
    expect(真.status, 真.stdout + 真.stderr).toBe(0);
    expect(数(试.stdout)).toEqual(["2", "2", "1"]);
    expect(数(真.stdout)).toEqual(数(试.stdout));
    // 撤完再空跑：没有可清的
    expect(跑(["--undo", 号, "--dry"]).stdout).toContain("要清 0 单，跳过 4 单");
  });
  it("--dry 单用或和 --write 一起：退 2 并说清用法，什么都不写", async () => {
    await 各一单();
    const 前 = await 记();
    for (const args of [["--dry"], ["--write", "--expect-rows", "2", "--dry", ...批()]]) {
      const r = 跑(args);
      expect(r.status, r.stdout + r.stderr).toBe(2);
      expect(r.stderr).toContain("--dry 只配 --undo（写入的空跑是不带 --write）");
    }
    expect(await 记()).toEqual(前);
    expect(await 日志数()).toBe(0);
  });
  it("写入之前就有进单记录的老订单，撤回照样清", async () => {
    const p = await 造();
    await prisma.projectNodeLog.create({ data: { projectId: p, fromPhase: "商机", toPhase: "订单", toNode: "生产备货", userId: 甲, at: 北京时刻(北京日期(-1)) } });
    const r = 写(1);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    const u = 撤(号of(r.stdout));
    expect(u.status, u.stdout + u.stderr).toBe(0);
    expect(u.stdout).toContain("清空 1 单，跳过 0 单");
    expect(await 记()).toEqual({ [p]: null });
  });
  it("操作日志插到一半报错：写和撤都整批回滚", async () => {
    await 各一单();
    // 用触发器让「再多一条」之后的插入报错：本批 2 单，第 2 条插不进
    const 卡住 = (已有: number) => prisma.$executeRawUnsafe(`CREATE TRIGGER sign_owner_log_fail BEFORE INSERT ON AuditLog WHEN (SELECT count(*) FROM AuditLog WHERE entity = 'Project') >= ${已有 + 1} BEGIN SELECT RAISE(ABORT, 'made-up failure'); END`);
    const 放开 = () => prisma.$executeRawUnsafe("DROP TRIGGER IF EXISTS sign_owner_log_fail");
    try {
      const 前 = await 记();
      await 卡住(0);
      const 坏写 = 写(2);
      expect(坏写.status, 坏写.stdout + 坏写.stderr).toBe(1);
      expect(坏写.stdout).toContain("停：整批回滚，库没动：made-up failure");
      expect(坏写.stdout).not.toContain("写完");
      expect(await 记()).toEqual(前);
      expect(await 日志数()).toBe(0);
      await 放开();
      const r = 写(2);
      expect(r.status, r.stdout + r.stderr).toBe(0);
      const 写后 = await 记();
      await 卡住(2);
      const 坏撤 = 撤(号of(r.stdout));
      expect(坏撤.status, 坏撤.stdout + 坏撤.stderr).toBe(1);
      expect(坏撤.stdout).toContain("停：整批回滚，库没动：made-up failure");
      expect(坏撤.stdout).not.toContain("撤回：清空");
      expect(await 记()).toEqual(写后);
      expect(await 日志数()).toBe(2);
    } finally {
      await 放开();
    }
  });
});
