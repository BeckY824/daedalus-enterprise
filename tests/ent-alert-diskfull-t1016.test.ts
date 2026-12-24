/**
 * T-1016 告警脚本：磁盘写满时服务挂了仍要发；飞书超时（说不清收没收到）隔 60 分钟再试；写不了时不留空临时文件。
 * 磁盘满是假的：写状态临时文件时先建出一个空文件再抛 ENOSPC，和真磁盘满一样。时钟从 1970 起点推，不碰网络。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { 运行 } from "../scripts/ent-alert.mjs";

const OURS = "https://ours.test/hook";
const EVEN = "https://even.test/hook";
const 分 = 60_000, 时 = 60 * 分;
const T0 = 7 * 24 * 时 + 20 * 时 + 10 * 分; // 北京 04:10：离 09:00 心跳还早，也不在整点
let 根 = "", 目录 = "", 收: { url: string; 文: string }[] = [];
let 通 = true, 模式: "ok" | "超时" | "拒收" = "ok", 数据盘满 = false, 临时盘满 = false;

beforeEach(() => {
  根 = fs.mkdtempSync(path.join(os.tmpdir(), "crm-ent-alert-full-"));
  目录 = path.join(根, "data");
  const 临时 = path.join(根, "tmp");
  fs.mkdirSync(path.join(目录, "telemetry"), { recursive: true });
  fs.mkdirSync(临时);
  vi.stubEnv("TMPDIR", 临时);
  配();
  收 = []; 通 = true; 模式 = "ok"; 数据盘满 = false; 临时盘满 = false;
  const 真写 = fs.writeFileSync;
  vi.spyOn(fs, "writeFileSync").mockImplementation(((f: string, ...剩: [string]) => {
    if (String(f).startsWith(临时) ? 临时盘满 : 数据盘满 && String(f).startsWith(目录)) {
      真写(f, "");
      throw Object.assign(new Error("no space"), { code: "ENOSPC" });
    }
    return 真写(f, ...剩);
  }) as typeof fs.writeFileSync);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  fs.rmSync(根, { recursive: true, force: true });
});

const 配 = (多 = "") => fs.writeFileSync(path.join(目录, ".alert-env"), `ALERT_WEBHOOK_OURS=${OURS}\nALERT_WEBHOOK_EVEN=${EVEN}\nALERT_HEALTH_URLS=http://127.0.0.1:3010/api/health\n${多}`);
const 取 = (async (url: string, init?: { body?: string }) => {
  if (url.includes("/api/health")) return { ok: 通, status: 通 ? 200 : 503, json: async () => ({}) };
  收.push({ url, 文: JSON.parse(String(init?.body)).content.text });
  if (模式 === "超时") throw Object.assign(new Error("timeout"), { name: "TimeoutError" });
  return { ok: 模式 === "ok", status: 模式 === "ok" ? 200 : 500, json: async () => ({ code: 0 }) };
}) as unknown as typeof fetch;
/** 从第 起 分钟到第 止 分钟，每 2 分钟跑一轮（每轮都重新读状态） */
const 跑段 = async (起: number, 止: number) => { for (let m = 起; m <= 止; m += 2) await 运行({ 目录, 现在: T0 + m * 分, 取, 输出: () => {} }); };
const 含 = (词: string) => 收.filter((x) => x.文.includes(词));
const 剩临时 = () => [目录, path.join(根, "tmp")].flatMap((d) => fs.readdirSync(d)).filter((f) => /\.tmp\d+$/.test(f));

