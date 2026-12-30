import { closeTestDatabases } from "./close-databases";
/**
 * 「同一台电脑不再重复赠送 30 次」（2026-09-19 用户拍板）。
 *
 * 在这之前免费次数只按账号算，而账号是网页上自助注册的——同一台电脑上再注册一个号
 * 就又是一份 30 次。现在 account 归属方的注册赠送**一台机器只发一次**：
 * 哪个账号领走了这台机器那一份，记在控制面的 MachineSignup 表里（主键是加盐 sha256 的
 * 硬件 UUID）。规则实现只有一份，在 lib/tenant/credits.ts。
 *
 * 这里钉的是四件最容易做坏的事：
 *
 *   1. **不知道是哪台机器 → 不发**。写成"照发"的话，把请求里的机器字段删掉
 *      就又是白送，而且从 /api/gateway/v1/credits 那个和机器八竿子打不着的接口就能漏。
 *   2. **只加不减**：改完之后没有任何人的余额变少。
 *   3. **不误判**：同一台电脑上退出再登录不重复发；换台电脑不会因此领不到本该有的额度，
 *      也不会白占掉新那台电脑的名额。
 *   4. **网页端（workspace 归属方）一字不变**，它没有机器这个口径。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";

const 根 = path.resolve(__dirname, "..");
const 临时根 = path.join(os.tmpdir(), `crm-machine-${process.pid}`);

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
  await control.aiResearchRun.deleteMany({});
  await control.researchGrant.deleteMany({});
  delete process.env.RESEARCH_SIGNUP_GRANT;
  await control.accountAiGrant.deleteMany({});
  await control.accountAiUsage.deleteMany({});
  await control.aiGrant.deleteMany({});
  await control.aiUsage.deleteMany({});
  const { 重置限流 } = await import("@/lib/rate-limit");
  重置限流();
});

let 序号 = 0;

/** 一台"电脑"就是一串加盐 sha256 的十六进制。这里拿名字造一个，形状和真的一样 */
const 电脑 = (名: string) => createHash("sha256").update(`测试机器:${名}`).digest("hex");

async function 建账号() {
  const { createAccount } = await import("@/lib/tenant/accounts");
  return createAccount({
    target: { kind: "phone", value: `1370000${String(序号++).padStart(4, "0")}` },
    password: "abcd1234",
    name: "桌面用户",
  });
}

const 余额 = async (accountId: string) => {
  const { 余额: 查 } = await import("@/lib/tenant/credits");
  return 查({ kind: "account", id: accountId });
};

const 赠送条数 = async (accountId: string, reason?: string) => {
  const { control } = await import("@/lib/tenant/control");
  return control.accountAiGrant.count({ where: { accountId, ...(reason ? { reason } : {}) } });
};

describe("界面得说得出「你为什么只有 3 次」", () => {

  it("每日赠送攒够十天、上限早就超过 30 了，它仍然如实说「没领过」", async () => {
    const { 注册赠送发过吗, 赠送, 余额, 注册赠送 } = await import("@/lib/tenant/credits");
    const 乙 = await 建账号();
    const owner = { kind: "account" as const, id: 乙.id };
    // 直接补十份每日赠送，模拟一个用了十天的账号
    for (let i = 0; i < 10; i++) {
      await 赠送(owner, { amount: 5, reason: "daily", key: `${乙.id}:daily:2026-09-0${i}` });
    }
    expect((await 余额(owner)).上限).toBeGreaterThan(注册赠送);
    expect(await 注册赠送发过吗(owner), "倒推会在这里说反").toBe(false);
  });
});

describe("拿不到机器的那两个调用点不是后门", () => {

  it("扣费那条路也刷不出来：没领过注册赠送的账号，一次都放不过去", async () => {
    const { 扣一次 } = await import("@/lib/tenant/credits");
    const 甲 = await 建账号();
    let 放行 = 0;
    for (let i = 0; i < 50; i++) {
      const r = await 扣一次({ kind: "account", id: 甲.id });
      if (!r.ok) break;
      放行++;
    }
    expect(放行).toBe(0);
  });
});

