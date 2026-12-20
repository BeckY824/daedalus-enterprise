/**
 * E-1186 / E-1194 离职创建人停用账号回挂脚本（scripts/ent-e1186-former-creator.ts）：
 *   空跑只读（库文件摘要前后一致）、写库必带 CONFIRM / --核准名单 / 期望条数、名单外跳过、写后核、可撤（整表摘要还原）、
 *   断点续写（某批中途失败 → 修好后 --续写 接着写，总数不变）、同名真人停、冲突客户只按 --裁决 回挂。
 * 照服务器上的跑法：esbuild 打成一个 cjs，用 node 跑（只依赖 node:sqlite）。库是临时目录里只建脚本用到的几张表的 SQLite，不碰测试库。
 * 姓名全是编造的；时钟用 E1186_NOW 注入。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { 批量批次, 批量说明 } from "@/lib/enterprise/history-batch";

const ROOT = path.resolve(__dirname, "..");
const 时钟 = "1800000000000";
const 操作人 = "u-op";
let 序 = 0;
let 目录 = "", 脚本 = "", 库 = "", 回滚 = "", 备份 = "", 名单 = "";

beforeAll(async () => {
  目录 = mkdtempSync(path.join(tmpdir(), "ent-e1186-"));
  await build({
    entryPoints: [path.join(ROOT, "scripts/ent-e1186-former-creator.ts")], bundle: true, platform: "node", format: "cjs", target: "node22",
    outfile: path.join(目录, "e1186.cjs"), logLevel: "silent",
  });
  脚本 = path.join(目录, "e1186.cjs");
});
afterAll(() => { if (目录) rmSync(目录, { recursive: true, force: true }); });

const raw = (创建人: string | null) => JSON.stringify({ 创建人 });

beforeEach(() => {
  const 标 = `${++序}-${Math.random().toString(36).slice(2)}`;
  库 = path.join(目录, `t-${标}.db`);
  回滚 = path.join(目录, `rb-${标}`);
  备份 = path.join(目录, `bk-${标}`);
  名单 = path.join(目录, `names-${标}.csv`);
  const db = new DatabaseSync(库);
  db.exec(`
    CREATE TABLE "User" (id TEXT PRIMARY KEY, email TEXT UNIQUE, password TEXT, name TEXT, title TEXT, active INTEGER NOT NULL DEFAULT 1, createdAt INTEGER, updatedAt INTEGER);
    CREATE TABLE EntMember (userId TEXT PRIMARY KEY, bizRole TEXT);
    CREATE TABLE Customer (id TEXT PRIMARY KEY, customerNo INTEGER, createdAt INTEGER, deletedAt INTEGER, salesOwnerId TEXT REFERENCES "User"(id));
    CREATE TABLE CustomerCreator (customerId TEXT PRIMARY KEY REFERENCES Customer(id) ON DELETE CASCADE, userId TEXT NOT NULL, at INTEGER);
    CREATE TABLE Project (id TEXT PRIMARY KEY, customerId TEXT, deletedAt INTEGER, creatorId TEXT, ownerId TEXT, createdAt INTEGER);
    CREATE TABLE EntExternalRef (id TEXT PRIMARY KEY, entity TEXT, targetId TEXT, raw TEXT);
    CREATE TABLE AuditLog (id TEXT PRIMARY KEY, at INTEGER, userId TEXT, userName TEXT, action TEXT, entity TEXT, entityId TEXT, summary TEXT, detail TEXT);
    INSERT INTO "User" VALUES ('${操作人}', 'op@x', 'x', '操作员', '', 1, 1, 1), ('uadm', 'admin', 'x', '管理员', '', 1, 1, 1), ('ulz', 'lz@x', 'x', '李在职', '', 1, 1, 1);
    INSERT INTO EntMember VALUES ('uadm', 'director'), ('ulz', 'sales');
  `);
  const 客 = db.prepare(`INSERT INTO Customer VALUES (?, ?, ?, ?, 'ulz')`);
  const 对照 = db.prepare(`INSERT INTO EntExternalRef VALUES (?, 'customer', ?, ?)`);
  const 项目 = db.prepare(`INSERT INTO Project VALUES (?, ?, NULL, ?, 'ulz', ?)`);
  // c1 / c2：同一个人（半角 / 全角括号）→ 一个账号；c3 系统建的项目；c4 孙三（名单外）；c5 乙类（共用管理员建的项目）；c6 原表创建人空；c7 冲突；c8 已有创建人；c9 已删
  客.run("c1", 1, 1000, null); 对照.run("r1", "c1", raw("赵一(离职)"));
  客.run("c2", 2, 2000, null); 对照.run("r2", "c2", raw("赵一（离职）"));
  客.run("c3", 3, 3000, null); 对照.run("r3", "c3", raw("钱二")); 项目.run("p3", "c3", "system", 3000);
  客.run("c4", 4, 4000, null); 对照.run("r4", "c4", raw("孙三(离职)"));
  客.run("c5", 5, 5000, null); 对照.run("r5", "c5", raw("钱二(离职)")); 项目.run("p5", "c5", "uadm", 5000);
  客.run("c6", 6, 6000, null); 对照.run("r6", "c6", raw(null));
  客.run("c7", 7, 7000, null); 对照.run("r7a", "c7", raw("赵一(离职)")); 对照.run("r7b", "c7", raw("李在职"));
  客.run("c8", 8, 8000, null); 对照.run("r8", "c8", raw("赵一(离职)"));
  db.prepare(`INSERT INTO CustomerCreator VALUES ('c8', 'ulz', 8000)`).run();
  客.run("c9", 9, 9000, 9999); 对照.run("r9", "c9", raw("赵一(离职)"));
  db.close();
  writeFileSync(名单, "﻿姓名,待回挂客户数\n赵一,3\n钱二,2\n");
});

let 空序 = 0;
const 跑 = (参: string[], 写 = false) => {
  if (参.includes("--dry-run") && !参.includes("--ids-out")) 参 = [...参, "--ids-out", path.join(目录, `dry-ids-${空序++}.json`)];
  const r = spawnSync(process.execPath, ["--no-warnings", 脚本, ...参], {
    encoding: "utf8", env: { ...process.env, CONFIRM: 写 ? "yes" : "", E1186_NOW: 时钟 }, timeout: 60_000,
  });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
};
const 必带 = ["--basis", "E-1194", "--操作人", 操作人];
const 摘 = (f: string) => createHash("sha1").update(readFileSync(f)).digest("hex");
const 查 = <T,>(sql: string) => { const db = new DatabaseSync(库); try { return db.prepare(sql).all() as T[]; } finally { db.close(); } };
const 数 = (sql: string) => Number((查<{ n: number }>(sql)[0] ?? { n: -1 }).n);
let 清序 = 0;
/** T-0581：写参自带一份刚空跑出的 ID 清单（续写不需要） */
const 写参 = (总号: number, 总挂: number, 额外: string[] = []) => {
  let 清单: string[] = [];
  if (!额外.includes("--续写")) {
    const f = path.join(目录, `ids-${清序++}.json`);
    const d = 跑([库, "--dry-run", "--核准名单", 名单, ...必带, ...额外.filter((x) => x !== "--ids-from"), "--ids-out", f]);
    expect(d.code, d.out).toBe(0);
    清单 = ["--ids-from", f];
  }
  return [库, "--write", "--expect-accounts", String(总号), "--expect-attach", String(总挂), "--核准名单", 名单, "--backup-dir", 备份, "--回滚目录", 回滚, ...必带, ...清单, ...额外];
};
const 批次 = (out: string) => out.match(/批次 (e1186-\d{14}-[0-9a-f]{6})/)?.[1] as string;

