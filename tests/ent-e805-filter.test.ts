/**
 * E-805 第二阶段 离职交接页筛选（国家 / 省 / 市 / 区 / 级别）——服务端重算名单：
 *   - 筛了：平均移交、全部交给只动筛出的客户；线索 / 渠道不动、没筛时「全部交给」全带
 *   - 前端伪造的客户 id / 多余字段一概不认；筛选条件服务端自己整理
 *   - 读离职交接带出国家 / 省 / 市 / 区 / 级别
 * （以下为一阶段说明，保留作参考）
 *   - 分配纯函数：7 位客户 3 人 → 3/2/2，先按级别从高到低、再轮流发，高级别交错；同级保持列表顺序
 *   - 发起：一人一笔「客户」待确认交接（不换负责人）、每笔留痕 + 通知；整批一个事务
 *   - 候选 0 / 1 人：1 人 = 全部交给；非候选（停用 / 只读 / 没角色）服务端拒、一笔不发
 *   - 已单独指定（排除）的、已在等确认的客户不参与；已有「全部交给」在等 = 整批不发
 *   - 事务中途失败整批回滚
 *   - 看板读出来的客户带级别（没填没有这个字段）
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { deactivateUser } from "@/app/(app)/settings/actions";
import { 交接平均, 交接客户, 交接全部 } from "@/app/(app)/projects/handover/actions";
import { 整理筛选, 筛中 } from "@/lib/enterprise/handover-filter";
import { 读离职交接 } from "@/lib/enterprise/offboard-handover";

let 系统: string, 上级: string, 离职: string, 甲: string, 乙: string, 丙: string;
let 号 = 0;
const 当 = (id: string, role = "SALES") => { mocks.user = { ...mocks.user, id, role, name: id }; };
const 建人 = async (email: string, bizRole: string | null, managerId: string | null = null, role = "SALES") => {
  const id = (await prisma.user.create({ data: { email, name: email, title: "", role, password: "x" } })).id;
  if (bizRole) await prisma.entMember.create({ data: { userId: id, bizRole, managerId } });
  return id;
};
const 建客户 = async (owner: string, level?: string, 地区: { addrCountry?: string; addrProvince?: string; addrCity?: string; addrDistrict?: string } = {}) => {
  const c = await prisma.customer.create({ data: { name: `客户${String(++号).padStart(2, "0")}`, phone: `1390000${String(号).padStart(4, "0")}`, salesOwnerId: owner, followStatus: "待跟进", ...地区 } });
  if (level) await prisma.customerExtra.create({ data: { customerId: c.id, level } });
  return c;
};
const 待确认们 = () => prisma.entHandover.findMany({ where: { kind: "离职", status: "待确认" }, orderBy: { createdAt: "asc" } });
const 停 = async () => { 当(系统, "ADMIN"); await deactivateUser(离职, ""); };
const ids = (s: string) => JSON.parse(s) as string[];

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  号 = 0;
  系统 = await 建人("sys", "director", null, "ADMIN");
  上级 = await 建人("mgr", "sales_mgr");
  离职 = await 建人("leaver", "sales", 上级);
  甲 = await 建人("a", "sales", 上级);
  乙 = await 建人("b", "sales", 上级);
  丙 = await 建人("c", "sales", 上级);
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });


const 京 = { addrCountry: "中国", addrProvince: "北京", addrCity: "北京市", addrDistrict: "朝阳区" };
const 沪 = { addrCountry: "中国", addrProvince: "上海", addrCity: "上海市", addrDistrict: "浦东新区" };
const 美 = { addrCountry: "美国", addrProvince: "加州" };

describe("筛选：纯函数", () => {
  it("同项多选是或、不同项是且、没填的不算在内、伪造字段丢掉", () => {
    const f = 整理筛选({ 国家: ["中国"], 级别: ["S", "A"], 客户ids: ["x"], 省: [1, "", " 北京 "] });
    expect(f).toEqual({ 国家: ["中国"], 级别: ["S", "A"], 省: ["北京"] });
    expect(筛中({ 国家: "中国", 省: "北京", 级别: "A" }, f)).toBe(true);
    expect(筛中({ 国家: "中国", 省: "北京", 级别: "B" }, f)).toBe(false);
    expect(筛中({ 国家: "中国", 省: null, 级别: "S" }, f)).toBe(false);
    expect(筛中({}, null)).toBe(true);
    expect(整理筛选({ 国家: [] })).toBeNull();
    expect(整理筛选("x")).toBeNull();
  });
});

describe("筛选：服务端重算名单", () => {
  it("平均移交：只平均筛出的客户，其余留在原处；前端伪造的客户 id 不认", async () => {
    const 北 = [await 建客户(离职, "S", 京), await 建客户(离职, "A", 京), await 建客户(离职, "B", 京), await 建客户(离职, "C", 京)];
    const 外 = [await 建客户(离职, "S", 沪), await 建客户(离职, "A", 美)];
    await 停();
    当(上级);
    // 伪造：把上海那位的 id 塞进筛选对象里的各种位置，都不该让它被交
    const 伪造 = { 省: ["北京"], 客户ids: [外[0].id], ids: [外[0].id], 国家: ["中国"] } as never;
    expect(await 交接平均(离职, [甲, 乙], [], 伪造)).toMatchObject({ ok: true });
    const 行 = await 待确认们();
    expect(行).toHaveLength(2);
    const 交了 = 行.flatMap((h) => ids(h.customerIds));
    expect(new Set(交了)).toEqual(new Set(北.map((c) => c.id)));
    expect(行.map((h) => ids(h.customerIds).length)).toEqual([2, 2]);
    for (const c of 外) expect(交了).not.toContain(c.id);
    // 审计留了筛选条件
    const 审 = await prisma.auditLog.findMany({ where: { action: "handover", entityId: 离职 } });
    expect(审.every((a) => JSON.stringify(a.detail).includes("北京"))).toBe(true);
  });

  it("按级别多选筛、国家 + 级别叠加；筛出为空：不发、说明原因", async () => {
    await 建客户(离职, "S", 京); await 建客户(离职, "A", 京); await 建客户(离职, "S", 美);
    await 停();
    当(上级);
    expect(await 交接平均(离职, [甲, 乙], [], { 国家: ["中国"], 级别: ["S"] })).toMatchObject({ ok: true });
    expect((await 待确认们()).flatMap((h) => ids(h.customerIds))).toHaveLength(1);
    const 空 = await 交接平均(离职, [甲, 乙], [], { 国家: ["日本"] });
    expect(空).toMatchObject({ ok: false });
    expect((空 as { error: string }).error).toContain("筛出");
  });

  it("全部交给：筛了只交筛出的客户（一笔「客户」，线索 / 渠道不动）；没筛全带（一笔「全部」）", async () => {
    const 北 = await 建客户(离职, "A", 京); const 沪客 = await 建客户(离职, "A", 沪);
    await prisma.lead.create({ data: { name: "线索一", ownerId: 离职 } });
    await 停();
    当(上级);
    expect(await 交接全部(离职, 甲, { 省: ["北京"] })).toMatchObject({ ok: true });
    let 行 = await 待确认们();
    expect(行).toHaveLength(1);
    expect(行[0].way).toBe("客户");
    expect(ids(行[0].customerIds)).toEqual([北.id]);
    expect(JSON.parse(行[0].counts)).toEqual({ 客户: 1 });
    expect(ids(行[0].customerIds)).not.toContain(沪客.id);
    // 撤掉后没筛：整包「全部」
    await prisma.entHandover.deleteMany({});
    expect(await 交接全部(离职, 甲)).toMatchObject({ ok: true });
    行 = await 待确认们();
    expect(行).toHaveLength(1);
    expect(行[0].way).toBe("全部");
    expect(new Set(ids(行[0].customerIds))).toEqual(new Set([北.id, 沪客.id]));
  });

  it("平均移交 1 位接手人 + 筛选 = 只交筛出的（不退化成整包全部交给）", async () => {
    const 北 = await 建客户(离职, "A", 京); await 建客户(离职, "A", 沪);
    await 停();
    当(上级);
    expect(await 交接平均(离职, [甲], [], { 市: ["北京市"] })).toMatchObject({ ok: true });
    const 行 = await 待确认们();
    expect(行).toHaveLength(1);
    expect(行[0].way).toBe("客户");
    expect(ids(行[0].customerIds)).toEqual([北.id]);
  });

  it("筛出的里面已在等确认的不重复发", async () => {
    const 北 = await 建客户(离职, "A", 京); await 建客户(离职, "B", 京);
    await 停();
    当(上级);
    await 交接客户(离职, 北.id, 丙);
    expect(await 交接平均(离职, [甲, 乙], [], { 省: ["北京"] })).toMatchObject({ ok: true });
    const 行 = await 待确认们();
    expect(行.flatMap((h) => ids(h.customerIds)).filter((x) => x === 北.id)).toHaveLength(1);
  });

  it("读离职交接：客户带出国家 / 省 / 市 / 区 / 级别，没填没有这个字段", async () => {
    await 建客户(离职, "S", 京); await 建客户(离职);
    await 停();
    当(上级);
    const 人 = (await 读离职交接(mocks.user as never)).find((p) => p.id === 离职)!;
    const 有 = 人.客户.find((c) => c.级别 === "S")!;
    expect(有).toMatchObject({ 国家: "中国", 省: "北京", 市: "北京市", 区: "朝阳区", 级别: "S" });
    const 无 = 人.客户.find((c) => c.级别 !== "S")!;
    expect(无.国家).toBeUndefined();
    expect(无.省).toBeUndefined();
  });
});
