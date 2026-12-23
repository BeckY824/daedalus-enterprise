/** T-0985：告警被每小时上限挡下的留在状态里，报错停了也在下一小时合并补发一条，不丢、不重复。伪造运行记录 + 注入 fetch 替身，数据都是编的 */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { 运行 } from "../scripts/ent-alert.mjs";
import { 北京日 } from "./helpers/beijing-date";

const 根 = fs.mkdtempSync(path.join(os.tmpdir(), "crm-ent-alert-held-"));
afterAll(() => fs.rmSync(根, { recursive: true, force: true }));
const OURS = "https://ours.test/hook", EVEN = "https://even.test/hook", 分 = 60_000;
/** 固定时钟：北京上午 10 点；当天的心跳记成发过了 */
const T0 = (20_000 * 24 + 2) * 60 * 分;

let 目录 = "", 序 = 0;
let 收: { 群: string; 文: string; 时: number }[] = [];
let 坏: Record<string, "拒收" | "超时"> = {};
beforeEach(() => {
  目录 = path.join(根, `d${++序}`);
  fs.mkdirSync(path.join(目录, "telemetry"), { recursive: true });
  fs.writeFileSync(path.join(目录, ".alert-env"), `ALERT_WEBHOOK_OURS=${OURS}\nALERT_WEBHOOK_EVEN=${EVEN}\n`);
  fs.writeFileSync(path.join(目录, "alert-state.json"), JSON.stringify({ heartbeatDay: 北京日(new Date(T0)) }));
  收 = []; 坏 = {};
});
/** 编造路由在 T0 后第 m 分钟连错 5 次 */
function 犯(路: string, m: number, 人 = ["a", "b"]) {
  const t = T0 + (m - 1) * 分, 日 = 北京日(new Date(t));
  const 行 = Array.from({ length: 5 }, (_, i) => JSON.stringify({ t: new Date(t + i * 1000).toISOString(), k: "err", src: "server", type: "服务端出错", name: "TypeError", route: 路, role: "sales", u: 人[i % 人.length] }));
  fs.appendFileSync(path.join(目录, "telemetry", `tel-${日}.p1.jsonl`), `${行.join("\n")}\n`);
}
const 跑 = (m: number, 选项: Record<string, unknown> = {}) => 运行({
  目录, 现在: T0 + m * 分, 输出: () => {},
  取: (async (url: string, init?: { body?: string }) => {
    const 怎么 = 坏[url];
    if (怎么 === "拒收") return { ok: false, status: 500, json: async () => ({}) };
    收.push({ 群: url, 文: JSON.parse(String(init?.body)).content.text, 时: m });
    if (怎么 === "超时") throw Object.assign(new Error("timeout"), { name: "TimeoutError" });
    return { ok: true, status: 200, json: async () => ({ code: 0 }) };
  }) as unknown as typeof fetch,
  ...选项,
});
const 补发 = (群: string) => 收.filter((x) => x.群 === 群 && x.文.includes("补发"));
const 状态 = () => JSON.parse(fs.readFileSync(path.join(目录, "alert-state.json"), "utf8"));
/** 任意一小时里每个群收到的都不超过 6 条 */
const 不超 = () => { for (const g of [OURS, EVEN]) for (const a of 收) expect(收.filter((x) => x.群 === g && x.时 >= a.时 && x.时 < a.时 + 60).length).toBeLessThanOrEqual(6); };

describe("超出每小时上限的留到下一小时合并补发", () => {
  it("报错停了也补：两个群各一条、列全挡下的，之后每轮（每轮都是重读状态）不再重复", async () => {
    for (let i = 0; i < 9; i++) 犯(`/编造${i}`, 0);
    await 跑(0);
    const 发过 = 收.filter((x) => x.群 === OURS).map((x) => x.文).join("\n");
    const 挡下 = Array.from({ length: 9 }, (_, i) => `/编造${i}`).filter((路) => !发过.includes(路));
    expect(挡下.length).toBeGreaterThanOrEqual(3);
    for (let m = 2; m < 60; m += 2) await 跑(m);
    expect(补发(OURS)).toHaveLength(0);
    for (let m = 60; m <= 200; m += 2) await 跑(m);
    for (const 群 of [OURS, EVEN]) {
      expect(补发(群)).toHaveLength(1);
      for (const 路 of 挡下) expect(补发(群)[0].文).toContain(路);
    }
    expect(补发(EVEN)[0].文).not.toContain("伦敦");
    expect(状态().留).toEqual({});
    不超();
  });

  it("只发我方的个案被挡下：补发也只到我方群", async () => {
    for (let i = 0; i < 6; i++) 犯(`/编造${i}`, 0);
    await 跑(0);
    犯("/编造个案", 4, ["a"]);
    await 跑(4);
    await 跑(62);
    expect(补发(OURS).map((x) => x.文).join()).toContain("/编造个案");
    expect(收.filter((x) => x.群 === EVEN && x.文.includes("/编造个案"))).toHaveLength(0);
    不超();
  });

  it("补发时一个群拒收：只留那个群，好了再补，另一个群不重复", async () => {
    for (let i = 0; i < 8; i++) 犯(`/编造${i}`, 0);
    await 跑(0);
    坏 = { [EVEN]: "拒收" };
    await 跑(62); await 跑(64);
    expect([补发(OURS).length, 补发(EVEN).length]).toEqual([1, 0]);
    坏 = {};
    await 跑(66); await 跑(68);
    expect([补发(OURS).length, 补发(EVEN).length]).toEqual([1, 1]);
  });

  it("补发超时（说不清收没收到）：一小时内不再试", async () => {
    for (let i = 0; i < 8; i++) 犯(`/编造${i}`, 0);
    await 跑(0);
    坏 = { [OURS]: "超时" };
    for (let m = 62; m < 120; m += 2) await 跑(m);
    expect(补发(OURS)).toHaveLength(1);
  });

  it("挡下的又在报、单独发出去了：不再进合并那条", async () => {
    for (let i = 0; i < 7; i++) 犯(`/编造${i}`, 0);
    await 跑(0);
    const 路们 = Object.values(状态().留 as Record<string, { 说: string }>).map((x) => x.说.match(/\/编造\d/)?.[0]).filter((x): x is string => !!x);
    expect(路们.length).toBeGreaterThan(0);
    for (const 路 of 路们) 犯(路, 62);
    await 跑(62);
    for (let m = 64; m <= 180; m += 2) await 跑(m);
    for (const 路 of 路们) {
      expect(收.filter((x) => x.群 === OURS && x.文.startsWith("[告警]") && x.文.includes(路))).toHaveLength(1);
      expect(补发(OURS).some((x) => x.文.includes(路))).toBe(false);
    }
  });

  it("--dry 不改状态；状态里「留」写坏了当没有", async () => {
    for (let i = 0; i < 8; i++) 犯(`/编造${i}`, 0);
    await 跑(0);
    const 前 = 状态();
    const r = (await 跑(62, { dry: true })) as { 发出: { 内容: string }[] };
    expect(r.发出.some((x) => x.内容.includes("补发"))).toBe(true);
    expect(状态()).toEqual(前);
    fs.writeFileSync(path.join(目录, "alert-state.json"), JSON.stringify({ ...前, 留: { 甲: null, 乙: { 群: "x" } }, 补过: 3 }));
    await 跑(62);
    expect(补发(OURS)).toHaveLength(0);
  });
});
