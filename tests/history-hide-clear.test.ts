/**
 * E-679：清历史隐藏标记 帮手 + 重算入口（客户合并、撤销导入）真的清掉。
 */
import { describe, it, expect, beforeEach } from "vitest";
import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 清历史隐藏标记 } from "@/lib/enterprise/history-hide";
import { 重算最近跟进 as 合并重算 } from "@/lib/enterprise/customer-merge";
import { 重算最近跟进 as 撤销重算 } from "@/lib/enterprise-import/revert";

const 刻 = new Date("2026-12-03T00:00:00Z");
let 序 = 0;
let 人: string;
async function 客户() {
  序++;
  return (await prisma.customer.create({ data: { name: `客户${序}`, phone: "", salesOwnerId: 人 } })).id;
}
async function 项目(customerId: string, 隐 = true) {
  return (await prisma.project.create({ data: { name: `项目${++序}`, customerId, ownerId: 人, creatorId: 人, pooledAt: new Date("2026-11-14T00:00:00Z"), ...(隐 ? { historyHideAt: 刻 } : {}) } })).id;
}
const 标 = async (id: string) => (await raw.project.findUniqueOrThrow({ where: { id }, select: { historyHideAt: true } })).historyHideAt;

beforeEach(async () => {
  await resetDb();
  人 = (await prisma.user.create({ data: { email: `u${++序}`, name: "甲", title: "", role: "SALES", password: "x" } })).id;
});

describe("清历史隐藏标记", () => {
  it("清掉该客户全部项目的标记，别的客户不动", async () => {
    const a = await 客户(), b = await 客户();
    const [p1, p2, p3] = [await 项目(a), await 项目(a), await 项目(b)];
    expect(await 清历史隐藏标记(raw, a)).toBe(2);
    expect(await 标(p1)).toBeNull();
    expect(await 标(p2)).toBeNull();
    expect(await 标(p3)).not.toBeNull();
  });
  it("接受数组、去空值去重；没有标记时返回 0、空入参不报错", async () => {
    const a = await 客户(), b = await 客户();
    const p1 = await 项目(a), p2 = await 项目(b);
    expect(await 清历史隐藏标记(raw, [a, a, null, undefined, ""])).toBe(1);
    expect(await 标(p1)).toBeNull();
    expect(await 标(p2)).not.toBeNull();
    expect(await 清历史隐藏标记(raw, [a])).toBe(0);
    expect(await 清历史隐藏标记(raw, [])).toBe(0);
    expect(await 清历史隐藏标记(raw, null)).toBe(0);
  });
  it("超过 500 个客户分段也都清掉", async () => {
    const ids: string[] = [];
    const 头 = await 客户();
    const 头项目 = await 项目(头);
    for (let i = 0; i < 520; i++) ids.push(i === 519 ? 头 : `不存在${i}`);
    expect(await 清历史隐藏标记(raw, ids)).toBe(1);
    expect(await 标(头项目)).toBeNull();
  });
});

describe("重算入口顺带清", () => {
  it("客户合并后的 重算最近跟进 清标记", async () => {
    const a = await 客户();
    const p = await 项目(a);
    await prisma.$transaction(async (tx) => { await 合并重算(tx, a); });
    expect(await 标(p)).toBeNull();
  });
  it("撤销导入的 重算最近跟进 清标记", async () => {
    const a = await 客户(), b = await 客户();
    const [pa, pb] = [await 项目(a), await 项目(b)];
    await prisma.$transaction(async (tx) => { await 撤销重算(tx, new Set([a])); });
    expect(await 标(pa)).toBeNull();
    expect(await 标(pb)).not.toBeNull();
  });
});
