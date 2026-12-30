/**
 * T-0505 项目附件重试按内容认（服务端这一半）：
 *   - 项目附件列表、回款凭证列表各多返回 sha256（库里本来就存了）；发票附件、联系人 / 线索 / 沟通的附件列表返回内容不变
 *   - 只给本来就看得到这份列表的人：看不到项目的人列项目附件 / 回款凭证拿不到任何内容
 * 测试数据都是编的；不依赖今天。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 列附件, 存附件 } from "@/lib/attachments";
import { 传凭证附件, 建发票 } from "@/packs/finance/lib/proof-db";
import { 列凭证Action } from "@/packs/finance/ui/projects/id/proof-actions";
import { GET as 列, POST as 传 } from "@/app/api/attachments/route";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 北京日 } from "./helpers/beijing-date";

const 附件夹 = fs.mkdtempSync(path.join(os.tmpdir(), "crm-t3sha-"));
const 原数据夹 = process.env.CRM_DATA_DIR;
process.env.CRM_DATA_DIR = 附件夹;
afterAll(async () => {
  if (原数据夹 === undefined) delete process.env.CRM_DATA_DIR;
  else process.env.CRM_DATA_DIR = 原数据夹;
  fs.rmSync(附件夹, { recursive: true, force: true });
  await prisma.$disconnect();
});

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 销售: 人, 别的销售: 人, 财务: 人;
let 项目id = "", 联系人id = "";
const T0 = 1_900_000_000_000;
const sha = (s: string) => crypto.createHash("sha256").update(new TextEncoder().encode(s)).digest("hex");
const 造人 = async (key: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: key, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 字节 = (s: string) => new TextEncoder().encode(s) as Uint8Array<ArrayBuffer>;

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  销售 = await 造人("t3-s1", "SALES", "sales");
  别的销售 = await 造人("t3-s2", "SALES", "sales");
  财务 = await 造人("t3-fin", "SALES", "admin");
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  开票列表财务.add(财务.id);
  await setSetting(可标已开票键, [财务.id]);
  await 写能力开关("finance-mgmt", true); await 写能力开关("finance-proof", true); await 写能力开关("invoice-by-amount", true);
  const c = await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 销售.id } });
  联系人id = (await prisma.contact.create({ data: { customerId: c.id, name: "编造联系人" } })).id;
  项目id = (await prisma.project.create({ data: { name: "编造订单一", customerId: c.id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", amount: 100000, currency: "CNY" } })).id;
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });

describe("T-0505 列表带 sha256（只给看得到这份列表的人）", () => {
  it("项目附件列表（GET /api/attachments?projectId=）每个附件带 sha256，等于文件字节的 sha256", async () => {
    mocks.user = { ...销售 };
    const 体 = 字节("%PDF-1.4 合同");
    const r = await 以(销售, () => 传(new Request(`http://x/api/attachments?projectId=${项目id}&name=a.pdf&tag=${encodeURIComponent("合同")}`, { method: "POST", body: 体, headers: { "Content-Type": "application/pdf", "Content-Length": String(体.byteLength) } })));
    expect(r.status).toBe(200);
    const l = await 以(销售, () => 列(new Request(`http://x/api/attachments?projectId=${项目id}&tag=${encodeURIComponent("合同")}`)));
    const j = (await l.json()) as { 附件: { name: string; sha256?: string }[] };
    expect(j.附件).toHaveLength(1);
    expect(j.附件[0].sha256).toBe(sha("%PDF-1.4 合同"));
  });

  it("看不到这个项目的人列不出项目附件，响应里没有任何 sha256", async () => {
    await 存附件(prisma, { 挂在: { projectId: 项目id }, name: "b.pdf", mime: "application/pdf", 字节: 字节("内容乙"), userId: 销售.id, tag: "其它" });
    const l = await 以(别的销售, () => 列(new Request(`http://x/api/attachments?projectId=${项目id}`)));
    expect(l.status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(await l.json())).not.toContain(sha("内容乙"));
  });

  it("项目以外（联系人、线索）的附件列表返回内容不变：没有 sha256 这一项", async () => {
    await 存附件(prisma, { 挂在: { contactId: 联系人id }, name: "c.jpg", mime: "image/jpeg", 字节: 字节("图丙"), userId: 销售.id, tag: "名片" });
    const 行们 = await 列附件(prisma, { contactId: 联系人id });
    expect(行们).toHaveLength(1);
    expect(Object.keys(行们[0])).not.toContain("sha256");
  });

  it("回款凭证列表（列凭证Action，回款）带 sha256；发票附件列表不带；发票附件的列表不带", async () => {
    const 款 = (await prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: new Date(T0), currency: "CNY", amount: 100, userId: 销售.id } })).id;
    const 传一份 = await 以(销售, () => 传凭证附件({ ...销售 }, { paymentId: 款 }, { name: "凭证.pdf", mime: "application/pdf", 字节: new Uint8Array([1, 2, 3, 4]) }));
    expect(传一份.ok).toBe(true);
    const 期望 = crypto.createHash("sha256").update(new Uint8Array([1, 2, 3, 4])).digest("hex");
    const 列 = await 以(销售, () => 列凭证Action({ paymentId: 款 }));
    if (!列.ok) throw new Error("列凭证失败");
    expect(列.附件们).toHaveLength(1);
    expect((列.附件们[0] as { sha256?: string }).sha256).toBe(期望);

    const 票 = await 以(财务, () => 建发票({ ...财务 }, 项目id, { amount: 1000, currency: "CNY", invoiceDate: 北京日(new Date(T0)), invoiceNo: "T3-1" }));
    if (!票.ok) throw new Error("建发票失败");
    await 以(财务, () => 传凭证附件({ ...财务 }, { invoiceId: 票.id }, { name: "发票.pdf", mime: "application/pdf", 字节: new Uint8Array([9, 9]) }));
    const 发 = await 以(财务, () => 列凭证Action({ invoiceId: 票.id }));
    if (!发.ok) throw new Error("列发票附件失败");
    expect(发.附件们).toHaveLength(1);
    expect(Object.keys(发.附件们[0])).not.toContain("sha256");
  });

  it("回款凭证：别的销售（看不到这个项目）列不到，响应里没有 sha256", async () => {
    const 款 = (await prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: new Date(T0), currency: "CNY", amount: 100, userId: 销售.id } })).id;
    await 以(销售, () => 传凭证附件({ ...销售 }, { paymentId: 款 }, { name: "凭证.pdf", mime: "application/pdf", 字节: new Uint8Array([1, 2, 3, 4]) }));
    const r = await 以(别的销售, () => 列凭证Action({ paymentId: 款 }));
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).not.toContain("sha256");
  });
});
