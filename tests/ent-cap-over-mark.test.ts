/**
 * 首页小标记「名下 N 人超持有上限」的数据（客户 11-29，lib/enterprise/cap-over-mark.ts 名下超上限的人）：
 * 管理角色才有、持有上限没开 / 不限 / 没人超 = 空；销管只数自己业务线；超几个 = 现在持有 - 上限
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 默认组织规则 } from "@/lib/project/org-rules";
import { 名下超上限的人 } from "@/lib/enterprise/cap-over-mark";
import { 自动分配不参与key } from "@/lib/enterprise/lead-assign";
import { 规则 as 企业规则 } from "@/lib/enterprise/rules";
import { 存回收上限, 记回收 } from "@/lib/enterprise/recycle-cap";
import { 接收现在 } from "@/lib/enterprise/receive-clock";

type 人 = { id: string; name: string; role: string };
const 造人 = async (key: string, name: string, role: string, bizRole: string, line?: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(line ? { line } : {}) } });
  return { id: u.id, name, role };
};
let 序号 = 0;
const 持有 = async (u: 人, n: number) => {
  for (let i = 0; i < n; i++) {
    序号 += 1;
    const c = await prisma.customer.create({ data: { name: `客户${序号}`, phone: `139${String(序号).padStart(8, "0")}`, salesOwnerId: u.id } });
    await prisma.project.create({ data: { name: `项目${序号}`, customerId: c.id, ownerId: u.id, creatorId: u.id } });
  }
};
const 规则 = async (开: boolean, 默认: number, 每人: Record<string, number> = {}) => {
  await setSetting("orgRules", { ...默认组织规则, 公海: { ...默认组织规则.公海, 持有上限开: 开, 默认上限: 默认, 每人上限: 每人 } });
  invalidateSettingsCache();
};

let 总管: 人; let 内总管: 人; let 内销管: 人; let 内甲: 人; let 内乙: 人; let 外甲: 人;
beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  总管 = await 造人("dir", "系统管理员", "ADMIN", "director");
  内总管 = await 造人("ldir", "内贸总管理", "ADMIN", "director", "内贸");
  内销管 = await 造人("mgr", "内贸销管", "SALES", "sales_mgr", "内贸");
  内甲 = await 造人("nj", "内贸甲", "SALES", "sales", "内贸");
  内乙 = await 造人("ny", "内贸乙", "SALES", "sales", "内贸");
  外甲 = await 造人("wj", "外贸甲", "SALES", "sales", "外贸");
  忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); });

describe("首页超持有上限小标记的数据", () => {
  it("没人超 = 空；持有上限没开 = 空", async () => {
    await 规则(true, 3);
    await 持有(内甲, 3);
    expect(await 名下超上限的人(总管)).toEqual([]);
    await 规则(false, 1);
    expect(await 名下超上限的人(总管)).toEqual([]);
  });
  it("上限是 999（不限）= 不算超", async () => {
    await 规则(true, 999);
    await 持有(内甲, 5);
    expect(await 名下超上限的人(总管)).toEqual([]);
  });
  it("超了的人列出，写持有 / 上限 / 超几个，超得多的在前", async () => {
    await 规则(true, 2, { [内乙.id]: 1 });
    await 持有(内甲, 3);
    await 持有(内乙, 4);
    const r = await 名下超上限的人(总管);
    expect(r.map((x) => [x.name, x.有, x.上限, x.超])).toEqual([["内贸乙", 4, 1, 3], ["内贸甲", 3, 2, 1]]);
  });
  it("销售看不到这个标记（不是管理角色）", async () => {
    await 规则(true, 1);
    await 持有(内乙, 3);
    expect(await 名下超上限的人(内甲)).toEqual([]);
  });
  it("条线总管理只数本线，系统管理员数全组织；销管只数自己和下属", async () => {
    await 规则(true, 1);
    await 持有(内甲, 2);
    await 持有(外甲, 3);
    expect(await 名下超上限的人(内销管)).toEqual([]); // 内甲不是他的下属
    expect((await 名下超上限的人(内总管)).map((x) => x.name)).toEqual(["内贸甲"]);
    expect((await 名下超上限的人(总管)).map((x) => x.name).sort()).toEqual(["内贸甲", "外贸甲"]);
  });
  it("销管只数自己的下属，看不到同线别组", async () => {
    await 规则(true, 1);
    await 持有(内甲, 2);
    await 持有(内乙, 3);
    await prisma.entMember.update({ where: { userId: 内甲.id }, data: { managerId: 内销管.id } });
    忘掉企业版范围();
    expect((await 名下超上限的人(内销管)).map((x) => x.name)).toEqual(["内贸甲"]);
  });
  it("有业务线的管理者不含没设线的人", async () => {
    await 规则(true, 1);
    const 无线 = await 造人("nl", "无线销售", "SALES", "sales");
    await 持有(无线, 3);
    await 持有(内甲, 2);
    忘掉企业版范围();
    expect((await 名下超上限的人(内总管)).map((x) => x.name)).toEqual(["内贸甲"]);
    expect((await 名下超上限的人(总管)).map((x) => x.name).sort()).toEqual(["内贸甲", "无线销售"]);
  });
});

describe("1215A-06c：暂停 / 回收满的人名下超了照样进标记（标记不滤暂停，和 06 之前一样）", () => {
  it("手动暂停的人超上限 = 仍在名单里", async () => {
    await 规则(true, 1);
    await setSetting(企业规则.线索分配.key, true);
    await setSetting(自动分配不参与key, { [内甲.id]: "暂停" });
    invalidateSettingsCache(); 忘掉企业版范围();
    await 持有(内甲, 3);
    expect((await 名下超上限的人(总管)).map((x) => [x.name, x.超])).toEqual([["内贸甲", 2]]);
  });
  it("回收满的人超上限 = 仍在名单里（按原来）", async () => {
    await 规则(true, 1);
    const 现在 = 接收现在();
    await 存回收上限({ 超时: 1, 沉睡: null, 能自领公海: false }, new Date(现在.getTime() - 3600_000));
    await 记回收(内乙.id, "超时", "对象-乙", new Date(现在.getTime() - 1800_000));
    invalidateSettingsCache(); 忘掉企业版范围();
    await 持有(内乙, 2);
    expect((await 名下超上限的人(总管)).map((x) => x.name)).toEqual(["内贸乙"]);
  });
});
