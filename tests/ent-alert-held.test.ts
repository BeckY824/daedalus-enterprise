/** T-0985：告警被每小时上限挡下的留在状态里，报错停了也在下一小时合并补发一条，不丢、不重复。伪造运行记录 + 注入 fetch 替身，数据都是编的 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

describe("补发排在「已恢复」后面（T-0986）", () => {
  it("已经发过「已恢复」的加一句「现已不再报」；没发过的不加", async () => {
    for (let i = 0; i < 6; i++) 犯(`/编造${i}`, 0);
    await 跑(0);
    // 编造旧先只发过我方，又有第二个人撞上时上限已满：客户群那条留着
    fs.writeFileSync(path.join(目录, "alert-state.json"), JSON.stringify({
      ...状态(),
      alerts: { "R1:TypeError||/编造旧": { 客户: false, 首次: T0, 上次发: T0 } },
      留: { "R1:TypeError||/编造旧": { 名: "同类错误连发", 说: "编造旧那条", 起: T0, 止: T0, 群: ["客户群"] }, "R1:TypeError||/编造没恢复": { 名: "同类错误连发", 说: "编造没恢复那条", 起: T0, 止: T0, 群: ["客户群"] } },
    }));
    犯("/编造零星", 60);
    for (let m = 60; m <= 66; m += 2) await 跑(m);
    const 恢复序 = 收.findIndex((x) => x.文.startsWith("[已恢复]") && x.文.includes("/编造旧"));
    // 编造旧那条等「已恢复」发完才补，和编造没恢复那条分在两次补
    for (let m = 68; m <= 130; m += 2) await 跑(m);
    const 序 = 收.findIndex((x) => x.群 === EVEN && x.文.includes("编造旧那条"));
    expect(恢复序).toBeGreaterThanOrEqual(0);
    expect(序).toBeGreaterThan(恢复序);
    const 行 = 收[序].文.split("\n");
    expect(行[行.findIndex((x) => x.includes("编造旧那条")) + 1]).toContain("现已不再报");
    expect(补发(EVEN).filter((x) => x.文.includes("编造没恢复那条")).map((x) => x.文.includes("现已不再报"))).toEqual([false]);
    不超();
  });

  it("恢复之后又零星出错：不说「现已不再报」", async () => {
    fs.writeFileSync(path.join(目录, "alert-state.json"), JSON.stringify({ heartbeatDay: 北京日(new Date(T0)), 留: { "R1:TypeError||/编造旧": { 名: "同类错误连发", 说: "编造旧那条", 起: T0, 止: T0, 群: ["客户群"], 恢复过: true } } }));
    fs.writeFileSync(path.join(目录, "telemetry", `tel-${北京日(new Date(T0))}.p1.jsonl`), `${JSON.stringify({ t: new Date(T0 + 分).toISOString(), k: "err", src: "server", type: "服务端出错", name: "TypeError", route: "/编造旧", role: "sales", u: "a" })}\n`);
    await 跑(2);
    expect(补发(EVEN)).toHaveLength(1);
    expect(补发(EVEN)[0].文).not.toContain("现已不再报");
  });
});

describe("状态文件坏了（解析不出）（T-0986）", () => {
  const 文件 = () => path.join(目录, "alert-state.json");
  const 另存 = () => fs.readdirSync(目录).filter((x) => x.startsWith("alert-state.json.bad-"));
  const 记 = () => vi.spyOn(console, "error").mockImplementation(() => {});
  afterEach(() => { vi.restoreAllMocks(); });

  it("当本小时已用满：任意一小时每群不超 6 条，原文另存一份，留着的捞回来，下一小时补发", async () => {
    for (let i = 0; i < 9; i++) 犯(`/编造${i}`, 0);
    await 跑(0);
    const 留前 = 状态().留, 半截 = fs.readFileSync(文件(), "utf8").slice(0, -1);
    expect(Object.keys(留前).length).toBeGreaterThan(0);
    fs.writeFileSync(文件(), 半截);
    const 错 = 记(), 条数 = 收.filter((x) => !x.文.startsWith("[心跳]")).length;
    for (let i = 10; i < 16; i++) 犯(`/编造${i}`, 2);
    await 跑(2);
    expect(收.filter((x) => !x.文.startsWith("[心跳]"))).toHaveLength(条数);
    expect(另存()).toHaveLength(1);
    expect(fs.readFileSync(path.join(目录, 另存()[0]), "utf8")).toBe(半截);
    expect(错.mock.calls.flat().join("\n")).toContain("状态文件坏了");
    expect(Object.keys(状态().留)).toEqual(expect.arrayContaining(Object.keys(留前)));
    for (let m = 4; m <= 200; m += 2) await 跑(m);
    for (const 群 of [OURS, EVEN]) for (const 键 of Object.keys(留前).filter((k) => k.startsWith("R1:"))) expect(补发(群).map((x) => x.文).join()).toContain(键.split("|")[2]);
    收 = 收.filter((x) => !x.文.startsWith("[心跳]"));
    不超();
    expect(另存()).toHaveLength(1);
  });

  it.each([["空文件", ""], ["乱码", "\u0000\u0001x"], ["不是对象", "[]"], ["「留」写到一半", '{"sent":[],"留":{"甲":{"名":"a","群":["我方群"],"起":1']])("%s：留着的读不出就如实记日志，照样按用满算；--dry 不另存", async (_, 文) => {
    fs.writeFileSync(文件(), 文);
    const 错 = 记();
    犯("/编造0", 0);
    await 跑(0, { dry: true });
    expect(另存()).toHaveLength(0);
    expect(fs.readFileSync(文件(), "utf8")).toBe(文);
    await 跑(0);
    expect(错.mock.calls.flat().join("\n")).toContain("读不出");
    expect(收.filter((x) => !x.文.startsWith("[心跳]"))).toHaveLength(0);
    expect(另存()).toHaveLength(1);
  });

  it("第一次跑（没有状态文件）照常发，不另存", async () => {
    fs.unlinkSync(文件());
    犯("/编造0", 0);
    await 跑(0);
    expect(收.some((x) => x.文.startsWith("[告警]"))).toBe(true);
    expect(另存()).toHaveLength(0);
  });
});
