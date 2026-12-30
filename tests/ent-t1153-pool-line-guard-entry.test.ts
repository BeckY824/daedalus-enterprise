/**
 * T-1153 守门：凡用全字段关键词（客户关键词条件 / 客户关键词SQL，备注、学校、联系人都比）找客户的入口，
 * 必须走「公海按业务线」的统一出口 按线找客户，否则别线公海客户能被反推出来。
 * 新增入口或在已有文件里多调一处都会红：接上出口后改下面的处数；确实不用接的写进 例外 并给理由。
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 根 = path.resolve(__dirname, "../src");
const 走出口: Record<string, number> = {
  "app/(app)/global-search.ts": 1,
  "app/(app)/customers/[id]/pick.ts": 1,
  "packs/feishu/lib/feishu-inbox.ts": 1,
  "lib/agent/find-name.ts": 1,
  "lib/agent/tools.ts": 1,
};
const 例外: Record<string, { 处: number; 理由: string; 须有?: string }> = {
  "app/(app)/customers/query.ts": { 处: 3, 理由: "客户列表、公海页签：自己并「非别线公海客户」条件（别线的连名字也不出，T-0828）", 须有: "公海页签非别线条件(userId)" },
  "app/(app)/customers/merge-actions.ts": { 处: 1, 理由: "合并客户搜索：系统管理员不限线，其余人只搜不在公海的客户", 须有: "[{ pool: null }" },
};

const 文件们 = (目录: string): string[] => fs.readdirSync(目录, { withFileTypes: true }).flatMap((f) => {
  const p = path.join(目录, f.name);
  if (f.isDirectory()) return f.name === "generated" ? [] : 文件们(p);
  return /\.tsx?$/.test(f.name) ? [p] : [];
});
/** 去掉注释和 import 行后数调用处（定义本身在 search-keyword.ts，不算入口） */
const 代码 = (p: string) => fs.readFileSync(p, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").split("\n").filter((l) => !/^\s*(\/\/|import )/.test(l)).join("\n");

describe("找客户的入口都走别线出口", () => {
  const 用到 = Object.fromEntries(文件们(根).flatMap((p) => {
    const 名 = path.relative(根, p).split(path.sep).join("/");
    const 处 = 名 === "lib/search-keyword.ts" ? 0 : (代码(p).match(/客户关键词(条件|SQL)\(/g)?.length ?? 0);
    return 处 ? [[名, 处] as const] : [];
  }));
  it("调全字段关键词的文件和处数都登记过", () => {
    expect(用到).toEqual({ ...走出口, ...Object.fromEntries(Object.entries(例外).map(([k, v]) => [k, v.处])) });
  });
  it.each(Object.keys(走出口))("%s 走 按线找客户", (名) => {
    expect(代码(path.join(根, 名))).toContain("按线找客户(");
  });
  it.each(Object.entries(例外).filter(([, v]) => v.须有))("例外 %s 的理由还成立", (名, v) => {
    expect(代码(path.join(根, 名))).toContain(v.须有!);
  });
});