describe("T-0581：空跑 ID 清单与真写差分", () => {
  it("空跑缺 --ids-out、真写缺 --ids-from → 退出码 2、库不变", () => {
    const 前 = 摘(库);
    const a = spawnSync(process.execPath, ["--no-warnings", 脚本, 库, "--dry-run", ...必带], { encoding: "utf8", env: { ...process.env, E1186_NOW: 时钟 } });
    expect(a.status, `${a.stdout}${a.stderr}`).toBe(2);
    expect(a.stderr).toContain("--ids-out");
    const 参 = 写参(2, 4).filter((x, i, arr) => x !== "--ids-from" && arr[i - 1] !== "--ids-from");
    const b = 跑(参, true);
    expect(b.code, b.out).toBe(2);
    expect(b.out).toContain("--ids-from");
    expect(摘(库)).toBe(前);
  });
  it("清单 = 将回挂的客户 ID；清单被改（多一个 / 少一个）→ 一行不写并报差异 ID", () => {
    const f = path.join(目录, "清单-e1186.json");
    const d = 跑([库, "--dry-run", "--核准名单", 名单, ...必带, "--ids-out", f]);
    expect(d.code, d.out).toBe(0);
    const j = JSON.parse(readFileSync(f, "utf8"));
    expect(j.条数, JSON.stringify(j.ids)).toBe(4);
    const 改 = path.join(目录, "清单-改.json");
    writeFileSync(改, JSON.stringify({ ...j, ids: [...j.ids.slice(1), "c-不存在"] }));
    const 前 = 摘(库);
    const 参 = 写参(2, 4).map((x, i, arr) => (arr[i - 1] === "--ids-from" ? 改 : x));
    const r = 跑(参, true);
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("整单回滚");
    expect(r.out).toContain("真写多出 1 条");
    expect(r.out).toContain("真写少了 1 条：c-不存在");
    expect(摘(库)).toBe(前);
  });
});

