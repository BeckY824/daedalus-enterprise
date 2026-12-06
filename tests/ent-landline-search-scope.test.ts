/**
 * 按座机找人不越权（B1-4，P2-L1f + 子表号码）：销售只查得到自己可见范围内的座机客户；公海按 P-公海-21（别线只给名字、不给联系人号码）；
 * 按线只读的管理员只看本线；AI 对话工具（query_records 联系人、找人详）与全局搜索走同一个可见过滤。
 * 两字中文、带字母的词仍走原路径（名字 contains），不被当成座机。
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "x", email: "x@local", role: "SALES", title: "", avatar: null as string | null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 无负责人占位邮箱 } from "@/lib/pool";
import { 全局搜索 } from "@/app/(app)/global-search";
import { TOOL_MAP, type ToolContext } from "@/lib/agent/tools";
import { 找人详 } from "@/lib/agent/find-name";

const 座机 = { 甲: "02155550101", 乙: "02155550202", 池内线: "02155550303", 池别线: "02155550404" };
let 销售甲 = "", 销售乙 = "", 外贸只读 = "";

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await prisma.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
  const 人 = async (key: string, bizRole: string, line: string | null) => {
    const u = await raw.user.create({ data: { email: `${key}@test`, name: key, title: "", role: "SALES", password: "x", active: true } });
    await raw.entMember.create({ data: { userId: u.id, bizRole, line } });
    return u.id;
  };
  销售甲 = await 人("sa", "sales", "内贸");
  销售乙 = await 人("sb", "sales", "内贸");
  外贸只读 = await 人("ro", "admin", "外贸");
  const 占位 = await raw.user.create({ data: { email: 无负责人占位邮箱, name: "占位", title: "", role: "SALES", password: "x", active: false } });
  const 造 = async (id: string, 机: string, owner: string, 线: string | null, 池 = false) => {
    await raw.customer.create({ data: { id, name: `座机客户${id}`, phone: "", salesOwnerId: owner, bizLine: 线 } });
    await raw.contact.create({ data: { id: `p${id}`, name: `联系${id}`, phone: "", customerId: id, isPrimary: true } });
    await raw.contactMethod.create({ data: { customerId: id, contactId: `p${id}`, kind: "landline", value: 机, numberKey: 机 } });
    if (池) await raw.customerPool.create({ data: { customerId: id, reason: "手动", at: new Date(0) } });
  };
  await 造("ca", 座机.甲, 销售甲, "内贸");
  await 造("cb", 座机.乙, 销售乙, "内贸");
  await 造("cpin", 座机.池内线, 占位.id, "内贸", true);
  await 造("cpout", 座机.池别线, 占位.id, "外贸", true);
  忘掉企业版范围();
}, 120_000);
afterAll(async () => {
  vi.unstubAllEnvs();
  忘掉企业版范围();
  await prisma.$disconnect();
});

const 以 = <T,>(id: string, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...mocks.user, id }; return 以谁的身份(id, fn); };
const 全 = (id: string, k: string) => 以(id, async () => JSON.stringify(await 全局搜索(k)));
const 找 = (id: string, k: string) => 以(id, async () => JSON.stringify(await 找人详(k, (x) => x, (v) => v, id)));
/** 工具回显里会带上查询词本身，先去掉再看有没有带出库里的号码 */
const 去掉查询词 = (出: string, 词: string) => 出.replaceAll(词, "");
const ctx = (id: string): ToolContext => ({ userId: id, userName: "x", b: { customer: "客户", brief: "", statusLabels: {}, 术语: {} } as never, recordOffset: 0, proposals: [] });
const 联系人查 = (id: string, 值: string) =>
  以(id, async () => JSON.stringify(await TOOL_MAP.get("query_records")!.run({ 表: "联系人", 条件: [{ 字段: "电话", 运算: "包含", 值 }] } as never, ctx(id))));

describe("座机查询不越权", () => {
  it("销售甲：全局搜索、找人、AI 联系人表都只中自己名下，查不到同事的座机客户", async () => {
    for (const 查 of [全, 找, 联系人查]) {
      expect(await 查(销售甲, "5555010")).toContain("联系ca");
      expect(await 查(销售甲, "5555020")).not.toContain("联系cb");
      expect(await 查(销售甲, 座机.乙)).not.toContain("联系cb");
    }
    expect(await 全(销售乙, "5555020")).toContain("座机客户cb");
    expect(await 全(销售乙, "5555010")).not.toContain("座机客户ca");
  });
  it("公海：片段谁都查不到；整号命中也不带出号码（P-公海-21）", async () => {
    for (const 查 of [全, 找, 联系人查]) {
      expect(await 查(销售甲, "5555030")).not.toContain("cpin");
      expect(await 查(销售甲, "5555040")).not.toContain("cpout");
    }
    const 别线整号 = await 全(销售甲, 座机.池别线);
    // 本分支不新增口径：整号命中时现行全局搜索照旧给名字（联系人名也在）；这里只守「号码本身不出」，别线联系人名是否也该藏见交回「待问」
    for (const 出 of [别线整号, await 联系人查(销售甲, 座机.池别线), await 找(销售甲, 座机.池别线)]) expect(去掉查询词(出, 座机.池别线)).not.toContain("5550404");
  });
  it("按线只读的管理员（外贸）：不越界看内贸名下和内贸公海的座机客户", async () => {
    for (const 查 of [全, 找, 联系人查]) {
      expect(await 查(外贸只读, 座机.甲)).not.toContain("联系ca");
      expect(去掉查询词(await 查(外贸只读, 座机.池内线), 座机.池内线)).not.toContain("5550303");
      expect(await 查(外贸只读, "5555030")).not.toContain("cpin");
    }
  });
});

describe("两字中文、带字母仍走原路径", () => {
  it("两字中文按名字 contains 命中；带字母的词不被当座机", async () => {
    expect(await 全(销售甲, "座机")).toContain("座机客户ca");
    expect(await 全(销售甲, "ca")).toContain("座机客户ca");
    expect(await 全(销售甲, "ab5555010")).not.toContain("联系ca");
  });
});
