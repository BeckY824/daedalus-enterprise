/**
 * T-0581 审后修复：头注用法行按 data-script-scan.sh 的截法（到两个空格为止）必须含 --ids-out；
 * e1186 续写带 --ids-from 要明确报「续写不比清单」；e1157 缺 --ids-out / --ids-from 在连库之前退出码 2。
 * 路径写全：scripts/ent-t0304-customer-assignway.ts、scripts/ent-e1186-former-creator.ts、scripts/ent-e1157-owner-fix.ts
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const ROOT = path.resolve(__dirname, "..");
let 目录 = "";
beforeAll(() => { 目录 = mkdtempSync(path.join(tmpdir(), "t0581-fix-")); });
afterAll(() => { if (目录) rmSync(目录, { recursive: true, force: true }); });

describe("头注用法行按 scan 的截法解析", () => {
  it.each(["ent-t0304-customer-assignway.ts", "ent-e1186-former-creator.ts", "ent-e1157-owner-fix.ts"])("%s：截到两个空格前仍含 --ids-out", (名) => {
    const 行 = readFileSync(path.join(ROOT, "scripts", 名), "utf8").split("\n").find((l) => /npx tsx .*--dry-run/.test(l));
    expect(行, "头注要有带 --dry-run 的用法行").toBeTruthy();
    const A = 行!.slice(行!.indexOf(`${名} `) + 名.length + 1).split("  ")[0];
    expect(A).toContain("--ids-out");
  });
});

describe("e1186 续写带 --ids-from", () => {
  it("明确报「续写不比清单」（不改续写逻辑）", async () => {
    const 包 = path.join(目录, "e1186.cjs");
    await build({ entryPoints: [path.join(ROOT, "scripts/ent-e1186-former-creator.ts")], bundle: true, platform: "node", format: "cjs", target: "node22", outfile: 包, logLevel: "silent" });
    const 名单 = path.join(目录, "名单.csv");
    writeFileSync(名单, "姓名,待回挂客户数\n甲,1\n");
    const r = spawnSync(process.execPath, ["--no-warnings", 包, path.join(目录, "无此库.db"), "--write", "--续写", "e1186-x-1", "--ids-from", path.join(目录, "x.json"), "--expect-accounts", "1", "--expect-attach", "1", "--核准名单", 名单, "--backup-dir", path.join(目录, "bk"), "--回滚目录", path.join(目录, "rb"), "--basis", "E-1194", "--操作人", "u"], { encoding: "utf8", env: { ...process.env, CONFIRM: "yes" }, timeout: 60_000 });
    expect(`${r.stdout}${r.stderr}`).toContain("续写不比清单");
  });
});

describe("e1157 清单路径在连库之前核", () => {
  const 跑 = (参: string[]) => {
    const 表 = path.join(目录, "确认表.csv");
    writeFileSync(表, "x\n");
    const r = spawnSync(path.join(ROOT, "node_modules/.bin/tsx"), [path.join(ROOT, "scripts/ent-e1157-owner-fix.ts"), 表, "--basis", "E-1157", "--操作人", "u-none", ...参], {
      encoding: "utf8", cwd: ROOT, env: { ...process.env, CRM_ENTERPRISE: "1", DATABASE_URL: `file:${path.join(目录, "不存在.db")}`, CONFIRM: "yes" }, timeout: 120_000,
    });
    return { code: r.status, out: `${r.stdout}${r.stderr}` };
  };
  it("空跑缺 --ids-out → 退出码 2 并点名参数（不连库）", () => {
    const r = 跑(["--dry-run"]);
    expect(r.code, r.out).toBe(2);
    expect(r.out).toContain("--ids-out");
  });
  it("--apply 缺 --ids-from → 退出码 2 并点名参数（不连库）", () => {
    const r = 跑(["--apply"]);
    expect(r.code, r.out).toBe(2);
    expect(r.out).toContain("--ids-from");
  });
});
