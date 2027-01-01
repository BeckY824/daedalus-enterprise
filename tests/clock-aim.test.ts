/** 拨钟定点（T-1294）：只核 scripts/ci/clock-aim.sh 算出来的时刻和填错即退，用固定输入，不动机器的钟。 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const 时 = 3600;
const 天 = 86400;
const 某天零点 = 20000 * 天 - 8 * 时; // 某一天的北京 0 点（UTC 秒）
const 下午三点 = 某天零点 + 15 * 时 + 1234;

const 跑 = (脚本: string, 参数: (string | number)[], 钟点?: string) =>
  spawnSync("bash", [`scripts/ci/${脚本}`, ...参数.map(String)], { encoding: "utf8", env: { ...process.env, CLOCK_HOUR: 钟点 ?? "" } });
const 目标 = (days: number, hour: string, real: number) => Number(跑("clock-aim.sh", [days, hour, real]).stdout.trim());

describe("拨钟定点算时刻", () => {
  it("当天 23 点；当天 7 点可以比现在早", () => {
    expect(目标(0, "23", 下午三点)).toBe(某天零点 + 23 * 时);
    expect(目标(0, "7", 下午三点)).toBe(某天零点 + 7 * 时);
  });
  it("往后 40 天；0 点；带前导零的 08、09", () => {
    expect(目标(40, "0", 下午三点)).toBe(某天零点 + 40 * 天);
    expect(目标(0, "08", 下午三点)).toBe(某天零点 + 8 * 时);
    expect(目标(0, "09", 下午三点)).toBe(某天零点 + 9 * 时);
  });
  it("「那天」按北京日期：UTC 还在前一天时北京已是当天", () => {
    expect(目标(0, "23", 某天零点 + 时)).toBe(某天零点 + 23 * 时);
    expect(目标(0, "23", 某天零点 - 1)).toBe(某天零点 - 时);
  });
  it.each(["24", "-1", "a", "7.5", "123"])("钟点填 %s：报错退出，整批脚本没开跑", (hour) => {
    expect(跑("clock-aim.sh", [0, hour, 下午三点]).status).toBe(1);
    const r = 跑("clock-chunks.sh", [0, "t"], hour);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("0–23");
  });
  it("「月末」不能和钟点并用；钟点留空照旧", () => {
    const r = 跑("clock-chunks.sh", ["月末", "t"], "23");
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("月末");
    expect(跑("clock-chunks.sh", [40, "t"]).status).toBe(0);
  });
  it("流程把钟点传给脚本", () => {
    expect(readFileSync(".github/workflows/clock-trial.yml", "utf8")).toContain("CLOCK_HOUR: ${{ inputs.hour }}");
  });
});
