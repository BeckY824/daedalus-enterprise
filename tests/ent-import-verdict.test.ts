/** T-0962：市场复核 / 总管理终判判死的线索是终局，导入（含定冲突、恢复）改不回；销售初判判死的照旧能改，撤回导入不拦。数据都是编的 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/packs/feishu/lib/feishu-push", () => ({ 推通知们: async () => {} }));
vi.mock("@/lib/enterprise-import/apply", async (原) => (await import("./import-preview-time")).预演放宽(await 原()));

import { defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 清能力缓存 } from "@/lib/capability-store";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 销售初判, 市场复核, 总管理终判 } from "@/lib/project/lead-verify";
import { 步叫法 } from "@/lib/project-core/lead-verify-words";
import { 试跑, 重新试跑 } from "@/lib/enterprise-import/report";
import { 写一批, 定这批业务线, 记没写的格, 失败上限, type 失败明细 } from "@/lib/enterprise-import/apply";
import { 判死没写提醒 } from "@/lib/enterprise-import/verdict-skip";
import { 撤回一批, 恢复一批 } from "@/lib/enterprise-import/revert";
import { 定冲突 } from "@/lib/enterprise-import/resolve";
import type { 读出的表 } from "@/lib/enterprise-import/excel";

const 管 = { id: "dir-id", name: "测试管", role: "ADMIN" }, 甲 = { id: "s1-id", name: "测试销售甲", role: "SALES" }, 乙 = { id: "s2-id", name: "测试销售乙", role: "SALES" }, 丙 = { id: "s3-id", name: "测试销售丙", role: "SALES" }, 市管 = { id: "mkt-id", name: "测试市管", role: "SALES" }, 市场 = { id: "ops-id", name: "测试市场", role: "SALES" };
type 步 = "市场复核" | "总管理终判";

const 表 = (名: string, 实体: 读出的表["实体"], 表头: string[], 行: string[][]): 读出的表 => ({ 名, 实体, 表头, 行, 行号: 行.map((_, i) => i + 2), 提醒: [] });
const 客户表 = () => 表("客户.xlsx", "customer", ["记录ID", "客户名称", "手机号码", "客户负责人"], [["C1", "编造客户有限公司", "13800000001", 甲.name]]);
const 商机表 = (阶段: string, 名称 = "编造项目") => 表("商机.xlsx", "opportunity", ["商机ID", "客户ID", "商机名称", "商机阶段", "商机状态", "商机金额"], [["O1", "C1", 名称, 阶段, "", "12万"]]);
async function 导(表们: 读出的表[]) {
  const { 批次Id } = await 试跑({ 来源: "excel", 用户Id: 管.id, 表: 表们, 建议器: null });
  const { 报告 } = await 重新试跑(批次Id, { 默认负责人Id: 甲.id }, 管.id);
  await 定这批业务线(批次Id, "外贸");
  expect((await 写一批(批次Id, 管)).完了).toBe(true);
  return { 批: 批次Id, 提醒: 报告.提醒.join("\n"), 预演: 报告.预演 };
}
const 项目 = () => raw.project.findFirstOrThrow();
const 验证 = async () => raw.entLeadVerify.findUnique({ where: { projectId: (await 项目()).id } });
const 明细 = async (id: string) => (await raw.entImportBatch.findUniqueOrThrow({ where: { id } })).note ?? "";
const 留下 = async (id: string) => (await raw.entImportBatch.findUniqueOrThrow({ where: { id } })).revertNote ?? "";
const 以 = <T,>(u: typeof 管, fn: () => Promise<T>) => 以谁的身份(u.id, fn);
const 初判无效 = async () => {
  const { id } = await 项目();
  expect(await 以(甲, () => 销售初判(甲, id, "无效", { invalidReason: "联系方式无效", verifyNote: "打了三次" }))).toMatchObject({ ok: true });
  return id;
};
async function 判死(步: 步) {
  if (步 === "市场复核") await raw.entMember.createMany({ data: [{ userId: 市管.id, bizRole: "marketing_mgr" }, { userId: 市场.id, bizRole: "channel_ops", managerId: 市管.id }] });
  忘掉企业版范围();
  await raw.project.updateMany({ data: { creatorId: 步 === "市场复核" ? 市场.id : 管.id } }); // 创建人不是销售，判无效才送复核
  const id = await 初判无效();
  expect(步 === "市场复核" ? await 以(市管, () => 市场复核(市管, id, false, "同意")) : await 以(管, () => 总管理终判(管, id, false, "同意"))).toMatchObject({ ok: true });
  expect(await 项目()).toMatchObject({ result: "线索流失" });
  expect(await 验证()).toMatchObject({ finalResult: "无效线索" });
}
const 原因 = (步: 步) => `阶段和状态没改：这条线索${步叫法[步]}判了无效线索，是终局`;
/** 除名称以外不动：位置、结束时间、验证 */
const 样 = async () => { const { phase, node, result, closedAt } = await 项目(); return { phase, node, result, closedAt, 验: await 验证() }; };

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  for (const u of [管, 甲, 乙, 丙, 市管, 市场]) await raw.user.create({ data: { id: u.id, email: `${u.id}@x`, name: u.name, title: "", role: u.role, password: "x" } });
  await raw.entMember.create({ data: { userId: 管.id, bizRole: "director" } });
  for (const u of [甲, 乙, 丙]) await raw.entMember.create({ data: { userId: u.id, bizRole: "sales", managerId: 管.id, line: "外贸" } });
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); 清能力缓存(); invalidateSettingsCache(); 忘掉企业版范围(); });