describe("空跑", () => {
  it("只读：库文件摘要前后一致；汇总数对（三个账号、挂 5、留空 1、冲突 1）", () => {
    const 前 = 摘(库);
    const r = 跑([库, "--dry-run", ...必带]);
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain("要新建停用账号 3；复用已有占位账号 0");
    expect(r.out).toContain("可回挂 5（甲 21,016 口径 4；乙 68 口径 1）");
    expect(r.out).toContain("原表创建人列为空 1");
    expect(r.out).toContain("冲突，不猜） 1");
    expect(摘(库)).toBe(前);
  });
  it("带核准名单：名单外的孙三一位客户跳过，账号只算两个", () => {
    const r = 跑([库, "--dry-run", ...必带, "--核准名单", 名单]);
    expect(r.out).toContain("要新建停用账号 2");
    expect(r.out).toContain("可回挂 4");
    expect(r.out).toContain("名单外跳过 1 位客户（1 个姓名）");
  });
  it("--裁决 只对列出的冲突客户生效，姓名不在冲突里就停", () => {
    expect(跑([库, "--dry-run", ...必带, "--裁决", "7=赵一"]).out).toContain("可回挂 6");
    const 错 = 跑([库, "--dry-run", ...必带, "--裁决", "7=王五"]);
    expect(错.code).toBe(1);
    expect(错.out).toContain("不猜");
  });
});

describe("写库的门", () => {
  it("没带 CONFIRM / 没带核准名单 / expect 对不上：一行不写", () => {
    const 前 = 摘(库);
    expect(跑(写参(2, 4), false).code).toBe(2);
    expect(跑(写参(2, 4).filter((x, i, a) => x !== "--核准名单" && a[i - 1] !== "--核准名单"), true).code).toBe(2);
    const 错 = 跑(写参(2, 5), true);
    expect(错.code).toBe(1);
    expect(错.out).toContain("不一致");
    expect(摘(库)).toBe(前);
    expect(existsSync(回滚)).toBe(false);
  });
  it("库里已有同名真人账号：停，一行不写", () => {
    const db = new DatabaseSync(库);
    db.exec(`INSERT INTO "User" VALUES ('ureal', 'zy@x', 'x', '赵一', '', 0, 1, 1); INSERT INTO EntMember VALUES ('ureal', 'sales');`);
    db.close();
    const 前 = 摘(库);
    const r = 跑(写参(1, 2), true);
    expect(r.code).toBe(1);
    expect(r.out).toContain("真人账号");
    expect(摘(库)).toBe(前);
  });
});

