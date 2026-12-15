/**
 * T-0392 首页 AI 确认卡：重名 / 很像的客户候选。
 * 钉住：没重名 = 不返回候选（卡上不多一步）；候选最多 5 位、重名排前、带编号；候选过可见范围（销售看不到同事名下的）；
 *       换人写入：只能换到最初那位的候选里，写到点的那位，不在候选里就拒；服务端按库里的客户落，不信卡上的名字。
 * 数据全是编造的，不涉及日期。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import { prisma, defaultClient } from "@/lib/prisma";
import { resetDb } from "./reset";

const 当前 = { id: "" };
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/auth", async (原) => ({
  ...(await 原<object>()),
  requireUser: async () => ({ id: 当前.id, name: "测试员", email: "t", role: "SALES", title: "" }),
}));
vi.mock("@/lib/business", async (原) => ({ ...(await 原<object>()), getBusiness: async () => ({ customer: "客户", fields: { school: "学校", grade: "年级", major: "专业" }, grades: [] }) }));

import { 名字很像, 像的客户们 } from "@/lib/enterprise/customer-lookalike";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 补内贸线 } from "./helpers/seed-line";
import { 取候选客户们, 取换人现值 } from "@/app/(app)/dashboard/candidates";
import { applyProposal } from "@/app/(app)/dashboard/apply";

afterAll(async () => { await prisma.$disconnect(); });
afterEach(() => { vi.unstubAllEnvs(); });

let 甲: string;
let 乙: string;
const 造 = (name: string, 负责人: string, customerNo: number) => prisma.customer.create({ data: { name, phone: "", salesOwnerId: 负责人, customerNo } });

beforeEach(async () => {
  await resetDb();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  const a = await prisma.user.create({ data: { email: "a@t", name: "小甲", role: "SALES", title: "销售", password: "x" } });
  const b = await prisma.user.create({ data: { email: "b@t", name: "小乙", role: "SALES", title: "销售", password: "x" } });
  甲 = a.id;
  乙 = b.id;
  await prisma.entMember.createMany({ data: [{ userId: 甲, bizRole: "sales" }, { userId: 乙, bizRole: "sales" }] });
  invalidateSettingsCache();
  await setSetting("enterprise.rule.org_scope", true);
  忘掉企业版范围();
  await 补内贸线();
  当前.id = 甲;
});

describe("名字很像", () => {
  it("规整后一样、或一个整个包含在另一个里（至少 2 个字）才算", () => {
    expect(名字很像("星河贸易", "星河 贸易")).toBe(true);
    expect(名字很像("星河贸易", "星河贸易有限公司")).toBe(true);
    expect(名字很像("星河贸易", "晨光贸易")).toBe(false);
    expect(名字很像("星", "星河贸易")).toBe(false);
    expect(名字很像("", "星河贸易")).toBe(false);
  });
});

describe("候选客户们", () => {
  it("没重名：返回 null，卡上不多一步", async () => {
    const c = await 造("星河贸易", 甲, 1);
    await 造("晨光贸易", 甲, 2);
    expect(await 以谁的身份(甲, () => 取候选客户们(c.id))).toBeNull();
  });

  it("重名 / 很像：带编号、最多 5 位、重名排前", async () => {
    const c = await 造("星河贸易", 甲, 1);
    for (let i = 0; i < 6; i++) await 造("星河贸易有限公司", 甲, 10 + i);
    const 同名 = await 造("星河贸易", 甲, 99);
    const r = await 以谁的身份(甲, () => 取候选客户们(c.id));
    expect(r!.候选).toHaveLength(5);
    expect(r!.候选[0].id).toBe(同名.id);
    expect(r!.候选[0].文).toContain("NO.00099");
    expect(r!.本人).toContain("NO.00001");
    expect(r!.候选.map((x) => x.id)).not.toContain(c.id);
  });

  it("候选过可见范围：销售看不到同事名下的重名客户", async () => {
    const c = await 造("星河贸易", 甲, 1);
    const 他人 = await 造("星河贸易", 乙, 2);
    const 自己另一位 = await 造("星河贸易", 甲, 3);
    const ids = await 以谁的身份(甲, () => 像的客户们(c.id));
    expect(ids).toContain(自己另一位.id);
    expect(ids).not.toContain(他人.id);
  });
});

describe("候选漏列（尾修 2）", () => {
  const 批造 = async (n: number, 名: (i: number) => string, 起号: number, 公海: boolean) => {
    const rows = Array.from({ length: n }, (_, i) => ({ name: 名(i), phone: "", salesOwnerId: 甲, customerNo: 起号 + i }));
    await defaultClient.customer.createMany({ data: rows });
    if (公海) {
      const 们 = await defaultClient.customer.findMany({ where: { customerNo: { gte: 起号, lt: 起号 + n } }, select: { id: true } });
      await defaultClient.customerPool.createMany({ data: 们.map((x) => ({ customerId: x.id })) });
    }
  };

  it("a 公海同名 305 位、自己名下同名建得晚：自己那位必须在候选里", async () => {
    const c = await 造("星河贸易", 甲, 1);
    await 批造(305, () => "星河贸易", 1000, true);
    const 晚 = await 造("星河贸易", 甲, 5000);
    const ids = await 以谁的身份(甲, () => 像的客户们(c.id));
    expect(ids).toContain(晚.id);
    expect(ids[0]).toBe(晚.id); // 能写的排在公海前
    expect(ids).toHaveLength(5);
  });

  it("b 前两字相同超过 300 位：全名 + 有限公司 找得到；同名只差空格（含全角）也找得到", async () => {
    const c = await 造("上海星河贸易", 甲, 1);
    await 批造(320, (i) => `上海星河${i}号`, 1000, false);
    const 长 = await 造("上海星河贸易有限公司", 甲, 5000);
    const 空 = await 造("上海星河\u3000贸易", 甲, 5001);
    const 空2 = await 造("上海 星河贸易", 甲, 5002);
    const ids = await 以谁的身份(甲, () => 像的客户们(c.id));
    expect(ids).toContain(长.id);
    expect(ids).toContain(空.id);
    expect(ids).toContain(空2.id);
  });

  it("c 方向不对称：上海星河贸易 找得到 星河贸易（整名等于本名的一段）", async () => {
    const c = await 造("上海星河贸易", 甲, 1);
    await 批造(320, (i) => `上海星河${i}号`, 1000, false);
    const 短 = await 造("星河贸易", 甲, 5000);
    const ids = await 以谁的身份(甲, () => 像的客户们(c.id));
    expect(ids).toContain(短.id);
  });

  it("8.6 万客户量：取一次候选不超过同库全表模糊扫 12 趟的时间（和机器快慢无关；实测约 7 趟）", async () => {
    const c = await 造("上海星河贸易", 甲, 1);
    await 批造(86000, (i) => (i % 50 === 0 ? `上海星河${i}号` : `客户${i}号公司`), 10000, false);
    await 造("上海星河贸易有限公司", 甲, 200000);
    await 批造(1000, (i) => `公海客户${i}号`, 300000, true); // 库里本来就有公海的人
    await 以谁的身份(甲, () => 像的客户们(c.id)); // 预热
    // 同一进程里交替量：基准 = 一趟「名字包含」的全表扫；机器慢，两边一起慢
    const 用时: number[] = [], 基准: number[] = [];
    const 量 = async (做: () => Promise<unknown>, 记: number[]) => { const t = performance.now(); await 做(); 记.push(performance.now() - t); };
    for (let i = 0; i < 9; i++) {
      await 量(() => defaultClient.customer.findMany({ where: { name: { contains: "库里没有的名字" } }, select: { id: true } }), 基准);
      await 量(() => 以谁的身份(甲, () => 像的客户们(c.id)), 用时);
    }
    const 中 = (xs: number[]) => [...xs].sort((x, y) => x - y)[4];
    const 倍 = 中(用时) / 中(基准);
    expect(倍, `候选中位 ${中(用时).toFixed(1)} 毫秒，扫一趟 ${中(基准).toFixed(1)} 毫秒`).toBeLessThanOrEqual(12);
  }, 120_000);
});

describe("换人写入", () => {
  const 卡 = (客户id: string, 换自?: string) => ({ id: "p1", kind: "add_plan" as const, customerId: 客户id, customerName: "星河贸易", reason: "测试", subject: "回访", plannedAt: "2000-01-01", method: "电话", ...(换自 ? { 换自 } : {}) });

  it("换成候选里的那位：写到点的那位，不写原来那位", async () => {
    const 原 = await 造("星河贸易", 甲, 1);
    const 新 = await 造("星河贸易", 甲, 2);
    const r = await 以谁的身份(甲, () => applyProposal(卡(新.id, 原.id)));
    expect(r.ok, JSON.stringify(r)).toBe(true);
    expect(await defaultClient.followPlan.count({ where: { customerId: 新.id } })).toBe(1);
    expect(await defaultClient.followPlan.count({ where: { customerId: 原.id } })).toBe(0);
  });

  it("换的这位不在最初那位的候选里：不写", async () => {
    const 原 = await 造("星河贸易", 甲, 1);
    const 无关 = await 造("晨光贸易", 甲, 2);
    const r = await 以谁的身份(甲, () => applyProposal(卡(无关.id, 原.id)));
    expect(r.ok).toBe(false);
    expect(await defaultClient.followPlan.count()).toBe(0);
  });

  it("换的这位我看不见（同事名下）：不写", async () => {
    const 原 = await 造("星河贸易", 甲, 1);
    const 他人 = await 造("星河贸易", 乙, 2);
    const r = await 以谁的身份(甲, () => applyProposal(卡(他人.id, 原.id)));
    expect(r.ok).toBe(false);
    expect(await defaultClient.followPlan.count()).toBe(0);
  });

  it("没换人（没有换自）：照旧写原来那位", async () => {
    const 原 = await 造("星河贸易", 甲, 1);
    await 造("星河贸易", 甲, 2);
    const r = await 以谁的身份(甲, () => applyProposal(卡(原.id)));
    expect(r.ok, JSON.stringify(r)).toBe(true);
    expect(await defaultClient.followPlan.count({ where: { customerId: 原.id } })).toBe(1);
  });
});

describe("换人后现值重新带上（T-0392 补）", () => {
  const 改状态卡 = (客户id: string, 换自: string, 现值?: Record<string, string>) => ({ id: "p2", kind: "set_status" as const, field: "followStatus" as const, to: "意向较高", customerId: 客户id, customerName: "星河贸易", reason: "测试", 换自, ...(现值 ? { 现值 } : {}) });

  it("取换人现值：新这位此刻的值；不在候选里 / 看不见 = null", async () => {
    const 原 = await 造("星河贸易", 甲, 1);
    const 新 = await 造("星河贸易", 甲, 2);
    const 无关 = await 造("晨光贸易", 甲, 3);
    const 值 = await 以谁的身份(甲, () => 取换人现值(原.id, 新.id));
    expect(值 && "值" in 值 && 值.值.followStatus).toBe(新.followStatus);
    expect(await 以谁的身份(甲, () => 取换人现值(原.id, 无关.id))).toBeNull();
  });

  it("换人后、写之前被同事改了：拦住，不盖掉", async () => {
    const 原 = await 造("星河贸易", 甲, 1);
    const 新 = await 造("星河贸易", 甲, 2);
    const 值 = ((await 以谁的身份(甲, () => 取换人现值(原.id, 新.id))) as { 值: Record<string, string> }).值;
    await defaultClient.customer.update({ where: { id: 新.id }, data: { followStatus: "已签约" } });
    const r = await 以谁的身份(甲, () => applyProposal(改状态卡(新.id, 原.id, 值)));
    expect(r.ok).toBe(false);
    expect((await defaultClient.customer.findUnique({ where: { id: 新.id } }))!.followStatus).toBe("已签约");
  });

  it("换人后没被改：照常写；没带现值的换人改状态：拒（不绕开核对）", async () => {
    const 原 = await 造("星河贸易", 甲, 1);
    const 新 = await 造("星河贸易", 甲, 2);
    const 值 = ((await 以谁的身份(甲, () => 取换人现值(原.id, 新.id))) as { 值: Record<string, string> }).值;
    const 缺 = await 以谁的身份(甲, () => applyProposal(改状态卡(新.id, 原.id)));
    expect(缺.ok).toBe(false);
    const 好 = await 以谁的身份(甲, () => applyProposal(改状态卡(新.id, 原.id, 值)));
    expect(好.ok, JSON.stringify(好)).toBe(true);
  });
});

describe("1216 审后改：重名列全 / 公海不外泄 / 负责人显示", () => {
  it("前两个字相同的客户超过 300 位：同名的照样排进候选（同名单独精确查）", async () => {
    await prisma.customer.createMany({ data: Array.from({ length: 305 }, (_, i) => ({ name: `星河${i}号店`, phone: "", salesOwnerId: 甲, customerNo: 1000 + i })) });
    const c = await 造("星河贸易", 甲, 1);
    const 同名 = await 造("星河贸易", 甲, 2);
    const ids = await 以谁的身份(甲, () => 像的客户们(c.id));
    expect(ids).toContain(同名.id);
  });

  it("公海里的同名占满 5 位：我能写的（很像的）排在公海前面，不被挤掉", async () => {
    const c = await 造("星河贸易", 甲, 1);
    const 公海们: string[] = [];
    for (let i = 0; i < 5; i++) {
      const g = await 造("星河贸易", 甲, 10 + i);
      await prisma.customerPool.create({ data: { customerId: g.id } });
      公海们.push(g.id);
    }
    const 能写 = await 造("星河贸易有限公司", 甲, 50);
    const ids = await 以谁的身份(甲, () => 像的客户们(c.id));
    expect(ids).toHaveLength(5);
    expect(ids[0]).toBe(能写.id);
    expect(ids.slice(1).every((x) => 公海们.includes(x))).toBe(true);
  });

  it("取换人现值：换到公海客户 = 不返回现值（名字 / 备注 / 电话都没有），说先领取", async () => {
    const 原 = await 造("星河贸易", 甲, 1);
    const 公 = await prisma.customer.create({ data: { name: "星河贸易", phone: "13800138000", remark: "私密备注", salesOwnerId: 甲, customerNo: 2 } });
    await prisma.customerPool.create({ data: { customerId: 公.id } });
    const r = await 以谁的身份(甲, () => 取换人现值(原.id, 公.id));
    expect(r && "话" in r && r.话).toContain("先领取");
    const 文 = JSON.stringify(r);
    expect(文).not.toContain("私密备注");
    expect(文).not.toContain("13800138000");
    expect(r && "值" in r).toBe(false);
  });

  it("候选上公海客户的负责人写「公海」，不露占位账号名", async () => {
    const { 无负责人占位名 } = await import("@/lib/pool");
    const 占 = await prisma.user.create({ data: { email: "ph@t", name: 无负责人占位名, role: "SALES", title: "销售", password: "x" } });
    await prisma.entMember.create({ data: { userId: 占.id, bizRole: "sales" } });
    const c = await 造("星河贸易", 甲, 1);
    const g = await prisma.customer.create({ data: { name: "星河贸易", phone: "", salesOwnerId: 占.id, customerNo: 2 } });
    await prisma.customerPool.create({ data: { customerId: g.id } });
    const r = await 以谁的身份(甲, () => 取候选客户们(c.id));
    const 文 = r!.候选.find((x) => x.id === g.id)!.文;
    expect(文).toContain("负责人公海");
    expect(文).not.toContain(无负责人占位名);
  });
});