describe("网页端（workspace 归属方）一字不变", () => {
  const 天 = 86_400_000;
  let ws序号 = 0;
  async function 建工作区() {
    const { control } = await import("@/lib/tenant/control");
    const id = `mws${ws序号++}`;
    await control.workspace.create({
      data: { id, slug: id, name: id, dbFile: `${id}.db`, status: "TRIAL", trialEndsAt: new Date(Date.now() + 3 * 天) },
    });
    return id;
  }

  it("工作区照常拿到注册赠送，压根不需要机器信息", async () => {
    const { 结算赠送, 余额, 注册赠送 } = await import("@/lib/tenant/credits");
    const ws = await 建工作区();
    await 结算赠送({ kind: "workspace", id: ws });
    expect((await 余额({ kind: "workspace", id: ws })).还剩).toBe(注册赠送);
  });

  it("同一台电脑上的两个工作区各自照常——机器这一维在网页端不存在", async () => {
    /*
      网页端一个工作区好几个同事、各自好几台电脑，机器在那边不构成任何口径。
      这条同时钉住「workspace 那一支不许往机器表里写」：写了的话，
      两个团队的人在同一间办公室、同一台会议室电脑上开工作区就会互相挡。
    */
    const { 结算赠送, 余额, 注册赠送 } = await import("@/lib/tenant/credits");
    const { control } = await import("@/lib/tenant/control");
    const 这台 = 电脑("会议室那台");
    const a = await 建工作区();
    const b = await 建工作区();
    await 结算赠送({ kind: "workspace", id: a }, 这台);
    await 结算赠送({ kind: "workspace", id: b }, 这台);
    expect((await 余额({ kind: "workspace", id: a })).还剩).toBe(注册赠送);
    expect((await 余额({ kind: "workspace", id: b })).还剩).toBe(注册赠送);
    expect(await control.machineSignup.count()).toBe(0);
  });
});

describe("控制面的两条安装路径要一致", () => {
  /*
    全新安装走构建期生成的 control-schema.sql（由 control.prisma 生成，Dockerfile 里那一步），
    存量库走 control-migrations/。漏一边的表现不是报错，是那一边的部署上这个功能像没写一样。
  */
  it("control.prisma 里有 MachineSignup", () => {
    const schema = fs.readFileSync(path.join(根, "prisma/control.prisma"), "utf8");
    expect(schema).toContain("model MachineSignup");
  });

  it("control-migrations/ 里有对应的建表，且连跑两遍都不炸", async () => {
    const { DatabaseSync } = await import("node:sqlite");
    const 目录 = path.join(根, "control-migrations");
    const 文件 = fs.readdirSync(目录).filter((f) => f.endsWith(".sql")).sort();
    for (const f of 文件) expect(f, `${f} 不符合 NNN-说明.sql 的命名`).toMatch(/^\d{3}-[a-z0-9-]+\.sql$/);

    const 库 = path.join(临时根, "_control-migration-check.db");
    fs.rmSync(库, { force: true });
    const db = new DatabaseSync(库);
    try {
      // 存量库上是接着 control-schema.sql 跑的，这里只跑迁移目录，验的是它自己幂等
      for (let 遍 = 1; 遍 <= 2; 遍++) {
        for (const f of 文件) {
          expect(() => db.exec(fs.readFileSync(path.join(目录, f), "utf8")), `第 ${遍} 遍执行 ${f} 失败`).not.toThrow();
        }
      }
      const 表 = (db.prepare("select name from sqlite_master where type='table'").all() as { name: string }[]).map((t) => t.name);
      expect(表, "存量库补不上这张表，托管版线上这个功能就等于没写").toContain("MachineSignup");
      const 索引 = (db.prepare("select name from sqlite_master where type='index'").all() as { name: string }[]).map((t) => t.name);
      expect(索引).toContain("MachineSignup_accountId_idx");
    } finally {
      db.close();
      fs.rmSync(库, { force: true });
    }
  });
});