describe("写 → 核 → 撤 → 整表摘要还原", () => {
  it("名单外的不写；写后核过；撤销后 User / CustomerCreator 整表摘要和写前一致", () => {
    const r = 跑(写参(2, 4), true);
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain("写后核：User 3 → 5；CustomerCreator 1 → 5");
    const 号们 = 查<{ id: string; email: string; password: string; active: number; title: string }>(`SELECT id, email, password, active, title FROM "User" WHERE email LIKE 'former-%'`);
    expect(号们.length).toBe(2);
    for (const u of 号们) { expect(u.active).toBe(0); expect(u.password).toBe("!former"); expect(u.title).toBe("离职人员"); expect(u.id).toMatch(/^former[0-9a-f]{22}$/); }
    expect(数(`SELECT count(*) n FROM EntMember WHERE userId LIKE 'former%'`)).toBe(0);
    expect(数(`SELECT count(*) n FROM CustomerCreator WHERE customerId = 'c4'`)).toBe(0); // 孙三：名单外
    expect(数(`SELECT count(*) n FROM CustomerCreator WHERE customerId IN ('c6','c7','c9')`)).toBe(0); // 留空 / 冲突 / 已删
    expect(数(`SELECT count(*) n FROM CustomerCreator WHERE customerId = 'c8' AND userId = 'ulz'`)).toBe(1); // 原有的不覆盖
    expect(数(`SELECT count(*) n FROM AuditLog WHERE summary LIKE '%E-1194%'`)).toBe(6); // 2 账号 + 4 客户
    expect(existsSync(path.join(回滚, 批次(r.out), "snapshot.json"))).toBe(true);
    // 回挂日志记 update（不是 create：create 会让首页 AI「我新建的客户」捞出来），客户历史变更里是大白话
    expect(数(`SELECT count(*) n FROM AuditLog WHERE entity = 'Customer' AND action = 'create'`)).toBe(0);
    const 日志们 = 查<{ action: string; userId: string; userName: string; summary: string; detail: string }>(`SELECT action, userId, userName, summary, detail FROM AuditLog WHERE entity = 'Customer'`);
    expect(日志们.length).toBe(4);
    for (const 日志 of 日志们) {
      expect(日志.action).toBe("update");
      expect(批量批次({ userId: 日志.userId, userName: 日志.userName, summary: 日志.summary, detail: 日志.detail }, "操作员")).not.toBeNull();
      expect(批量说明(日志.summary)).toBe("客户创建人补空（原表创建人列，停用账号）");
    }
    expect(JSON.parse(readFileSync(path.join(回滚, 批次(r.out), "summary.json"), "utf8"))).toMatchObject({ 写入总数: 4, 新建账号: 2, 完成: true });
    // 写完再空跑：没有可回挂
    expect(跑([库, "--dry-run", ...必带, "--核准名单", 名单]).out).toContain("可回挂 0");

    const 看 = 跑([库, "--undo", 批次(r.out), "--回滚目录", 回滚, ...必带, "--只看"]);
    expect(看.out).toContain("可还原 4");
    const 撤 = 跑([库, "--undo", 批次(r.out), "--回滚目录", 回滚, ...必带], true);
    expect(撤.code, 撤.out).toBe(0);
    expect(撤.out).toContain("整表摘要还原：User 写前 3 行 → 现 3 行，一致");
    expect(撤.out).toContain("整表摘要还原：CustomerCreator 写前 1 行 → 现 1 行，一致");
    expect(数(`SELECT count(*) n FROM "User"`)).toBe(3);
  });
  it("写后被别人改了的行，撤销不碰、单列", () => {
    const r = 跑(写参(2, 4), true);
    expect(r.code, r.out).toBe(0);
    const db = new DatabaseSync(库);
    db.exec(`UPDATE CustomerCreator SET userId = 'ulz' WHERE customerId = 'c1'`);
    db.close();
    const 撤 = 跑([库, "--undo", 批次(r.out), "--回滚目录", 回滚, ...必带], true);
    expect(撤.code).toBe(1); // 有跳过的：退出码非 0，写明剩几条
    expect(撤.out).toContain("还剩 1 条没撤掉");
    expect(撤.out).toContain("写后被改、跳过 1");
    expect(撤.out).toContain("CustomerCreator 写前 1 行 → 现 2 行，不一致");
    expect(撤.out).toContain("只提示，不当失败");
    expect(数(`SELECT count(*) n FROM CustomerCreator WHERE customerId = 'c1' AND userId = 'ulz'`)).toBe(1);
    // 跳过的写成文件（客户 id、现值），打印路径和条数
    const 跳文件 = path.join(回滚, 批次(r.out), "撤销跳过.jsonl");
    expect(撤.out).toContain("撤销跳过 1 条");
    expect(撤.out).toContain(跳文件);
    expect(readFileSync(跳文件, "utf8").trim().split("\n").map((l) => JSON.parse(l))).toEqual([{ 客户: "c1", 现: "ulz" }]);
  });
});

