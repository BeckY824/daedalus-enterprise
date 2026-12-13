/**
 * T-0222 余项：关了接收的人，自己新建负责人是自己的客户 / 项目 / 线索 / 导入新行都拦（lib/enterprise/receive-create.ts）。
 * 时钟注入：工作日 / 休息日按公司日历现扫，不写日期；期望值跟输入走。
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京日, 是工作日, 刷新公司自定日 } from "@/lib/enterprise/cn-workday";
import { 接收现在 } from "@/lib/enterprise/receive-clock";
import { 存本人接收 } from "@/lib/enterprise/receive-self";
import { 自建不接收问题, 自建不接收话, 导入新建被拦话 } from "@/lib/enterprise/receive-create";

const 日 = 24 * 3600 * 1000;
async function 找日(休息: boolean): Promise<Date> {
  await 刷新公司自定日();
  const 起 = 接收现在().getTime(); // 全局钉住的接收时钟（setup-receive-clock），不读真实今天
  for (let i = 0; i < 800; i++) { const d = new Date(起 + i * 日); if (是工作日(北京日(d)) !== 休息) return d; }
  throw new Error("日历里找不到这种日子");
}
async function 建人(名: string) {
  return (await prisma.user.create({ data: { email: `${名}-${Math.random().toString(36).slice(2)}@x.test`, name: 名, password: "x", role: "SALES" } })).id;
}
let 原企业版: string | undefined;
beforeEach(async () => { await resetDb(); 原企业版 = process.env.CRM_ENTERPRISE; process.env.CRM_ENTERPRISE = "1"; });
afterEach(() => { if (原企业版 === undefined) delete process.env.CRM_ENTERPRISE; else process.env.CRM_ENTERPRISE = 原企业版; });

describe("自建不接收问题", () => {
  it("接收开：自己建给自己能建；关了：拦，话里告诉去哪打开", async () => {
    const a = await 建人("甲");
    const 工 = await 找日(false);
    expect(await 自建不接收问题(a, a, 工)).toBeNull();
    await 存本人接收(a, { 接收: false });
    const 话 = await 自建不接收问题(a, a, 工);
    expect(话).toBe(自建不接收话);
    expect(话).toContain("设置 → 个人资料 → 接收设置");
    await 存本人接收(a, { 接收: true });
    expect(await 自建不接收问题(a, a, 工)).toBeNull();
  });
  it("负责人是别人 / 没有负责人：不拦这位建的人（接收人关着的走原来的 不能接收）", async () => {
    const a = await 建人("甲"); const b = await 建人("乙");
    await 存本人接收(a, { 接收: false });
    expect(await 自建不接收问题(a, b, await 找日(false))).toBeNull();
    expect(await 自建不接收问题(a, null, await 找日(false))).toBeNull();
  });
  it("只认「关」：休息日没开周末假日接收、接收开着的，工作日 / 休息日都不拦", async () => {
    const a = await 建人("甲");
    await 存本人接收(a, { 接收: true, 周末假日接收: false });
    expect(await 自建不接收问题(a, a, await 找日(true))).toBeNull();
    expect(await 自建不接收问题(a, a, await 找日(false))).toBeNull();
  });
  it("关了接收：休息日也拦（关了就是关了）", async () => {
    const a = await 建人("甲");
    await 存本人接收(a, { 接收: false });
    expect(await 自建不接收问题(a, a, await 找日(true))).toBe(自建不接收话);
  });
  it("团队版不判", async () => {
    const a = await 建人("甲");
    await 存本人接收(a, { 接收: false });
    delete process.env.CRM_ENTERPRISE;
    expect(await 自建不接收问题(a, a, await 找日(false))).toBeNull();
  });
  it("导入：关了的导入人新建行被挡（话非空），开着 null", async () => {
    const a = await 建人("甲");
    expect(await 导入新建被拦话(a, await 找日(false))).toBeNull();
    await 存本人接收(a, { 接收: false });
    expect(await 导入新建被拦话(a, await 找日(false))).toBe(自建不接收话);
  });
});

describe("入口都接了同一处判（接线守卫）", () => {
  const 读 = (p: string) => readFileSync(p, "utf8");
  it.each([
    ["src/app/(app)/customers/actions.ts", "新建客户（含首页 AI 建档、手机）"],
    ["src/app/(app)/projects/actions.ts", "建档向导 / 只建客户"],
    ["src/app/(app)/customers/[id]/project-actions.ts", "客户下新建项目（含 AI 项目卡）"],
    ["src/app/(app)/leads/actions.ts", "线索录入 / 转化"],
  ])("%s 调了 自建不接收问题（%s）", (p) => { expect(读(p)).toContain("自建不接收问题("); });
  it("Excel 导入调了 导入新建被拦话 且新行只挡自己的", () => {
    const s = 读("src/app/(app)/customers/import-actions.ts");
    expect(s).toContain("导入新建被拦话(");
    expect(s).toContain("现场.新建被拦");
  });
});
