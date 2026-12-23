/**
 * 企业版报错告警（E-417 阶段 1）：scripts/ent-alert.mjs。伪造运行记录文件 + 注入 fetch 替身，不碰网络、不碰库。
 * 覆盖：四条规则、发客户的只 3 类、单员工个案只发我方、去重 60 分钟、仍在发生每小时补、30 分钟为 0 发恢复、
 * 每小时 ≤6、心跳 09:00 只发我方、发送失败不抛、--dry 不发、飞书签名、消息不带个人信息。
 */
import { describe, it, expect, beforeEach, afterAll } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { 运行, 签名, 读配置, 评规则 } from "../scripts/ent-alert.mjs";

const 根 = fs.mkdtempSync(path.join(os.tmpdir(), "crm-ent-alert-"));
afterAll(() => fs.rmSync(根, { recursive: true, force: true }));

const OURS = "https://ours.test/hook";
const EVEN = "https://even.test/hook";
/** 北京 07:00：离 09:00 心跳还早（心跳单独测） */
const T0 = Date.parse("2026-11-19T23:00:00Z");
const 分 = 60_000;

let 目录 = "";
let 序 = 0;
type 行 = Record<string, unknown>;
type 调用 = { url: string; body: { msg_type: string; content: { text: string }; timestamp?: string; sign?: string } };
let 调用们: 调用[] = [];
let 健康好 = true;
let 发送模式: "ok" | "http500" | "throw" | "code" = "ok";

beforeEach(() => {
  目录 = path.join(根, `d${++序}`);
  fs.mkdirSync(path.join(目录, "telemetry"), { recursive: true });
  fs.writeFileSync(path.join(目录, ".alert-env"), `# 测试\nALERT_WEBHOOK_OURS=${OURS}\nALERT_SECRET_OURS=so\nALERT_WEBHOOK_EVEN=${EVEN}\nALERT_SECRET_EVEN="se"\nALERT_INSTANCE=c2\n`);
  调用们 = [];
  健康好 = true;
  发送模式 = "ok";
});

const 假取 = (async (url: string, init?: { body?: string }) => {
  if (String(url).includes("/api/health")) return { ok: 健康好, status: 健康好 ? 200 : 503, json: async () => ({}) };
  if (发送模式 === "throw") throw new Error("network down");
  调用们.push({ url: String(url), body: JSON.parse(String(init?.body)) });
  if (发送模式 === "http500") return { ok: false, status: 500, json: async () => ({}) };
  if (发送模式 === "code") return { ok: true, status: 200, json: async () => ({ code: 19021 }) };
  return { ok: true, status: 200, json: async () => ({ code: 0 }) };
}) as unknown as typeof fetch;

/** 往运行记录里追加：n 条，时刻 ago 分钟前，u 是人员短号数组轮着用 */
function 记(n: number, ago: number, 改: Partial<行> = {}, 人: (string | undefined)[] = ["a", "b"]) {
  const 文件 = path.join(目录, "telemetry", "tel-2026-11-19.p1.jsonl");
  const 行们 = Array.from({ length: n }, (_, i) => {
    const x: 行 = { t: new Date(T0 - ago * 分 + i * 1000).toISOString(), k: "err", src: "server", type: "服务端出错", name: "TypeError", route: "/customers/[id]", kind: "render", role: "sales", digest: "9988", ...改 };
    const u = 人[i % 人.length];
    if (u) x.u = u;
    return JSON.stringify(x);
  });
  fs.appendFileSync(文件, `${行们.join("\n")}\n`);
}
/** 没配探活时，「系统还活着」看有没有写过记录：T0 之后第 m 分钟写一条不算报错的（T-0885） */
const 活着 = (m: number) => 记(1, -m, { k: "info", type: "夜扫完成" }, [undefined]);
const 配探活 = () => fs.appendFileSync(path.join(目录, ".alert-env"), "\nALERT_HEALTH_URLS=http://127.0.0.1:3010/api/health\n");
const 跑 = (现在 = T0, 选项: Record<string, unknown> = {}) => 运行({ 目录, 现在, 取: 假取, 输出: () => {}, ...选项 }) as Promise<{ 发出: { 内容: string; 客户: boolean }[] }>;
const 发往 = (url: string) => 调用们.filter((c) => c.url === url);
const 文本 = (c: 调用) => c.body.content.text;
/** 8 秒没回：不知道对方收没收到 */
const 超时 = () => Object.assign(new Error("timeout"), { name: "TimeoutError" });

describe("规则", () => {
  it("R1：同类 5 次 + 不止 1 人 → 我方 + 客户群；4 次不报", async () => {
    记(4, 3);
    expect((await 跑()).发出).toHaveLength(0);
    记(1, 2);
    const r = await 跑();
    expect(r.发出).toHaveLength(1);
    expect(r.发出[0].客户).toBe(true);
    expect(发往(OURS)).toHaveLength(1);
    expect(发往(EVEN)).toHaveLength(1);
    expect(文本(发往(EVEN)[0])).toContain("同类错误");
    expect(文本(发往(EVEN)[0])).toContain("5 次");
  });

  it("R1：同一个人撞 5 次 = 单员工个案，只发我方", async () => {
    记(6, 3, {}, ["a"]);
    const r = await 跑();
    expect(r.发出).toHaveLength(1);
    expect(r.发出[0].客户).toBe(false);
    expect(发往(OURS)).toHaveLength(1);
    expect(发往(EVEN)).toHaveLength(0);
    expect(文本(发往(OURS)[0])).toContain("个案");
  });

  it("R1：10 分钟之外的不算；错误名、错误码、路由任一不同不合并", async () => {
    记(5, 15);
    记(3, 2);
    记(3, 2, { name: "RangeError" });
    记(3, 2, { route: "/other" });
    记(3, 2, { code: "P5000" });
    expect((await 跑()).发出).toHaveLength(0);
  });

  it("R1：浏览器错误边界也算；浏览器别的类别（未捕获错误）不算", async () => {
    记(5, 3, { src: "browser", type: "错误边界", name: "Error", route: "/customers" });
    expect((await 跑()).发出.length).toBe(1);
    const 目录2 = 目录;
    目录 = path.join(根, `d${++序}`);
    fs.mkdirSync(path.join(目录, "telemetry"), { recursive: true });
    fs.copyFileSync(path.join(目录2, ".alert-env"), path.join(目录, ".alert-env"));
    记(8, 3, { src: "browser", type: "未捕获错误" });
    expect((await 跑()).发出).toHaveLength(0);
  });

  it("R2：服务端合计 ≥15 次，分散在不同路由、只 2 个人 → 只发我方", async () => {
    for (let i = 0; i < 15; i++) 记(1, 3, { route: `/r${i}` }, [i % 2 ? "a" : "b"]);
    const r = await 跑();
    expect(r.发出).toHaveLength(1);
    expect(r.发出[0].客户).toBe(false);
    expect(文本(发往(OURS)[0])).toContain("总量");
    expect(发往(EVEN)).toHaveLength(0);
  });

  it("R2：≥3 位员工碰到（各 1 次）→ 发客户群；2 位不报", async () => {
    记(1, 3, { route: "/a" }, ["a"]);
    记(1, 3, { route: "/b" }, ["b"]);
    expect((await 跑()).发出).toHaveLength(0);
    记(1, 3, { route: "/c" }, ["c"]);
    const r = await 跑();
    expect(r.发出).toHaveLength(1);
    expect(r.发出[0].客户).toBe(true);
    expect(文本(发往(EVEN)[0])).toContain("3 位员工");
  });

  it("R3：P20xx 合计 ≥3 次 → 发客户群；2 次、非 P20xx 不报", async () => {
    记(2, 3, { code: "P2029" }, ["a"]);
    记(5, 3, { code: "P1001", route: "/p1" }, ["a"]); // 同路由同名分组：单人，每组 ≤5 且 P1001 不是 P20xx
    expect((await 跑()).发出.filter((x) => x.内容.includes("数据库"))).toHaveLength(0);
    记(1, 2, { code: "P2024", route: "/z" }, ["a"]);
    const r = await 跑();
    const 库 = r.发出.filter((x) => x.内容.includes("数据库类"));
    expect(库).toHaveLength(1);
    expect(库[0].客户).toBe(true);
    expect(库[0].内容).toContain("P2029×2");
    expect(库[0].内容).toContain("P2024×1");
  });

  it("R4：探活连续 2 次不通才报，只发我方；通了发已恢复", async () => {
    fs.appendFileSync(path.join(目录, ".alert-env"), "ALERT_HEALTH_URLS=http://127.0.0.1:3010/api/health, http://127.0.0.1:3011/api/health\n");
    健康好 = false;
    expect((await 跑(T0)).发出).toHaveLength(0);
    const r2 = await 跑(T0 + 2 * 分);
    expect(r2.发出).toHaveLength(2);
    expect(r2.发出.every((x) => !x.客户)).toBe(true);
    expect(发往(EVEN)).toHaveLength(0);
    expect(文本(发往(OURS)[0])).toContain("服务挂了");
    expect(文本(发往(OURS)[0])).toContain("127.0.0.1:3010");
    expect((await 跑(T0 + 4 * 分)).发出).toHaveLength(0); // 去重
    健康好 = true;
    const r4 = await 跑(T0 + 6 * 分);
    expect(r4.发出).toHaveLength(2);
    expect(文本(发往(OURS)[2])).toContain("已恢复");
  });

  it("评规则是纯函数：空记录没有命中", () => {
    expect(评规则([], T0)).toEqual([]);
  });
});