describe("[P-线索-09] 导入不改回终局判死的线索", () => {
  it.each(["市场复核", "总管理终判"] as const)("%s判死：导入改回被拦，试跑和写入都写原因，名称照写，再导仍提示", async (步) => {
    await 导([客户表(), 商机表("潜客培育")]);
    await 判死(步);
    await 导([商机表("线索流失")]); // 原系统也记了流失，「上次已写」跟上
    const 前 = await 样();
    for (const 名 of ["编造项目改名", "编造项目改名"]) {
      const r = await 导([商机表("线索推进", 名)]);
      expect(await 样()).toEqual(前);
      expect((await 项目()).name).toBe(名);
      expect(await 明细(r.批)).toContain(原因(步));
      expect(r.提醒).toContain(原因(步));
    }
  });

  it("原系统只往前挪了阶段（状态一直是进行中）：判死的项目位置也不动", async () => {
    await 导([客户表(), 商机表("潜客培育")]);
    await 判死("市场复核");
    const 前 = await 样();
    const r = await 导([商机表("需求确认")]);
    expect(await 样()).toEqual(前);
    expect(await 明细(r.批)).toContain(原因("市场复核"));
  });

  it("定冲突采用原系统：判死的不改回，写原因", async () => {
    await 导([客户表(), 商机表("线索流失")]);
    const { id } = await 项目();
    await raw.project.update({ where: { id }, data: { node: "线索验证", result: null, closedAt: null } });
    await 导([商机表("线索推进")]);
    const 冲 = await raw.entConflict.findFirstOrThrow({ where: { status: "待定" } });
    await 判死("总管理终判");
    const 前 = await 样();
    const r = await 定冲突([冲.id], "采用原系统", 管);
    expect(await 样()).toEqual(前);
    expect(await 明细(r.批次Id!)).toContain(原因("总管理终判"));
  });

  it("销售初判判死的照旧能改回；撤回这次导入照旧回到线索流失", async () => {
    await 导([客户表(), 商机表("潜客培育")]);
    await raw.project.updateMany({ data: { creatorId: 甲.id } }); // 创建人是销售 = 初判即终判
    await 初判无效();
    expect(await 项目()).toMatchObject({ result: "线索流失" });
    await 导([商机表("线索流失")]);
    const r = await 导([商机表("线索推进")]);
    expect(await 项目()).toMatchObject({ node: "线索推进", result: null });
    expect(await 明细(r.批)).not.toContain("终局");
    await 撤回一批(r.批, 管);
    expect(await 项目()).toMatchObject({ result: "线索流失" });
  });

  it("以前绕过去改回的那批：撤回放行，撤回后再恢复被拦、写原因", async () => {
    await 导([客户表(), 商机表("线索流失")]);
    const r = await 导([商机表("线索推进")]);
    expect(await 项目()).toMatchObject({ node: "线索推进", result: null });
    // 造成老库的样子：这个项目其实是市场复核判死的
    const { id } = await 项目();
    await raw.entLeadVerify.create({ data: { projectId: id, verdict: "无效线索", finalResult: "无效线索" } });
    await raw.entLeadVerifyLog.create({ data: { projectId: id, step: "市场复核", verdict: "无效", userId: 市管.id } });
    await 撤回一批(r.批, 管);
    const 前 = await 样();
    expect(前.result).toBe("线索流失");
    await 恢复一批(r.批, 管);
    expect(await 样()).toEqual(前);
    expect(await 留下(r.批)).toContain(原因("市场复核"));
  });

  const 带人商机 = (阶段: string, 负责人: string, 金额 = "12万") => 表("商机.xlsx", "opportunity", ["商机ID", "客户ID", "商机名称", "商机阶段", "商机状态", "商机金额", "负责人"], [["O1", "C1", "编造项目", 阶段, "", 金额, 负责人]]);
  const 带人客户 = (负责人: string, 名称 = "编造客户有限公司") => 表("客户.xlsx", "customer", ["记录ID", "客户名称", "手机号码", "客户负责人"], [["C1", 名称, "13800000001", 负责人]]);

  it("撤回到一半有人发起移交、项目要改回来跟客户：判死的也放行，客户和项目不拆成两个负责人", async () => {
    await 导([带人客户(丙.name), 带人商机("线索流失", 甲.name)]); // 客户和项目原来不是同一个人：项目这一行自己记着换负责人
    const r = await 导([带人客户(乙.name), 带人商机("线索推进", 乙.name)]);
    expect(await 项目()).toMatchObject({ node: "线索推进", result: null, ownerId: 乙.id });
    // 老库的样子：这个项目其实是市场复核判死的
    const { id, customerId } = await 项目();
    await raw.entLeadVerify.create({ data: { projectId: id, verdict: "无效线索", finalResult: "无效线索" } });
    await raw.entLeadVerifyLog.create({ data: { projectId: id, step: "市场复核", verdict: "无效", userId: 市管.id } });
    expect((await 撤回一批(r.批, 管, { 段长毫秒: 0 })).完了).toBe(false);
    expect(await 项目()).toMatchObject({ result: "线索流失", ownerId: 甲.id });
    await raw.entHandover.create({ data: { kind: "转让", fromUserId: 乙.id, toUserId: 甲.id, byUserId: 乙.id, customerIds: JSON.stringify([customerId]), counts: JSON.stringify({ 客户: 1 }) } });
    expect((await 撤回一批(r.批, 管)).完了).toBe(true);
    expect((await raw.customer.findFirstOrThrow()).salesOwnerId).toBe(乙.id);
    expect(await 项目()).toMatchObject({ node: "线索推进", result: null, ownerId: 乙.id });
    expect(await 留下(r.批)).not.toContain("终局");
  });

  it("撤回到一半项目真被复核判死、再有人发起移交：项目跟客户改回来，新判决（结局、结束时间、验证）不被冲掉（T-0984）", async () => {
    await 导([带人客户(丙.name), 带人商机("潜客培育", 甲.name)]);
    const r = await 导([带人客户(乙.name), 带人商机("线索推进", 乙.name)]);
    expect((await 撤回一批(r.批, 管, { 段长毫秒: 0 })).完了).toBe(false);
    expect(await 项目()).toMatchObject({ node: "潜客培育", result: null, ownerId: 甲.id });
    await 判死("市场复核");
    const { phase, node, result, closedAt, 验 } = await 样(), { customerId } = await 项目();
    await raw.entHandover.create({ data: { kind: "转让", fromUserId: 乙.id, toUserId: 甲.id, byUserId: 乙.id, customerIds: JSON.stringify([customerId]), counts: JSON.stringify({ 客户: 1 }) } });
    expect((await 撤回一批(r.批, 管)).完了).toBe(true);
    expect((await raw.customer.findFirstOrThrow()).salesOwnerId).toBe(乙.id);
    expect(result).toBe("线索流失");
    expect(node).toBe("潜客培育");
    expect(await 样()).toEqual({ phase, node, result, closedAt, 验 }); // 判死的不挪位置（T-0985）
    expect(await 项目()).toMatchObject({ ownerId: 乙.id });
  });

  it.each([["没判死过的", false], ["判死的", true]] as const)("%s：跟客户改回来之后恢复这批、再撤一次，项目负责人照样跟客户退，判死的位置不动（T-0986）", async (_, 判) => {
    await 导([带人客户(丙.name), 带人商机("潜客培育", 甲.name)]);
    const r = await 导([带人客户(乙.name), 带人商机("线索推进", 乙.name)]);
    expect((await 撤回一批(r.批, 管, { 段长毫秒: 0 })).完了).toBe(false);
    if (判) await 判死("市场复核");
    const 前 = await 样();
    const 交 = await raw.entHandover.create({ data: { kind: "转让", fromUserId: 乙.id, toUserId: 甲.id, byUserId: 乙.id, customerIds: JSON.stringify([(await 项目()).customerId]), counts: JSON.stringify({ 客户: 1 }) } });
    expect((await 撤回一批(r.批, 管)).完了).toBe(true);
    expect(await 项目()).toMatchObject({ ownerId: 乙.id, node: 判 ? "潜客培育" : "线索推进" });
    await raw.entHandover.delete({ where: { id: 交.id } }); // 移交收回了
    expect((await 恢复一批(r.批, 管)).完了).toBe(true);
    expect((await 撤回一批(r.批, 管)).完了).toBe(true);
    expect((await raw.customer.findFirstOrThrow()).salesOwnerId).toBe(丙.id);
    expect(await 留下(r.批)).not.toContain("导入之后又改过");
    expect(await 项目()).toMatchObject({ ownerId: 甲.id });
    expect(await 样()).toEqual(前);
  });

  it("判死的行别的列照写：金额、负责人，同一批的客户和联系人；试跑和写入的计数对得上", async () => {
    await 导([带人客户(甲.name), 带人商机("潜客培育", 甲.name)]);
    await 判死("市场复核");
    await 导([带人商机("线索流失", 甲.name)]);
    const 前 = await 样();
    const 联系人 = 表("联系人.xlsx", "contact", ["联系人ID", "客户ID", "姓名", "手机"], [["P1", "C1", "编造联系人", "13800000003"]]);
    const r = await 导([带人客户(甲.name, "编造客户改名"), 联系人, 带人商机("线索推进", 乙.name, "30万")]);
    expect(await 样()).toEqual(前);
    expect(await 项目()).toMatchObject({ amount: 300000, ownerId: 乙.id });
    expect((await raw.customer.findFirstOrThrow()).name).toBe("编造客户改名");
    expect(await raw.contact.count({ where: { name: "编造联系人" } })).toBe(1);
    const 数 = async (id: string) => { const b = await raw.entImportBatch.findUniqueOrThrow({ where: { id } }); return { 新建: b.created, 更新: b.updated, 跳过: b.skipped, 冲突: b.conflicts, 失败: b.failed }; };
    expect(await 数(r.批)).toEqual({ 新建: 1, 更新: 2, 跳过: 0, 冲突: 0, 失败: 0 });
    expect(r.预演?.合计).toEqual(await 数(r.批));
    // 只剩阶段和状态要改：这一行记「跳过」
    const 再 = await 导([带人商机("需求确认", 乙.name, "30万")]);
    expect(await 数(再.批)).toEqual({ 新建: 0, 更新: 0, 跳过: 1, 冲突: 0, 失败: 0 });
    expect(再.预演?.合计).toEqual(await 数(再.批));
  });

  it("明细占满后判死的合并成一条、写总数，提醒里也有总数；别的原因照旧不再记", async () => {
    const 判死话 = 原因("市场复核");
    const 满: 失败明细[] = Array.from({ length: 失败上限 }, (_, i) => ({ 实体: "opportunity", 外部ID: `X${i}`, 原因: i ? "别的原因" : 判死话 }));
    const { id } = await raw.entImportBatch.create({ data: { source: "excel", status: "applying", userId: 管.id, note: JSON.stringify(满) } });
    for (const n of [1, 2, 3]) await 记没写的格(raw as never, id, { 实体: "opportunity", 外部ID: `Y${n}` }, 判死话);
    await 记没写的格(raw as never, id, { 实体: "opportunity", 外部ID: "Z" }, "别的原因");
    const 们 = JSON.parse(await 明细(id)) as 失败明细[];
    expect(们).toHaveLength(失败上限 + 1);
    expect(们.at(-1)!.原因).toContain("共 4 个项目");
    expect(判死没写提醒(们).join("\n")).toContain("共 4 个项目");
  });

  it("太多没先演：提醒写明没逐条查判死的", async () => {
    const 多 = 表("商机.xlsx", "opportunity", ["商机ID", "客户ID", "商机名称", "商机阶段"], Array.from({ length: 2001 }, (_, i) => [`O${i}`, "C1", `编造项目${i}`, "线索推进"]));
    const { 报告 } = await 试跑({ 来源: "excel", 用户Id: 管.id, 表: [客户表(), 多], 建议器: null });
    expect(报告.预演).toBeNull();
    expect(报告.提醒.join("\n")).toContain("没逐条查哪些项目的线索已经判死");
  }, 60_000);
});
