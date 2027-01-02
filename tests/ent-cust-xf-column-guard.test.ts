/**
 * 总守卫（1216A-82）：随机造客户（多联系人、没标主、标两位主、只有档案、横线占位、已删联系人、各种国家写法），
 * 邮箱 / 微信 / 联系电话 / 地址 的有 / 无筛选结果 = 逐行按列上显示的口径判。固定种子 200 组（每组一位客户），不依赖真实时钟。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ user: { id: "", name: "我", email: "me@local", role: "ADMIN", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 客户筛选条件, 客户行字段, 成列表行 } from "@/lib/enterprise/customer-list-query";
import { 拼地址 } from "@/lib/biz-core/customer-v2";
import { 有值 } from "@/lib/empty-value";

/** 固定种子的小随机数（mulberry32） */
function 种子随机(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const 起点 = 946_684_800_000;
const 值池 = [null, "", "-", "－", "—", "  ", "a@example.test", "wx_example", "13900000001", "+10000000002", "待定"];
const 国家池 = [null, "", "中国", "中國", "People's  Republic of China", "CN", "美国", "示例国"];
const 格池 = [null, "", " ", "示例省", "示例市"];

let 总: string;
beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb(); invalidateSettingsCache(); 忘掉企业版范围();
  总 = (await prisma.user.create({ data: { email: "g", name: "g", title: "", role: "ADMIN", password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: 总, bizRole: "director" } });
  mocks.user = { ...mocks.user, id: 总 };
});
afterEach(() => vi.unstubAllEnvs());

describe("有 / 无筛选 = 列上显示的口径（随机 200 组）", () => {
  it("邮箱、微信、联系电话、地址", async () => {
    for (let i = 0; i < 200; i++) {
      const 随 = 种子随机(1000 + i);
      const 选 = <T,>(a: readonly T[]) => a[Math.floor(随() * a.length)];
      const 国 = 选(国家池);
      const c = await prisma.customer.create({
        data: {
          name: `客户${String(i).padStart(3, "0")}`, phone: "", salesOwnerId: 总,
          addrCountry: 国, addrProvince: 选(格池), addrCity: 选(格池), addrDistrict: 选(格池), addrDetail: 选(["", "示例路 1 号", null]),
          ...(随() < 0.5 ? { extra: { create: { email: 选(值池), wechat: 选(值池) } } } : {}),
        },
      });
      const 个数 = Math.floor(随() * 4);
      const 主法 = 选(["无主", "一主", "两主"] as const);
      for (let k = 0; k < 个数; k++) {
        const 删 = 随() < 0.15;
        const t = await prisma.contact.create({
          data: {
            customerId: c.id, name: `联${k}`, phone: 选(值池),
            isPrimary: 主法 === "无主" ? false : 主法 === "一主" ? k === Math.floor(随() * 个数) : 随() < 0.6,
            createdAt: new Date(起点 + Math.floor(随() * 5) * 1000), // 故意撞时刻，靠编号定先后
            ...(删 ? { deletedAt: new Date(起点) } : {}),
          },
        });
        const 法数 = Math.floor(随() * 4);
        for (let m = 0; m < 法数; m++) {
          const 值 = 选(值池) ?? "";
          await prisma.contactMethod.create({ data: { customerId: c.id, contactId: t.id, kind: 选(["email", "wechat", "phone", "landline", "whatsapp", "fax", "wangwang"]), value: 值, numberKey: `${i}-${k}-${m}`, createdAt: new Date(起点 + Math.floor(随() * 5) * 1000) } });
        }
      }
    }
    const 全 = await 以谁的身份(总, async () => (await prisma.customer.findMany({ where: await 客户筛选条件({}, 总), select: 客户行字段 })).map((r) => 成列表行(r as never, (p) => p)));
    expect(全.length).toBe(200);
    const 筛 = (xf: string) => 以谁的身份(总, async () => (await prisma.customer.findMany({ where: await 客户筛选条件({ xf }, 总), select: { name: true } })).map((r) => r.name).sort());
    const 项: [string, (r: (typeof 全)[number]) => string | null | undefined][] = [
      ["hasemail", (r) => r.colEmail], ["haswechat", (r) => r.colWechat], ["hasphone", (r) => r.phone], ["hasaddress", (r) => 拼地址(r)],
    ];
    for (const [键, 取] of 项) {
      const 有 = 全.filter((r) => 有值(取(r))).map((r) => r.name).sort();
      const 无 = 全.filter((r) => !有值(取(r))).map((r) => r.name).sort();
      expect(有.length, `${键} 有 要有样本`).toBeGreaterThan(5);
      expect(无.length, `${键} 无 要有样本`).toBeGreaterThan(5);
      expect(await 筛(`${键}:1`), `${键} 有`).toEqual(有);
      expect(await 筛(`${键}:0`), `${键} 无`).toEqual(无);
    }
  }, 120_000);
});
