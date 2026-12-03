/**
 * P2 6.1 五项能力评估权重配置（lib/enterprise/ability-config.ts，12-03）。钉的是：
 *   - 没存过：默认五项各 20、版本 0
 *   - 读出时校验：不是 5 项、有负数 / 小数、总和不是 100、版本不对 → 回默认并记错误，不抛
 *   - 改：非系统管理员（销售、管理员 admin）被拒；系统管理员（总管理）能改；非法输入被拒、不动库
 *   - 改后版本 +1，写一条审计（前后权重、版本）；没变化不加版本、不留痕
 * 用拷出来的一份库、显式单连接。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-ent-ability-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
const 假头 = vi.hoisted(() => () => ({
  cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }),
  headers: async () => new Headers(),
}));
vi.mock("next/headers", 假头);
vi.mock("next/headers.js", 假头);
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});

import { defaultClient as raw } from "@/lib/prisma";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { invalidateSettingsCache } from "@/lib/settings";
import { 能力权重键, 读能力权重, 读能力权重概况, 设能力权重, 规整权重, 默认权重 } from "@/lib/enterprise/ability-config";

const 人 = { 老板: "abw_boss", 甲: "abw_a", 管理员: "abw_adm" } as const;
type 谁 = keyof typeof 人;
const 我 = (r: 谁) => ({ id: 人[r], name: r, role: "SALES" });
const 存原值 = async (v: unknown) => { await raw.setting.upsert({ where: { key: 能力权重键 }, update: { value: JSON.stringify(v) }, create: { key: 能力权重键, value: JSON.stringify(v) } }); invalidateSettingsCache(); };
const 审计 = () => raw.auditLog.findMany({ where: { entity: "Setting", entityId: 能力权重键 } });

beforeAll(() => {
  process.env.CRM_ENTERPRISE = "1";
  process.env.CRM_DATA_DIR = 临时.dir;
  delete process.env.DESKTOP_LOCAL;
});
beforeEach(async () => {
  for (const t of ["AuditLog", "Setting", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`).catch(() => {});
  await raw.$executeRawUnsafe('DELETE FROM "User"');
  for (const [名, id] of Object.entries(人)) await raw.user.create({ data: { id, email: `${id}@x.com`, name: 名, password: "x", role: "SALES", active: true } });
  await raw.entMember.createMany({ data: [{ userId: 人.老板, bizRole: "director" }, { userId: 人.甲, bizRole: "sales" }, { userId: 人.管理员, bizRole: "admin" }] });
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterAll(async () => {
  delete process.env.CRM_ENTERPRISE;
  delete process.env.CRM_DATA_DIR;
  忘掉企业版范围();
  await raw.$disconnect();
  (process.getBuiltinModule("node:fs") as typeof import("node:fs")).rmSync(临时.dir, { recursive: true, force: true });
});

describe("读：默认与校验", () => {
  it("没存过：五项各 20、版本 0", async () => {
    expect(await 读能力权重()).toEqual({ 版本: 0, 权重: [20, 20, 20, 20, 20] });
    expect(默认权重).toEqual([20, 20, 20, 20, 20]);
  });
  it("存的合法：原样读出", async () => {
    await 存原值({ 版本: 3, 权重: [40, 10, 10, 20, 20] });
    expect(await 读能力权重()).toEqual({ 版本: 3, 权重: [40, 10, 10, 20, 20] });
  });
  it.each([
    ["项数不对", { 版本: 1, 权重: [50, 50] }],
    ["总和不是 100", { 版本: 1, 权重: [20, 20, 20, 20, 10] }],
    ["有负数", { 版本: 1, 权重: [-10, 30, 30, 30, 20] }],
    ["有小数", { 版本: 1, 权重: [20.5, 19.5, 20, 20, 20] }],
    ["版本不对", { 版本: "x", 权重: [20, 20, 20, 20, 20] }],
    ["不是对象", 7],
  ])("非法（%s）：回默认、记错误、不抛", async (_n, 值) => {
    await 存原值(值);
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await 读能力权重()).toEqual({ 版本: 0, 权重: [20, 20, 20, 20, 20] });
    expect(err).toHaveBeenCalledTimes(1);
    err.mockRestore();
  });
  it("规整权重：边界", () => {
    expect(规整权重([100, 0, 0, 0, 0])).toEqual([100, 0, 0, 0, 0]);
    expect(规整权重("abc")).toBeNull();
    expect(规整权重([20, 20, 20, 20, NaN])).toBeNull();
  });
});

describe("改：权限、校验、版本、审计", () => {
  it("销售、管理员 admin 改被拒，库不动、无审计", async () => {
    for (const r of ["甲", "管理员"] as const) {
      const x = await 设能力权重(我(r), [30, 20, 20, 15, 15]);
      expect(x.ok).toBe(false);
    }
    expect(await raw.setting.findUnique({ where: { key: 能力权重键 } })).toBeNull();
    expect(await 审计()).toHaveLength(0);
  });
  it("系统管理员改：版本 +1、一条审计带前后值和版本", async () => {
    const a = await 设能力权重(我("老板"), [30, 20, 20, 15, 15]);
    expect(a.ok && a.概况.当前).toEqual({ 版本: 1, 权重: [30, 20, 20, 15, 15] });
    const b = await 设能力权重(我("老板"), [10, 10, 10, 10, 60]);
    expect(b.ok && b.概况.当前.版本).toBe(2);
    const 行 = (await 审计()).sort((x, y) => x.at.getTime() - y.at.getTime());
    expect(行).toHaveLength(2);
    const d = JSON.parse(行[1].detail as string);
    expect(d.前).toEqual({ 版本: 1, 权重: [30, 20, 20, 15, 15] });
    expect(d.后).toEqual({ 版本: 2, 权重: [10, 10, 10, 10, 60] });
    expect(行[1].summary).toContain("第 2 版");
    expect(await 读能力权重()).toEqual({ 版本: 2, 权重: [10, 10, 10, 10, 60] });
  });
  it.each([[[50, 50]], [[20, 20, 20, 20, 10]], [[-5, 35, 30, 20, 20]], [[20.5, 19.5, 20, 20, 20]], ["x"], [null]])("非法输入 %j 被拒、不动库", async (入) => {
    const x = await 设能力权重(我("老板"), 入);
    expect(x.ok).toBe(false);
    expect(await raw.setting.findUnique({ where: { key: 能力权重键 } })).toBeNull();
    expect(await 审计()).toHaveLength(0);
  });
  it("没变化：不加版本、不留痕", async () => {
    const x = await 设能力权重(我("老板"), [20, 20, 20, 20, 20]);
    expect(x.ok && x.概况.当前.版本).toBe(0);
    expect(await 审计()).toHaveLength(0);
  });
  it("看：谁都能看到概况，只有系统管理员 能改 = true；不是企业版回 null", async () => {
    expect((await 读能力权重概况(我("甲")))?.能改).toBe(false);
    expect((await 读能力权重概况(我("老板")))?.能改).toBe(true);
    expect((await 读能力权重概况(我("老板")))?.维度).toHaveLength(5);
    delete process.env.CRM_ENTERPRISE;
    expect(await 读能力权重概况(我("老板"))).toBeNull();
    process.env.CRM_ENTERPRISE = "1";
  });
});
