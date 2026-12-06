import { describe, it, expect, afterEach, beforeEach } from "vitest";
import { 新功能开着, 注入授权读取, 注入开关读取 } from "@/lib/capability";
import { 载入能力开关, 写能力开关, 清能力缓存, 注入能力载入器, 能力键前缀 } from "@/lib/capability-store";
import { prisma } from "@/lib/prisma";

// 只在测试里存在的示范键：不在能力表里，模拟「二阶段新功能」
const 示范 = "demo-new-feature";
/** 示范入口：只有开关开着才走新路径 */
function 示范入口(): "新" | "旧" {
  return 新功能开着(示范) ? "新" : "旧";
}

const 还原: (() => void)[] = [];
let 旧企业: string | undefined;
beforeEach(() => {
  旧企业 = process.env.CRM_ENTERPRISE;
  process.env.CRM_ENTERPRISE = "1";
  清能力缓存();
  还原.push(注入授权读取(() => ({ 状态: "缺失", 原因: "无" })));
});
afterEach(async () => {
  while (还原.length) 还原.pop()!();
  if (旧企业 === undefined) delete process.env.CRM_ENTERPRISE;
  else process.env.CRM_ENTERPRISE = 旧企业;
  await prisma.setting.deleteMany({ where: { key: { startsWith: 能力键前缀 } } });
  清能力缓存();
});

describe("新功能开关三态（走真库 Setting）", () => {
  it("关（默认）：库里没有这个键", async () => {
    await 载入能力开关();
    expect(示范入口()).toBe("旧");
  });
  it("开：写 true 后入口走新路径", async () => {
    await 写能力开关(示范, true);
    expect(示范入口()).toBe("新");
  });
  it("开了再关（回滚）：写 false、或删键，都回到关", async () => {
    await 写能力开关(示范, true);
    expect(示范入口()).toBe("新");
    await 写能力开关(示范, false);
    expect(示范入口()).toBe("旧");
    await 写能力开关(示范, true);
    await 写能力开关(示范, undefined);
    expect(示范入口()).toBe("旧");
  });
});

describe("读不到一律按关", () => {
  it("没设：开关读取给 undefined", () => {
    还原.push(注入开关读取(() => undefined));
    expect(新功能开着(示范)).toBe(false);
  });
  it("读库出错：载入器抛错，缓存空 = 关", async () => {
    还原.push(注入能力载入器(async () => { throw new Error("库挂了"); }));
    await 载入能力开关().catch(() => {});
    expect(示范入口()).toBe("旧");
  });
  it("读取函数同步抛异常 = 关", () => {
    还原.push(注入开关读取(() => { throw new Error("坏了"); }));
    expect(新功能开着(示范)).toBe(false);
  });
  it("值非法（非 JSON 布尔）= 关", async () => {
    还原.push(注入能力载入器(async () => new Map([[`${能力键前缀}${示范}`, "yes"], [`${能力键前缀}other`, "1"]])));
    await 载入能力开关();
    expect(示范入口()).toBe("旧");
  });
  it("不是企业版 = 关，哪怕值是 true", async () => {
    await 写能力开关(示范, true);
    delete process.env.CRM_ENTERPRISE;
    expect(示范入口()).toBe("旧");
  });
});

describe("上 c2 默认关", () => {
  it("c2 现有库只有老键（别的功能的开关），新键不存在 → 关；有效授权全开也一样", async () => {
    还原.push(注入能力载入器(async () => new Map([[`${能力键前缀}channel`, "true"], [`${能力键前缀}lead`, "false"]])));
    await 载入能力开关();
    expect(示范入口()).toBe("旧");
    还原.push(注入授权读取(() => ({ 状态: "有效", 授权: { 版本: 1, 客户: "t", 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 启用功能: ["*"], 签发时间: "x", 试验田: true } })));
    expect(示范入口()).toBe("旧");
  });
});

describe("不看日期", () => {
  it("拨钟到很久以后，开关值不变则结果不变", async () => {
    const { vi } = await import("vitest");
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date(Date.now()));
      await 写能力开关(示范, true);
      vi.setSystemTime(new Date(Date.now() + 4000 * 86400_000));
      expect(示范入口()).toBe("新");
      await 写能力开关(示范, false);
      vi.setSystemTime(new Date(Date.now() + 4000 * 86400_000));
      expect(示范入口()).toBe("旧");
    } finally {
      vi.useRealTimers();
    }
  });
});