describe("断点续写", () => {
  it("第二批中途失败 → 报错停、该批回滚；修好后 --续写 补完，总数不变，撤销仍整表还原", () => {
    const db = new DatabaseSync(库);
    db.exec(`CREATE TRIGGER 炸 BEFORE INSERT ON CustomerCreator WHEN NEW.customerId = 'c5' BEGIN SELECT RAISE(ABORT, 'boom'); END;`);
    db.close();
    const 前 = 跑(写参(2, 4, ["--批大小", "2"]), true);
    expect(前.code).toBe(1);
    expect(前.out).toContain("出错，该批已回滚");
    const 批 = 批次(前.out) ?? 前.out.match(/--undo (e1186-[0-9a-z-]+)/)?.[1];
    expect(批).toBeTruthy();
    expect(数(`SELECT count(*) n FROM "User" WHERE email LIKE 'former-%'`)).toBe(2); // 账号已建
    expect(数(`SELECT count(*) n FROM CustomerCreator`)).toBe(3);                    // 第一批 2 条 + 原有 1
    // 不带 --续写 直接再写：期望条数对不上（账号已在、算成复用）→ 停
    expect(跑(写参(2, 4), true).code).toBe(1);

    const d2 = new DatabaseSync(库);
    d2.exec(`DROP TRIGGER 炸`);
    d2.close();
    const 续 = 跑(写参(2, 4, ["--续写", 批!, "--批大小", "2"]), true);
    expect(续.code, 续.out).toBe(0);
    expect(续.out).toContain("续写");
    expect(续.out).toContain("写后核：User 3 → 5；CustomerCreator 1 → 5");
    expect(数(`SELECT count(*) n FROM CustomerCreator`)).toBe(5);
    expect(数(`SELECT count(*) n FROM "User" WHERE email LIKE 'former-%'`)).toBe(2);
    expect(readdirSync(path.join(回滚, 批!)).filter((f) => /^b\d+\.jsonl$/.test(f)).length).toBe(2);

    const 撤 = 跑([库, "--undo", 批!, "--回滚目录", 回滚, ...必带], true);
    expect(撤.out).toContain("整表摘要还原：User 写前 3 行 → 现 3 行，一致");
    expect(撤.out).toContain("整表摘要还原：CustomerCreator 写前 1 行 → 现 1 行，一致");
  });
});

