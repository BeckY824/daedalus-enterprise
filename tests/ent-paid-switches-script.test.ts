/**
 * 付费能力全开脚本（scripts/ent-paid-switches.ts）：临时 SQLite 里只建 Setting / AuditLog，esbuild 打成 cjs 用 node 跑。
 * 覆盖：空跑不写、写入只动 9 键、幂等、不碰飞书入站 / 个人资产导出、--含写前确认、撤回还原、重复撤回被拒、缺 CONFIRM 退出码 2。不依赖日期。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const ROOT = path.resolve(__dirname, "..");
const 九键 = ["guide-agent", "mobile-bottom-nav", "attach-usage", "onboarding-guide", "prebrief", "review-card", "dedup-trace-card", "scene-pack", "home-paste-direct-write"];
let 目录 = "", cjs = "", 库 = "", 序 = 0;

beforeAll(async () => {
  目录 = mkdtempSync(path.join(tmpdir(), "ent-paid-"));
  cjs = path.join(目录, "w.cjs");
  await build({ entryPoints: [path.join(ROOT, "scripts/ent-paid-switches.ts")], bundle: true, platform: "node", format: "cjs", target: "node22", outfile: cjs, logLevel: "silent" });
});
afterAll(() => rmSync(目录, { recursive: true, force: true }));

beforeEach(() => {
  库 = path.join(目录, `t${++序}.db`);
  const db = new DatabaseSync(库);
  db.exec(`
    CREATE TABLE Setting (key TEXT PRIMARY KEY, value TEXT, updatedAt INTEGER);
    CREATE TABLE AuditLog (id TEXT PRIMARY KEY, at INTEGER, userId TEXT, userName TEXT, action TEXT, entity TEXT, entityId TEXT, summary TEXT, detail TEXT);
    INSERT INTO Setting VALUES ('enterprise.cap.prebrief', 'false', 1), ('enterprise.cap.feishu-inbound', 'false', 1), ('enterprise.cap.ai-assistant', 'true', 1), ('enterprise.cap.scene-pack', 'true', 1);
  `);
  db.close();
});

const 跑 = (args: string[], env: Record<string, string> = {}) => spawnSync("node", [cjs, ...args], { encoding: "utf8", env: { ...process.env, ...env } });
const 读 = () => {
  const db = new DatabaseSync(库, { readOnly: true });
  const m = new Map((db.prepare("SELECT key, value FROM Setting").all() as { key: string; value: string }[]).map((r) => [r.key.replace("enterprise.cap.", ""), r.value]));
  const 审 = (db.prepare("SELECT count(*) AS n FROM AuditLog").get() as { n: number }).n;
  db.close();
  return { m, 审 };
};
const 写参 = (n: string, 额外: string[] = []) => [库, "--写入", "--备份", path.join(目录, `b${序}${n}.db`), "--log", path.join(目录, `l${序}${n}.jsonl`), ...额外];

describe("付费能力全开脚本", () => {
  it("空跑：列出 9 键、不写库", () => {
    const r = 跑([库]);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("要写 8 键、已开跳过 1 键");
    expect(r.stdout).toContain("不碰\tfeishu-inbound\t库里现值：false");
    const { m, 审 } = 读();
    expect(m.get("prebrief")).toBe("false");
    expect(m.has("guide-agent")).toBe(false);
    expect(审).toBe(0);
  });
  it("写入：只动 9 键，飞书入站 / 其他键不动，回读 true，AuditLog 1 行", () => {
    const r = 跑(写参("a"), { CONFIRM: "yes" });
    expect(r.status).toBe(0);
    const { m, 审 } = 读();
    for (const k of 九键) expect(m.get(k)).toBe("true");
    expect(m.get("feishu-inbound")).toBe("false");
    expect(m.has("personal-export")).toBe(false);
    expect(m.has("home-paste-confirm-first")).toBe(false);
    expect(m.get("ai-assistant")).toBe("true");
    expect(审).toBe(1);
  });
  it("幂等：再写一次 0 键、不加审计行", () => {
    expect(跑(写参("a"), { CONFIRM: "yes" }).status).toBe(0);
    const r = 跑(写参("b"), { CONFIRM: "yes" });
    expect(r.stdout).toContain("要写 0 键、已开跳过 9 键");
    expect(读().审).toBe(1);
  });
  it("--含写前确认：多写第 10 键", () => {
    expect(跑(写参("a", ["--含写前确认"]), { CONFIRM: "yes" }).status).toBe(0);
    expect(读().m.get("home-paste-confirm-first")).toBe("true");
  });
  it("撤回：改回改前原文，原来没有的删掉，被改过的不动；重复撤回被拒", () => {
    const w = 跑(写参("a"), { CONFIRM: "yes" });
    const 批次 = /批次号：(paid-\d{14}-[0-9a-f]{6})/.exec(w.stdout)![1];
    const db = new DatabaseSync(库);
    db.exec("UPDATE Setting SET value = 'false' WHERE key = 'enterprise.cap.review-card'");
    db.close();
    const 撤 = (n: string) => 跑([库, "--撤回", 批次, "--读日志", path.join(目录, `l${序}a.jsonl`), "--备份", path.join(目录, `b${序}${n}.db`), "--log", path.join(目录, `l${序}${n}.jsonl`)], { CONFIRM: "yes" });
    const r = 撤("r");
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("跳过\treview-card");
    const { m } = 读();
    expect(m.has("guide-agent")).toBe(false);
    expect(m.get("prebrief")).toBe("false"); // 改前原文
    expect(m.get("scene-pack")).toBe("true"); // 本来就开着，没被本批写过，撤回不动
    expect(m.get("review-card")).toBe("false");
    expect(撤("r2").status).toBe(1);
  });
  it("缺 CONFIRM / 缺备份 / 日志已存在 / 不认识的参数：退出码 2，什么都没写", () => {
    expect(跑(写参("a")).status).toBe(2);
    expect(跑([库, "--写入"], { CONFIRM: "yes" }).status).toBe(2);
    expect(跑([库, "--乱写"]).status).toBe(2);
    expect(跑(写参("a"), { CONFIRM: "yes" }).status).toBe(0);
    expect(跑(写参("a"), { CONFIRM: "yes" }).status).toBe(2); // 备份已存在
    expect(existsSync(path.join(目录, `b${序}a.db`))).toBe(true);
    expect(readFileSync(path.join(目录, `l${序}a.jsonl`), "utf8")).not.toContain("feishu");
  });
});
