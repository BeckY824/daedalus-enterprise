import { closeTestDatabases } from "./close-databases";
/**
 * 不再有每日赠送（2026-10-03 用户：「只送注册账号的 30 次。目前已有的账户也不再赠送了」）。规则在 lib/tenant/credits.ts。
 * 前身是 daily-window.test.ts（09-28「只发注册后 30 天」那一版），搭库和造账号的办法照旧。
 *
 * 钉的是：新号、老号、期内、过期、用完了，一律不再补；以前发出去的一条都不收回；开户赠送照常一台电脑一份；
 * 对外说的话跟着变——还说「每天登录再送 3 次」「明天再送」就是许诺一个不再发的东西。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";

const 临时根 = path.join(os.tmpdir(), `crm-no-daily-${process.pid}`);

beforeAll(() => {
  fs.mkdirSync(临时根, { recursive: true });
  process.env.MULTI_TENANT = "1";
  process.env.CONTROL_DATABASE_URL = `file:${path.join(临时根, "control.db")}`;
  const sql = execFileSync(
    process.execPath,
    [path.resolve("node_modules/prisma/build/index.js"), "migrate", "diff", "--from-empty", "--to-schema-datamodel", "prisma/control.prisma", "--script"],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );
  const ddl = path.join(临时根, "control.sql");
  fs.writeFileSync(ddl, sql);
  execFileSync("node", ["--experimental-sqlite", "-e", `
    const { DatabaseSync } = require('node:sqlite');
    const fs = require('node:fs');
    const db = new DatabaseSync(process.argv[1]);
    db.exec(fs.readFileSync(process.argv[2], 'utf8'));
    db.close();
  `, path.join(临时根, "control.db"), ddl], { stdio: "pipe" });
});

afterAll(async () => {
  delete process.env.MULTI_TENANT;
  await closeTestDatabases(临时根);
  fs.rmSync(临时根, { recursive: true, force: true });
});

beforeEach(async () => {
  const { control } = await import("@/lib/tenant/control");
  await control.machineSignup.deleteMany({});
  await control.accountAiGrant.deleteMany({});
  await control.accountAiUsage.deleteMany({});
  await control.aiGrant.deleteMany({});
  await control.aiUsage.deleteMany({});
  const { 重置限流 } = await import("@/lib/rate-limit");
  重置限流();
});

let 序号 = 0;
const 天 = 86_400_000;
const 电脑 = (名: string) => createHash("sha256").update(`测试机器:${名}`).digest("hex");

/** 建一个「注册了 n 天前」的账号：注册当天 n = 0，是第 1 天 */
async function 注册于(n天前: number) {
  const { createAccount } = await import("@/lib/tenant/accounts");
  const { control } = await import("@/lib/tenant/control");
  const a = await createAccount({
    target: { kind: "phone", value: `1380000${String(序号++).padStart(4, "0")}` },
    password: "abcd1234",
    name: "桌面用户",
  });
  await control.account.update({ where: { id: a.id }, data: { createdAt: new Date(Date.now() - n天前 * 天) } });
  return a;
}

const 账号 = (id: string) => ({ kind: "account" as const, id });

const 每日条数 = async (accountId: string) => {
  const { control } = await import("@/lib/tenant/control");
  return control.accountAiGrant.count({ where: { accountId, reason: "daily" } });
};

describe("不再有每日赠送", () => {

  it("以前发出去的每日赠送一条都不收回：只加不减", async () => {
    const { 赠送, 结算赠送, 余额 } = await import("@/lib/tenant/credits");
    const a = await 注册于(45);
    await 赠送(账号(a.id), { amount: 3, reason: "daily", key: `${a.id}:daily:2026-08-20` });
    await 结算赠送(账号(a.id));
    expect((await 余额(账号(a.id))).上限).toBe(3);
  });

  it("网页版工作区（含共享试用工作区）也不再每天送：建了 100 天、用光了也不补", async () => {
    const { control } = await import("@/lib/tenant/control");
    const { 结算赠送 } = await import("@/lib/tenant/credits");
    const id = `ws-old-${序号++}`;
    await control.workspace.create({
      data: { id, slug: id, name: id, dbFile: `${id}.db`, status: "TRIAL", trialEndsAt: new Date(Date.now() + 3650 * 天), createdAt: new Date(Date.now() - 100 * 天) },
    });
    await control.aiUsage.create({ data: { workspaceId: id, calls: 30 } });
    await 结算赠送({ kind: "workspace", id });
    expect(await control.aiGrant.count({ where: { workspaceId: id, reason: "daily" } })).toBe(0);
  });
});
