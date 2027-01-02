import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import yaml from "js-yaml";

// 守门：要真 ffmpeg 的用例在 GitHub 上必须真跑（T-1725）
const ROOT = path.resolve(__dirname, "..");
const 读 = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8");
const 全部用例 = (fs.readdirSync(path.join(ROOT, "tests"), { recursive: true }) as string[]).filter((f) => f.endsWith(".test.ts") && f !== "ci-ffmpeg.test.ts").map((f) => "tests/" + f);
const 引了 = (f: string) => /from "(\.\/|\.\.\/|@\/\.\.\/tests\/)helpers\/ffmpeg"/.test(读(f));

// 假的 sudo / ffmpeg 放在 PATH 里，只验脚本自己的判断，不真装
function 跑脚本(files: string[], 命令: Record<string, string>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ffmpeg-for-"));
  const 记 = path.join(dir, "sudo.log");
  for (const [名, 体] of Object.entries({ grep: 'exec /usr/bin/grep "$@"', sleep: "exit 0", ...命令 }))
    fs.writeFileSync(path.join(dir, 名), `#!/bin/bash\nlog='${记}'\ndir='${dir}'\n${体}\n`, { mode: 0o755 });
  const r = spawnSync("/bin/bash", ["scripts/ci/ffmpeg-for.sh", ...files], { cwd: ROOT, env: { PATH: dir, NODE_ENV: "test" }, encoding: "utf8" });
  const 调了 = fs.existsSync(记) ? fs.readFileSync(记, "utf8") : "";
  fs.rmSync(dir, { recursive: true, force: true });
  return { status: r.status, 出: r.stdout + r.stderr, 调了 };
}

describe("GitHub 上录音用例真跑", () => {
  it("靠 ffmpeg 跳过的用例都从 tests/helpers/ffmpeg 拿判断，没有另写一份的", () => {
    expect(全部用例.filter(引了).length).toBeGreaterThanOrEqual(5);
    expect(全部用例.filter((f) => /(skipIf|runIf)\([^)]*ffmpeg/i.test(读(f)) && !引了(f))).toEqual([]);
    expect(全部用例.filter((f) => /\(\s*"ff(mpeg|probe)",\s*\["-version"\]/.test(读(f)))).toEqual([]);
  });

  it("缺 ffmpeg：GitHub 上引它就报错，本机只是 false", () => {
    const 跑 = (gh: string) =>
      spawnSync(process.execPath, ["--experimental-strip-types", "--no-warnings", "-e", "import(process.argv[1]).then((m) => console.log(m.有ffmpeg))", path.join(ROOT, "tests/helpers/ffmpeg.ts")], {
        env: { PATH: "/nonexistent", GITHUB_ACTIONS: gh, NODE_ENV: "test" },
        encoding: "utf8",
      });
    const 远 = 跑("true");
    expect(远.status).not.toBe(0);
    expect(远.stderr).toContain("录音用例不能跳过");
    expect(跑("").stdout.trim()).toBe("false");
  });

  it("跑单测的每个任务，跑之前都按同一批文件过一遍 ffmpeg-for.sh", () => {
    const 漏: string[] = [];
    let 数 = 0;
    for (const f of fs.readdirSync(path.join(ROOT, ".github/workflows"))) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- 工作流 YAML 结构随意，只在守卫里读
      const wf = yaml.load(读(".github/workflows/" + f)) as { jobs: Record<string, any> };
      for (const [名, job] of Object.entries(wf.jobs)) {
        const 步: string[] = (job.steps ?? []).map((s: { run?: string }) => s.run ?? "");
        const 跑 = 步.findIndex((r) => /unit-lanes\.sh|clock-chunks\.sh|npx vitest run/.test(r));
        if (跑 < 0) continue;
        数++;
        if (!步.slice(0, 跑 + 1).some((r, i) => r.includes("scripts/ci/ffmpeg-for.sh") && (i < 跑 || r.indexOf("ffmpeg-for.sh") < r.indexOf("vitest run")))) 漏.push(`${f}:${名}`);
      }
    }
    expect(数).toBeGreaterThanOrEqual(4);
    expect(漏).toEqual([]);
  });

  const 录音 = "tests/ent-follow-rec-shrink.test.ts";
  const 别的 = "tests/ci-workflow-shards.test.ts";
  const 假装 = 'echo "$*" >> "$log"; case "$*" in *install*) printf "#!/bin/bash\\nexit 0\\n" > "$dir/ffmpeg"; /bin/cp "$dir/ffmpeg" "$dir/ffprobe"; /bin/chmod +x "$dir/ffmpeg" "$dir/ffprobe";; esac';

  it("这批里没有录音用例：什么都不装", () => {
    const r = 跑脚本([别的], { sudo: 假装 });
    expect(r.status).toBe(0);
    expect(r.调了).toBe("");
  });

  it("有录音用例、机器上没有：装 ubuntu 自带的包", () => {
    const r = 跑脚本([别的, 录音], { sudo: 假装 });
    expect(r.status).toBe(0);
    expect(r.调了).toMatch(/apt-get .*install .*ffmpeg/);
  });

  it("装过了不重装", () => {
    const r = 跑脚本([录音], { sudo: 假装, ffmpeg: "exit 0", ffprobe: "exit 0" });
    expect(r.status).toBe(0);
    expect(r.调了).toBe("");
  });

  it("装不上：这一步红，话说清楚", () => {
    const r = 跑脚本([录音], { sudo: 'echo "$*" >> "$log"; exit 100' });
    expect(r.status).toBe(1);
    expect(r.出).toContain("ffmpeg 装不上");
  });
});
