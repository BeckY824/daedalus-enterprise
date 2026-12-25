/**
 * 存量「不算有效沟通」标记回填脚本（scripts/ent-meaningless-invalid-backfill.ts）真跑：--write 连跑两遍，第二遍 0 改动、表不变。
 * 照服务器上的跑法：esbuild 打成一个 cjs，用 node 跑。库是临时目录里只建脚本用到的几张表的 SQLite，不碰测试库；时刻是固定毫秒数
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { 二期起键 } from "@/lib/enterprise/tri-state-quota";

const ROOT = path.resolve(__dirname, "..");
/** 二期启用时刻（固定值） */
const 起 = 1_700_000_000_000;
let 目录 = "", 包 = "", 库 = "";

beforeAll(async () => {
  目录 = mkdtempSync(path.join(tmpdir(), "ent-invalid-backfill-"));
  包 = path.join(目录, "backfill.cjs");
  库 = path.join(目录, "t.db");
  // 路径写全（scripts/ci/related-tests.mjs 按路径引用选用例）：scripts/ent-meaningless-invalid-backfill.ts
  await build({
    entryPoints: [path.join(ROOT, "scripts/ent-meaningless-invalid-backfill.ts")], bundle: true, platform: "node", format: "cjs", target: "node22",
    outfile: 包, alias: { "@": path.join(ROOT, "src") }, logLevel: "silent",
  });
  const db = new DatabaseSync(库);
  db.exec(`
    CREATE TABLE Setting (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE FollowUp (id TEXT PRIMARY KEY, type TEXT NOT NULL, title TEXT NOT NULL, content TEXT NOT NULL, createdAt DATETIME NOT NULL);
    CREATE TABLE FollowUpSource (followUpId TEXT PRIMARY KEY);
    CREATE TABLE EntFollowUpDup (followUpId TEXT PRIMARY KEY);
    CREATE TABLE EntFollowUpInvalid (followUpId TEXT PRIMARY KEY, reason TEXT NOT NULL);
    CREATE TABLE EntFollowUpP2Pending (followUpId TEXT PRIMARY KEY);
  `);
  db.prepare("INSERT INTO Setting VALUES (?, ?)").run(二期起键, JSON.stringify(new Date(起).toISOString()));
  const 加 = db.prepare("INSERT INTO FollowUp VALUES (?, ?, ?, ?, ?)");
  const 正常 = "客户确认下周来厂验货";
  // 超过一批（500 条），两个事务都走到
  for (let i = 0; i < 501; i++) 加.run(`empty${i}`, "PHONE", "", "", 起 + i);
  加.run("noise", "PHONE", "", "哈哈哈哈哈哈", 起);
  加.run("dup", "PHONE", "", 正常, 起);
  加.run("stale", "PHONE", "", 正常, 起); // 有旧标记、现在是正常内容 → 删
  加.run("wrong", "PHONE", "", "", 起); // 旧标记原因不对 → 改
  加.run("task", "TASK", "", "", 起);
  加.run("repeat", "PHONE", "同号再次录入", "", 起);
  加.run("before", "PHONE", "", "", 起 - 1); // 启用前：不动
  加.run("beforeMarked", "PHONE", "", 正常, 起 - 1);
  加.run("pending", "PHONE", "", "", 起);
  db.exec(`
    INSERT INTO EntFollowUpDup VALUES ('dup');
    INSERT INTO EntFollowUpP2Pending VALUES ('pending');
    INSERT INTO EntFollowUpInvalid VALUES ('stale', '空'), ('wrong', '太短'), ('beforeMarked', '空');
  `);
  db.close();
});
afterAll(() => { if (目录) rmSync(目录, { recursive: true, force: true }); });

function 跑() {
  const r = spawnSync(process.execPath, [包, 库, "--write"], { encoding: "utf8", env: { ...process.env, CONFIRM: "yes" } });
  expect(r.status, r.stderr).toBe(0);
  const [汇总, 尾] = r.stdout.trim().split("\n");
  return { 汇总: JSON.parse(汇总) as { 新记: number; 删: number; 改: number }, 尾 };
}
function 表() {
  const db = new DatabaseSync(库, { readOnly: true });
  const 行 = db.prepare("SELECT followUpId, reason FROM EntFollowUpInvalid ORDER BY followUpId").all() as { followUpId: string; reason: string }[];
  db.close();
  return Object.fromEntries(行.map((x) => [x.followUpId, x.reason]));
}

describe("无效沟通标记回填脚本", () => {
  it("--write 连跑两遍：第一遍补差异，第二遍 0 改动、表不变", () => {
    const 一 = 跑();
    expect(一.汇总).toMatchObject({ 新记: 503, 删: 1, 改: 1 });
    const 一后 = 表();
    expect(Object.keys(一后).length).toBe(505);
    expect([一后.wrong, 一后.dup, 一后.beforeMarked]).toEqual(["空", "重复上一条", "空"]);
    expect(["stale", "task", "repeat", "before", "pending"].filter((id) => id in 一后)).toEqual([]);

    const 二 = 跑();
    expect(二.汇总).toMatchObject({ 新记: 0, 删: 0, 改: 0 });
    expect(二.尾).toBe("已写 0 条");
    expect(表()).toEqual(一后);
  });
});
