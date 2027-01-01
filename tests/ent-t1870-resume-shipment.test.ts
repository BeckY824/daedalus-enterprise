/** T-1870 停付费恢复：补发货单脚本（scripts/ent-resume-shipment.ts）。跑在用例库上，数据都是编的 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { 导入进订单记号 } from "@/lib/project-core/settle-words";
import { resetDb } from "./reset";

const 根 = path.resolve(__dirname, "..");
const 库 = path.join(根, "prisma/test.db");
const 停用 = 1_700_000_000_000, 恢复 = 1_700_020_000_000;
const 期间 = new Date(1_700_010_000_000), 之前 = new Date(1_699_000_000_000);
let 目录 = "", 甲 = "", 客 = "";

const 造 = async (d: Record<string, unknown> = {}) => (await prisma.project.create({ data: {
  name: "编的项目", customerId: 客, ownerId: 甲, creatorId: 甲, bizLine: "内贸", phase: "订单", node: "生产备货", amount: 100, ...d,
} as never })).id;
const 走 = (projectId: string, fromNode: string, toNode: string, at = 期间, fromPhase = "订单") =>
  prisma.projectNodeLog.create({ data: { projectId, userId: 甲, at, fromPhase, fromNode, toPhase: "订单", toNode } });
const 进 = async (d: Record<string, unknown> = {}) => { const id = await 造(d); await 走(id, "首款到账", "生产备货", 期间, "商机"); return id; };
const 单 = (projectId: string, status = "待备货", seq = 1, createdAt = 期间) => prisma.entShipment.create({ data: { projectId, status, seq, createdAt } });
const 跑 = (args: string[] = [], env: Record<string, string> = {}) => spawnSync("npx", ["tsx", "scripts/ent-resume-shipment.ts", "--from", String(停用), "--to", String(恢复), ...args], {
  cwd: 根, encoding: "utf8", env: { ...process.env, CRM_ENTERPRISE: "1", DATABASE_URL: `file:${库}`, CRM_PACKS_PAUSED: "", ...env },
});
const 写 = () => 跑(["--write", "--approver", "测试批准人", "--basis", "E-1813", "--backup-dir", 目录]);
const 快照 = async () => JSON.stringify([
  await prisma.entShipment.findMany({ orderBy: { id: "asc" } }), await prisma.auditLog.count(), await prisma.entNotice.count(),
  await prisma.project.findMany({ orderBy: { id: "asc" }, select: { id: true, stockStatus: true } }),
]);
const 单数 = (projectId: string) => prisma.entShipment.count({ where: { projectId, status: { not: "已取消" } } });

beforeAll(() => { 目录 = mkdtempSync(path.join(tmpdir(), "ent-resume-ship-")); });
beforeEach(async () => {
  await resetDb();
  await prisma.setting.createMany({ data: ["finance-mgmt", "finance-board"].map((k) => ({ key: `enterprise.cap.${k}`, value: "true" })) });
  甲 = (await prisma.user.create({ data: { email: "jia@x", name: "甲", title: "", role: "SALES", password: "x" } })).id;
  客 = (await prisma.customer.create({ data: { name: "编的客户", phone: "", salesOwnerId: 甲 } })).id;
});
afterAll(async () => { if (目录) rmSync(目录, { recursive: true, force: true }); await prisma.$disconnect(); });

async function 各一单() {
  const 停着 = await 进();
  const 只有取消的 = await 进({ stockStatus: "已备货" });
  await 单(只有取消的, "已取消", 1, 之前); // 停用前那张取消了，停用期间又走进来
  const 走过 = await 造({ node: "安装实施" });
  await 走(走过, "生产备货", "物流运输");
  const 跳过去 = await 造({ node: "尾款结算", result: "交付结清" });
  await 走(跳过去, "首款到账", "物流运输", 期间, "商机");
  const 早停着 = await 造();
  await 走(早停着, "首款到账", "生产备货", 之前, "商机");
  const 没记录 = await 造();
  // 以下都不列
  const 有单 = await 进();
  await 单(有单);
  const 删了 = await 造({ deletedAt: 之前 });
  const 异常 = await 造({ result: "异常状态" });
  await 走(异常, "生产备货", "物流运输");
  const 早走过 = await 造({ node: "物流运输" });
  await 走(早走过, "生产备货", "物流运输", 之前);
  const 本来就过了 = await 造({ node: "安装实施" });
  await 走(本来就过了, "物流运输", "安装实施");
  const 标过 = await 进();
  await prisma.entProjectFinance.create({ data: { projectId: 标过, preShipped: true } });
  return { 停着, 只有取消的, 走过, 跳过去, 早停着, 没记录, 不列: [有单, 删了, 异常, 早走过, 本来就过了, 标过] };
}

describe("停付费恢复：补发货单", () => {
  it("空跑只出编号和笔数，一行不写", async () => {
    const x = await 各一单();
    const 前 = await 快照();
    const r = 跑();
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain("要补发货单 2 单");
    expect(r.stdout).toContain("（不补单）2 单");
    expect(r.stdout).toContain("停用前就在这里（停用期间没走进生产备货，不补）2 单");
    for (const id of [x.早停着, x.没记录]) expect(r.stdout).toContain(id);
    for (const id of [x.停着, x.只有取消的, x.走过, x.跳过去]) expect(r.stdout).toContain(id);
    for (const id of x.不列) expect(r.stdout).not.toContain(id);
    expect(r.stdout).not.toMatch(/编的/);
    expect(await 快照()).toBe(前);
  });

  it("写：只给停在生产备货的建单、记日志、不发通知；再跑不重复补", async () => {
    const x = await 各一单();
    const r = 写();
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toContain("写完 2 单；读回：日志 2 条，还要补 0 单");
    expect([await 单数(x.停着), await 单数(x.只有取消的), await 单数(x.走过), await 单数(x.跳过去), await 单数(x.早停着), await 单数(x.没记录)]).toEqual([1, 1, 0, 0, 0, 0]);
    const 新 = await prisma.entShipment.findFirstOrThrow({ where: { projectId: x.只有取消的, status: { not: "已取消" } } });
    expect(新).toMatchObject({ seq: 2, status: "已备好", createdById: "系统:进生产备货" });
    // 取消过、没真发过货、项目上写着已备货：和进生产备货那一刻一样，认备好的货还在
    expect((await prisma.project.findUniqueOrThrow({ where: { id: x.只有取消的 } })).stockStatus).toBe("已备货");
    const 日志 = await prisma.auditLog.findMany({ where: { userId: "system" } });
    expect(日志.map((l) => l.entityId).sort()).toEqual([x.停着, x.只有取消的].sort());
    expect(日志[0].summary).toContain("依据 E-1813");
    expect(await prisma.entNotice.count()).toBe(0);
    expect(readdirSync(目录).some((f) => f.includes(".before-resume-shipment-"))).toBe(true);
    const 后 = await 快照();
    const 再 = 写();
    expect(再.status, 再.stderr).toBe(0);
    expect(再.stdout).toContain("没有要写的");
    expect(await 快照()).toBe(后);
  });

  it("导入放进生产备货的（新建、改节点）不补；走进后建过又取消的不补；取消的早于走进、普通推进的照补", async () => {
    const 记 = (projectId: string, 从: { fromPhase?: string; fromNode?: string }, reason: string | null) =>
      prisma.projectNodeLog.create({ data: { projectId, userId: 甲, at: 期间, ...从, toPhase: "订单", toNode: "生产备货", reason } });
    const 导入新建 = await 造(), 导入改 = await 造(), 手推 = await 造(), 恢复后取消 = await 进(), 早取消 = await 进();
    await 记(导入新建, {}, 导入进订单记号);
    await 记(导入改, { fromPhase: "商机", fromNode: "首款到账" }, 导入进订单记号);
    await 记(手推, { fromPhase: "商机", fromNode: "首款到账" }, "人手推的");
    await 单(恢复后取消, "已取消", 1, new Date(恢复 + 1000));
    await 单(早取消, "已取消", 1, 之前);
    const r = 写();
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(await Promise.all([导入新建, 导入改, 手推, 恢复后取消, 早取消].map(单数))).toEqual([0, 0, 1, 0, 1]);
  });

  it("停用期间走进生产备货、退出、又走进一次：只补一张，再跑补 0", async () => {
    const id = await 进();
    await 走(id, "生产备货", "首款到账", new Date(期间.getTime() + 1000));
    await 走(id, "首款到账", "生产备货", new Date(期间.getTime() + 2000));
    const r = 写();
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toContain("写完 1 单；读回：日志 1 条，还要补 0 单");
    expect(await prisma.entShipment.count({ where: { projectId: id } })).toBe(1);
    const 再 = 写();
    expect(再.status, 再.stderr).toBe(0);
    expect(再.stdout).toContain("没有要写的");
    expect(await prisma.entShipment.count({ where: { projectId: id } })).toBe(1);
  });

  it("写到一半出错：已写的带日志，再跑接着补", async () => {
    const ids = [await 进(), await 进(), await 进()].sort();
    await prisma.$executeRawUnsafe(`CREATE TRIGGER t1870_fail BEFORE INSERT ON AuditLog WHEN NEW.entityId = '${ids[1]}' BEGIN SELECT RAISE(ABORT, '编的故障'); END`);
    try {
      const r = 写();
      expect(r.status).toBe(1);
      expect(r.stderr).toContain("批次号 resume-shipment-");
    } finally { await prisma.$executeRawUnsafe("DROP TRIGGER t1870_fail"); }
    expect(await Promise.all(ids.map(单数))).toEqual([1, 0, 0]);
    expect(await prisma.auditLog.count({ where: { userId: "system" } })).toBe(1);
    const 再 = 写();
    expect(再.status, 再.stderr).toBe(0);
    expect(await Promise.all(ids.map(单数))).toEqual([1, 1, 1]);
    expect(await prisma.auditLog.count({ where: { userId: "system" } })).toBe(3);
  });

  it("财务还停着：空跑能看名单，写不了", async () => {
    await 进();
    const 前 = await 快照();
    const r = 跑(["--write", "--approver", "测试批准人", "--basis", "E-1813", "--backup-dir", 目录], { CRM_PACKS_PAUSED: "财务" });
    expect(r.status).toBe(1);
    expect(r.stdout).toContain("财务还停着");
    expect(await 快照()).toBe(前);
  });
});
