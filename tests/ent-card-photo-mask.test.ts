/**
 * 名片原图打码（P-教练-05）：看的人电话打码，名片图接口一律 403。数据全是编的。
 */
import { beforeAll, afterAll, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); }, notFound: () => { throw new Error("NOT_FOUND"); }, useRouter: () => ({}), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules-table";
import { 字段权限key } from "@/lib/enterprise/field-perm-table";
import { setSetting } from "@/lib/settings";
import { 存附件 } from "@/lib/attachments";
import { 忘掉兼教练号码缓存 } from "@/lib/enterprise/coach-union-phone";
import { 标名片打不开 } from "@/lib/enterprise/card-photo-mask";
import { 名片打不开话 } from "@/lib/attachment-rules";
import { GET, HEAD } from "@/app/api/attachments/[id]/route";
import { GET as 列口 } from "@/app/api/attachments/route";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 造人 = async (key: string, bizRole: string, managerId?: string): Promise<人> => {
  const email = `${key}@x`;
  const u = await prisma.user.create({ data: { email, name: key, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(managerId ? { managerId } : {}) } });
  return { id: u.id, name: key, email, role: "SALES", title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; 忘掉企业版范围(); 忘掉兼教练号码缓存(); return 以谁的身份(u.id, fn); };

let 上级: 人, 甲: 人, 教练: 人, 兼: 人;
type 一份 = { id: string; contactId: string; 客: string };
let 甲卡: 一份, 兼卡: 一份, 池卡: 一份, 教练传: 一份, 相册: 一份;
let 线索卡: string;

const 存 = async (挂在: { contactId: string } | { leadId: string }, 传: 人, tag: string | null) =>
  (await 存附件(prisma, { 挂在, name: "a.png", mime: "image/png", 字节: new Uint8Array([1, 2, 3]), userId: 传.id, tag })).id;
const 造卡 = async (主: 人, name: string, 传: 人 = 主, tag = "名片"): Promise<一份> => {
  const 客 = (await prisma.customer.create({ data: { name, phone: "13900001234", salesOwnerId: 主.id } })).id;
  const c = await prisma.contact.create({ data: { customerId: 客, name: "样本联系人", phone: "13900001234", isPrimary: true } });
  return { id: await 存({ contactId: c.id }, 传, tag), contactId: c.id, 客 };
};
const 取 = (u: 人, id: string, 口 = GET, 尾 = "", 头: Record<string, string> = {}) =>
  以(u, () => 口(new Request(`http://x/api/attachments/${id}${尾}`, { headers: 头 }), { params: Promise.resolve({ id }) }));
const 码 = async (u: 人, id: string) => (await 取(u, id)).status;

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await setSetting(规则.按组织看客户.key, true);
  上级 = await 造人("sup", "director");
  甲 = await 造人("sales_a", "sales", 上级.id);
  教练 = await 造人("coach", "coach");
  兼 = await 造人("both", "sales,coach", 上级.id);
  甲卡 = await 造卡(甲, "样本客户甲");
  兼卡 = await 造卡(兼, "样本客户兼");
  池卡 = await 造卡(甲, "样本客户池");
  await prisma.customerPool.create({ data: { customerId: 池卡.客 } });
  教练传 = await 造卡(甲, "样本客户传", 教练);
  相册 = await 造卡(甲, "样本客户册", 甲, "相册");
  const l = await prisma.lead.create({ data: { name: "样本线索", phone: "13900005678", ownerId: 甲.id } });
  线索卡 = await 存({ leadId: l.id }, 上级, null);
}, 120_000);
afterAll(() => { vi.unstubAllEnvs(); });

describe("名片原图", () => {
  it("纯教练：GET / HEAD / 下载 403 并说清原因，带旧缓存也不回 304", async () => {
    const r = await 取(教练, 甲卡.id);
    expect(r.status).toBe(403);
    expect(await r.text()).toBe(名片打不开话);
    expect((await 取(教练, 甲卡.id, HEAD)).status).toBe(403);
    expect((await 取(教练, 甲卡.id, GET, "?download")).status).toBe(403);
    const 指纹 = (await 取(甲, 甲卡.id)).headers.get("etag")!;
    expect((await 取(教练, 甲卡.id, GET, "", { "if-none-match": 指纹 })).status).toBe(403);
  });
  it("兼教练：自己负责的照看，别人的打不开", async () => {
    expect(await 码(兼, 兼卡.id)).toBe(200);
    expect(await 码(兼, 甲卡.id)).toBe(403);
  });
  it("负责人、上级不变；相册不动；本人传的照看", async () => {
    expect(await 码(甲, 甲卡.id)).toBe(200);
    expect(await 码(上级, 甲卡.id)).toBe(200);
    expect(await 码(教练, 相册.id)).toBe(200);
    expect(await 码(教练, 教练传.id)).toBe(200);
  });
  it("公海：号码打码的人打不开", async () => {
    expect(await 码(上级, 池卡.id)).toBe(403);
  });
  it("没挂客户的线索：和那里的电话同一把尺", async () => {
    expect(await 码(教练, 线索卡)).not.toBe(200);
    expect(await 码(甲, 线索卡)).toBe(200);
  });
  it("线索上传的名片转到联系人以后（没分类、落在相册格）：教练照样打不开，负责人照看", async () => {
    const 线 = await prisma.lead.create({ data: { name: "样本线索转", phone: "13900005679", ownerId: 甲.id } });
    const id = await 存({ leadId: 线.id }, 上级, null);
    await prisma.attachment.update({ where: { id }, data: { contactId: 甲卡.contactId } });
    try {
      expect(await 码(教练, id)).toBe(403);
      expect(await 码(甲, id)).toBe(200);
    } finally { await prisma.attachment.delete({ where: { id } }); }
  });
  it("列表带上打不开，张数那一格记一笔", async () => {
    const 列 = async (u: 人) => (await (await 以(u, () => 列口(new Request(`http://x/api/attachments?contactId=${甲卡.contactId}&tag=${encodeURIComponent("名片")}`)))).json()).附件;
    expect((await 列(教练))[0].打不开).toBe(true);
    expect((await 列(甲))[0].打不开).toBeUndefined();
    const 各 = () => ({ [甲卡.contactId]: { 名片: 1, 相册: 0 } as { 名片: number; 相册: number; 名片打不开?: boolean } });
    expect((await 以(教练, () => 标名片打不开(教练.id, 各())))[甲卡.contactId].名片打不开).toBe(true);
    expect((await 以(甲, () => 标名片打不开(甲.id, 各())))[甲卡.contactId].名片打不开).toBeUndefined();
  });
  it("字段权限里电话「看不到」的角色打不开", async () => {
    await setSetting(规则.字段权限.key, true);
    await setSetting(字段权限key, { 电话: { sales: "藏" } });
    invalidateSettingsCache();
    expect(await 码(甲, 教练传.id)).toBe(403);
    expect(await 码(甲, 线索卡)).toBe(403);
  });
});
