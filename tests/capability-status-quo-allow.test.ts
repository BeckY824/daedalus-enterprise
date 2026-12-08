import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { 能力, 能力表, 能力来源, 现状放行新增, 新功能开着, 注入授权读取, 注入开关读取, 注入现状放行, 授权允许, 授权模式判定, type 授权状态 } from "@/lib/capability";

// 现状放行新增（用户 12-08「白名单放行」）。全部走注入的授权源 / 开关源 / 白名单，不依赖日期。
const 还原: Array<() => void> = [];
let 旧环境: string | undefined;
beforeEach(() => {
  旧环境 = process.env.CRM_ENTERPRISE;
  process.env.CRM_ENTERPRISE = "1";
});
afterEach(() => {
  while (还原.length) 还原.pop()!();
  if (旧环境 === undefined) delete process.env.CRM_ENTERPRISE;
  else process.env.CRM_ENTERPRISE = 旧环境;
});

const 缺失: 授权状态 = { 状态: "缺失", 原因: "x" };
const 新增KEY = "scene-pack"; // main 上登记的新增 key
function 设开关(值: boolean | undefined) {
  还原.push(注入开关读取((k) => (k === 新增KEY ? 值 : undefined)));
}

describe("现状放行新增", () => {
  it("前提：scene-pack 登记且来源为新增；现状模式", () => {
    expect(能力来源[新增KEY as keyof typeof 能力来源]).toBe("新增");
    还原.push(注入授权读取(() => 缺失));
    expect(授权模式判定()).toBe("现状");
  });

  it("① 现状下不在白名单的新增 key 写 true 仍关", () => {
    还原.push(注入授权读取(() => 缺失));
    还原.push(注入现状放行([]));
    设开关(true);
    expect(能力(新增KEY as never)).toBe(false);
    expect(新功能开着(新增KEY)).toBe(false);
    expect(授权允许(新增KEY as never)).toBe(false);
  });

  it("② 现状下白名单里的 key：默认关、写 true 开、写 false 关", () => {
    还原.push(注入授权读取(() => 缺失));
    还原.push(注入现状放行([新增KEY]));
    设开关(undefined);
    expect(新功能开着(新增KEY)).toBe(false);
    还原.pop()!();
    设开关(true);
    expect(新功能开着(新增KEY)).toBe(true);
    expect(授权允许(新增KEY as never)).toBe(true);
    还原.pop()!();
    设开关(false);
    expect(新功能开着(新增KEY)).toBe(false);
    expect(能力(新增KEY as never)).toBe(false);
  });

  it("③ 现状下未登记的字符串 key 写 true 能开（7.3 / 10.3 / 5.2 依赖的现行为）", () => {
    还原.push(注入授权读取(() => 缺失));
    还原.push(注入现状放行([]));
    还原.push(注入开关读取((k) => (k === ("zz-unregistered" as never) ? true : undefined)));
    expect(新功能开着("zz-unregistered")).toBe(true);
    还原.pop()!();
    还原.push(注入开关读取(() => undefined));
    expect(新功能开着("zz-unregistered")).toBe(false);
  });

  it("④ 白名单里的 key 必须登记在能力表且来源为新增", () => {
    const 登记 = Object.values(能力表) as string[];
    for (const k of 现状放行新增) {
      expect(登记, `${k} 未登记`).toContain(k);
      expect(能力来源[k as keyof typeof 能力来源], `${k} 来源须为新增`).toBe("新增");
    }
    expect(new Set(现状放行新增).size).toBe(现状放行新增.length);
  });

  it("⑤ 授权模式不受白名单影响（白名单里没有 / 有，结果一样）", () => {
    const 授权含 = (启用功能: string[]): 授权状态 => ({ 状态: "有效", 授权: { 版本: 1, 客户: "t", 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 启用功能, 签发时间: "x" } });
    设开关(true);
    for (const 表 of [[], [新增KEY]]) {
      const 回1 = 注入现状放行(表);
      const 回2 = 注入授权读取(() => 授权含(["project"]));
      expect(授权模式判定()).toBe("按授权");
      expect(新功能开着(新增KEY)).toBe(false); // 启用功能没列它
      回2();
      const 回3 = 注入授权读取(() => 授权含([新增KEY]));
      expect(新功能开着(新增KEY)).toBe(true);
      回3();
      回1();
    }
  });
  it("⑥ 试验田模式：白名单有没有该新增 key，结果都一样", () => {
    const 试验田: 授权状态 = { 状态: "有效", 授权: { 版本: 1, 客户: "t", 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 启用功能: [], 签发时间: "x", 试验田: true } };
    还原.push(注入授权读取(() => 试验田));
    expect(授权模式判定()).toBe("试验田");
    for (const 开关值 of [true, false, undefined]) {
      const 结果: boolean[] = [];
      for (const 表 of [[], [新增KEY]]) {
        const 回1 = 注入现状放行(表);
        const 回2 = 注入开关读取((k) => (k === 新增KEY ? 开关值 : undefined));
        结果.push(新功能开着(新增KEY), 能力(新增KEY as never), 授权允许(新增KEY as never));
        回2();
        回1();
      }
      expect(结果.slice(0, 3)).toEqual(结果.slice(3));
    }
  });

  it("⑦ 不注入白名单，用生产的现状放行新增：scene-pack 现状下写 true 仍关", () => {
    // 注意：以后真把 scene-pack 加进生产白名单，这条要跟着改（改成断言写 true 开）。
    expect(现状放行新增).not.toContain(新增KEY);
    还原.push(注入授权读取(() => 缺失));
    设开关(true);
    expect(授权模式判定()).toBe("现状");
    expect(新功能开着(新增KEY)).toBe(false);
    expect(能力(新增KEY as never)).toBe(false);
    expect(授权允许(新增KEY as never)).toBe(false);
  });
});
