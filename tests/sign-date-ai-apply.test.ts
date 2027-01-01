/**
 * 210：首页 AI 推进卡确认时，卡上的签约日期原样交给「改项目节点」（和详情、看板同一个服务端入口，同一事务写入）；缺日期的卡不落库。
 * 打桩 改项目节点，只看交过去的参数（真写入在 sign-date-193.test.ts 的推进用例里已用真库验证）。
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BusinessConfig } from "@/lib/business-config";
import { DEFAULT_BUSINESS } from "@/lib/business-config";

const mocks = vi.hoisted(() => ({ 调用: [] as unknown[][] }));
vi.mock("@/lib/prisma", () => ({ prisma: { project: { findUnique: async () => ({ id: "pj1", phase: "商机", node: "首款到账", result: null }) } }, defaultClient: {} }));
vi.mock("@/lib/audit", () => ({ recordAudit: async () => {} }));
vi.mock("@/lib/project-core/org-rules-store", () => ({ 生效组织规则: async () => ({ 阶段: { 出口叫法: {} } }) }));
vi.mock("@/actions/project-followup-actions", () => ({ 记项目沟通Action: async () => ({ ok: false }) }));
vi.mock("@/actions/project-profile-actions", () => ({ 改项目画像Action: async () => ({ ok: false }) }));
vi.mock("@/app/(app)/projects/actions", () => ({
  改项目节点: async (...a: unknown[]) => { mocks.调用.push(a); return { ok: true, 变了: true }; }, 终止项目进程: async () => ({ ok: false }),
  线索初判Action: async () => ({ ok: false }), 市场复核Action: async () => ({ ok: false }), 销售终验Action: async () => ({ ok: false }),
  总管理终判Action: async () => ({ ok: false }), 销售认领Action: async () => ({ ok: false }),
}));
vi.mock("@/lib/enterprise/blocker-finish", () => ({ 完成卡点并收尾: async () => ({ ok: false }) }));
vi.mock("@/packs/finance/ui/projects/payment-actions", () => ({ 记回款: async () => ({ ok: false }), 删回款: async () => ({ ok: false }), 手填回款汇率: async () => ({ ok: false }) }));
vi.mock("@/app/(app)/customers/[id]/actions", () => ({ saveContact: async () => ({ ok: false }) }));
vi.mock("@/app/(app)/customers/actions", () => ({ deleteCustomers: async () => ({ ok: false }) }));

const { 做项目卡 } = await import("@/lib/agent/apply-project");
const 我 = { id: "u1", name: "乙", role: "SALES" };
const 卡 = (o: Record<string, unknown>) => ({ id: "t", kind: "project_node", customerId: "c1", customerName: "客户甲", reason: "人说的", targetId: "pj1", targetName: "一号项目", 目标: "生产备货", 原因: "", 异常类别: "", 到: { phase: "订单", node: "生产备货" }, 从阶段: "商机", ...o });
const 做 = (o: Record<string, unknown>) => 做项目卡(卡(o) as never, 我, DEFAULT_BUSINESS as BusinessConfig);

describe("推进卡确认：签约日期", () => {
  beforeEach(() => { mocks.调用 = []; });
  it("要签约日期却没填：不落库，说差「签约日期」", async () => {
    const r = await 做({ 要签约日期: true });
    expect(r).toEqual({ ok: false, error: "还差签约日期，填好再确认" });
    expect(mocks.调用).toEqual([]);
  });
  it("填了：作为第 6 个参数交给 改项目节点", async () => {
    const r = await 做({ 要签约日期: true, 签约日期: `${2001}-06-02` });
    expect(r.ok).toBe(true);
    expect(mocks.调用).toHaveLength(1);
    expect(mocks.调用[0][5]).toBe(`${2001}-06-02`);
  });
  it("不要签约日期的卡：第 6 个参数空", async () => {
    await 做({});
    expect(mocks.调用[0][5]).toBeUndefined();
  });
  it("275 批量确认（逐张走同一个入口）：一张有日期、一张没给日期 → 只推有日期的，缺的写明缺签约日期", async () => {
    const 结果 = [];
    for (const o of [{ id: "a", 要签约日期: true, 签约日期: `${2001}-06-02` }, { id: "b", 要签约日期: true }]) 结果.push(await 做(o));
    expect(结果[0].ok).toBe(true);
    expect(结果[1]).toEqual({ ok: false, error: "还差签约日期，填好再确认" });
    expect(mocks.调用).toHaveLength(1);
  });
});
