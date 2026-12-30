/**
 * 12-02 上线第一件（客户 E-628 四-3）：
 *   1. 改联系人记改前值：操作日志 detail 带「改前」「改后」，号码变了的另在客户上记一行资料修改（历史变更页显示 原值 → 新值）；改号、清空、换类型各一条
 */
import "./helpers/ent-off"; // 照没开企业版写的
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "甲", email: "a@x", role: "ADMIN", title: "管理员", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { saveCustomer } from "@/app/(app)/customers/actions";
import { saveContact } from "@/app/(app)/customers/[id]/actions";
import { 联系方式文, 记联系号码改动 } from "@/lib/enterprise/contact-change-log";

let 甲: { id: string; name: string }, 乙: { id: string; name: string };
let cid: string;

beforeEach(async () => {
  await resetDb();
  甲 = await prisma.user.create({ data: { email: "jia", name: "甲", title: "管理员", role: "ADMIN", password: "x" } });
  乙 = await prisma.user.create({ data: { email: "yi", name: "乙", title: "销售", role: "SALES", password: "x" } });
  mocks.user = { id: 甲.id, name: "甲", email: "jia", role: "ADMIN", title: "管理员", avatar: null };
  const r = await saveCustomer({ name: "学员", phone: "13800000001", school: null, grade: null, major: null, followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: null, salesOwnerId: 乙.id, channelId: null, referrerCustomerId: null });
  if (!r.ok) throw new Error(r.error);
  cid = r.id;
});
afterAll(async () => { await prisma.$disconnect(); });

const 日志们 = (entity: string, entityId: string) => prisma.auditLog.findMany({ where: { entity, entityId }, orderBy: { at: "asc" } });
const 改 = (id: string, phone: string | null, email: string | null = null, wechat: string | null = null) =>
  saveContact({ id, customerId: cid, name: "王经理", position: "采购", phone: phone ?? "", email: email ?? "", wechat: wechat ?? "", isPrimary: true, remark: null });

describe("改联系人记改前值", () => {
  it("改号、清空、换类型：各一条，detail 带改前改后；号码变了的客户上多一行资料修改", async () => {
    const c = await saveContact({ customerId: cid, name: "王经理", position: "采购", phone: "13900000001", email: "", wechat: "", isPrimary: true, remark: null });
    if (!c.ok) throw new Error(c.error);
    const id = c.id;
    await 改(id, "13900000002"); // 改号
    await 改(id, null); // 清空
    await 改(id, null, "a@b.com"); // 换类型：电话换成邮箱
    const 联系人日志 = (await 日志们("Contact", id)).filter((l) => l.action === "update").map((l) => JSON.parse(l.detail!));
    expect(联系人日志).toHaveLength(3);
    expect(联系人日志[0].改前.联系方式).toContain("13900000001");
    expect(联系人日志[0].改后.联系方式).toContain("13900000002");
    expect(联系人日志[1].改前.联系方式).toContain("13900000002");
    expect(联系人日志[1].改后.联系方式).toBe("（空）");
    expect(联系人日志[2].改前.联系方式).toBe("（空）");
    expect(联系人日志[2].改后.联系方式).toContain("a@b.com");
    const 客户上 = (await 日志们("Customer", cid)).filter((l) => l.summary.includes("联系号码"));
    expect(客户上).toHaveLength(3);
    const 首 = JSON.parse(客户上[0].detail!)[0];
    expect(首.字段).toContain("号码"); // 历史变更页按字段名给号码打码
    expect(首.原值).toContain("13900000001");
    expect(首.新值).toContain("13900000002");
  });

  it("号码没变（只改职位）：Contact 日志仍带改前改后，客户上不多记", async () => {
    const c = await saveContact({ customerId: cid, name: "王经理", position: "采购", phone: "13900000001", email: "", wechat: "", isPrimary: true, remark: null });
    if (!c.ok) throw new Error(c.error);
    await saveContact({ id: c.id, customerId: cid, name: "王经理", position: "总监", phone: "13900000001", email: "", wechat: "", isPrimary: true, remark: null });
    const 末 = (await 日志们("Contact", c.id)).filter((l) => l.action === "update").map((l) => JSON.parse(l.detail!))[0];
    expect(末.改前.职位).toBe("采购");
    expect(末.改后.职位).toBe("总监");
    expect((await 日志们("Customer", cid)).filter((l) => l.summary.includes("联系号码"))).toHaveLength(0);
  });

  it("联系方式文 / 记联系号码改动：前后一样不记", async () => {
    expect(await 联系方式文({ phone: null, email: null, wechat: null })).toBe("（空）");
    await 记联系号码改动({ user: 甲, customerId: cid, 姓名: "王", 前: "手机 1", 后: "手机 1" });
    expect((await 日志们("Customer", cid)).filter((l) => l.summary.includes("联系号码"))).toHaveLength(0);
  });
});

