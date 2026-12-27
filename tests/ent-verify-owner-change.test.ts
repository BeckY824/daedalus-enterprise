/** T-1276：线索等负责人确认期间换了负责人，新负责人收到同一条待办，原来那位的算办完 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 验证待办通知, 转项目通知, 验证待办跟人 } from "@/lib/enterprise/notice-sources";
import { 消息现况们 } from "@/lib/enterprise/notice-live";

describe("线索待确认时换负责人", () => {
  beforeEach(async () => { await resetDb(); invalidateSettingsCache(); vi.stubEnv("CRM_ENTERPRISE", "1"); });
  afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); });

  it("新负责人收到一条、不重发；原负责人那条算已转走；换回来又算要办", async () => {
    const [市场, 乙, 丙] = await Promise.all(["mkt", "yi", "bing"].map((n) =>
      prisma.user.create({ data: { email: n, name: n, title: "", role: "SALES", password: "x" } })));
    const 客户 = await prisma.customer.create({ data: { name: "客户甲", phone: "", salesOwnerId: 乙.id } });
    const p = await prisma.project.create({ data: { name: "一号项目", customerId: 客户.id, ownerId: 乙.id, creatorId: 市场.id, node: "线索验证" } });
    await prisma.entLeadVerify.create({ data: { projectId: p.id, verdict: "有效线索", pending: "销售终验" } });
    const 收到 = (userId: string) => prisma.entNotice.findMany({ where: { userId, kind: "线索验证" } });
    const 态 = async (userId: string) => {
      const 行 = await 收到(userId);
      const 况 = await 消息现况们({ id: userId, role: "SALES" }, 行);
      return 行.map((r) => 况[r.id]);
    };

    await 验证待办通知(市场, p.id);
    expect(await 态(乙.id)).toEqual([{ 态: "要办" }]);

    await prisma.project.update({ where: { id: p.id }, data: { ownerId: 丙.id } });
    await 转项目通知(市场, p.id);
    await 验证待办跟人();
    expect((await 收到(丙.id)).map((r) => r.title)).toEqual(["线索「一号项目」管理员判了有效，待你确认"]);
    expect(await 态(丙.id)).toEqual([{ 态: "要办" }]);
    expect(await 态(乙.id)).toEqual([{ 态: "已办", 话: "已转走" }]);

    await prisma.project.update({ where: { id: p.id }, data: { ownerId: 乙.id } });
    await 验证待办跟人();
    expect(await 收到(乙.id)).toHaveLength(1);
    expect(await 态(乙.id)).toEqual([{ 态: "要办" }]);
  });
});
