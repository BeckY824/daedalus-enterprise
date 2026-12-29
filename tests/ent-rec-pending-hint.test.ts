/** T-0889 第①步：放公海、删项目、删客户的确认框先提示会被收起的没发出录音（只报条数） */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "老板", email: "boss@local", role: "ADMIN", title: "", avatar: null as string | null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma, defaultClient } from "@/lib/prisma";
import { 规则 } from "@/lib/enterprise/rules";
import { 停用清点 } from "@/app/(app)/settings/member-status-actions";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 公海规则 } from "@/lib/enterprise/pool-rules";
import { 删客户录音数 } from "@/lib/enterprise/recording/rec-count";
import { 放回额度预告 } from "@/app/(app)/customers/pool-actions";
import { 删除前清点 } from "@/app/(app)/customers/actions";
import { 项目放回额度预告 } from "@/app/(app)/projects/actions";
import { 删除录音话, 退回客户录音话, 退回项目录音话, 停用录音后果, 申请删除录音话, 记下停用清理 } from "@/lib/enterprise/rec-pending-words";
import { 补内贸线 } from "./helpers/seed-line";

type 人 = { id: string; name: string; role: string };
let 老板: 人;
let 乙: 人;
let 丙: 人;

async function 造人(email: string, name: string, role: string, bizRole: string): Promise<人> {
  const u = await prisma.user.create({ data: { email, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, role };
}
async function 客户(ownerId: string, name: string) {
  return (await prisma.customer.create({ data: { name, phone: "", salesOwnerId: ownerId, contacts: { create: { name: `${name}联系人`, phone: `139${Math.floor(Math.random() * 1e8).toString().padStart(8, "0")}`, isPrimary: true } } } })).id;
}
async function 项目(ownerId: string, customerId: string, data: { phase?: string; result?: string } = {}) {
  return (await prisma.project.create({ data: { name: "一号项目", customerId, ownerId, creatorId: ownerId, ...data } })).id;
}
const 录 = (projectId: string, 谁: 人, status = "待提交") => prisma.entCoachRecording.create({ data: { projectId, authorId: 谁.id, status, sourceKind: "网页录", chunks: 0 } });
function 以<T>(u: 人, f: () => Promise<T>): Promise<T> {
  mocks.user = { ...mocks.user, id: u.id, name: u.name, role: u.role };
  return 以谁的身份(u.id, f);
}

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  公海规则.项目能单独领 = true;
  老板 = await 造人("boss", "老板", "ADMIN", "director");
  乙 = await 造人("yi", "乙", "SALES", "sales");
  丙 = await 造人("bing", "丙", "SALES", "sales");
  await 补内贸线();
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache();
});
afterEach(() => {
  vi.unstubAllEnvs();
  公海规则.项目能单独领 = false;
  忘掉企业版范围();
});

