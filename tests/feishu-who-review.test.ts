/**
 * 124 飞书审后修：按昵称定客户的边界（对方人数含被丢掉的、同名取满、藏号码、称呼型、昵称上限）、
 * 搜客户的公海打码与别线只给名、单条包解析、收到时间东八区。名字、号码全部编造。
 */
import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 字段权限key } from "@/lib/enterprise/field-perm";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";

const 开关 = new Map<string, boolean>();
vi.mock("@/lib/capability", async (原) => ({ ...(await 原<object>()), 新功能开着: (k: string) => 开关.get(k) === true }));
vi.mock("@/lib/capability-store", async (原) => ({ ...(await 原<object>()), 读能力开关: (k: string) => 开关.get(k) }));
vi.mock("@/packs/feishu/lib/feishu-events", async (原) => ({ ...(await 原<object>()), 飞书入站能力开着: () => true, 飞书直写开着: () => true }));
vi.mock("@/lib/enterprise/switch", async (原) => ({ ...(await 原<object>()), 企业版: () => true }));
vi.mock("next/headers", () => ({ cookies: async () => { throw new Error("x"); } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/business", () => ({ getBusiness: async () => ({}) }));

import { 按昵称定客户 } from "@/packs/feishu/lib/feishu-who";
import { 搜客户 } from "@/packs/feishu/lib/feishu-inbox";
import { 解析聊天记录 } from "@/lib/enterprise/wechat-zip";
import { 收到时间文 } from "@/packs/feishu/lib/feishu-receipt-names";

afterAll(() => prisma.$disconnect());
let 我 = "";
const 条 = (...名们: string[]) => 名们.map((x) => ({ 谁: x, 时间: "", 类: "文字", 文: "x" })) as never;
const 定 = (名们: string[]) => 按昵称定客户({ 条: 条(...名们), 我: { id: 我, name: "becky" }, 发送人号: "" });
const 客 = (name: string, x: object = {}) => prisma.customer.create({ data: { name, phone: "", salesOwnerId: 我, ...x } });

beforeEach(async () => {
  await resetDb(); invalidateSettingsCache(); 开关.clear();
  我 = (await prisma.user.create({ data: { email: "me", name: "becky", title: "销售", role: "SALES", password: "x", feishuOpenId: "ou_me" } })).id;
  await prisma.entMember.create({ data: { userId: 我, bizRole: "sales" } });
  忘掉企业版范围();
});

describe("按昵称定客户：不许误定", () => {
  for (const 对 of ["雪", "🌸🌸", "我", "对方"]) {
    it(`被丢掉的对方（${对}）也算对方，我方昵称撞上客户联系人名时不直写`, async () => {
      await 客("远山示例公司", { contacts: { create: [{ name: "小林同学" }] } });
      const r = await 定([对, "小林同学", "becky"]);
      expect(r.种).not.toBe("唯一");
    });
  }
  it("只转了一个昵称、系统姓名和我方都没出现：不自动定", async () => {
    await 客("远山示例公司", { contacts: { create: [{ name: "小林同学" }] } });
    expect((await 定(["小林同学"])).种).not.toBe("唯一");
  });
  it("对照：一个对方 + 我方出现 + 本人唯一同名：仍直写", async () => {
    const c = await 客("小林同学");
    expect(await 定(["小林同学", "becky"])).toMatchObject({ 种: "唯一", 客户id: c.id });
  });
  it("同名两位被取满上限截掉一位：不给唯一", async () => {
    await 客("张伟");
    await prisma.customer.createMany({ data: Array.from({ length: 230 }, (_, i) => ({ name: `张伟${i}号店`, phone: "", salesOwnerId: 我 })) });
    await 客("张伟");
    const r = await 定(["张伟", "becky"]);
    expect(r.种).toBe("候选");
  });
  it("称呼型昵称（王总）：不直写，出候选", async () => {
    await 客("远山示例公司", { contacts: { create: [{ name: "王总" }] } });
    expect((await 定(["王总", "becky"])).种).toBe("候选");
  });
  it("一条消息里超过 5 个昵称：不查库，留人挑", async () => {
    await 客("群友一号");
    const r = await 定(["群友一号", "群友二号", "群友三号", "群友四号", "群友五号", "群友六号", "becky"]);
    expect(r).toEqual({ 种: "候选", 候选: [], 多人: true });
  });
  it("电话对本人藏着：昵称里的号码试不出客户（含公海、同事）", async () => {
    const d = await prisma.customer.create({ data: { name: "远山示例公司", phone: "13900002222", salesOwnerId: 我 } });
    await prisma.customerPool.create({ data: { customerId: d.id } });
    await setSetting(字段权限key, { 电话: { sales: "藏" } });
    await setSetting((await import("@/lib/enterprise/rules")).规则.字段权限.key, true);
    invalidateSettingsCache(); 忘掉企业版范围();
    expect((await 定(["某某 13900002222", "becky"])).种).toBe("不定");
  });
  it("公海里号码型名字：半截号码不出候选", async () => {
    const c = await prisma.customer.create({ data: { name: "13900003333", phone: "", salesOwnerId: 我 } });
    await prisma.customerPool.create({ data: { customerId: c.id } });
    expect((await 定(["139000033", "becky"])).种).toBe("不定");
  });
});

describe("搜客户：公海名打码", () => {
  it("公海客户号码型名字整串打码，不露原号", async () => {
    const c = await prisma.customer.create({ data: { name: "13900003333", phone: "", salesOwnerId: 我 } });
    await prisma.customerPool.create({ data: { customerId: c.id } });
    const 出 = await 搜客户("13900003333", { id: 我 });
    expect(出.length).toBe(1);
    expect(JSON.stringify(出)).not.toContain("13900003333");
  });
});

const 二 = (n: number) => String(n).padStart(2, "0");
const 时文 = (日: number, 时: number, 分: number) => `${["2001", "01", 二(日)].join("-")} ${二(时)}:${二(分)}`;
describe("单条包与收到时间", () => {
  it("整份以「·」开头、里面还有别的「·」起头行：读不出，不当一条", () => {
    const 多 = "·甲某\n某日 头坏了\n你好\n\n·becky\n另一条\n好";
    expect(解析聊天记录(多, new Set<string>(), 时文(1, 10, 0))).toEqual([]);
  });
  it("收到时间固定东八区（与服务器时区无关）", () => {
    expect(收到时间文(new Date(Date.UTC(Number("2001"), 0, 1, 20, 30)))).toBe(时文(2, 4, 30));
  });
});
