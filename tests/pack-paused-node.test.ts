/** 停财务时推节点照常成、财务的表一行不动（T-1813 审一必改 1）；没停时那些行照建，证明开关真开着。数据编造。 */
import { afterAll, beforeAll, expect, it, vi } from "vitest";
vi.hoisted(() => { process.env.CRM_PACKS_PAUSED = "财务"; process.env.CRM_ENTERPRISE = "1"; });
vi.mock("@/lib/new-feature-gate", async (o) => ({ ...(await o<object>()), 新功能开着: () => true }));
vi.mock("@/lib/capability", async (o) => ({ ...(await o<object>()), 新功能开着: () => true }));
import { defaultClient as db } from "@/lib/prisma";
import { 改项目节点 } from "@/lib/project/node-write";
import { resetDb } from "./reset";
const at = new Date(1_700_000_000_000); // 注入的固定时钟
let 人 = "", 客 = "";
const 停 = (v: string) => void (process.env.CRM_PACKS_PAUSED = v);
beforeAll(async () => {
  停(""); await resetDb();
  const g = globalThis as never as { __newFeatureGate: unknown; __capabilityGate: unknown }; g.__newFeatureGate = () => true; g.__capabilityGate = () => true;
  人 = (await db.user.create({ data: { email: "s@example.test", name: "编的", password: "x", role: "ADMIN" } })).id;
  客 = (await db.customer.create({ data: { name: "编的客户", phone: "", salesOwnerId: 人 } })).id;
});
afterAll(async () => { 停(""); await resetDb(); await db.$disconnect(); });
const 造 = async (phase: string, node: string) => (await db.project.create({ data: { name: "编的项目", customerId: 客, ownerId: 人, creatorId: 人, phase, node, amount: 1000, currency: "USD" } as never })).id;
const 走 = (id: string, 从: [string, string], 到: [string, string], result: string | null = null) => db.$transaction((tx) => 改项目节点(tx, { projectId: id, 从: { phase: 从[0], node: 从[1], result: null }, 到: { phase: 到[0], node: 到[1], result }, 操作人: { id: 人 }, 另写: {}, 留痕: { userId: 人, at } } as never), { timeout: 20000 });
for (const 态 of ["", "财务"]) {
  const 名 = 态 ? "停财务" : "没停";
  it(`${名}：推进到生产备货`, async () => {
    停(""); const id = await 造("订单", "合同签订"); 停(态);
    await 走(id, ["订单", "合同签订"], ["订单", "生产备货"]);
    expect(await db.entShipment.count({ where: { projectId: id } })).toBe(态 ? 0 : 1);
    expect((await db.project.findUnique({ where: { id } }))?.node).toBe("生产备货");
  });
  it(`${名}：外币项目成单`, async () => {
    停(""); const id = await 造("商机", "方案敲定"); 停(态);
    await 走(id, ["商机", "方案敲定"], ["订单", "合同签订"]);
    expect(await db.entProjectFx.count({ where: { projectId: id } })).toBe(态 ? 0 : 1);
    expect((await db.project.findUnique({ where: { id } }))?.phase).toBe("订单");
  });
  it(`${名}：有待开票申请的丢单`, async () => {
    停(""); const id = await 造("订单", "合同签订");
    await db.entInvoiceRequest.create({ data: { projectId: id, status: "待开", title: "编的抬头", invoiceKind: "专票", amount: 1, currency: "USD", byUserId: 人 } as never }).catch((e) => console.log("造申请失败", String(e).slice(-200)));
    停(态); await 走(id, ["订单", "合同签订"], ["订单", "合同签订"], "丢单");
    expect((await db.project.findUnique({ where: { id } }))?.result).toBe("丢单");
    expect((await db.entInvoiceRequest.findFirstOrThrow({ where: { projectId: id } })).status === "待开").toBe(!!态);
  });
}

it("停着：遮底价、看金额、拦删凭证的判断不变，只有顺带写的步跳过", async () => {
  const { 在用, 装着 } = await import("@/packs/installed");
  停("财务");
  expect([装着("财务"), 在用("财务"), 在用("教练")]).toEqual([true, false, true]);
  停("");
  expect(在用("财务")).toBe(true);
});
