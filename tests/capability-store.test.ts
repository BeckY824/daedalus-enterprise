import { describe, it, expect, afterEach, beforeEach } from "vitest";
import { 能力, 能力表, 现状放行新增, 新功能开着, 注入授权读取 } from "@/lib/capability";
import { 读能力开关, 载入能力开关, 写能力开关, 清能力缓存, 读库能力开关, 注入能力载入器, 解析能力值, 能力键前缀 } from "@/lib/capability-store";
import { prisma } from "@/lib/prisma";

const 还原: (() => void)[] = [];
let 旧企业: string | undefined;
beforeEach(() => {
  旧企业 = process.env.CRM_ENTERPRISE;
  process.env.CRM_ENTERPRISE = "1";
  清能力缓存();
});
afterEach(async () => {
  while (还原.length) 还原.pop()!();
  if (旧企业 === undefined) delete process.env.CRM_ENTERPRISE;
  else process.env.CRM_ENTERPRISE = 旧企业;
  await prisma.setting.deleteMany({ where: { key: { startsWith: 能力键前缀 } } });
  清能力缓存();
});

describe("解析能力值", () => {
  it("只认 JSON 的 true / false，其余当没设", () => {
    expect(解析能力值("true")).toBe(true);
    expect(解析能力值("false")).toBe(false);
    for (const x of ["1", '"false"', "null", "abc", "", "{}"]) expect(解析能力值(x)).toBeUndefined();
  });
});

describe("能力开关读取接 Setting 表", () => {
  it("载入后同步读得到显式值；没设的 key 是 undefined", async () => {
    还原.push(注入能力载入器(async () => new Map([[`${能力键前缀}channel`, "false"], [`${能力键前缀}project`, "true"], [`${能力键前缀}lead`, "垃圾"]])));
    await 载入能力开关();
    expect(读能力开关("channel")).toBe(false);
    expect(读能力开关("project")).toBe(true);
    expect(读能力开关("lead")).toBeUndefined();
    expect(读能力开关("dashboard")).toBeUndefined();
  });

  it("现状模式（无授权）：显式 false 的现有功能照样关；白名单里的新增功能（场景包）现状下写 true 才开", async () => {
    还原.push(注入授权读取(() => ({ 状态: "缺失", 原因: "无" })));
    还原.push(注入能力载入器(async () => new Map([[`${能力键前缀}channel`, "false"], [`${能力键前缀}scene-pack`, "true"]])));
    await 载入能力开关();
    expect(能力(能力表.渠道)).toBe(false);
    expect(能力(能力表.项目)).toBe(true);
    expect(新功能开着(能力表.场景包)).toBe(true);
  });

  it("现状模式（无授权）：飞书入站在白名单里，开关写 true 时能力有效、没设时关", async () => {
    还原.push(注入授权读取(() => ({ 状态: "缺失", 原因: "无" })));
    expect(现状放行新增).toContain(能力表.飞书入站);
    还原.push(注入能力载入器(async () => new Map()));
    await 载入能力开关();
    expect(新功能开着(能力表.飞书入站)).toBe(false);
    还原.pop()!();
    还原.push(注入能力载入器(async () => new Map([[`${能力键前缀}feishu-inbound`, "true"]])));
    清能力缓存();
    await 载入能力开关();
    expect(新功能开着(能力表.飞书入站)).toBe(true);
  });

  it("写：落库并让本进程马上看到；删除后回到不干预", async () => {
    await 写能力开关("channel", false);
    expect(读能力开关("channel")).toBe(false);
    expect((await prisma.setting.findUnique({ where: { key: `${能力键前缀}channel` } }))?.value).toBe("false");
    清能力缓存();
    await 载入能力开关();
    expect(读能力开关("channel")).toBe(false);
    await 写能力开关("channel", undefined);
    expect(读能力开关("channel")).toBeUndefined();
    expect(await prisma.setting.findUnique({ where: { key: `${能力键前缀}channel` } })).toBeNull();
  });

  it("默认载入（读设置缓存、不另查 LIKE）：别处写完设置、失效缓存后，后台重读和直读库一致；本进程写开关后不读回写之前的", async () => {
    const { invalidateSettingsCache, getSetting } = await import("@/lib/settings");
    await getSetting("x"); // 热设置缓存
    await prisma.setting.create({ data: { key: `${能力键前缀}channel`, value: "false" } });
    invalidateSettingsCache();
    await 载入能力开关();
    expect(读能力开关("channel")).toBe(false);
    expect(Object.fromEntries(await 读库能力开关())).toEqual({ channel: false });
    // 本进程写：设置缓存也要作废，3 秒内后台重读不能把旧值读回来
    await 写能力开关("channel", true);
    await 载入能力开关();
    expect(读能力开关("channel")).toBe(true);
  });

  it("读的过程中本进程写过：这次读到的旧数据不放进缓存", async () => {
    let 放: (m: Map<string, string>) => void = () => {};
    还原.push(注入能力载入器(() => new Promise((r) => (放 = r))));
    const 读 = 载入能力开关();
    await 写能力开关("dashboard", false);
    放(new Map());
    await 读;
    expect(读能力开关("dashboard")).toBe(false);
  });

  it("读库失败：不抛、按不干预", async () => {
    还原.push(注入能力载入器(async () => { throw new Error("库挂了"); }));
    expect(() => 读能力开关("channel")).not.toThrow();
    await new Promise((r) => setTimeout(r, 5));
    expect(读能力开关("channel")).toBeUndefined();
  });

  it("守卫：c2 现状——库里没有任何 enterprise.cap.* 键时，每个能力的结果和接线之前完全一样（默认读取 = 不干预）", async () => {
    const 键数 = await prisma.setting.count({ where: { key: { startsWith: 能力键前缀 } } });
    expect(键数).toBe(0);
    await 载入能力开关(); // 走真正的默认载入（查测试库）
    for (const k of Object.values(能力表)) expect(读能力开关(k)).toBeUndefined();
    // 现状模式：现有照开、新增关；试验田：全开
    const r = 注入授权读取(() => ({ 状态: "缺失", 原因: "无" }));
    // 接线之前结果为关的：scene-pack、dedup-trace-card、feishu-inbound 都是二阶段新增（接线之前 c2 上没有这个功能，按「现状」本来就关；
    // feishu-inbound 另外走 新功能开着()，库里没键 = 关）。其余 key 接线前后都是开。新增 key 要在这里登记并写依据，不许直接改断言
    const 新增 = ["scene-pack", "prebrief", "review-card", "personal-export", "onboarding-guide", "dedup-trace-card", "feishu-inbound", "coach-desk", "skill-score", "prebrief-push"];
    // 现有照开；新增的没设开关 = 关（新增 key 都须在白名单：现状下按新功能开着，显式 true 才开；上面用例断言飞书入站在白名单）
    for (const k of Object.values(能力表)) expect(新增.includes(k) ? 新功能开着(k) : 能力(k), k).toBe(!新增.includes(k));
    r();
  });
});

describe("载入失败的退避（P2-L3j）", () => {
  it("载入器一直抛错：连续调用 100 次，只查 1 次库；到期后才再查", async () => {
    let n = 0;
    还原.push(注入能力载入器(async () => { n++; throw new Error("库挂了"); }));
    for (let i = 0; i < 100; i++) expect(读能力开关("channel")).toBeUndefined();
    await new Promise((r) => setTimeout(r, 20)); // 让 catch 落地
    for (let i = 0; i < 100; i++) expect(读能力开关("channel")).toBeUndefined();
    expect(n).toBe(1);
  });
});
