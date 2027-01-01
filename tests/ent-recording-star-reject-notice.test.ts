/**
 * 录音提名被驳回给提名人发站内通知（T-1195）：带理由 / 没写理由 / 并发只一条 / 停用不发 / 看不到不带客户名项目名 / 自己驳回自己的不发。
 * 不依赖日期：时刻用注入的固定 Date。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 读组织于 } from "@/lib/enterprise/org";
import { 提名, 驳回提名, 读按钮状态 } from "@/packs/coach/lib/recording-star";

type 人 = { id: string; role: string; name: string };
const 人们: Record<string, 人> = {};
const 固定时刻 = new Date(1_000_000_000_000);
let 录音: string;
let 客户: string;
let 项目: string;
const 可见 = async () => true;
const 组织 = () => 读组织于(raw as never);

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting(规则.按组织看客户.key, true);
  for (const [k, bizRole] of [["director", "director"], ["sales_mgr", "sales_mgr"], ["sales", "sales"], ["other", "sales"]]) {
    const u = await raw.user.create({ data: { email: `rsn-${k}`, name: `名-${k}`, title: "", role: k === "director" ? "ADMIN" : "SALES", password: "x" } });
    await raw.entMember.create({ data: { userId: u.id, bizRole } });
    人们[k] = { id: u.id, role: u.role, name: u.name };
  }
  await raw.entMember.update({ where: { userId: 人们.sales.id }, data: { managerId: 人们.sales_mgr.id } });
  客户 = (await raw.customer.create({ data: { name: "测试客户甲", phone: "13700000000", salesOwnerId: 人们.sales.id } })).id;
  项目 = (await raw.project.create({ data: { name: "测试项目乙", customerId: 客户, ownerId: 人们.sales.id, creatorId: 人们.sales.id } })).id;
  const f = await raw.followUp.create({ data: { type: "PHONE", title: "", content: "x", customerId: 客户, ownerId: 人们.sales.id, occurredAt: 固定时刻 } });
  await raw.followUpProject.create({ data: { followUpId: f.id, projectId: 项目, node: "线索" } });
  录音 = (await raw.attachment.create({ data: { followUpId: f.id, name: "通话.mp3", mime: "audio/mpeg", size: 10, sha256: "0".repeat(64), userId: 人们.sales.id } })).id;
});
afterEach(() => {
  vi.unstubAllEnvs();
  忘掉企业版范围();
});

async function 提(k: string): Promise<string> {
  const r = await 提名(人们[k], await 组织(), 录音, "", 可见);
  if (!r.ok) throw new Error(r.error);
  return r.id;
}
const 驳 = async (k: string, id: string, 理由: string) => 驳回提名(人们[k], await 组织(), id, 理由, 固定时刻, 可见);
const 通知们 = () => raw.entNotice.findMany();

describe("驳回提名 → 通知提名人", () => {
  it("带理由（号码打码）、带客户名项目名和链接；按钮状态只给提名人理由", async () => {
    const id = await 提("sales");
    expect((await 驳("sales_mgr", id, "听不清 13812345678")).ok).toBe(true);
    const n = await 通知们();
    expect(n).toHaveLength(1);
    expect(n[0]).toMatchObject({ userId: 人们.sales.id, kind: "录音", link: `/projects/${项目}` });
    expect(n[0].title).toContain("测试客户甲");
    expect(n[0].title).toContain("测试项目乙");
    expect(n[0].body).toContain("理由：听不清");
    expect(n[0].body).not.toContain("13812345678");
    expect((await 读按钮状态(人们.sales, await 组织(), 录音, 可见))?.驳回理由).toContain("听不清");
    expect((await 读按钮状态(人们.sales_mgr, await 组织(), 录音, 可见))?.驳回理由).toBeNull();
  });
  it("没写理由驳不掉，不发通知", async () => {
    const id = await 提("sales");
    expect(await 驳("sales_mgr", id, "  ")).toEqual({ ok: false, error: "请写一句驳回理由" });
    expect(await 通知们()).toHaveLength(0);
    expect((await 读按钮状态(人们.sales, await 组织(), 录音, 可见))?.驳回理由).toBeNull();
  });
  it("两位确认人同时驳回只发一条", async () => {
    const id = await 提("sales");
    const r = await Promise.all([驳("sales_mgr", id, "甲"), 驳("director", id, "乙")]);
    expect(r.filter((x) => x.ok)).toHaveLength(1);
    expect(await 通知们()).toHaveLength(1);
  });
  it("提名人已停用：不发，驳回照成", async () => {
    const id = await 提("sales");
    await raw.user.update({ where: { id: 人们.sales.id }, data: { active: false } });
    // 录音负责人也是他：停用后不在直属上级的下级里，由总管理驳
    expect((await 驳("director", id, "甲")).ok).toBe(true);
    expect(await 通知们()).toHaveLength(0);
  });
  it.each(["转给别人", "进公海"])("客户%s：收到，不露客户名和项目名、没链接", async (怎么) => {
    const id = await 提(怎么 === "转给别人" ? "sales" : "other");
    if (怎么 === "转给别人") {
      await raw.customer.update({ where: { id: 客户 }, data: { salesOwnerId: 人们.other.id } });
      await raw.project.update({ where: { id: 项目 }, data: { ownerId: 人们.other.id } });
      // 原负责人已不带这条：跟进仍记在他名下，由总管理驳回
    } else {
      await raw.customerPool.create({ data: { customerId: 客户, at: 固定时刻 } });
    }
    忘掉企业版范围();
    expect((await 驳("director", id, "测试客户甲那段听不清")).ok).toBe(true);
    const n = await 通知们();
    expect(n).toHaveLength(1);
    expect(`${n[0].title}${n[0].body}`).not.toMatch(/测试客户甲|测试项目乙/);
    expect(n[0].link).toBeNull();
    expect(n[0].body).toMatch(/理由请直接问(?!确认人).+/); // 手填的理由可能写着客户名，不带
  });
  it("自己驳回自己的提名：不发", async () => {
    const id = await 提("sales_mgr");
    expect((await 驳("sales_mgr", id, "甲")).ok).toBe(true);
    expect(await 通知们()).toHaveLength(0);
  });
});