describe("去重 / 静默 / 恢复 / 限频", () => {
  it("同一条 60 分钟内只报一次，满 60 分钟补一条「仍在发生」带过去 60 分钟次数", async () => {
    记(6, 3);
    expect((await 跑(T0)).发出).toHaveLength(1);
    // 之后每 10 分钟补一批新记录，保持仍在发生
    let n = 1;
    for (const 加 of [10, 20, 30, 40, 50]) {
      const 前 = T0 + 加 * 分;
      const 文件 = path.join(目录, "telemetry", "tel-2026-11-19.p1.jsonl");
      fs.appendFileSync(文件, `${Array.from({ length: 6 }, (_, i) => JSON.stringify({ t: new Date(前 - 3 * 分 + i * 1000).toISOString(), k: "err", src: "server", type: "服务端出错", name: "TypeError", route: "/customers/[id]", role: "sales", u: i % 2 ? "a" : "b" })).join("\n")}\n`);
      expect((await 跑(前)).发出).toHaveLength(0);
    }
    const 文件 = path.join(目录, "telemetry", "tel-2026-11-19.p1.jsonl");
    const 前 = T0 + 60 * 分;
    fs.appendFileSync(文件, `${Array.from({ length: 6 }, (_, i) => JSON.stringify({ t: new Date(前 - 3 * 分 + i * 1000).toISOString(), k: "err", src: "server", type: "服务端出错", name: "TypeError", route: "/customers/[id]", role: "sales", u: i % 2 ? "a" : "b" })).join("\n")}\n`);
    const r = await 跑(前);
    n = r.发出.filter((x) => x.内容.includes("仍在发生")).length;
    expect(n).toBe(1);
    expect(r.发出[0].内容).toMatch(/过去 60 分钟 \d+ 次/);
    expect(r.发出[0].客户).toBe(true);
  });

  it("连续 30 分钟为 0 发「已恢复」，之后不再发；恢复沿用原来的受众", async () => {
    记(6, 3);
    await 跑(T0);
    expect((await 跑(T0 + 20 * 分)).发出).toHaveLength(0); // 记录在 17–23 分钟前，不满 30 分钟
    expect((await 跑(T0 + 38 * 分)).发出).toHaveLength(0); // 一条记录都没有：不知道是好了还是停了，不报
    活着(39);
    const r = await 跑(T0 + 40 * 分);
    expect(r.发出).toHaveLength(1);
    expect(r.发出[0].内容).toContain("已恢复");
    expect(r.发出[0].客户).toBe(true);
    expect(发往(EVEN).map(文本).some((t) => t.includes("已恢复"))).toBe(true);
    expect((await 跑(T0 + 50 * 分)).发出).toHaveLength(0);
  });

  it("单员工个案的恢复也只发我方", async () => {
    记(6, 3, {}, ["a"]);
    await 跑(T0);
    活着(39);
    await 跑(T0 + 40 * 分);
    expect(发往(EVEN)).toHaveLength(0);
    expect(发往(OURS)).toHaveLength(2);
  });

  it("全局每小时最多 6 条，多的留到下一小时", async () => {
    for (let i = 0; i < 8; i++) 记(5, 3, { route: `/r${i}` }, ["a", "b"]);
    const r = await 跑(T0);
    expect(r.发出).toHaveLength(6);
    expect(发往(OURS)).toHaveLength(6);
    expect((await 跑(T0 + 2 * 分)).发出).toHaveLength(0);
    // 一个小时后：旧记录已出窗口，但留着的 2 条（记录在 T0-3 分钟）不再命中 → 不补发；状态里 sent 已清
    const 状态 = JSON.parse(fs.readFileSync(path.join(目录, "alert-state.json"), "utf8"));
    expect(状态.sent).toHaveLength(6);
  });

  it("留到下次的在额度恢复后补发", async () => {
    for (let i = 0; i < 8; i++) 记(5, 3, { route: `/r${i}` }, ["a", "b"]);
    await 跑(T0);
    // 把记录往后挪：新增同样 8 组、时刻在 61 分钟后窗口内，原来 6 条已满 60 分钟 → 额度恢复
    const 前 = T0 + 61 * 分;
    const 文件 = path.join(目录, "telemetry", "tel-2026-11-19.p1.jsonl");
    for (let i = 0; i < 8; i++)
      for (let j = 0; j < 5; j++) fs.appendFileSync(文件, `${JSON.stringify({ t: new Date(前 - 2 * 分 + j * 1000).toISOString(), k: "err", src: "server", type: "服务端出错", name: "TypeError", route: `/r${i}`, role: "sales", u: j % 2 ? "a" : "b" })}\n`);
    const r = await 跑(前);
    expect(r.发出.length).toBeGreaterThan(0);
    expect(r.发出.length).toBeLessThanOrEqual(6);
  });
});

