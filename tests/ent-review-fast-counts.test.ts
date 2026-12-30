/**
 * 1215A-22 复盘沟通提速对账：计数改从 FollowUpProject 起手后，每个角色 × 时间段 / 方式 / 自定义区间，
 * 总数、无效数都要和旧写法（prisma.followUp.count 套 沟通条件）逐个相等；软删的沟通 / 项目、公海项目、无效标记都在里面（编造数据，固定时钟）。
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 清首页缓存 } from "@/lib/home-cache";
import { dayjs } from "@/lib/utils";
import { 看板的人 } from "@/lib/project/board-member";
import { 沟通条件, 沟通条件拆, type 沟通段, type 沟通方式 } from "@/packs/board/lib/review-tabs";
import { 复盘沟通of } from "@/packs/board/lib/review-tabs-db";
import { 只算无效 } from "@/lib/enterprise/meaningless-dup";
import { 看全部 } from "@/lib/team-scope";

const 钟 = dayjs("2000-10-31T15:00:00+08:00");
const 总管 = "fc_boss";
const 经理 = "fc_mgr";
const 小王 = "fc_wang";
const 外人 = "fc_out";
const 人们 = [总管, 经理, 小王, 外人];

describe("复盘沟通 计数提速对账", () => {
  beforeEach(async () => {
    await resetDb();
    清首页缓存();
    忘掉企业版范围();
    vi.stubEnv("CRM_ENTERPRISE", "1");
    for (const id of 人们) await prisma.user.create({ data: { id, name: id, email: `${id}@t`, password: "x", title: "", role: id === 总管 ? "ADMIN" : "SALES" } });
    await prisma.entMember.create({ data: { userId: 总管, bizRole: "director" } });
    await prisma.entMember.create({ data: { userId: 经理, bizRole: "sales_mgr" } });
    await prisma.entMember.create({ data: { userId: 小王, managerId: 经理, bizRole: "sales" } });
    await prisma.entMember.create({ data: { userId: 外人, bizRole: "sales" } });
    let n = 0;
    for (const id of 人们) {
      const c = await prisma.customer.create({ data: { name: `${id}客户`, phone: `1381200001${n++}`, salesOwnerId: id } });
      // 每人一个正常项目、一个公海项目（pooledAt）、一个软删项目
      const 正常 = await prisma.project.create({ data: { name: `${id}正常`, customerId: c.id, ownerId: id, creatorId: id } });
      const 公海 = await prisma.project.create({ data: { name: `${id}公海`, customerId: c.id, ownerId: id, creatorId: id, pooledAt: 钟.subtract(3, "day").toDate() } });
      const 删 = await prisma.project.create({ data: { name: `${id}已删`, customerId: c.id, ownerId: id, creatorId: id } });
      const 记 = async (项目: string, 类型: string, 几天前: number, 标: { 无效?: boolean; 软删?: boolean } = {}) => {
        const f = await prisma.followUp.create({
          data: { customerId: c.id, ownerId: id, type: 类型, title: "", content: "内容", status: "已完成", occurredAt: 钟.subtract(几天前, "day").toDate(), ...(标.软删 ? { deletedAt: 钟.toDate() } : {}) },
        });
        await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: 项目, node: "潜客培育" } });
        if (标.无效) await prisma.entFollowUpInvalid.create({ data: { followUpId: f.id, reason: "太短" } });
      };
      await 记(正常.id, "PHONE", 1);
      await 记(正常.id, "PHONE", 20, { 无效: true });
      await 记(正常.id, "EMAIL", 45);
      await 记(正常.id, "MEETING", 100, { 无效: true });
      await 记(正常.id, "PHONE", 2, { 软删: true });
      await 记(公海.id, "PHONE", 1);
      await 记(删.id, "PHONE", 1);
      await 记(正常.id, "PHONE", 30);
      await 记(正常.id, "PHONE", 29);
      // 没挂项目的沟通：不进
      await prisma.followUp.create({ data: { customerId: c.id, ownerId: id, type: "PHONE", title: "", content: "x", status: "已完成", occurredAt: 钟.toDate() } });
      await prisma.project.update({ where: { id: 删.id }, data: { deletedAt: 钟.toDate() } });
    }
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    忘掉企业版范围();
  });
  afterAll(() => prisma.$disconnect());

  const 段们: { 段: 沟通段; 区间?: { from: string; to: string }; 方式?: 沟通方式 | "" }[] = [
    { 段: "all" }, { 段: "7" }, { 段: "30" }, { 段: "90" },
    { 段: "all", 方式: "PHONE" }, { 段: "30", 方式: "EMAIL" }, { 段: "all", 方式: "MEETING" },
    { 段: "custom", 区间: { from: "2000-10-01", to: "2000-10-20" } }, { 段: "custom" },
  ];

  it("沟通条件拆 拼回去 = 沟通条件（同一份条件）", () => {
    for (const x of 段们) {
      const 拆 = 沟通条件拆([小王], x.段, 钟, x.方式 ?? "", x.区间);
      expect({ projectNode: { is: { project: 拆.项目 } }, ...拆.沟通 }).toEqual(沟通条件([小王], x.段, 钟, x.方式 ?? "", x.区间));
    }
  });

  for (const 谁 of 人们) {
    it(`${谁}：总数、无效数、条数与旧写法逐个相等`, async () => {
      const 板 = await 看板的人({ id: 谁, role: 谁 === 总管 ? "ADMIN" : "SALES" });
      for (const x of 段们) {
        const 新 = await 以谁的身份(谁, () => 复盘沟通of(板.谁, { 段: x.段, 区间: x.区间, 方式: x.方式, 页: 1, now: 钟 }));
        const where = 沟通条件(板.谁, x.段, 钟, x.方式 ?? "", x.区间);
        const [总, 无效] = await 看全部(() => Promise.all([prisma.followUp.count({ where }), prisma.followUp.count({ where: { AND: [where, 只算无效] } })]));
        expect(新.总数, `${谁} ${JSON.stringify(x)} 总数`).toBe(总);
        expect(新.无效数 ?? 0, `${谁} ${JSON.stringify(x)} 无效数`).toBe(无效);
      }
    });
  }

  it("总管看全部有数（含公海项目，口径同改前）；软删沟通、软删项目、没挂项目的都不算", async () => {
    const 全 = await 复盘沟通of(undefined, { 段: "all", 页: 1, now: 钟 });
    // 每人 = 正常项目没删的 6 条 + 公海项目 1 条（不限人时不滤公海）
    expect(全.总数).toBe(7 * 人们.length);
    expect(全.无效数).toBe(2 * 人们.length);
  });
});
