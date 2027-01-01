/**
 * 12-06 小修两件：
 *  1. M-状态-04：AI 问数（企业版按项目）签约金额不含「异常状态」项目（纠纷取消 / 项目停滞 / 作废），改回进程后照算；签约单数照旧
 *  2. AI list_leads 搜电话走号键：带横线存的电话，纯数字搜得到；藏号的人不按号码搜
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { runQuery } from "@/lib/agent/report-run";
import { getBusiness } from "@/lib/business";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { TOOLS } from "@/lib/agent/tools";
import { DEFAULT_BUSINESS } from "@/lib/business-config";

let 销售 = "";
let 教练 = "";
let 客户 = "";

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.now());
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting("business", { projectMode: true } as never);
  const 人 = async (email: string, bizRole: string) => {
    const id = (await prisma.user.create({ data: { email, name: email, title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole } });
    return id;
  };
  销售 = await 人("sales", "sales");
  教练 = await 人("coach", "coach");
  客户 = (await prisma.customer.create({ data: { name: "编的客户", phone: "13900000001", salesOwnerId: 销售 } })).id;
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("M-状态-04 问数签约金额排异常", () => {
  const 基 = () => ({ from: null, to: null });
  const 建 = async (name: string, amount: number, data: Record<string, unknown> = {}) => {
    const p = await prisma.project.create({ data: { name, customerId: 客户, ownerId: 销售, creatorId: 销售, phase: "订单", node: "交付验收", amount, currency: "CNY", ...data } });
    await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: 销售, kind: "node", fromPhase: "商机", toPhase: "订单", toNode: "x", at: new Date() } });
    return p.id;
  };
  const 金额 = async () => (await runQuery({ metric: "contract_amount", groupBy: null, ...基() }, await getBusiness())).reduce((s, r) => s + r.value, 0);
  const 单数 = async () => (await runQuery({ metric: "contract_count", groupBy: null, ...基() }, await getBusiness())).reduce((s, r) => s + r.value, 0);

  it("异常状态（纠纷取消 / 项目停滞 / 作废同一个结局值）的项目金额不进汇总，改回进程后照算；单数照旧", async () => {
    await 建("正常单", 1000);
    const 异常 = await 建("异常单", 500, { result: "异常状态" });
    expect(await 金额()).toBe(1000);
    expect(await 单数()).toBe(2);
    await prisma.project.update({ where: { id: 异常 }, data: { result: null } });
    expect(await 金额()).toBe(1500);
    expect(await 单数()).toBe(2);
  });
});

describe("list_leads 电话按号键", () => {
  const ctx = (userId: string) => ({ userId, userName: "x", b: DEFAULT_BUSINESS, recordOffset: 0, proposals: [] });
  const 查 = async (userId: string, keyword: string) =>
    ((await TOOLS.find((t) => t.name === "list_leads")!.run({ keyword }, ctx(userId))).data as { 线索: { 名称: string }[] }).线索.map((l) => l.名称).sort();
  beforeEach(async () => {
    await prisma.lead.createMany({
      data: [
        { name: "横线座机", phone: "010-8888-6666", source: "其他", status: "待跟进", ownerId: 销售 },
        { name: "纯数字手机", phone: "13417558100", source: "其他", status: "待跟进", ownerId: 销售 },
        { name: "别人管的", phone: "020-1234-5678", source: "其他", status: "待跟进", ownerId: 教练 },
      ],
    });
  });

  it("带横线存的电话，纯数字和带横线都搜得到；不相干的不中", async () => {
    expect(await 查(销售, "01088886666")).toEqual(["横线座机"]);
    expect(await 查(销售, "010-8888-6666")).toEqual(["横线座机"]);
    expect(await 查(销售, "88886666")).toEqual(["横线座机"]);
    expect(await 查(销售, "13417558100")).toEqual(["纯数字手机"]);
    expect(await 查(销售, "99999999")).toEqual([]);
  });

  it("藏号的人（销售教练）按号码搜不到任何线索，不能靠号试出别人的号（Y27）", async () => {
    expect(await 查(教练, "01088886666")).toEqual([]);
    expect(await 查(教练, "020-1234-5678")).toEqual([]);
  });
});
