/** T-1853 乙四甲：打法审过、录音提名确认时可附一句。不依赖日期 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 补两边分 } from "./playbook-scores";
import { invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import * as 打法 from "@/packs/coach/lib/playbook-db";
import { setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 读组织于 } from "@/lib/enterprise/org";
import { 提名, 确认提名 } from "@/packs/coach/lib/recording-star";

const 现在 = new Date(1_700_020_000_000);
const 人 = {} as Record<"写" | "送" | "审", { id: string; name: string; role: string }>;

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  for (const k of ["写", "送", "审"] as const) {
    const u = await raw.user.create({ data: { email: `an-${k}`, name: `名-${k}`, role: "SALES", password: "x" } });
    人[k] = { id: u.id, name: u.name, role: u.role };
  }
});
afterEach(() => vi.unstubAllEnvs());

async function 送审版() {
  const r = await 打法.存草稿(人.写, { 层: "行业", 标题: "嫌价格高", 业务线: null, 阶段: null, 信号: "客户说贵", 怎么判断: "先分清原因", 怎么说: "讲清差别", 不许说: "不承诺" }, 现在);
  if (!r.ok) throw new Error(r.error);
  await 打法.送审(人.送, r.versionId, 现在);
  await 补两边分(r.versionId);
  return r.versionId;
}
const 通知们 = () => raw.entNotice.findMany({ select: { userId: true, body: true } });
const 通过记录 = () => raw.auditLog.findFirst({ where: { entity: "EntPlaybook", summary: { endsWith: "审过生效" } } });

describe("打法审过附一句", () => {
  it("写了附言：操作记录记下、只给提交人一条、手机号打码", async () => {
    const v = await 送审版();
    expect(await 打法.审过(人.审, { versionId: v, 送审于: 现在, 能审: true, 附言: " 可以，回头打 13800000000 " }, 现在)).toEqual({ ok: true });
    const 句 = JSON.parse((await 通过记录())!.detail!).附言 as string;
    expect(句).toContain("可以，回头打");
    expect(句).not.toContain("13800000000");
    const n = await 通知们();
    expect(n).toEqual([{ userId: 人.送.id, body: `附言：${句}` }]);
  });
  it("没写：照样通过，不发通知、操作记录没有 detail", async () => {
    const v = await 送审版();
    expect(await 打法.审过(人.审, { versionId: v, 送审于: 现在, 能审: true, 附言: "  " }, 现在)).toEqual({ ok: true });
    expect((await 通过记录())!.detail).toBeNull();
    expect(await 通知们()).toEqual([]);
  });
  it("超过 100 字拒、状态不变；没权限的先判权限", async () => {
    const v = await 送审版();
    const 长 = "好".repeat(101);
    expect(await 打法.审过(人.审, { versionId: v, 送审于: 现在, 能审: false, 附言: 长 }, 现在)).toEqual({ ok: false, error: "你不能审打法" });
    expect(await 打法.审过(人.审, { versionId: v, 送审于: 现在, 能审: true, 附言: 长 }, 现在)).toEqual({ ok: false, error: "附的话最多 100 字" });
    expect((await raw.entPlaybookVersion.findUniqueOrThrow({ where: { id: v } })).status).toBe("待审");
    expect(await 通知们()).toEqual([]);
  });
});

describe("录音提名确认附一句", () => {
  const 员 = {} as Record<"提" | "确" | "外", { id: string; name: string; role: string }>;
  const 可见 = async () => true;
  const 组织 = () => 读组织于(raw as never);
  let 客户: string;
  let 星: string;
  const 入 = { title: "开场", body: "先问需求", sceneId: null, bizLine: "通用" };
  beforeEach(async () => {
    await setSetting(规则.按组织看客户.key, true);
    for (const [k, bizRole] of [["提", "sales"], ["确", "sales_mgr"], ["外", "sales"]] as const) {
      const u = await raw.user.create({ data: { email: `ans-${k}`, name: `员-${k}`, role: "SALES", password: "x" } });
      await raw.entMember.create({ data: { userId: u.id, bizRole } });
      员[k] = { id: u.id, name: u.name, role: u.role };
    }
    await raw.entMember.update({ where: { userId: 员.提.id }, data: { managerId: 员.确.id } });
    客户 = (await raw.customer.create({ data: { name: "测试客户甲", phone: "13700000000", salesOwnerId: 员.提.id } })).id;
    const f = await raw.followUp.create({ data: { type: "PHONE", title: "", content: "x", customerId: 客户, ownerId: 员.提.id, occurredAt: 现在 } });
    const a = await raw.attachment.create({ data: { followUpId: f.id, name: "通话.mp3", mime: "audio/mpeg", size: 10, sha256: "0".repeat(64), userId: 员.提.id } });
    const r = await 提名(员.提, await 组织(), a.id, "", 可见);
    if (!r.ok) throw new Error(r.error);
    星 = r.id;
  });
  const 确 = async (k: "确" | "外", 附言?: string) => 确认提名(员[k], await 组织(), 星, { ...入, 附言 }, 现在, 可见);
  const 记录 = () => raw.auditLog.findFirst({ where: { entity: "EntRecordingStar", summary: { startsWith: "确认录音加精" } } });
  const 通知 = () => raw.entNotice.findMany({ select: { userId: true, body: true, title: true, link: true } });

  it("写了附言：操作记录记下、只给提名人一条、手机号打码", async () => {
    expect((await 确("确", " 讲得好，回头打 13800000000 ")).ok).toBe(true);
    const 句 = JSON.parse((await 记录())!.detail!).附言 as string;
    expect(句).toContain("讲得好");
    expect(句).not.toContain("13800000000");
    const n = await 通知();
    expect(n).toHaveLength(1);
    expect(n[0]).toMatchObject({ userId: 员.提.id, body: `附言：${句}`, link: `/customers/${客户}` });
  });
  it("没写：照样确认，不发通知、操作记录没有 detail", async () => {
    expect((await 确("确", "  ")).ok).toBe(true);
    expect((await 记录())!.detail).toBeNull();
    expect(await 通知()).toEqual([]);
  });
  it("超过 100 字拒、状态不变；不是确认人的先判权限", async () => {
    const 长 = "好".repeat(101);
    expect(await 确("外", 长)).toEqual({ ok: false, error: "你不是这条录音的确认人" });
    expect(await 确("确", 长)).toEqual({ ok: false, error: "附的话最多 100 字" });
    expect((await raw.entRecordingStar.findUniqueOrThrow({ where: { id: 星 } })).status).toBe("待确认");
    expect(await 通知()).toEqual([]);
  });
  it("提名人看不到客户了：不带客户名和附言", async () => {
    await raw.customerPool.create({ data: { customerId: 客户, at: 现在 } });
    忘掉企业版范围();
    expect((await 确("确", "测试客户甲这段好")).ok).toBe(true);
    const n = await 通知();
    expect(n).toHaveLength(1);
    expect(`${n[0].title}${n[0].body}`).not.toContain("测试客户甲");
    expect(n[0].link).toBeNull();
  });
});