describe("审后补的几条（写后核只核本批、续写不先动文件、撤销退出码、建账号中断、写完重算）", () => {
  const 新客户 = (sql: string) => `INSERT INTO Customer VALUES ('cnew', 99, 99000, NULL, 'ulz'); ${sql}`;
  const 装 = (sql: string) => { const db = new DatabaseSync(库); db.exec(sql); db.close(); };

  it("写的过程中有人新建客户（带别人的创建人）：整表行数变了只打印，不当失败，退出码 0", () => {
    装(`CREATE TRIGGER 有人建 AFTER INSERT ON CustomerCreator WHEN NEW.customerId = 'c1' BEGIN ${新客户(`INSERT INTO CustomerCreator VALUES ('cnew', 'ulz', 99000);`)} END;`);
    const r = 跑(写参(2, 4), true);
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain("CustomerCreator 1 → 6（整表行数只打印，不当失败）");
    expect(r.out).toContain("对 4、被别人先补 0、不对 0");
    expect(r.out).not.toContain("写后核不过");
  });
  it("写的过程中有人新建了同一位原创建人的客户：写完重算还有可回挂 → 退出码 3，列数", () => {
    装(`CREATE TRIGGER 有人建 AFTER INSERT ON CustomerCreator WHEN NEW.customerId = 'c1' BEGIN ${新客户(`INSERT INTO EntExternalRef VALUES ('rnew', 'customer', 'cnew', '${raw("赵一(离职)").replace(/'/g, "''")}');`)} END;`);
    const r = 跑(写参(2, 4), true);
    expect(r.code, r.out).toBe(3);
    expect(r.out).toContain("写完重算：还有可回挂 1");
    expect(r.out).toContain("写后核：User 3 → 5");
  });
  it("写的过程中某位客户被别人先补：本批核对单列，写完重算退出码 4；撤销不把它当「写后被改」，退出码 0", () => {
    装(`CREATE TRIGGER 先补 AFTER INSERT ON CustomerCreator WHEN NEW.customerId = 'c1' BEGIN INSERT INTO CustomerCreator VALUES ('c2', 'ulz', 2000); END;`);
    const r = 跑(写参(2, 4), true);
    expect(r.code, r.out).toBe(4);
    expect(r.out).toContain("对 3、被别人先补 1、不对 0");
    expect(r.out).toContain("被别人先补而没写 1");
    const 撤 = 跑([库, "--undo", 批次(r.out), "--回滚目录", 回滚, ...必带], true);
    expect(撤.code, 撤.out).toBe(0);
    expect(撤.out).toContain("写的时候已被别人先补");
    expect(数(`SELECT count(*) n FROM CustomerCreator WHERE customerId = 'c2' AND userId = 'ulz'`)).toBe(1);
  });

  const 先炸一批 = () => {
    装(`CREATE TRIGGER 炸 BEFORE INSERT ON CustomerCreator WHEN NEW.customerId = 'c5' BEGIN SELECT RAISE(ABORT, 'boom'); END;`);
    const 前 = 跑(写参(2, 4, ["--批大小", "2"]), true);
    expect(前.code).toBe(1);
    return 前.out.match(/--undo (e1186-[0-9a-z-]+)/)?.[1] as string;
  };
  const 回滚文件们 = (批: string) => readdirSync(path.join(回滚, 批));

  it("续写前有人建客户：expect 对不上就停，没提交那批的回滚文件原样不动；别人建的带创建人客户不影响续写", () => {
    const 批 = 先炸一批();
    expect(回滚文件们(批)).toContain("b0002.jsonl");
    装(`DROP TRIGGER 炸; ${新客户(`INSERT INTO EntExternalRef VALUES ('rnew', 'customer', 'cnew', '${raw("赵一(离职)").replace(/'/g, "''")}');`)}`);
    const 停 = 跑(写参(2, 4, ["--续写", 批, "--批大小", "2"]), true);
    expect(停.code).toBe(1);
    expect(停.out).toContain("不一致");
    expect(回滚文件们(批)).toContain("b0002.jsonl"); // 核没过：不动文件
    expect(回滚文件们(批).filter((f) => f.includes("作废"))).toEqual([]);
    // 那位客户其实有别人补了创建人：计划里没有它，续写照常，整表行数多一行不当失败
    装(`INSERT INTO CustomerCreator VALUES ('cnew', 'ulz', 99000);`);
    const 续 = 跑(写参(2, 4, ["--续写", 批, "--批大小", "2"]), true);
    expect(续.code, 续.out).toBe(0);
    expect(续.out).toContain("CustomerCreator 1 → 6（整表行数只打印，不当失败）");
    // 作废的回滚文件改名留着（不删）
    expect(回滚文件们(批).filter((f) => f.startsWith("b0002.jsonl.作废-")).length).toBe(1);
    expect(回滚文件们(批).filter((f) => /^b\d+\.jsonl$/.test(f)).length).toBe(2);
  });
  it("续写 / 撤销指错库（库里没有本批的账号、也没有本批的日志）：停，一行不写、文件不动", () => {
    const 另 = path.join(目录, `other-${序}.db`);
    装(`VACUUM INTO '${另}'`); // 写之前的样子：没有本批任何痕迹
    const 批 = 先炸一批();
    装(`DROP TRIGGER 炸`);
    const 参 = 写参(2, 4, ["--续写", 批, "--批大小", "2"]);
    参[0] = 另;
    const 前 = 摘(另);
    const r = 跑(参, true);
    expect(r.code).toBe(1);
    expect(r.out).toContain("这一批在这个库里什么都没写");
    expect(r.out).toContain("不带 --续写 重跑");
    expect(摘(另)).toBe(前);
    expect(回滚文件们(批).filter((f) => f.includes("作废"))).toEqual([]);
    // 撤销也一样
    const 撤 = 跑([另, "--undo", 批, "--回滚目录", 回滚, ...必带], true);
    expect(撤.code).toBe(1);
    expect(撤.out).toContain("这一批在这个库里什么都没写");
    expect(摘(另)).toBe(前);
  });
  it("回滚文件缺失：撤销退出码非 0，写明批号不连续、少几条、还剩几条", () => {
    const r = 跑(写参(2, 4, ["--批大小", "2"]), true);
    expect(r.code, r.out).toBe(0);
    rmSync(path.join(回滚, 批次(r.out), "b0001.jsonl"));
    const 撤 = 跑([库, "--undo", 批次(r.out), "--回滚目录", 回滚, ...必带], true);
    expect(撤.code).toBe(1);
    expect(撤.out).toContain("批号不连续，缺 b0001");
    expect(撤.out).toContain("比写入总数 4 少 2 条");
    expect(撤.out).toContain("还剩 2 条没撤掉");
  });
  it("回滚文件全没了（只剩快照和 summary）：条数少于写入总数，退出码非 0", () => {
    const r = 跑(写参(2, 4, ["--批大小", "2"]), true);
    expect(r.code, r.out).toBe(0);
    for (const f of 回滚文件们(批次(r.out)).filter((x) => /^b\d+\.jsonl$/.test(x))) rmSync(path.join(回滚, 批次(r.out), f));
    const 撤 = 跑([库, "--undo", 批次(r.out), "--回滚目录", 回滚, ...必带], true);
    expect(撤.code).toBe(1);
    expect(撤.out).toContain("比写入总数 4 少 4 条");
  });
  it("撤销时账号因仍有引用留着：退出码非 0，写明留号", () => {
    const r = 跑(写参(2, 4), true);
    expect(r.code, r.out).toBe(0);
    装(`UPDATE Customer SET salesOwnerId = (SELECT id FROM "User" WHERE name = '钱二') WHERE id = 'c9'`);
    const 撤 = 跑([库, "--undo", 批次(r.out), "--回滚目录", 回滚, ...必带], true);
    expect(撤.code).toBe(1);
    expect(撤.out).toContain("1 个新建账号因仍有引用或不符留着");
  });
  it("建账号那一笔没提交就中断：提示写明没写、直接不带 --续写 重跑，库一行没动，重跑能成", () => {
    装(`CREATE TRIGGER 炸号 BEFORE INSERT ON "User" WHEN NEW.name = '赵一' BEGIN SELECT RAISE(ABORT, 'boom'); END;`);
    const r = 跑(写参(2, 4), true);
    expect(r.code).toBe(1);
    expect(r.out).toContain("这一笔没提交，库里什么都没写");
    expect(r.out).toContain("直接不带 --续写 重跑");
    expect(数(`SELECT count(*) n FROM "User"`)).toBe(3);
    expect(数(`SELECT count(*) n FROM CustomerCreator`)).toBe(1);
    expect(数(`SELECT count(*) n FROM AuditLog`)).toBe(0);
    装(`DROP TRIGGER 炸号`);
    const 再 = 跑(写参(2, 4), true);
    expect(再.code, 再.out).toBe(0);
    expect(数(`SELECT count(*) n FROM CustomerCreator`)).toBe(5);
  });
});

