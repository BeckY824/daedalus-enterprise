/** hooks/pre-push 烟雾集：功能分支相关用例超过上限交 CI 时先跑 hooks/smoke-tests.txt，只提示、不拦推送；PREPUSH_SMOKE=0 关（12-09）。临时仓库 + 假 npx / node，不真跑。 */
import { describe, it, expect, beforeAll } from "vitest";
import { spawnSync } from "node:child_process";
import { appendFileSync, mkdtempSync, mkdirSync, writeFileSync, copyFileSync, chmodSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const Z = "0".repeat(40);
let S = "";
let 仓 = "";
let 记录 = "";

function 跑(环境: Record<string, string> = {}, 估数 = "999 imports 5", 头 = "") {
  writeFileSync(记录, "");
  writeFileSync(join(仓, "est.txt"), 估数 + "\n");
  const r = spawnSync("sh", ["hooks/pre-push", "ent", "git@example.invalid:x.git"], {
    cwd: 仓,
    input: `refs/heads/feat ${头 || S} refs/heads/feat ${Z}\n`,
    encoding: "utf8",
    env: { ...process.env, PATH: `${join(仓, "bin")}:${process.env.PATH}`, BUSY_CHECK_SKIP: "1", NPX_LOG: 记录, MINI_RECEIPT_DIR: join(仓, "none"), EST_FILE: join(仓, "est.txt"), ...环境 },
  });
  return { ...r, 调用: readFileSync(记录, "utf8"), 输出: `${r.stdout}${r.stderr}` };
}

beforeAll(() => {
  仓 = mkdtempSync(join(tmpdir(), "prepush-smoke-"));
  for (const d of ["hooks", "bin", "tests", "scripts/ci"]) mkdirSync(join(仓, d), { recursive: true });
  for (const f of ["pre-push", "busy-check.sh"]) copyFileSync(join(process.cwd(), "hooks", f), join(仓, "hooks", f));
  writeFileSync(join(仓, "hooks/static-guards.txt"), "# 清单\ntests/g.test.ts\n");
  writeFileSync(join(仓, "hooks/smoke-tests.txt"), "# 烟雾\ntests/s1.test.ts # 理由一\ntests/gone.test.ts # 已删\n");
  writeFileSync(join(仓, "tests/g.test.ts"), "");
  writeFileSync(join(仓, "tests/s1.test.ts"), "");
  记录 = join(仓, "npx.log");
  writeFileSync(join(仓, "bin/npx"), '#!/bin/sh\necho "$*" >> "$NPX_LOG"\ncase "$*" in *s1.test.ts*) exit ${SMOKE_RC:-0};; esac\nexit 0\n');
  // 假 node：count-related 给估数，其余吃掉输入
  // 假 vm_stat：VM_FREE_PAGES 页 free，其余两项 0（页大小 16384；默认 1M 页 = 16GB）
  writeFileSync(join(仓, "bin/vm_stat"), '#!/bin/sh\necho "Mach Virtual Memory Statistics: (page size of 16384 bytes)"\necho "Pages free:                       ${VM_FREE_PAGES:-1000000}."\necho "Pages inactive:                   0."\necho "Pages speculative:                0."\n');
  chmodSync(join(仓, "bin/vm_stat"), 0o755);
  writeFileSync(join(仓, "bin/node"), '#!/bin/sh\ncase "$*" in *count-related*) cat >/dev/null; cat "$EST_FILE";; *) cat >/dev/null;; esac\nexit 0\n');
  chmodSync(join(仓, "bin/npx"), 0o755);
  chmodSync(join(仓, "bin/node"), 0o755);
  const g = (...a: string[]) => spawnSync("git", a, { cwd: 仓, encoding: "utf8" });
  const c = (...a: string[]) => g("-c", "user.name=t", "-c", "user.email=t@example.invalid", ...a);
  g("init", "-q");
  c("add", "-A");
  c("commit", "-q", "-m", "base");
  g("update-ref", "refs/remotes/ent/main", "HEAD");
  writeFileSync(join(仓, "tests/new.test.ts"), "// x\n");
  c("add", "-A");
  c("commit", "-q", "-m", "feat");
  S = g("rev-parse", "HEAD").stdout.trim();
});

describe("pre-push 退回全套的判断", () => {
  const 改后推 = (文件: string) => {
    const g = (...a: string[]) => spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", ...a], { cwd: 仓, encoding: "utf8" });
    appendFileSync(join(仓, 文件), "\n# 改 " + Math.random() + "\n");
    g("add", "-A");
    g("commit", "-q", "-m", "chg");
    const 头 = g("rev-parse", "HEAD").stdout.trim();
    const r = 跑({}, "3 imports 5", 头);
    g("reset", "-q", "--hard", S);
    return r;
  };
  it("改 hooks/ 下清单或辅助脚本：不退回全套", () => {
    for (const f of ["hooks/static-guards.txt", "hooks/count-related.mjs"]) {
      expect(改后推(f).输出, f).not.toContain("照全套跑");
    }
  });
  it("改 hooks/pre-push 本身：退回全套", () => {
    expect(改后推("hooks/pre-push").输出).toContain("照全套跑");
  });
});

describe("pre-push 烟雾集（相关用例超上限时）", () => {
  it("超过上限：先跑烟雾集，绿了打印一行，不存在的文件跳过并说明", () => {
    const r = 跑();
    expect(r.status).toBe(0);
    expect(r.调用).toContain("tests/s1.test.ts");
    expect(r.调用).not.toContain("gone.test.ts");
    expect(r.输出).toContain("烟雾集（1 个");
    expect(r.输出).toContain("tests/gone.test.ts 不存在，跳过");
  });

  it("烟雾集红了：醒目警告但推送照常通过（退出码 0）", () => {
    const r = 跑({ SMOKE_RC: "1" });
    expect(r.status).toBe(0);
    expect(r.输出).toContain("烟雾集红了");
    expect(r.输出).toContain("只提示，不拦推送");
    expect(r.输出).toContain("预推送检查通过");
  });

  it("本机内存紧（free+inactive+speculative < 3GB）：跳过烟雾集并提示，推送照常通过", () => {
    const r = 跑({ VM_FREE_PAGES: "1000" });
    expect(r.status).toBe(0);
    expect(r.调用).not.toContain("tests/s1.test.ts");
    expect(r.输出).toContain("烟雾集跳过：本机空闲内存");
    expect(r.输出).toContain("预推送检查通过");
    // 内存够就照跑
    expect(跑({ VM_FREE_PAGES: "1000000" }).调用).toContain("tests/s1.test.ts");
  });

  it("PREPUSH_SMOKE=0 关闭；相关用例没超上限时也不跑", () => {
    expect(跑({ PREPUSH_SMOKE: "0" }).调用).not.toContain("tests/s1.test.ts");
    expect(跑({}, "3 imports 5").调用).not.toContain("烟雾");
    expect(跑({}, "3 imports 5").输出).not.toContain("烟雾集");
  });

  it("烟雾集清单里的用例都真实存在于仓库（改名删除要同步清单）", () => {
    const 清单 = readFileSync(join(process.cwd(), "hooks/smoke-tests.txt"), "utf8")
      .split("\n").map((l) => l.replace(/\s*#.*$/, "").trim()).filter(Boolean);
    expect(清单.length).toBeGreaterThanOrEqual(25);
    const 缺 = 清单.filter((p) => !existsSync(join(process.cwd(), p)));
    expect(缺).toEqual([]);
    expect(清单.filter((p) => /\.ui\.test\.ts$/.test(p))).toEqual([]);
  });
});
