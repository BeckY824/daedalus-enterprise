/** new-feature-gate 的三种情况：没注册 = 关；注册的函数抛异常 = 关；加载 capability 后与它自己的 新功能开着 一致（开、关都测）。 */
import { describe, it, expect, vi, afterEach } from "vitest";

vi.mock("@/lib/enterprise/switch", () => ({ 企业版: () => true }));

import { 新功能开着 as 门 } from "@/lib/new-feature-gate";

const g = globalThis as unknown as { __newFeatureGate?: unknown };
const 还原: (() => void)[] = [];
afterEach(() => {
  while (还原.length) 还原.pop()!();
});

describe("new-feature-gate", () => {
  it("没注册时返回 false", () => {
    try {
      delete g.__newFeatureGate;
      expect(门("x")).toBe(false);
    } finally {
      delete g.__newFeatureGate;
    }
  });

  it("注册的函数抛异常时返回 false", () => {
    try {
      g.__newFeatureGate = () => {
        throw new Error("boom");
      };
      expect(门("x")).toBe(false);
    } finally {
      delete g.__newFeatureGate;
    }
  });

  it.each([true, false])("import capability 后，门与 capability 自己的 新功能开着 一致（开关 = %s）", async (开) => {
    const 原 = g.__newFeatureGate;
    try {
      delete g.__newFeatureGate;
      vi.resetModules();
      // 加载 capability 才会注册；前面的用例清过 globalThis，所以这里重新 import
      const { 新功能开着: 本体, 注入授权读取, 注入开关读取 } = await import("@/lib/capability");
      还原.push(注入授权读取(() => ({ 状态: "有效", 授权: { 试验田: true, 启用功能: [] } }) as never));
      还原.push(注入开关读取((k) => ((k as string) === "policy-table" ? 开 : undefined)));
      expect(g.__newFeatureGate).toBeTypeOf("function");
      expect(本体("policy-table")).toBe(开);
      expect(门("policy-table")).toBe(本体("policy-table"));
    } finally {
      if (原) g.__newFeatureGate = 原;
      else delete g.__newFeatureGate;
    }
  });
});