describe("磁盘写满", () => {
  it("写满以后服务才挂：连着 2 次不通就发，不每轮重发，满 60 分钟补「仍在发生」，通了发恢复；客户群不发", async () => {
    数据盘满 = true;
    await 跑段(0, 0);
    expect(含("状态写不了")).toHaveLength(1);
    通 = false;
    await 跑段(2, 2);
    expect(含("服务挂了")).toHaveLength(0);
    await 跑段(4, 62);
    expect(含("服务挂了")).toHaveLength(1);
    expect(含("仍然不通")).toHaveLength(0);
    await 跑段(64, 66);
    expect(含("仍然不通")).toHaveLength(1);
    通 = true;
    await 跑段(68, 72);
    expect(含("服务探活恢复")).toHaveLength(1);
    expect(含("状态写不了")).toHaveLength(2);
    expect(收.filter((x) => x.url === EVEN)).toHaveLength(0);
  });

  it("写满时发过「服务挂了」，磁盘好了不重发，恢复照报；之后再挂是新告警", async () => {
    数据盘满 = true; 通 = false;
    await 跑段(0, 4);
    expect(含("服务挂了")).toHaveLength(1);
    数据盘满 = false;
    await 跑段(6, 10);
    expect(含("服务挂了")).toHaveLength(1);
    通 = true;
    await 跑段(12, 14);
    expect(含("服务探活恢复")).toHaveLength(1);
    通 = false;
    await 跑段(16, 20);
    expect(含("服务挂了")).toHaveLength(2);
  });

  it("写满时「服务挂了」被拒收：下一轮再发", async () => {
    数据盘满 = true; 通 = false; 模式 = "拒收";
    await 跑段(0, 4);
    收 = []; 模式 = "ok";
    await 跑段(6, 10);
    expect(含("服务挂了")).toHaveLength(1);
    expect(含("状态写不了")).toHaveLength(1);
  });

  it("系统临时目录也写不了：每个整点发，带探活结果，别的时候不发", async () => {
    数据盘满 = true; 临时盘满 = true; 通 = false;
    await 跑段(0, 48); // 04:10 → 04:58
    expect(收).toHaveLength(0);
    await 跑段(50, 108); // 05:00 → 05:58
    expect(收.length).toBeGreaterThanOrEqual(1);
    expect(收.length).toBeLessThanOrEqual(2);
    expect(收[0].文).toContain("状态写不了");
    expect(收[0].文).toContain("127.0.0.1:3010 不通");
  });

  it("写不了时不留空的临时文件", async () => {
    数据盘满 = true;
    await 跑段(0, 4);
    临时盘满 = true;
    await 跑段(6, 10);
    expect(剩临时()).toEqual([]);
  });
});

describe("飞书超时，说不清收没收到：隔 60 分钟再试", () => {
  it.each([["正常", false], ["写满", true]])("服务挂了 / 恢复（磁盘%s）", async (_, 满) => {
    数据盘满 = 满; 通 = false; 模式 = "超时";
    await 跑段(0, 60);
    expect(含("服务挂了")).toHaveLength(1);
    await 跑段(62, 118);
    expect(含("仍然不通")).toHaveLength(1);
    通 = true;
    await 跑段(120, 178);
    expect(含("服务探活恢复")).toHaveLength(1);
    模式 = "ok";
    await 跑段(180, 260);
    expect(含("服务探活恢复")).toHaveLength(2);
    expect(含("状态写不了").length).toBeLessThanOrEqual(5);
  });

  it("恢复那条超时后又挂了：不等 60 分钟，当新告警发", async () => {
    通 = false;
    await 跑段(0, 4);
    通 = true; 模式 = "超时";
    await 跑段(6, 8);
    通 = false; 模式 = "ok";
    await 跑段(10, 14);
    expect(含("服务挂了")).toHaveLength(2);
  });

  it("心跳：超时后 60 分钟内不再发，之后发成就不再发；拒收的下一轮就再发", async () => {
    const 九点 = 290; // 北京 09:00
    模式 = "超时";
    await 跑段(九点, 九点 + 58);
    expect(含("[心跳]")).toHaveLength(1);
    模式 = "拒收";
    await 跑段(九点 + 60, 九点 + 62);
    expect(含("[心跳]")).toHaveLength(3);
    模式 = "ok";
    await 跑段(九点 + 64, 九点 + 200);
    expect(含("[心跳]")).toHaveLength(4);
  });

  it("配置提醒：超时后 60 分钟内不再发", async () => {
    配("ALERT_AT_EVEN=bad\n");
    模式 = "超时";
    await 跑段(0, 58);
    expect(含("配置提醒")).toHaveLength(1);
    模式 = "ok";
    await 跑段(60, 130);
    expect(含("配置提醒")).toHaveLength(2);
  });
});
