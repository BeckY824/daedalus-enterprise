/**
 * 放进公海入口封顶：一次最多 500 位（界面一次勾 ≤100）。超过直接拒绝并给中文提示，不往下拼 in + notIn 的大查询（P2029）。
 */
import { describe, it, expect, beforeAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "ADMIN", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 放进公海 } from "@/app/(app)/customers/pool-actions";

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  const u = await prisma.user.create({ data: { email: "pc@t", name: "管理员", title: "", role: "ADMIN", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole: "director" } });
  mocks.user = { ...mocks.user, id: u.id, name: u.name };
}, 60_000);

describe("放进公海 一次最多 500 位", () => {
  it("501 位：拒绝，中文提示带上限和这次选的数", async () => {
    const r = await 放进公海(Array.from({ length: 501 }, (_, i) => `c${i}`));
    expect(r).toEqual({ ok: false, error: "一次最多放回公海 500 位，请分批操作（这次选了 501 位）" });
  });
  it("2000 位同样拒绝；0 位照旧空成功", async () => {
    expect((await 放进公海(Array.from({ length: 2000 }, (_, i) => `c${i}`))).ok).toBe(false);
    expect(await 放进公海([])).toEqual({ ok: true, updated: 0, unchanged: 0, 没权限: 0 });
  });
  it("正好 500 位（都是不存在的客户）：过了封顶，不报错、不是封顶提示", async () => {
    const r = await 放进公海(Array.from({ length: 500 }, (_, i) => `c${i}`));
    expect(r.ok === false && r.error.includes("一次最多")).toBe(false);
  });
});