describe("T-0889 放走、删除前的录音条数", () => {
  it("客户退回公海：只数跟着走的项目上没发出的（含别人的）；批量相加；退不了的客户不算；没有就不带", async () => {
    const 甲客 = await 客户(乙.id, "甲客");
    const 走 = await 项目(乙.id, 甲客);
    const 结束 = await 项目(乙.id, 甲客, { result: "流失" });
    await 录(走, 乙);
    await 录(走, 丙, "整理中");
    await 录(走, 乙, "已发出");
    await 录(走, 乙, "已放弃");
    await 录(结束, 乙);
    const 拦客 = await 客户(乙.id, "拦客");
    await 录(await 项目(乙.id, 拦客), 乙);
    await 项目(乙.id, 拦客, { phase: "订单" });
    const 空客 = await 客户(乙.id, "空客");
    await 项目(乙.id, 空客);

    expect((await 以(乙, () => 放回额度预告(1, [甲客]))).录音).toBe(2);
    const 二客 = await 客户(乙.id, "二客");
    await 录(await 项目(乙.id, 二客), 乙);
    const t = performance.now();
    expect((await 以(乙, () => 放回额度预告(4, [甲客, 二客, 拦客, 空客]))).录音).toBe(3);
    console.log(`[T-0889] 退回预告(4 位) ${(performance.now() - t).toFixed(1)}ms`);
    expect(await 以(乙, () => 放回额度预告(1, [空客]))).not.toHaveProperty("录音");
    // 别人的客户自己放不了：不报条数
    expect(await 以(丙, () => 放回额度预告(1, [甲客]))).not.toHaveProperty("录音");
  });

  it("项目退回、删项目框同一个数：这个项目上没发出的；没有就不带", async () => {
    const c = await 客户(乙.id, "甲客");
    const p = await 项目(乙.id, c);
    const 另 = await 项目(乙.id, c);
    await 录(p, 乙);
    await 录(p, 丙, "上传中");
    await 录(另, 乙, "已发出");
    let t = performance.now();
    expect((await 以(乙, () => 项目放回额度预告(p))).录音).toBe(2);
    console.log(`[T-0889] 项目预告 ${(performance.now() - t).toFixed(1)}ms`);
    expect(await 以(乙, () => 项目放回额度预告(另))).not.toHaveProperty("录音");
    t = performance.now();
    expect((await 以(老板, () => 删除前清点([c]))).录音).toBe(2);
    console.log(`[T-0889] 删除前清点 ${(performance.now() - t).toFixed(1)}ms`);
  });

  it("删客户：名下所有项目都算（已结束、别人负责的也进回收站）；回收站里的不算", async () => {
    const c = await 客户(乙.id, "甲客");
    await 录(await 项目(乙.id, c, { result: "流失" }), 丙);
    await 录(await 项目(丙.id, c), 丙);
    const 删了的 = await 项目(乙.id, c);
    await 录(删了的, 乙);
    await prisma.project.update({ where: { id: 删了的 }, data: { deletedAt: new Date(0) } });
    expect((await 以(老板, () => 删除前清点([c]))).录音).toBe(2);
    expect(await 以(老板, () => 删客户录音数([c]))).toBe(2);
    expect(await 以(老板, async () => 删除前清点([await 客户(乙.id, "空客")]))).not.toHaveProperty("录音");
  });

  it("数录音出错不挡退回和删除：回「没数出来」，线索判断照常可选", async () => {
    await setSetting(规则.退回前判断.key, true);
    invalidateSettingsCache();
    const c = await 客户(乙.id, "甲客");
    const p = await 项目(乙.id, c, { phase: "线索" });
    const 错 = vi.spyOn(console, "error").mockImplementation(() => {});
    const 坏 = vi.spyOn(defaultClient.entCoachRecording, "count").mockRejectedValue(new Error("库忙"));
    try {
      const 退 = await 以(乙, () => 放回额度预告(1, [c]));
      expect(退.录音).toBe(-1);
      expect(退.线索判断).toBeTruthy();
      const 单 = await 以(乙, () => 项目放回额度预告(p));
      expect(单.录音).toBe(-1);
      expect(单.线索判断).toBeTruthy();
      expect((await 以(老板, () => 删除前清点([c]))).录音).toBe(-1);
      mocks.user = { ...mocks.user, id: 老板.id, name: 老板.name, role: 老板.role };
      expect(await 停用清点(乙.id)).toMatchObject({ ok: true, 录音: -1 });
      expect(错).toHaveBeenCalled();
    } finally {
      坏.mockRestore();
      错.mockRestore();
    }
    expect(删除录音话(-1)).toBe("没发出的录音条数没数出来；如果有，1 天内从回收站恢复，录音能放回来，过后删除");
    expect(退回项目录音话(-1)).toBe("没发出的录音条数没数出来；如果有，1 天后删除");
    expect(停用录音后果(-1)[0].话).toContain("条数没数出来");
  });

  it("文案：能撤销的、不能撤销的照实分开说", () => {
    expect(删除录音话(2)).toBe("有 2 条录音还没发出，1 天内从回收站恢复，录音能放回来，过后删除");
    expect(退回客户录音话(2)).toBe("有 2 条录音还没发出，撤销能放回来；不撤销的话 1 天后删除");
    expect(退回项目录音话(2)).toBe("有 2 条录音还没发出，1 天后删除");
  });
  it("停用清理开着：确认框和停用后果都不写删除", () => {
    记下停用清理(true);
    try {
      const 话们 = [删除录音话(2), 退回客户录音话(2), 退回项目录音话(2), 停用录音后果(2)[0].话];
      for (const 话 of 话们) expect(话).not.toMatch(/1 天|删掉|后删除/);
      expect(申请删除录音话(2)).toBe("管理员同意后，2 条没存成沟通的录音一起收起来");
    } finally { 记下停用清理(false); }
  });
  it("申请删除框：有没发出的录音写「管理员同意后一起删」，没有不写", async () => {
    const { 问申请删除 } = await import("@/components/DeleteAsk");
    const 框 = async (录音?: number) => {
      let 话们: string[] = [];
      await 问申请删除(async (p) => { 话们 = (p.后果 ?? []).map((x) => String(x.话)); return false; }, { 题: "申请删除项目", 设定: { 门槛: { 最少字数: 0 } as never, 申请: async () => ({ ok: false, error: "" }) }, kind: "project", ids: ["x"], 录音 });
      return 话们.filter((x) => x.includes("录音"));
    };
    expect(await 框(2)).toEqual(["管理员同意后，2 条没存成沟通的录音一起删"]);
    expect(await 框()).toEqual([]);
  });
});
