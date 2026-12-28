/**
 * T-1029：两位总管理同时改开通名单，两样都要生效（总开关和每个勾上的人各存各的）。人都是编的 id。
 */
import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 读开通, 设总开关, 设可接 } from "@/lib/mcp/ent-keys";

beforeEach(async () => {
  await resetDb();
  await 设总开关(true);
  await 设可接("u-a", true);
  await 设可接("u-b", true);
});
afterAll(async () => { await prisma.$disconnect(); });

const 现状 = async () => { const v = await 读开通(); return { on: v.on, users: [...v.users].sort() }; };

describe("同时改开通名单", () => {
  it("一位关总开关、一位取消勾选", async () => {
    await Promise.all([设总开关(false), 设可接("u-a", false)]);
    expect(await 现状()).toEqual({ on: false, users: ["u-b"] });
  });
  it("同时取消两个人，两个都取消", async () => {
    await Promise.all([设可接("u-a", false), 设可接("u-b", false)]);
    expect(await 现状()).toEqual({ on: true, users: [] });
  });
  it("关总开关时另一人在勾人，总开关仍是关", async () => {
    await Promise.all([设总开关(false), 设可接("u-c", true)]);
    expect(await 现状()).toEqual({ on: false, users: ["u-a", "u-b", "u-c"] });
  });
  it("同一个人同时勾两次只算一次", async () => {
    await Promise.all([设可接("u-c", true), 设可接("u-c", true)]);
    expect((await 现状()).users).toEqual(["u-a", "u-b", "u-c"]);
  });
});
