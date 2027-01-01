/** T-1755 两边都做存量补记：scripts/ent-both-lines-backfill.ts。跑在用例库上，数据都是编的 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";

let 目录 = "", 包 = "", 钟 = 0;
const 库 = path.resolve(__dirname, "../prisma/test.db");
const 跑 = (args: string[] = []) => spawnSync(process.execPath, [包, 库, ...args], { encoding: "utf8", env: { ...process.env, CONFIRM: "yes" } });
const 批 = () => ["--approver", "测试批准人", "--basis", "E-1303", "--backup-dir", path.join(目录, "bak")];
const 写 = (n: number) => 跑(["--write", "--expect-rows", String(n), ...批()]);
const 撤 = (号: string) => 跑(["--undo", 号, ...批()]);
const 号of = (out: string) => /批次号：(\S+)/.exec(out)![1];
const 记日志 = (id: string, detail: object) => prisma.auditLog.create({ data: {
  userId: "admin", userName: "编的管理员", action: "update", entity: "EntMember", entityId: id, summary: "组织架构：编的人", detail: JSON.stringify(detail), at: new Date(1_700_000_000_000 + ++钟 * 1000),
} });
async function 建人(key: string, bizRole = "sales", logs: object[] = [{ line: null }], line: string | null = null, active = true) {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `编的${key}`, title: "", role: "SALES", password: "x", active } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line } });
  for (const d of logs) await 记日志(u.id, d);
  return u.id;
}
const 两边 = async () => (await prisma.entMember.findMany({ where: { bothLines: true }, select: { userId: true } })).map((m) => m.userId).sort();

beforeAll(async () => {
  目录 = mkdtempSync(path.join(tmpdir(), "ent-both-lines-"));
  包 = path.join(目录, "s.cjs");
  await build({ entryPoints: [path.resolve(__dirname, "../scripts/ent-both-lines-backfill.ts")], bundle: true, platform: "node", format: "cjs", target: "node22", outfile: 包, logLevel: "silent" });
});
beforeEach(async () => { await resetDb(); });
afterAll(async () => { if (目录) rmSync(目录, { recursive: true, force: true }); await prisma.$disconnect(); });

describe("两边都做存量补记", () => {
  it("只列设过两边都做、现在还空着的在职销售 / 销售管理；空跑不写、不打印名字", async () => {
    const 要 = [await 建人("a"), await 建人("b", "sales_mgr", [{ line: "内贸" }, { line: null }, { deptId: null }])];
    const 不要 = [
      await 建人("never", "sales", []),
      await 建人("back", "sales", [{ line: null }, { line: "内贸" }], "内贸"),
      await 建人("unset", "sales", [{ line: null }, { line: null, bothLines: false }]),
      await 建人("gone", "sales", [{ line: null }], null, false),
      await 建人("dir", "director"),
      await 建人("coach", "coach"),
      await 建人("mkt", "marketing_mgr"),
    ];
    const 兼 = await 建人("mix", "sales,coach");
    const r = 跑();
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toContain("要写 2 人");
    for (const id of 要) expect(r.stdout).toContain(`账号 ${id}`);
    for (const id of 不要) expect(r.stdout).not.toContain(id);
    expect(r.stdout).toContain("不写：1 人");
    expect(r.stdout).toContain(兼);
    expect(r.stdout).not.toContain("编的");
    expect(await 两边()).toEqual([]);
  });
  it("写入只改 bothLines、记操作日志；连跑两次第二次写 0；退回回到空着", async () => {
    const 要 = [await 建人("a"), await 建人("b")].sort();
    expect(写(1).status).toBe(1);
    expect(await 两边()).toEqual([]);
    const r = 写(2);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(await 两边()).toEqual(要);
    const 日志 = await prisma.auditLog.findMany({ where: { userId: "system" } });
    expect(日志.map((l) => l.userName)).toEqual(["Becky（服务方）", "Becky（服务方）"]);
    const 二 = 写(0);
    expect(二.stdout).toContain("要写 0 人");
    expect(await prisma.auditLog.count({ where: { userId: "system" } })).toBe(2);
    const u = 撤(号of(r.stdout));
    expect(u.stdout, u.stderr).toContain("退回 2 人，跳过 0 人");
    expect(await 两边()).toEqual([]);
    expect(撤(号of(r.stdout)).stdout).toContain("退回 0 人");
  });
  it("退回时写后有人改过的不动", async () => {
    const 改过 = await 建人("a"), 重勾 = await 建人("b"), 没动 = await 建人("c");
    const 号 = 号of(写(3).stdout);
    await prisma.entMember.update({ where: { userId: 改过 }, data: { line: "外贸", bothLines: false } });
    // 写后又在页面上勾过一次两边都做：现值仍是 true，但不是本批的了
    const 之后 = new Date((await prisma.auditLog.findFirstOrThrow({ orderBy: { at: "desc" } })).at.getTime() + 60_000);
    await prisma.auditLog.create({ data: { userId: "admin", userName: "编的管理员", action: "update", entity: "EntMember", entityId: 重勾, summary: "组织架构：编的人", detail: JSON.stringify({ line: null, bothLines: true }), at: 之后 } });
    expect(撤(号).stdout).toContain("退回 1 人，跳过 2 人");
    expect(await 两边()).toEqual([重勾]);
    expect((await prisma.entMember.findUnique({ where: { userId: 改过 } }))?.line).toBe("外贸");
    expect((await prisma.entMember.findUnique({ where: { userId: 没动 } }))?.bothLines).toBe(false);
  });
});
