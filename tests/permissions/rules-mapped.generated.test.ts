// 自动生成：node scripts/rule-test-gen.mjs（别手改）。规则映射契约：映射期望 = expected.json 的格子（后者由 matrix.test.ts 对现行代码逐格）。
// 映射指纹 81772e2f750c1fb6
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

type 行 = { 入口: string[]; 期望: Record<string, string> };
const 映射: Record<string, 行> = {
  "P-全局-01": {
    "入口": [
      "动作 app/(app)/view-as-actions.ts#开始视图"
    ],
    "期望": {
      "销售": "403",
      "市场": "403",
      "经理": "403",
      "老板": "放行"
    }
  },
  "P-合并-01": {
    "入口": [
      "动作 app/(app)/settings/org-actions.ts#设可标已开票"
    ],
    "期望": {
      "老板": "放行"
    }
  },
  "P-挂靠-04": {
    "入口": [
      "动作 app/(app)/leads/assign-actions.ts#设扫库检测"
    ],
    "期望": {
      "销售": "403",
      "市场": "403",
      "经理": "403",
      "老板": "放行"
    }
  },
  "P-转-50": {
    "入口": [
      "动作 app/(app)/leads/assign-actions.ts#设不设配额"
    ],
    "期望": {
      "销售": "403",
      "市场": "403",
      "经理": "403",
      "老板": "放行"
    }
  },
  "P-转-57": {
    "入口": [
      "动作 app/(app)/settings/org-actions.ts#设历史起算日期"
    ],
    "期望": {
      "老板": "放行"
    }
  }
};
const 表 = JSON.parse(fs.readFileSync(path.resolve(__dirname, "expected.json"), "utf8")).接口 as Record<string, Record<string, string>>;
const 矩阵值 = (v: string) => (v === "允许" ? "放行" : v);

function 核(id: string) {
  const r = 映射[id];
  for (const e of r.入口) {
    expect(表[e], `入口 ${e} 不在 expected.json`).toBeTruthy();
    for (const [who, v] of Object.entries(r.期望)) expect(矩阵值(表[e][who]), `${e} × ${who}`).toBe(v);
  }
}

describe("规则映射契约", () => {
  it("P-全局-01", () => 核("P-全局-01"));
  it("P-合并-01", () => 核("P-合并-01"));
  it("P-挂靠-04", () => 核("P-挂靠-04"));
  it("P-转-50", () => 核("P-转-50"));
  it("P-转-57", () => 核("P-转-57"));
});
