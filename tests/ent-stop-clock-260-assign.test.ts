/**
 * 260-6 真实动作：设自动分配参与 暂停 → 允许，各追加一行接收设置版本（暂停格 true → false）。
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "ADMIN", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/enterprise/switch", () => ({ 企业版: () => true }));

import { prisma } from "@/lib/prisma";
import { setSetting } from "@/lib/settings";
import { resetDb } from "./reset";
import { 设自动分配参与 } from "@/app/(app)/leads/assign-actions";
import { 规则 } from "@/lib/enterprise/rules";
import { 停表开关key } from "@/lib/enterprise/stop-clock-settings";

const 暂停格们 = async (userId: string) =>
  (await prisma.entReceiveVersion.findMany({ where: { userId }, orderBy: [{ effectiveAt: "asc" }, { createdAt: "asc" }, { id: "asc" }] })).map((r) => JSON.parse(r.snapshot).暂停 === true);

describe("设自动分配参与 真实动作", () => {
  let 销售: string;
  beforeEach(async () => {
    await resetDb();
    const 老板 = (await prisma.user.create({ data: { email: "boss", name: "老板", title: "", role: "ADMIN", password: "x" } })).id;
    销售 = (await prisma.user.create({ data: { email: "s1", name: "销售甲", title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.createMany({ data: [{ userId: 老板, bizRole: "director" }, { userId: 销售, bizRole: "sales", line: "内贸" }] });
    await setSetting(规则.线索分配.key, true);
    await setSetting(停表开关key, true); // 审后⑥：总开关关着不写版本行，这里要看追加版本，先开着
    mocks.user = { ...mocks.user, id: 老板, name: "老板" };
  });
  it("审后2 总开关关着：设自动分配参与（暂停 / 允许）一行版本都不写", async () => {
    await setSetting(停表开关key, false);
    expect(await 设自动分配参与(销售, "暂停")).toEqual({ ok: true });
    expect(await 设自动分配参与(销售, "允许")).toEqual({ ok: true });
    expect(await prisma.entReceiveVersion.count({ where: { userId: 销售 } })).toBe(0);
  });
  it("暂停再允许：版本行最后一格 = 暂停 true，再 = false", async () => {
    expect(await 设自动分配参与(销售, "暂停")).toEqual({ ok: true });
    expect((await 暂停格们(销售)).at(-1)).toBe(true);
    expect(await 设自动分配参与(销售, "允许")).toEqual({ ok: true });
    const 们 = await 暂停格们(销售);
    expect(们.at(-1)).toBe(false);
    expect(们).toContain(true);
  });
});