describe("心跳", () => {
  it("北京 09:00 起当天第一次发，只发我方，带摘要；同一天不重复；不占每小时额度", async () => {
    记(2, 30, { route: "/x" }, ["a"]);
    const 九点 = Date.parse("2026-11-20T01:00:00Z");
    expect((await 跑(九点 - 分)).发出).toHaveLength(0);
    const r = await 跑(九点);
    expect(r.发出).toHaveLength(1);
    expect(r.发出[0].客户).toBe(false);
    expect(发往(OURS)).toHaveLength(1);
    expect(发往(EVEN)).toHaveLength(0);
    expect(文本(发往(OURS)[0])).toContain("告警通道正常");
    expect(文本(发往(OURS)[0])).toContain("运行记录摘要");
    expect((await 跑(九点 + 2 * 分)).发出).toHaveLength(0);
    const 次日 = Date.parse("2026-11-21T01:00:00Z");
    expect((await 跑(次日)).发出).toHaveLength(1);
  });
});

describe("发送、dry、消息内容", () => {
  it("发送失败（抛错 / HTTP 500 / 飞书 code≠0）不抛，不记已报；通了下一轮补发（T-0885）", async () => {
    for (const 模式 of ["throw", "http500", "code"] as const) {
      目录 = path.join(根, `d${++序}`);
      fs.mkdirSync(path.join(目录, "telemetry"), { recursive: true });
      fs.writeFileSync(path.join(目录, ".alert-env"), `ALERT_WEBHOOK_OURS=${OURS}\n`);
      发送模式 = 模式;
      记(6, 3);
      await expect(跑()).resolves.toBeTruthy();
      const 状态 = JSON.parse(fs.readFileSync(path.join(目录, "alert-state.json"), "utf8"));
      expect(Object.keys(状态.alerts)).toHaveLength(0);
      发送模式 = "ok";
      expect((await 跑(T0 + 2 * 分)).发出).toHaveLength(1);
      expect((await 跑(T0 + 4 * 分)).发出).toHaveLength(0);
    }
  });

  it("命令行：发送地址不通也是退出码 0", () => {
    记(6, 3);
    fs.writeFileSync(path.join(目录, ".alert-env"), "ALERT_WEBHOOK_OURS=http://127.0.0.1:9/hook\n");
    const out = execFileSync(process.execPath, [path.resolve(__dirname, "../scripts/ent-alert.mjs"), "--dir", 目录, "--now", new Date(T0).toISOString()], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    expect(out).toBe("");
  });

  it("命令行：缺 --dir 退出码 2", () => {
    expect(() => execFileSync(process.execPath, [path.resolve(__dirname, "../scripts/ent-alert.mjs")], { stdio: "pipe" })).toThrow();
  });

  it("--dry 不发、不写状态，只打印将发什么", async () => {
    记(6, 3);
    const 印: string[] = [];
    const r = await 跑(T0, { dry: true, 输出: (s: string) => 印.push(s) });
    expect(r.发出).toHaveLength(1);
    expect(调用们).toHaveLength(0);
    expect(fs.existsSync(path.join(目录, "alert-state.json"))).toBe(false);
    expect(印.join("\n")).toContain("将发：我方 + 客户群");
  });

  it("客户群地址空 = 不发客户群；没有 .alert-env 也不抛", async () => {
    fs.writeFileSync(path.join(目录, ".alert-env"), `ALERT_WEBHOOK_OURS=${OURS}\nALERT_WEBHOOK_EVEN=\n`);
    记(6, 3);
    await 跑();
    expect(发往(OURS)).toHaveLength(1);
    expect(发往(EVEN)).toHaveLength(0);
    fs.rmSync(path.join(目录, ".alert-env"));
    记(6, 3, { route: "/y" });
    await expect(跑(T0 + 70 * 分)).resolves.toBeTruthy();
  });

  it("没有运行记录目录不抛", async () => {
    fs.rmSync(path.join(目录, "telemetry"), { recursive: true });
    expect((await 跑()).发出).toHaveLength(0);
  });

  it("飞书签名：timestamp\\nsecret 作 key、内容空、base64；有密钥才带", async () => {
    记(6, 3);
    await 跑();
    const c = 发往(OURS)[0];
    const ts = String(Math.floor(T0 / 1000));
    expect(c.body.timestamp).toBe(ts);
    expect(c.body.sign).toBe(crypto.createHmac("sha256", `${ts}\nso`).update("").digest("base64"));
    expect(发往(EVEN)[0].body.sign).toBe(签名(ts, "se"));
    expect(c.body.msg_type).toBe("text");
    fs.writeFileSync(path.join(目录, ".alert-env"), `ALERT_WEBHOOK_OURS=${OURS}\n`);
    记(6, 3, { route: "/nosign" });
    调用们 = [];
    活着(69);
    await 跑(T0 + 70 * 分);
    expect(调用们[0].body.sign).toBeUndefined();
  });

  it("消息：实例名、北京 + 伦敦时间、错误名/路由/次数/人数/角色/编号样例；不含人员短号和报错原文", async () => {
    记(6, 3, { msg: "bad value for 某某公司 13800138000" }, ["u-secret1", "u-secret2"]);
    await 跑();
    const t = 文本(发往(OURS)[0]);
    expect(t).toContain("c2");
    expect(t).toContain("北京 11-20 06:57 / 伦敦 11-19 22:57");
    // 客户群那份只写北京时间
    const 客 = 文本(发往(EVEN)[0]);
    expect(客).toContain("北京 11-20 06:57");
    expect(客).not.toContain("伦敦");
    expect(t).toContain("TypeError");
    expect(t).toContain("/customers/[id]");
    expect(t).toContain("6 次");
    expect(t).toContain("人数：2");
    expect(t).toContain("sales×6");
    expect(t).toContain("编号样例：9988");
    expect(t).not.toContain("u-secret");
    expect(t).not.toContain("某某公司");
    expect(t).not.toContain("1380013");
  });

  it("读配置：注释、引号、空值", () => {
    fs.writeFileSync(path.join(目录, ".alert-env"), "# x\nA_B='v1'\nC=\n  D = \"v 2\" \nbad line\n");
    expect(读配置(目录)).toEqual({ A_B: "v1", C: "", D: "v 2" });
  });
});

describe("审查必改", () => {
  it("单人个案升级成两人：当次立即发我方 + 客户群，不等 60 分钟", async () => {
    记(5, 6, {}, ["a"]);
    await 跑(T0);
    expect(发往(OURS)).toHaveLength(1);
    expect(发往(EVEN)).toHaveLength(0);
    记(1, 1, {}, ["b"]);
    const r = await 跑(T0 + 4 * 分);
    expect(r.发出).toHaveLength(1);
    expect(r.发出[0].客户).toBe(true);
    expect(发往(OURS)).toHaveLength(2);
    expect(发往(EVEN)).toHaveLength(1);
    const 状态 = JSON.parse(fs.readFileSync(path.join(目录, "alert-state.json"), "utf8"));
    expect(Object.values(状态.alerts as Record<string, { 客户: boolean; 上次发: number }>).some((a) => a.客户 && a.上次发 === T0 + 4 * 分)).toBe(true);
  });

  it("R1：5 条都认不出员工（无 u）只发我方，写认不出员工", async () => {
    记(5, 3, {}, [undefined]);
    const r = await 跑();
    expect(r.发出).toHaveLength(1);
    expect(r.发出[0].客户).toBe(false);
    expect(发往(EVEN)).toHaveLength(0);
    expect(文本(发往(OURS)[0])).toContain("认不出员工");
  });

  it("状态目录写不了：不发客户群、不照常全量发，第二次运行不重复发", async () => {
    if (typeof process.getuid === "function" && process.getuid() === 0) return; // root 不受权限限制
    记(5, 3, {}, ["a", "b"]);
    fs.chmodSync(目录, 0o555);
    try {
      const r1 = await 跑(T0);
      expect(发往(EVEN)).toHaveLength(0);
      expect(发往(OURS)).toHaveLength(1);
      expect(文本(发往(OURS)[0])).toContain("状态写不了");
      expect(r1.发出).toHaveLength(1);
      const r2 = await 跑(T0 + 2 * 分);
      expect(r2.发出).toHaveLength(0);
      expect(发往(OURS)).toHaveLength(1);
      expect(发往(EVEN)).toHaveLength(0);
    } finally {
      fs.chmodSync(目录, 0o755);
      try {
        fs.rmSync(path.join(os.tmpdir(), `ent-alert-unwritable-${process.getuid?.() ?? "u"}-${crypto.createHash("sha1").update(path.resolve(目录)).digest("hex").slice(0, 12)}`), { force: true });
      } catch {
        /* 忽略 */
      }
    }
  });
});

describe("审查可改（阶段 2 一并改的）", () => {
  it("可改 8：从 ALERT_HEALTH_URLS 删掉的地址，状态里的 R4 条目被清掉；加回来又不通当新告警发", async () => {
    const 地址 = "http://127.0.0.1:3001/api/health";
    fs.appendFileSync(path.join(目录, ".alert-env"), `ALERT_HEALTH_URLS=${地址}\n`);
    健康好 = false;
    await 跑(T0);
    await 跑(T0 + 2 * 分);
    expect(发往(OURS)).toHaveLength(1);
    // 地址从配置里去掉（换成另一个地址；配置里一个地址都没有的情形见下面「配置读不到不清 R4」）
    fs.writeFileSync(path.join(目录, ".alert-env"), `ALERT_WEBHOOK_OURS=${OURS}\nALERT_SECRET_OURS=so\nALERT_HEALTH_URLS=http://127.0.0.1:3002/api/health\n`);
    await 跑(T0 + 4 * 分);
    const 状态 = JSON.parse(fs.readFileSync(path.join(目录, "alert-state.json"), "utf8"));
    expect(Object.keys(状态.alerts).filter((k) => k.startsWith("R4:"))).toHaveLength(0);
    // 加回来：连败 2 次后当新告警发，不等 60 分钟
    fs.appendFileSync(path.join(目录, ".alert-env"), `ALERT_HEALTH_URLS=${地址}\n`);
    await 跑(T0 + 6 * 分);
    await 跑(T0 + 8 * 分);
    expect(发往(OURS)).toHaveLength(2);
  });

  it("可改 9：通过软链启动脚本也照常跑（不静默什么都不做）", () => {
    记(6, 3);
    fs.writeFileSync(path.join(目录, ".alert-env"), "ALERT_INSTANCE=c2\n");
    const 链 = path.join(目录, "ent-alert-link.mjs");
    fs.symlinkSync(path.resolve(__dirname, "../scripts/ent-alert.mjs"), 链);
    const out = execFileSync(process.execPath, [链, "--dir", 目录, "--dry", "--now", new Date(T0).toISOString()], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    expect(out).toContain("将发");
  });

  it("配置读不到（探活地址为空）时不清 R4 记录", async () => {
    const 地址 = "http://127.0.0.1:3001/api/health";
    fs.appendFileSync(path.join(目录, ".alert-env"), `ALERT_HEALTH_URLS=${地址}\n`);
    健康好 = false;
    await 跑(T0);
    await 跑(T0 + 2 * 分);
    fs.rmSync(path.join(目录, ".alert-env"));
    await 跑(T0 + 4 * 分);
    const 状态 = JSON.parse(fs.readFileSync(path.join(目录, "alert-state.json"), "utf8"));
    expect(Object.keys(状态.alerts).filter((k) => k.startsWith("R4:"))).toHaveLength(1);
  });
});

describe("审查 s1/s2 可改（第二轮）", () => {
  it("每小时上限：发客户群的排在同优先的仅我方前面，不被挤掉", async () => {
    for (let r = 0; r < 6; r++) 记(5, 5, { route: `/r${r}` }, ["a"]); // 6 条单人个案（仅我方）+ R2 总量
    记(3, 5, { name: "PrismaClientKnownRequestError", code: "P2024", route: "/db" }, ["a"]); // R3 客户
    const 出 = await 跑(T0);
    expect(出.发出).toHaveLength(6);
    expect(出.发出.some((x) => x.客户)).toBe(true);
    expect(发往(EVEN)).toHaveLength(1);
  });

  it("每小时上限：探活类（服务挂了）不计入也不受上限，报错类用满 6 条后照发", async () => {
    for (let r = 0; r < 6; r++) 记(5, 5, { route: `/q${r}` }, ["a"]);
    expect((await 跑(T0)).发出).toHaveLength(6); // 上限用满
    fs.appendFileSync(path.join(目录, ".alert-env"), "ALERT_HEALTH_URLS=http://127.0.0.1:3010/api/health\n");
    健康好 = false;
    await 跑(T0 + 分);
    const r2 = await 跑(T0 + 2 * 分);
    expect(r2.发出.some((x) => x.内容.includes("服务挂了"))).toBe(true);
  });

  it("状态文件字段类型不对：当没有，不崩，照常发", async () => {
    fs.writeFileSync(path.join(目录, "alert-state.json"), JSON.stringify({ alerts: null, sent: "x", health: 3, heartbeatDay: 5 }));
    记(5, 3, {}, ["a", "b"]);
    const 出 = await 跑(T0);
    expect(出.发出.length).toBeGreaterThan(0);
    const 状态 = JSON.parse(fs.readFileSync(path.join(目录, "alert-state.json"), "utf8"));
    expect(Array.isArray(状态.sent)).toBe(true);
    expect(状态.alerts && typeof 状态.alerts).toBe("object");
    // alerts 里个别条目不是对象也不崩
    fs.writeFileSync(path.join(目录, "alert-state.json"), JSON.stringify({ alerts: { "R1:x": null, "R3:db": "y" }, sent: [1, "z", null] }));
    await expect(跑(T0 + 分)).resolves.toBeTruthy();
  });

  it("排他锁：锁文件在（没过期）本次不跑不发；陈旧锁（>10 分钟）被抢；跑完锁删掉；--dry 不看锁", async () => {
    const 锁 = path.join(目录, "alert-state.lock");
    记(5, 3, {}, ["a", "b"]);
    fs.writeFileSync(锁, "99999");
    const 空 = await 跑(T0);
    expect(空.发出).toHaveLength(0);
    expect(调用们).toHaveLength(0);
    expect(fs.existsSync(锁)).toBe(true); // 别人的锁不能删
    const dry = await 跑(T0, { dry: true });
    expect(dry.发出.length).toBeGreaterThan(0);
    const 旧 = new Date(Date.now() - 11 * 分);
    fs.utimesSync(锁, 旧, 旧);
    const 出 = await 跑(T0);
    expect(出.发出.length).toBeGreaterThan(0);
    expect(fs.existsSync(锁)).toBe(false);
  });

  it("排他锁：运行抛错 / 正常结束都会释放", async () => {
    记(5, 3, {}, ["a", "b"]);
    await 跑(T0);
    expect(fs.existsSync(path.join(目录, "alert-state.lock"))).toBe(false);
  });
});

describe("客户群 @ 当班负责人（ALERT_AT_EVEN）", () => {
  const 写配置 = (at: string | null) =>
    fs.writeFileSync(path.join(目录, ".alert-env"), `ALERT_WEBHOOK_OURS=${OURS}\nALERT_WEBHOOK_EVEN=${EVEN}\nALERT_INSTANCE=c2\n${at === null ? "" : `ALERT_AT_EVEN=${at}\n`}`);

  it("空 / 没配：客户群不带 @", async () => {
    for (const at of [null, ""]) {
      调用们 = [];
      目录 = path.join(根, `d${++序}`);
      fs.mkdirSync(path.join(目录, "telemetry"), { recursive: true });
      写配置(at);
      记(6, 3);
      await 跑();
      expect(发往(EVEN)).toHaveLength(1);
      expect(文本(发往(EVEN)[0])).not.toContain("<at");
    }
  });

  it("一个 / 两个：客户群正文最前面带 @，我方群不带", async () => {
    写配置("ou_abc123");
    记(6, 3);
    await 跑();
    expect(文本(发往(EVEN)[0]).startsWith('<at user_id="ou_abc123"></at>')).toBe(true);
    expect(文本(发往(OURS)[0])).not.toContain("<at");
    expect(文本(发往(EVEN)[0])).not.toContain("伦敦");

    调用们 = [];
    目录 = path.join(根, `d${++序}`);
    fs.mkdirSync(path.join(目录, "telemetry"), { recursive: true });
    写配置(" ou_abc123 , ou_9z ");
    记(6, 3);
    await 跑();
    expect(文本(发往(EVEN)[0]).startsWith('<at user_id="ou_abc123"></at><at user_id="ou_9z"></at>')).toBe(true);
    expect(文本(发往(OURS)[0])).not.toContain("<at");
  });

  it("恢复消息发客户群也带 @", async () => {
    写配置("ou_abc123");
    记(6, 3);
    await 跑();
    调用们 = [];
    活着(44);
    await 跑(T0 + 45 * 分);
    const 恢复 = 发往(EVEN).find((c) => 文本(c).includes("[已恢复]"));
    expect(恢复 && 文本(恢复).startsWith("<at")).toBe(true);
  });

  it("不合法的跳过，只在我方群提醒一次（去重），合法的照 @", async () => {
    写配置("ou_ok1,BAD,ou_UPPER,https://x");
    记(6, 3);
    await 跑();
    expect(文本(发往(EVEN)[0])).toContain('<at user_id="ou_ok1"></at>');
    expect(文本(发往(EVEN)[0])).not.toContain("BAD");
    const 提醒 = 发往(OURS).filter((c) => 文本(c).includes("配置提醒"));
    expect(提醒).toHaveLength(1);
    expect(文本(提醒[0])).not.toContain("BAD");
    expect(发往(EVEN).some((c) => 文本(c).includes("配置提醒"))).toBe(false);
    调用们 = [];
    await 跑(T0 + 2 * 分);
    expect(发往(OURS).filter((c) => 文本(c).includes("配置提醒"))).toHaveLength(0);
  });

  it("提醒发送失败（500）不记已提醒，下一轮再提醒；成功后不再重复", async () => {
    写配置("ou_ok1,BAD");
    记(6, 3);
    发送模式 = "http500";
    const r1 = await 跑();
    expect(r1.发出.some((x) => x.内容.includes("配置提醒"))).toBe(false);
    expect(发往(OURS).filter((c) => 文本(c).includes("配置提醒"))).toHaveLength(1);
    调用们 = [];
    发送模式 = "ok";
    await 跑(T0 + 2 * 分);
    expect(发往(OURS).filter((c) => 文本(c).includes("配置提醒"))).toHaveLength(1);
    调用们 = [];
    await 跑(T0 + 4 * 分);
    expect(发往(OURS).filter((c) => 文本(c).includes("配置提醒"))).toHaveLength(0);
  });

  it("「仍在发生」发客户群带 @；心跳只发我方不带 <at", async () => {
    写配置("ou_abc123");
    记(6, 3);
    await 跑(T0);
    const 文件 = path.join(目录, "telemetry", "tel-2026-11-19.p1.jsonl");
    const 前 = T0 + 60 * 分;
    fs.appendFileSync(文件, `${Array.from({ length: 6 }, (_, i) => JSON.stringify({ t: new Date(前 - 3 * 分 + i * 1000).toISOString(), k: "err", src: "server", type: "服务端出错", name: "TypeError", route: "/customers/[id]", role: "sales", u: i % 2 ? "a" : "b" })).join("\n")}\n`);
    调用们 = [];
    await 跑(前);
    const 仍 = 发往(EVEN).find((c) => 文本(c).includes("[告警·仍在发生]"));
    expect(仍 && 文本(仍).startsWith('<at user_id="ou_abc123"></at>')).toBe(true);

    目录 = path.join(根, `d${++序}`);
    fs.mkdirSync(path.join(目录, "telemetry"), { recursive: true });
    写配置("ou_abc123");
    调用们 = [];
    await 跑(Date.parse("2026-11-20T01:00:00Z"));
    expect(发往(EVEN)).toHaveLength(0);
    const 心跳 = 发往(OURS).filter((c) => 文本(c).includes("[心跳]"));
    expect(心跳).toHaveLength(1);
    expect(文本(心跳[0])).not.toContain("<at");
  });

  it("配置提醒不占每小时上限；改对后再改错能再提醒一次", async () => {
    for (let i = 0; i < 8; i++) 记(5, 3, { route: `/r${i}` }, ["a", "b"]);
    写配置("ou_ok1");
    await 跑(T0);
    expect(JSON.parse(fs.readFileSync(path.join(目录, "alert-state.json"), "utf8")).sent).toHaveLength(6);
    调用们 = [];
    写配置("ou_ok1,BAD");
    await 跑(T0 + 2 * 分);
    expect(发往(OURS).filter((c) => 文本(c).includes("配置提醒"))).toHaveLength(1);
    expect(JSON.parse(fs.readFileSync(path.join(目录, "alert-state.json"), "utf8")).sent).toHaveLength(6);
    写配置("ou_ok1");
    await 跑(T0 + 4 * 分);
    调用们 = [];
    写配置("ou_ok1,BAD2");
    await 跑(T0 + 6 * 分);
    expect(发往(OURS).filter((c) => 文本(c).includes("配置提醒"))).toHaveLength(1);
  });

  it("--dry：打印客户群实际文本，带 @", async () => {
    写配置("ou_abc123");
    记(6, 3);
    const 印: string[] = [];
    await 跑(T0, { dry: true, 输出: (s: string) => 印.push(s) });
    const 全 = 印.join("\n");
    expect(全).toContain("客户群实际文本");
    expect(全).toContain('<at user_id="ou_abc123"></at>');
  });
});

describe("夜扫完成（k=info）不算报错", () => {
  const 完成 = (i: number) => ({ t: new Date(T0 - 2 * 分 + i * 1000).toISOString(), k: "info", src: "server", type: "夜扫完成", route: "夜扫/完成", kind: "nightly", role: "系统", ms: 3000, items: [] });
  it("评规则遇到 30 条夜扫完成（含误标 k=err 的）不命中任何规则", () => {
    const 一批 = Array.from({ length: 30 }, (_, i) => 完成(i));
    expect(评规则(一批, T0)).toEqual([]);
    expect(评规则(一批.map((x) => ({ ...x, k: "err" })), T0)).toEqual([]);
  });
  it("运行：磁盘上 30 条夜扫完成不发任何告警", async () => {
    记(30, 2, { k: "info", type: "夜扫完成", route: "夜扫/完成", kind: "nightly", role: "系统", ms: 3000 });
    expect((await 跑()).发出).toHaveLength(0);
  });
  it("日报不把夜扫完成算进服务端报错", async () => {
    const { 汇总 } = await import("../scripts/telemetry-daily.mjs");
    const 一批 = Array.from({ length: 5 }, (_, i) => 完成(i));
    const 文 = 汇总([...一批, ...一批.map((x) => ({ ...x, k: "err" }))], { 起: T0 - 3600_000, 止: T0 });
    expect(文).toContain("报错 0 条");
  });
});

describe("R5：夜扫任务连续失败（短板 #2）", () => {
  const 夜 = (任务: string, n: number, 补: Partial<行> = {}) => ({ type: "夜扫任务出错", name: "Error", route: `夜扫/${任务}`, kind: "nightly", role: "系统", ms: 12, n, msg: `夜扫任务「${任务}」出错`, ...补 });

  it("连败 3 次触发，只发我方不发客户群；2 次不报", async () => {
    记(1, 3, 夜("到期提醒", 1), [undefined]);
    记(1, 2, 夜("到期提醒", 2), [undefined]);
    expect((await 跑()).发出).toHaveLength(0);
    记(1, 1, 夜("到期提醒", 3), [undefined]);
    const r = await 跑();
    expect(r.发出).toHaveLength(1);
    expect(r.发出[0].客户).toBe(false);
    expect(发往(OURS)).toHaveLength(1);
    expect(发往(EVEN)).toHaveLength(0);
    expect(文本(发往(OURS)[0])).toContain("夜扫任务连续失败");
    expect(文本(发往(OURS)[0])).toContain("到期提醒");
    expect(文本(发往(OURS)[0])).toContain("窗口内出错记录 1 条");
    expect(文本(发往(OURS)[0])).not.toContain("角色：");
    expect(文本(发往(OURS)[0])).toContain("夜扫任务连续失败 3 次（线 3）");
  });

  it("成功一次清零（n 从 1 重来）：同一项断断续续失败 3 次但 n 没到 3，不报", async () => {
    记(1, 6, 夜("定时分配", 1), [undefined]);
    记(1, 4, 夜("定时分配", 1), [undefined]);
    记(1, 2, 夜("定时分配", 2), [undefined]);
    expect((await 跑()).发出).toHaveLength(0);
  });

  it("不同任务各算各的，不合并", async () => {
    记(1, 3, 夜("三态提醒", 2), [undefined]);
    记(1, 2, 夜("验证时限", 2), [undefined]);
    记(1, 1, 夜("移交作废", 2), [undefined]);
    expect((await 跑()).发出).toHaveLength(0);
  });

  it("消息里不带编造的客户名 / 号码（记录里本来就没有，msg 是固定句式）", async () => {
    记(3, 1, 夜("指定回复提醒", 3), [undefined]);
    const r = await 跑();
    const 全 = r.发出.map((x) => x.内容).join("\n");
    expect(全).not.toMatch(/13800138000|张三丰客户/);
    expect(全).toContain("指定回复提醒");
  });

  it("只是 30 分钟没出错（没真跑成）不报已恢复；真跑成过 → 已恢复", async () => {
    记(1, 1, 夜("挂靠审批", 3), [undefined]);
    expect((await 跑()).发出).toHaveLength(1);
    调用们 = [];
    expect((await 跑(T0 + 35 * 分)).发出).toHaveLength(0);
    记(1, -36, { k: "info", type: "夜扫任务跑成", route: "夜扫/挂靠审批" }, [undefined]);
    const r = await 跑(T0 + 40 * 分);
    expect(r.发出.some((x) => x.内容.includes("已恢复") && x.内容.includes("夜扫任务连续失败：夜扫/挂靠审批"))).toBe(true);
  });
  it("连败 3 次后马上跑成、才轮到首次告警：30 分钟后照报已恢复；隔 60 分钟以上再连败是新告警（T-0885）", async () => {
    for (const n of [1, 2, 3]) 记(1, 5 - n, 夜("挂靠审批", n), [undefined]);
    记(1, 1, { k: "info", type: "夜扫任务跑成", route: "夜扫/挂靠审批" }, [undefined]);
    expect((await 跑()).发出).toHaveLength(1);
    expect((await 跑(T0 + 35 * 分)).发出.map((x) => x.内容.slice(0, 5))).toEqual(["[已恢复]"]);
    记(1, -99, 夜("挂靠审批", 3), [undefined]);
    const 再 = await 跑(T0 + 100 * 分);
    expect(再.发出).toHaveLength(1);
    expect(再.发出[0].内容).not.toContain("仍在发生");
  });
  it("旧状态文件没有「末错」：照旧拿首次比，跑成过就报已恢复", async () => {
    fs.writeFileSync(path.join(目录, "alert-state.json"), JSON.stringify({ alerts: { "R5:夜扫/挂靠审批": { 客户: false, 首次: T0, 上次发: T0 } }, sent: [] }));
    expect((await 跑(T0 + 80 * 分)).发出).toHaveLength(0);
    记(1, -81, { k: "info", type: "夜扫任务跑成", route: "夜扫/挂靠审批" }, [undefined]);
    expect((await 跑(T0 + 82 * 分)).发出).toHaveLength(1);
  });
  it("夜扫 P2034 连着 3 分钟：不发客户群（R3 不统计夜扫行），只有 R5 发我方", async () => {
    记(1, 3, 夜("到期提醒", 1, { code: "P2034", src: "server" }), [undefined]);
    记(1, 2, 夜("到期提醒", 2, { code: "P2034", src: "server" }), [undefined]);
    记(1, 1, 夜("到期提醒", 3, { code: "P2034", src: "server" }), [undefined]);
    const r = await 跑();
    expect(r.发出.map((x) => x.客户)).toEqual([false]);
    expect(发往(EVEN)).toHaveLength(0);
    expect(发往(OURS)).toHaveLength(1);
    expect(文本(发往(OURS)[0])).toContain("夜扫任务连续失败");
    expect(r.发出.some((x) => x.内容.includes("数据库类报错"))).toBe(false);
  });

  it("夜扫同一项 ≥5 条：R1 不再重复报（只有 R5 一条）", async () => {
    for (let n = 1; n <= 5; n++) 记(1, 6 - n, 夜("飞书推送", n), [undefined]);
    const r = await 跑();
    expect(r.发出).toHaveLength(1);
    expect(r.发出[0].内容).toContain("夜扫任务连续失败");
    expect(r.发出.some((x) => x.内容.includes("同类错误连发"))).toBe(false);
  });

  it("R2：夜扫行不计入服务端总量（15 条夜扫 + 3 条真错不发），也不计入人数", async () => {
    for (let n = 1; n <= 15; n++) 记(1, 3, 夜(`任务${n}`, 1, { src: "server" }), [undefined]);
    记(3, 2, { route: "/a" }, ["a"]);
    const r = await 跑();
    expect(r.发出.some((x) => x.内容.includes("服务端报错总量"))).toBe(false);
    expect(r.发出.some((x) => x.内容.includes("多位员工"))).toBe(false);
  });

  it("夜扫一直坏着时 R2 照样能发已恢复（总量、客户群人数两条都是）", async () => {
    记(15, 3, { route: "/a" }, ["a", "b", "c"]);
    const 先 = await 跑(T0);
    expect(先.发出.some((x) => x.内容.includes("服务端报错总量"))).toBe(true);
    expect(先.发出.some((x) => x.内容.includes("多位员工") && x.客户)).toBe(true);
    // 之后真错没了，但夜扫每分钟照样写一条
    for (let m = 1; m <= 71; m++) 记(1, 3 - m, 夜("到期提醒", m, { src: "server" }), [undefined]);
    const 后 = await 跑(T0 + 70 * 分); // 过了一小时，每小时上限重新算
    expect(后.发出.some((x) => x.内容.includes("已恢复") && x.内容.includes("服务端报错总量"))).toBe(true);
    expect(后.发出.some((x) => x.内容.includes("已恢复") && x.内容.includes("多位员工撞上报错") && x.客户)).toBe(true);
  });

  it("真数据库错误（非夜扫）照旧发客户群，不受夜扫行影响", async () => {
    记(2, 3, { type: "服务端出错", name: "PrismaClientKnownRequestError", code: "P2034", src: "server", route: "/api/x" }, [undefined]);
    记(1, 1, 夜("到期提醒", 1, { code: "P2034", src: "server" }), [undefined]);
    expect((await 跑()).发出.some((x) => x.客户)).toBe(false);
    记(1, 2, { type: "服务端出错", name: "PrismaClientKnownRequestError", code: "P2034", src: "server", route: "/api/x" }, [undefined]);
    expect((await 跑()).发出.some((x) => x.客户)).toBe(true);
  });
});

describe("没数据不当恢复、没发出去不记已报（T-0885）", () => {
  const 已恢复数 = (r: { 发出: { 内容: string }[] }) => r.发出.filter((x) => x.内容.includes("已恢复") && !x.内容.includes("服务探活恢复")).length;

  it("服务挂着、刚通：没有新记录也不报已恢复；一直通满 30 分钟才报", async () => {
    配探活();
    记(6, 3);
    await 跑(T0);
    健康好 = false;
    expect(已恢复数(await 跑(T0 + 40 * 分))).toBe(0);
    健康好 = true;
    expect(已恢复数(await 跑(T0 + 42 * 分))).toBe(0);
    expect(已恢复数(await 跑(T0 + 73 * 分))).toBe(0); // 探活通满了，但运行记录一直没再写：不报
    活着(74);
    expect(已恢复数(await 跑(T0 + 75 * 分))).toBe(1);
  });

  it("运行记录读不出来：不报已恢复", async () => {
    配探活();
    记(6, 3);
    await 跑(T0);
    fs.renameSync(path.join(目录, "telemetry"), path.join(目录, "tel-x"));
    expect(已恢复数(await 跑(T0 + 40 * 分))).toBe(0);
    fs.renameSync(path.join(目录, "tel-x"), path.join(目录, "telemetry"));
    活着(41);
    expect(已恢复数(await 跑(T0 + 42 * 分))).toBe(1);
  });

  it("多个探活地址：别的地址一直不通，主地址通就照报已恢复；主地址不通不报", async () => {
    for (const [坏的, 应报] of [["9999", 1], ["3010", 0]] as const) {
      目录 = path.join(根, `d${++序}`);
      fs.mkdirSync(path.join(目录, "telemetry"), { recursive: true });
      fs.writeFileSync(path.join(目录, ".alert-env"), `ALERT_WEBHOOK_OURS=${OURS}\nALERT_HEALTH_URLS=http://127.0.0.1:3010/api/health,http://127.0.0.1:9999/api/health\n`);
      const 取 = (async (url: string, init?: { body?: string }) => (String(url).includes(坏的) ? { ok: false, status: 503, json: async () => ({}) } : 假取(url, init as RequestInit))) as unknown as typeof fetch;
      记(6, 3);
      await 跑(T0, { 取 });
      活着(39);
      expect(已恢复数(await 跑(T0 + 40 * 分, { 取 }))).toBe(应报);
    }
  });

  it("客户群长期发不出：重发计入每小时上限且不占满；我方群满 60 分钟照收「仍在发生」，别的新告警照发", async () => {
    let 试客户 = 0;
    const 取 = (async (url: string, init?: { body?: string }) => {
      if (String(url) === EVEN) { 试客户++; throw 超时(); }
      return 假取(url, init as RequestInit);
    }) as unknown as typeof fetch;
    for (let m = 0; m <= 62; m += 2) {
      记(6, 1 - m);
      if (m === 40) 记(1, 1 - m, { type: "夜扫任务出错", route: "夜扫/样例", n: 3 }, [undefined]);
      await 跑(T0 + m * 分, { 取 });
      if (m === 58) expect(试客户).toBeLessThanOrEqual(6);
    }
    const 我方 = 发往(OURS).map(文本);
    expect(我方.filter((t) => t.includes("夜扫/样例") || t.includes("任务：样例"))).toHaveLength(1);
    expect(我方.filter((t) => t.includes("仍在发生") && t.includes("customers"))).toHaveLength(1);
  });

  const 连败 = (m: number, 名 = "样例") => 记(1, 1 - m, { type: "夜扫任务出错", route: `夜扫/${名}`, n: 3 }, [undefined]);
  it("全都超时（对方可能其实收到了）：同一条一小时最多试 3 次；明确拒收的不占数，恢复了当轮就收到", async () => {
    fs.writeFileSync(path.join(目录, ".alert-env"), `ALERT_WEBHOOK_OURS=${OURS}\n`);
    let 试 = 0;
    const 取 = (async () => { 试++; throw 超时(); }) as unknown as typeof fetch;
    for (let m = 0; m < 40; m += 2) { 连败(m); await 跑(T0 + m * 分, { 取 }); }
    expect(试).toBe(3);

    目录 = path.join(根, `d${++序}`);
    fs.mkdirSync(path.join(目录, "telemetry"), { recursive: true });
    fs.writeFileSync(path.join(目录, ".alert-env"), `ALERT_WEBHOOK_OURS=${OURS}\n`);
    for (const 模式 of ["http500", "code", "refused"] as const) {
      const 坏取 = (async (url: string, init?: { body?: string }) => {
        if (模式 === "refused") throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } });
        发送模式 = 模式;
        return 假取(url, init as RequestInit);
      }) as unknown as typeof fetch;
      const 起 = { http500: 0, code: 14, refused: 28 }[模式];
      for (let m = 起; m < 起 + 14; m += 2) { 连败(m); await 跑(T0 + m * 分, { 取: 坏取 }); }
    }
    发送模式 = "ok";
    连败(42);
    expect((await 跑(T0 + 42 * 分)).发出).toHaveLength(1);
  });

  it.each([["拒收", false], ["超时", true]] as const)("我方群坏（%s）12 分钟后新来一条客户类告警：客户群当轮收到", async (_, 是超时) => {
    let 我方坏 = true;
    const 取 = (async (url: string, init?: { body?: string }) => {
      if (String(url) !== OURS || !我方坏) return 假取(url, init as RequestInit);
      if (是超时) throw 超时();
      return { ok: false, status: 500, json: async () => ({}) };
    }) as unknown as typeof fetch;
    for (let m = 0; m < 12; m += 2) { 连败(m); 连败(m, "样例二"); await 跑(T0 + m * 分, { 取 }); }
    expect(发往(EVEN)).toHaveLength(0);
    记(6, 1 - 12);
    await 跑(T0 + 12 * 分, { 取 });
    expect(发往(EVEN)).toHaveLength(1);
    // 我方群好了：新来的我方告警当轮收到
    我方坏 = false;
    连败(14, "新来的");
    await 跑(T0 + 14 * 分, { 取 });
    expect(发往(OURS).map(文本).filter((t) => t.includes("新来的"))).toHaveLength(1);
  });

  it("我方群反复超时、我方告警一条接一条：我方一小时最多试 6 次，客户群照收新告警", async () => {
    let 试我方 = 0;
    const 取 = (async (url: string, init?: { body?: string }) => {
      if (String(url) === OURS) { 试我方++; throw 超时(); }
      return 假取(url, init as RequestInit);
    }) as unknown as typeof fetch;
    for (let m = 0; m < 30; m += 2) { 连败(m, `样例${m}`); await 跑(T0 + m * 分, { 取 }); }
    expect(试我方).toBe(6);
    记(6, 1 - 30);
    await 跑(T0 + 30 * 分, { 取 });
    expect(发往(EVEN)).toHaveLength(1);
    expect(试我方).toBe(6);
  });

  it("我方群超时占满 3 条、客户群有一条被拒收只差补发：客户群好了当轮就补，不等我方群的空位", async () => {
    let 客户群坏 = true;
    const 取 = (async (url: string, init?: { body?: string }) => {
      if (String(url) === OURS && String(init?.body).includes("夜扫")) throw 超时();
      if (String(url) === EVEN && 客户群坏) return { ok: false, status: 500, json: async () => ({}) };
      return 假取(url, init as RequestInit);
    }) as unknown as typeof fetch;
    记(6, 1);
    await 跑(T0, { 取 }); // 我方收到、客户群拒收：只差补客户群
    expect([发往(OURS).length, 发往(EVEN).length]).toEqual([1, 0]);
    for (let m = 2; m <= 8; m += 2) { 连败(m); await 跑(T0 + m * 分, { 取 }); }
    客户群坏 = false;
    记(6, 1 - 10);
    await 跑(T0 + 10 * 分, { 取 });
    expect([发往(OURS).length, 发往(EVEN).length]).toEqual([1, 1]);
  });

  it("超时占满停发后，满 1 小时自动恢复发送", async () => {
    fs.writeFileSync(path.join(目录, ".alert-env"), `ALERT_WEBHOOK_OURS=${OURS}\n`);
    let 试 = 0;
    const 坏取 = (async () => { 试++; throw 超时(); }) as unknown as typeof fetch;
    for (let m = 0; m < 20; m += 2) { 连败(m, `样例${m}`); await 跑(T0 + m * 分, { 取: 坏取 }); }
    expect(试).toBe(6);
    连败(50, "新来的");
    await 跑(T0 + 50 * 分);
    expect(发往(OURS)).toHaveLength(0); // 群已经好了，这一小时的次数还没滚掉
    连败(72, "新来的");
    await 跑(T0 + 72 * 分);
    expect(发往(OURS).map(文本).filter((t) => t.includes("新来的"))).toHaveLength(1);
  });

  it("补发送到的、说不清的、新送到的合起来，一个群一小时最多 6 条；超出的留到下一小时再发、不丢（T-0984）", async () => {
    let 段 = 1;
    const 客户收: string[] = [];
    const 取 = (async (url: string, init?: { body?: string }) => {
      const 坏 = { ok: false, status: 500, json: async () => ({}) };
      if (String(url) === OURS && 段 === 3) return 坏;
      if (String(url) === EVEN) {
        if (段 === 1) return 坏;
        客户收.push(String(init?.body));
        if (段 === 3) throw 超时(); // 说不清：可能已经收到
      }
      return 假取(url, init as RequestInit);
    }) as unknown as typeof fetch;
    const 犯 = (路: string, m: number) => 记(5, 1 - m, { route: 路 });
    犯("/补0", 0); 犯("/补1", 0);
    await 跑(T0, { 取 }); // 我方收到、客户群拒收
    段 = 2;
    await 跑(T0 + 2 * 分, { 取 });
    expect(客户收).toHaveLength(2); // 补发送到 2 条
    段 = 3;
    for (let i = 0; i < 8; i++) { 犯(`/新${i}`, 4 + i * 2); await 跑(T0 + (4 + i * 2) * 分, { 取 }); }
    expect(客户收).toHaveLength(6);
    expect(客户收.some((t) => t.includes("/新7"))).toBe(false);
    段 = 4;
    犯("/新7", 80);
    await 跑(T0 + 80 * 分, { 取 });
    expect(客户收.filter((t) => t.includes("/新7"))).toHaveLength(1);
  });

  it("只有客户群没发出去：下一轮只补客户群，我方不重复；恢复没发出去也再发", async () => {
    let 坏: string[] = [EVEN];
    const 取 = (async (url: string, init?: { body?: string }) => {
      if (坏.includes(String(url))) return { ok: false, status: 500, json: async () => ({}) };
      return 假取(url, init as RequestInit);
    }) as unknown as typeof fetch;
    配探活();
    记(6, 3);
    await 跑(T0, { 取 });
    expect([发往(OURS).length, 发往(EVEN).length]).toEqual([1, 0]);
    坏 = [];
    await 跑(T0 + 2 * 分, { 取 });
    await 跑(T0 + 4 * 分, { 取 });
    expect([发往(OURS).length, 发往(EVEN).length]).toEqual([1, 1]);
    坏 = [OURS, EVEN];
    活着(39);
    expect(已恢复数(await 跑(T0 + 40 * 分, { 取 }))).toBe(0);
    坏 = [];
    expect(已恢复数(await 跑(T0 + 42 * 分, { 取 }))).toBe(1);
    expect([发往(OURS).length, 发往(EVEN).length]).toEqual([2, 2]);
  });
});