describe("E-1194 第二轮小修（认库看本批痕迹、撤销口径、强杀、写后核单列）", () => {
  const 装 = (sql: string) => { const db = new DatabaseSync(库); db.exec(sql); db.close(); };
  const 先炸 = () => {
    装(`CREATE TRIGGER 炸 BEFORE INSERT ON CustomerCreator WHEN NEW.customerId = 'c5' BEGIN SELECT RAISE(ABORT, 'boom'); END;`);
    const 前 = 跑(写参(2, 4, ["--批大小", "2"]), true);
    expect(前.code).toBe(1);
    return 前.out.match(/--undo (e1186-[0-9a-z-]+)/)?.[1] as string;
  };
  const 撤参 = (批: string) => [库, "--undo", 批, "--回滚目录", 回滚, ...必带];
  const 各批 = (批: string) => readdirSync(path.join(回滚, 批));

  it("彻底删掉最早一位客户后撤销：不误停，那位算「现在没有创建人」，退出码 0", () => {
    const r = 跑(写参(2, 4), true);
    expect(r.code, r.out).toBe(0);
    装(`DELETE FROM Customer WHERE id = 'c1'`); // 最早建的客户，CustomerCreator 随之级联删
    const 撤 = 跑(撤参(批次(r.out)), true);
    expect(撤.code, 撤.out).toBe(0);
    expect(撤.out).toContain("现在没有创建人、不用撤 1");
    expect(撤.out).not.toContain("还剩");
    expect(数(`SELECT count(*) n FROM "User" WHERE email LIKE 'former-%'`)).toBe(0);
  });
  it("彻底删掉最早一位客户后续写：不误停，能补完", () => {
    const 批 = 先炸();
    装(`DROP TRIGGER 炸; DELETE FROM Customer WHERE id = 'c1'`);
    // 总挂：已挂 1（c2）+ 还剩 2（c3、c5）= 3
    const 续 = 跑(写参(2, 3, ["--续写", 批, "--批大小", "2"]), true);
    expect(续.code, 续.out).toBe(0);
    expect(续.out).not.toContain("写后核不过");
    expect(数(`SELECT count(*) n FROM CustomerCreator`)).toBe(4); // 原有 c8 + c2 + c3 + c5
  });
  it("第二批出错后撤销：该批没写进去的行算「现在没有创建人」，退出码 0，账号删掉", () => {
    const 批 = 先炸();
    装(`DROP TRIGGER 炸`);
    const 撤 = 跑(撤参(批), true);
    expect(撤.code, 撤.out).toBe(0);
    expect(撤.out).toContain("现在没有创建人、不用撤 2");
    expect(撤.out).not.toContain("还剩");
    expect(数(`SELECT count(*) n FROM CustomerCreator`)).toBe(1);
    expect(数(`SELECT count(*) n FROM "User" WHERE email LIKE 'former-%'`)).toBe(0);
  });
  it("撤完再撤一次：退出码 0，账号已不在不算留号", () => {
    const r = 跑(写参(2, 4), true);
    expect(r.code, r.out).toBe(0);
    expect((跑(撤参(批次(r.out)), true)).code).toBe(0);
    const 再 = 跑(撤参(批次(r.out)), true);
    expect(再.code, 再.out).toBe(0);
    expect(再.out).toContain("现在没有创建人、不用撤 4");
    expect(再.out).toContain("已经不在 2、因仍有引用或不符留着 0");
  });
  it("撤销中途断了再跑：第二次退出码 0", () => {
    const r = 跑(写参(2, 4, ["--批大小", "2"]), true);
    expect(r.code, r.out).toBe(0);
    // 撤销从最后一批倒着来：b0002 先撤掉，b0001 里 c1 被触发器拦住 → 中途停
    装(`CREATE TRIGGER 断 BEFORE DELETE ON CustomerCreator WHEN OLD.customerId = 'c1' BEGIN SELECT RAISE(ABORT, 'boom'); END;`);
    const 断 = 跑(撤参(批次(r.out)), true);
    expect(断.code).toBe(1);
    expect(数(`SELECT count(*) n FROM CustomerCreator`)).toBe(3); // c8 + b0001 的两条
    装(`DROP TRIGGER 断`);
    const 再 = 跑(撤参(批次(r.out)), true);
    expect(再.code, 再.out).toBe(0);
    expect(数(`SELECT count(*) n FROM CustomerCreator`)).toBe(1);
    expect(数(`SELECT count(*) n FROM "User" WHERE email LIKE 'former-%'`)).toBe(0);
  });
  it("现值是另一个人才算跳过：另一位的现值写进跳过文件", () => {
    const r = 跑(写参(2, 4), true);
    装(`DELETE FROM CustomerCreator WHERE customerId = 'c2'; UPDATE CustomerCreator SET userId = 'ulz' WHERE customerId = 'c3'`);
    const 撤 = 跑(撤参(批次(r.out)), true);
    expect(撤.code).toBe(1);
    expect(撤.out).toContain("写后被改、跳过 1");
    expect(撤.out).toContain("现在没有创建人、不用撤 1");
    expect(撤.out).toContain("还剩 1 条没撤掉");
    expect(readFileSync(path.join(回滚, 批次(r.out), "撤销跳过.jsonl"), "utf8").trim()).toBe(JSON.stringify({ 客户: "c3", 现: "ulz" }));
  });
  it("建账号时进程被强杀（账号文件已写、账号没建成）：续写停，写明什么都没写、不带 --续写 重跑", () => {
    装(`CREATE TRIGGER 炸号 BEFORE INSERT ON "User" WHEN NEW.name = '赵一' BEGIN SELECT RAISE(ABORT, 'boom'); END;`);
    const r = 跑(写参(2, 4), true);
    expect(r.code).toBe(1);
    const 批 = 批次(r.out);
    expect(existsSync(path.join(回滚, 批, "accounts.jsonl"))).toBe(true);
    装(`DROP TRIGGER 炸号`);
    const 前 = 摘(库);
    const 续 = 跑(写参(2, 4, ["--续写", 批]), true);
    expect(续.code).toBe(1);
    expect(续.out).toContain("这一批在这个库里什么都没写");
    expect(续.out).toContain("不带 --续写 重跑");
    expect(摘(库)).toBe(前);
  });
  it("续写时账号文件里记的新建账号库里没有：账号数按库里实际的算，提示写明", () => {
    const 批 = 先炸();
    装(`DROP TRIGGER 炸`);
    const 文件 = path.join(回滚, 批, "accounts.jsonl");
    writeFileSync(文件, readFileSync(文件, "utf8") + JSON.stringify({ id: "formerghost0000000000000000", 新建: true }) + "\n");
    const 续 = 跑(写参(2, 4, ["--续写", 批, "--批大小", "2"]), true);
    expect(续.code, 续.out).toBe(0);
    expect(续.out).toContain("账号文件里记了 3 个新建账号，库里实际只有 2 个");
    expect(readFileSync(文件, "utf8")).not.toContain("formerghost");
  });
  it("没带 --续写 重跑但上次其实已建了账号：不一致提示里写清用 --续写 <批次号>", () => {
    先炸();
    const 错 = 跑(写参(2, 4), true);
    expect(错.code).toBe(1);
    expect(错.out).toContain("不一致");
    expect(错.out).toContain("加 --续写 <批次号>");
  });
  it("写后核：写的过程中客户被彻底删除，单列「客户被合并或彻底删除」，不当失败、不引向撤销整批", () => {
    装(`CREATE TRIGGER 删了 AFTER INSERT ON CustomerCreator WHEN NEW.customerId = 'c5' BEGIN DELETE FROM Customer WHERE id = 'c1'; END;`);
    const r = 跑(写参(2, 4), true);
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain("另有客户被合并或彻底删除 1 条（不是写错，不用撤销整批）");
    expect(r.out).toContain("不对 0");
    expect(r.out).not.toContain("写后核不过");
  });
});
