/**
 * 教练包改走读取口（解耦验收第 6 条）：同一批数据改前改后逐字相同（快照在改之前的代码上存的）。
 * 数据全是编造的，时间用固定瞬间。
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
process.env.CRM_CROSS_REQ_CACHE = "0";

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { 清能力缓存 } from "@/lib/capability-store";
import { 注入授权读取, 注入开关读取 } from "@/lib/capability";
import { 读组织于 } from "@/lib/enterprise/org";
import { 规则 } from "@/lib/enterprise/rules";
import { 教练范围开关key, 教练范围名单key } from "@/lib/enterprise/coach-scope";
import { 读教练台 } from "@/packs/coach/lib/coach-desk-db";
import { 查待确认, 确认提名, 算进度, 默认业务线 } from "@/packs/coach/lib/recording-star";

const 现在 = new Date("2020-06-17T04:00:00.000Z");
const 前 = (天: number) => new Date(现在.getTime() - 天 * 86400e3);
const 人们 = [["boss", "sales_mgr", null], ["a1", "sales", "boss"], ["a2", "sales", null], ["coach", "coach", null], ["dual", "coach,sales_mgr", null], ["dual2", "coach,sales", null]] as const;
let 还原: (() => void)[] = [];
const 可见 = async () => true;
const me = (id: string) => ({ id, name: `名${id}`, role: id === "coach" || id.startsWith("dual") ? "ADMIN" : "SALES" });

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(现在);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  清能力缓存();
  还原 = [注入授权读取(() => ({ 状态: "有效", 授权: { 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: null, 点数只记账: false, 启用功能: ["*"], 签发时间: 现在.toISOString() } })), 注入开关读取(() => true)];
  await raw.setting.create({ data: { key: 规则.按组织看客户.key, value: "true" } });
  for (const [id] of 人们) await raw.user.create({ data: { id, name: `名${id}`, email: `${id}@t`, password: "x", title: "" } });
  for (const [id, bizRole, managerId] of 人们) await raw.entMember.create({ data: { userId: id, bizRole, managerId } });
  // 兼角色：dual 是教练兼销售管理（带 a2），dual2 是教练兼销售
  await raw.entMember.update({ where: { userId: "a2" }, data: { managerId: "dual" } });
  let i = 0;
  for (const id of ["a1", "a2"]) {
    const c = `c_${id}`, p = `p_${id}`, i2 = ++i;
    await raw.customer.create({ data: { id: c, name: `客户${id}`, phone: `1391300010${i2}`, salesOwnerId: id, bizLine: i2 === 1 ? "外贸" : "内贸" } });
    await raw.contact.create({ data: { id: `k_${id}`, name: `联系人${id}`, customerId: c } });
    await raw.project.create({ data: { id: p, name: `项目${id}`, customerId: c, contactId: `k_${id}`, ownerId: id, creatorId: id, createdAt: 前(60), nextStepAt: 前(1), nextStepText: "打 13812345678" } });
    for (const n of [9, 20]) {
      const f = await raw.followUp.create({ data: { id: `f_${id}_${n}`, type: "PHONE", title: "沟通", content: "聊了 13812345678", customerId: c, ownerId: id, occurredAt: 前(n) } });
      await raw.followUpProject.create({ data: { followUpId: f.id, projectId: p, node: "" } });
    }
    await raw.attachment.create({ data: { id: `rec_${id}`, followUpId: `f_${id}_9`, name: "通话13812345678.mp3", mime: "audio/mpeg", size: 10, sha256: "0".repeat(64), userId: id } });
    await raw.entRecordingStar.create({ data: { id: `s_${id}`, attachmentId: `rec_${id}`, followUpId: `f_${id}_9`, nominatorId: id, status: "待确认", updatedAt: 前(i2) } });
  }
  await raw.setting.create({ data: { key: 教练范围开关key, value: "true" } });
  await raw.setting.create({ data: { key: 教练范围名单key, value: JSON.stringify({ coach: ["a1"], dual: ["a1"], dual2: ["a1"] }) } });
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { 还原.forEach((f) => f()); vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(() => prisma.$disconnect());

describe("教练改走读取口：结果逐字不变", () => {
  it.each(["boss", "coach", "dual", "dual2", "a1", "a2"])("%s", async (id) => {
    const 出 = await 以谁的身份(id, async () => {
      const org = await 读组织于(raw as never);
      return {
        教练台: await 读教练台(me(id), 现在),
        待确认: await 查待确认(me(id), org, 可见),
        进度: [await 算进度(me(id), org, { id: "s_a1", followUpId: "f_a1_9" }), await 算进度(me(id), org, { id: "s_a2", followUpId: "f_a2_9" })],
        业务线: [await 默认业务线("f_a1_9"), await 默认业务线("f_a2_9")],
      };
    });
    expect(出).toMatchSnapshot();
  });

  it.each([["boss", "s_a1"], ["boss", "s_a2"], ["dual", "s_a2"]])("确认提名 %s %s", async (id, 星) => {
    const r = await 以谁的身份(id, async () => 确认提名(me(id), await 读组织于(raw as never), 星, { title: "开场", body: "先问用量", sceneId: null, bizLine: "通用" }, 现在, 可见));
    const 留痕 = (await raw.auditLog.findMany({ where: { entity: { in: ["EntScript", "EntRecordingStar"] } }, select: { summary: true } })).map((x) => x.summary).sort();
    expect({ ok: r.ok, 错: r.ok ? null : r.error, 留痕 }).toMatchSnapshot();
  });
});
