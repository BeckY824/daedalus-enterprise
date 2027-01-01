import fs from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

/** 项目页会跳到客户页地址下显示同一套卡（T-0832）：项目页挂的样式，客户页也要挂，不然合同卡、凭证卡、费用卡没有样式 */
const 样式们 = (页: string) => {
  const 全 = path.resolve("src/app/(app)", 页);
  return [...fs.readFileSync(全, "utf8").matchAll(/import "([^"]+\.css)"/g)].map((m) => path.relative(path.resolve("src/app"), m[1].startsWith("@/") ? path.resolve("src", m[1].slice(2)) : path.resolve(path.dirname(全), m[1])));
};

it("项目页挂的样式，客户页一份不少", () => {
  const 项目 = 样式们("projects/[id]/page.tsx");
  expect(项目.length).toBeGreaterThan(1);
  expect(项目.filter((f) => !样式们("customers/[id]/page.tsx").includes(f))).toEqual([]);
});
