/**
 * 市场管理兼销售管理：隔级建的项目，五个入口一把尺（详情 / 复盘卡 / 沟通附件 / 项目附件 / 左侧名单），自己记的照给（E-585）。编造数据。
 * 逐处退回源码要红：
 *  - load.ts 可见沟通 / 隔级遮 去掉 → 「详情：能进、没正文没附件」红
 *  - review-card 隔级拒绝去掉 → 「复盘卡：拒、不送模型」红
 *  - access.ts 认沟通 里 被遮项目们 那一道去掉 → 「沟通附件：取不到」红
 *  - access.ts 认父记录 projectId 分支的 查被遮 去掉 → 「项目附件：取不到」红
 *  - access.ts 项目附件入口 的 项目附件被遮 去掉 → 「项目附件入口：不给」红
 *  - list.ts 最近一句 的 被遮的沟通们 去掉 → 「左侧名单：不带隔级那句」红
 *  - 把被遮判定放回 认项目看 → 「兼自己记在隔级项目上的截图」红（误伤沟通附件，E-585）
 *  - load.ts 可见沟通 去掉 自己记的 那支 → 「自己记的正文」红
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null }, 提示: [] as string[] }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/license", async (o) => ({ ...(await o<Record<string, unknown>>()), 读授权: () => ({ 状态: "有效", 授权: { 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: null, 点数只记账: false, 启用功能: ["*"], 签发时间: new Date(0).toISOString() } }) }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => true, chatJSON: async (p: string) => { mocks.提示.push(p); return { 结论: "好", 关键节点: [], 卡点: [], 下次可以怎么做: [], 依据记录ids: [] }; } }));
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 注入开关读取, 注入授权读取 } from "@/lib/capability";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";
import { 认附件父记录, 认父记录, 项目附件入口 } from "@/app/api/attachments/access";
import { 生成项目复盘卡 } from "@/packs/board/lib/review-card";
import { 读名单项目 } from "@/lib/project/list";
import { 团队版字典 } from "@/lib/project/stage-dict";
type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 造人 = async (key: string, bizRole: string, o: object = {}): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role: "SALES", password: "x", active: true } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...o } });
  return { id: u.id, name: key, email: `${key}@x`, role: "SALES", title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>) => { mocks.user = { ...u }; 忘掉企业版范围(); return 以谁的身份(u.id, fn); };
let 兼: 人, 直: 人, 隔: 人, 销售: 人, 纯: 人; const 项: Record<string, { p: string; f: string; fa: string; pa: string }> = {};
beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1"); await resetDb(); invalidateSettingsCache();
  注入开关读取(() => true); 注入授权读取(() => ({ 状态: "有效", 授权: { 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: null, 点数只记账: false, 启用功能: ["*"], 签发时间: new Date(0).toISOString() } }) as never);
  await setSetting("business", { projectMode: true }); await setSetting("enterprise.rule.org_scope", true); invalidateSettingsCache();
  销售 = await 造人("sale", "sales"); 兼 = await 造人("jian", "sales_mgr,marketing_mgr"); 纯 = await 造人("chun", "marketing_mgr");
  直 = await 造人("zhi", "channel_ops", { managerId: 兼.id }); 隔 = await 造人("ge", "channel_ops", { managerId: 直.id });
  let n = 0;
  const 建 = async (键: string, owner: 人, creator: 人, 记人: 人) => {
    const c = await prisma.customer.create({ data: { name: `编造客户${键}`, phone: `1390001000${n++}`, salesOwnerId: owner.id } });
    await prisma.customerCreator.create({ data: { customerId: c.id, userId: creator.id } });
    const p = await prisma.project.create({ data: { name: `编造项目${键}`, customerId: c.id, phase: "订单", node: "生产备货", currency: "CNY", ownerId: owner.id, creatorId: creator.id, amount: 1 } });
    const f = await prisma.followUp.create({ data: { type: "PHONE", title: "", content: `正文标记${键}`, customerId: c.id, ownerId: 记人.id, occurredAt: p.createdAt } });
    await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: p.id, node: "生产备货" } });
    const a = await prisma.attachment.create({ data: { followUpId: f.id, name: "a.png", mime: "image/png", size: 1, sha256: `f${键}`, userId: 记人.id } });
    const b = await prisma.attachment.create({ data: { projectId: p.id, name: "b.pdf", mime: "application/pdf", size: 1, sha256: `p${键}`, userId: owner.id } });
    项[键] = { p: p.id, f: f.id, fa: a.id, pa: b.id };
  };
  await 建("隔", 销售, 隔, 销售); await 建("直", 销售, 直, 销售); await 建("本人", 兼, 隔, 兼); await 建("隔本人记", 销售, 隔, 兼); await 建("纯自建", 销售, 纯, 纯);
  忘掉企业版范围();
});
afterAll(async () => { vi.unstubAllEnvs(); invalidateSettingsCache(); await prisma.$disconnect(); });
const 详情文 = (u: 人, k: string) => 以(u, async () => { const r = await 读项目详情(u as never, 项[k].p); return { 种: r.种, 文: JSON.stringify(r).includes(`正文标记${k}`), 附: JSON.stringify(r).includes("a.png"), 项附: JSON.stringify(r).includes("\"项目附件\"") }; });
const 取 = (u: 人, id: string) => 以(u, async () => { const a = await prisma.$queryRawUnsafe<{ id: string; followUpId: string | null; projectId: string | null }[]>(`SELECT * FROM "Attachment" WHERE id = ?`, id); return "错" in (await 认附件父记录(a[0] as never, false)); });
describe("兼角色 + 隔级", () => {
  it("详情：能进、没正文没附件", async () => expect(await 详情文(兼, "隔")).toEqual({ 种: "有", 文: false, 附: false, 项附: false }));
  it("复盘卡：拒、不送模型", async () => { mocks.提示 = []; const r = await 以(兼, () => 生成项目复盘卡(项.隔.p, 兼.id)); expect(r.ok).toBe(false); expect(mocks.提示.join()).not.toContain("正文标记"); });
  it("沟通附件：取不到", async () => expect(await 取(兼, 项.隔.fa)).toBe(true));
  it("项目附件入口：不给", async () => expect(await 以(兼, () => 项目附件入口(项.隔.p))).toBeNull());
  it("项目附件：取不到", async () => { expect(await 取(兼, 项.隔.pa)).toBe(true); expect("错" in (await 以(兼, () => 认父记录({ projectId: 项.隔.p }, false)))).toBe(true); });
  it("中栏名单：不带隔级那句", async () => { const r = await 以(兼, () => 读名单项目(兼, 团队版字典)); const x = r.rows.find((y) => y.id === 项.隔.p); expect(x).toBeTruthy(); expect(x!.lastNote).toBeNull(); expect(x!.沟通被遮).toBe(true); });
  it("详情和名单带「沟通被遮」标记（界面据此写「沟通内容不可见」）；直属、自己记的没有", async () => {
    expect(await 以(兼, async () => (await 读项目详情(兼 as never, 项.隔.p) as unknown as { props: { p: { 沟通被遮?: boolean } } }).props.p.沟通被遮)).toBe(true);
    expect(await 以(兼, async () => (await 读项目详情(兼 as never, 项.直.p) as unknown as { props: { p: { 沟通被遮?: boolean } } }).props.p.沟通被遮)).toBeUndefined();
    const r = await 以(兼, () => 读名单项目(兼, 团队版字典));
    expect(r.rows.find((y) => y.id === 项.直.p)!.沟通被遮).toBeUndefined();
  });
});
describe("对照", () => {
  it("直属：详情正文照旧", async () => { const r = await 详情文(兼, "直"); expect(r.种).toBe("有"); expect(r.文).toBe(true); });
  it("直属：复盘卡照旧", async () => { const r = await 以(兼, () => 生成项目复盘卡(项.直.p, 兼.id)); expect(r).toMatchObject({ ok: true }); });
  it("直属：项目附件入口照旧", async () => expect(await 以(兼, () => 项目附件入口(项.直.p))).not.toBeNull());
  it("直属：项目附件照旧", async () => expect(await 取(兼, 项.直.pa)).toBe(false));
  it("本人负责：全给", async () => { expect(await 详情文(兼, "本人")).toEqual({ 种: "有", 文: true, 附: true, 项附: true }); expect(await 取(兼, 项.本人.pa)).toBe(false); });
  it("兼自己记在隔级项目上的截图：自己能看（E-585）", async () => expect(await 取(兼, 项.隔本人记.fa)).toBe(false));
  it("兼自己记在隔级项目上的正文：详情给（和客户页一致）", async () => { const r = await 详情文(兼, "隔本人记"); expect(r.文).toBe(true); expect(r.附).toBe(true); expect(r.项附).toBe(false); });
  it("兼自己记在隔级项目上：项目附件仍不给", async () => expect(await 取(兼, 项.隔本人记.pa)).toBe(true));
  it("左侧名单：自己记的那句给、直属的照旧", async () => {
    const r = await 以(兼, () => 读名单项目(兼, 团队版字典));
    expect(r.rows.find((y) => y.id === 项.隔本人记.p)!.lastNote).toContain("正文标记隔本人记");
    expect(r.rows.find((y) => y.id === 项.直.p)!.lastNote).toContain("正文标记直");
  });
});
