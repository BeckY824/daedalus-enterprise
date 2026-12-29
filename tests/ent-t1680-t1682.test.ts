/**
 * T-1680 再次新建的审批卡写清批的是谁；T-1682 一批正在撤回 / 恢复时不让再导同来源的表。数据全是编造的。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const 当前 = vi.hoisted(() => ({ me: null as null | { id: string; name: string } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => 当前.me, currentUser: async () => 当前.me, getCurrentUser: async () => 当前.me }));
vi.mock("@/lib/enterprise/import-perm", async (o) => ({ ...(await o<object>()), 最高管理: async () => true, 导入挡话: async () => null }));
vi.mock("@/lib/enterprise-import/apply", async (o) => ({ ...(await o<object>()), 写一批: vi.fn(async () => ({ 完了: false, 新建: 0, 更新: 0, 冲突: 0, 失败: 0 })) }));

import { resetDb } from "./reset";
import { prisma } from "@/lib/prisma";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 读重复咨询栏 } from "@/lib/enterprise/repeat-inquiry-v1-board";
import { 写一批 } from "@/lib/enterprise-import/apply";
import { 正式导入一段 } from "@/app/(app)/settings/enterprise-import-actions";
import { 试跑 } from "@/lib/enterprise-import/report";

const 号 = "13800138000";
async function 人(id: string, name: string) {
  await prisma.user.create({ data: { id, email: `${id}@x.test`, name, title: "", role: "SALES", password: "x" } });
  return { id, name };
}
beforeEach(async () => {
  await resetDb();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  vi.mocked(写一批).mockClear();
});
afterEach(() => { vi.unstubAllEnvs(); });

const 起 = new Date(Date.UTC(2001, 0, 1));
async function 审批(payload: unknown) {
  const 批人 = await 人("boss1", "上级");
  const 申 = await 人("sales2", "乙");
  await prisma.entRepeatCreateGate.create({ data: { numberValue: 号, userId: 申.id, approverId: 批人.id, prevAt: 起, payload: typeof payload === "string" ? payload : JSON.stringify(payload) } });
  return { 批人, 申 };
}
async function 理由(userId: string, keyValue: string, repeatReason: string, 序: number) {
  const c = await prisma.customer.create({ data: { name: `编的老客户${序}`, phone: "", salesOwnerId: userId } });
  await prisma.entDupeHit.create({ data: { userId, keyType: "手机号", keyValue, customerId: c.id, repeatChoice: "填理由新建", repeatReason, createdAt: new Date(起.getTime() + 序 * 1000) } });
}

describe("T-1680 审批卡", () => {
  it("带新客户名和同一人同一号码最近一条理由；别人的、别的号码的不取", async () => {
    const x = await 审批({ 客户: { name: "编的新客户" } });
    await 理由(x.申.id, 号, "旧理由", 1);
    await 理由(x.申.id, 号, "只是号码巧合", 2);
    await 理由(x.申.id, "13900139000", "别的号码", 3);
    await 理由(x.批人.id, 号, "别人的", 4);
    const [行] = (await 读重复咨询栏(x.批人)).待审;
    expect(行).toMatchObject({ 新客户名: "编的新客户", 理由: "只是号码巧合" });
  });
  it("没写理由、老数据没有名字（含内容读不出来）写没填", async () => {
    const x = await 审批("{截断");
    await prisma.entRepeatCreateGate.create({ data: { numberValue: 号, userId: x.申.id, approverId: x.批人.id, prevAt: 起 } });
    const 行们 = (await 读重复咨询栏(x.批人)).待审;
    expect(行们.map((r) => [r.新客户名, r.理由])).toEqual([["没填", "没填"], ["没填", "没填"]]);
  });
  it("名字和理由里的手机号不露全号", async () => {
    const x = await 审批({ 客户: { name: "编的 13912345678" } });
    await 理由(x.申.id, 号, "对方电话 13912345678 是另一家", 1);
    const [行] = (await 读重复咨询栏(x.批人)).待审;
    expect(行.新客户名 + 行.理由).not.toContain("13912345678");
  });
});

const 批 = (source: string, status: string) => prisma.entImportBatch.create({ data: { source, status } });
const 拒话 = "上一批还在撤回，先点『接着撤回』做完再导";
const 恢复拒话 = "上一批还在恢复，先点『接着恢复』做完再导";

describe("T-1682 撤回中不让导", () => {
  beforeEach(async () => { 当前.me = await 人("admin1", "管理员"); });
  const 导 = async (旧源: string, 旧态: string, 新态 = "preview") => {
    await 批(旧源, 旧态);
    const 新 = await 批("excel", 新态);
    return { r: await 正式导入一段(新.id), 新 };
  };
  for (const 态 of ["reverting", "restoring"]) {
    it(`同来源有一批 ${态}：拒绝，一行不写`, async () => {
      const { r, 新 } = await 导("excel", 态);
      expect(JSON.stringify(r)).toContain(态 === "restoring" ? 恢复拒话 : 拒话);
      expect(写一批).not.toHaveBeenCalled();
      expect((await prisma.entImportBatch.findUnique({ where: { id: 新.id } }))?.status).toBe("preview");
    });
  }
  it("来源不同照常导", async () => {
    await 导("feishu", "reverting");
    expect(写一批).toHaveBeenCalled();
  });
  it("自己写了一半接着写不拦", async () => {
    await 导("excel", "reverting", "applying");
    expect(写一批).toHaveBeenCalled();
  });
  it("上一批撤完了 / 没撤回照常导", async () => {
    await 批("excel", "reverted");
    await 导("excel", "done");
    expect(写一批).toHaveBeenCalled();
  });
  it("预检之后别人才开始撤回：点正式导入那一刻拦下", async () => {
    const 旧 = await 批("excel", "done");
    const 新 = await 批("excel", "preview");
    await prisma.entImportBatch.update({ where: { id: 旧.id }, data: { status: "reverting" } });
    expect(JSON.stringify(await 正式导入一段(新.id))).toContain(拒话);
    expect(写一批).not.toHaveBeenCalled();
  });
});

describe("T-1682 判完到写入之间别人点了撤回", () => {
  for (const [态, 话] of [["reverting", 拒话], ["restoring", 恢复拒话]]) {
    it(`改成 applying 之后再查到 ${态}：退回原状态，一行客户不写`, async () => {
      const me = await 人("admin1", "管理员");
      const { 写一批: 真写 } = await vi.importActual<typeof import("@/lib/enterprise-import/apply")>("@/lib/enterprise-import/apply");
      const { 批次Id } = await 试跑({ 来源: "excel", 用户Id: me.id, 表: [{ 名: "客户.xlsx", 实体: "customer", 表头: ["记录ID", "客户名称", "手机号码"], 行: [["C1", "编的导入客户", "13700000009"]], 行号: [2], 提醒: [] }], 建议器: null });
      const { 定这批业务线 } = await vi.importActual<typeof import("@/lib/enterprise-import/apply")>("@/lib/enterprise-import/apply");
      await 定这批业务线(批次Id, "暂不分配");
      await 批("excel", 态);
      await expect(真写(批次Id, me)).rejects.toThrow(话);
      expect((await prisma.entImportBatch.findUnique({ where: { id: 批次Id } }))?.status).toBe("preview");
      expect(await prisma.customer.count()).toBe(0);
    });
  }
});
