/** T-1214：查号结果 → 表单能办什么（纯函数）。七种结果各一条，加「换号码后旧结果作废」「查重没回来不能存」 */
import { expect, it } from "vitest";
import { 判定表单, type 判定入参 } from "@/app/(app)/projects/new/new-form-state";
import { 重复咨询去向话 } from "@/lib/enterprise/repeat-material";
import type { 查号码结果 } from "@/actions/number-actions";

const 查 = (状态: string, 撞: object | null = null, 多: object = {}) =>
  ({ ok: true, 状态, 提示: 状态, 值: "13800000000", 归属地: null, 撞, ...多 }) as unknown as 查号码结果;
const 算 = (多: Partial<判定入参>) =>
  判定表单({ 查: null, 查过: true, 查中: false, 号: "13800000000", 只有名字: false, 老客户: null, 只记现有: false, 领过: null, 放行: false, 叫法: "客户", ...多 });

it("没见过：可以新建", () => {
  expect(算({ 查: 查("首次录入") })).toMatchObject({ 结果: "没见过", 判定话: "首次录入，接着往下填", 键字: "新建客户", 能存: true, 槽: null });
});

it("这个号已转二次新建审批：收掉首次录入那句（T-1709）", () => {
  expect(算({ 查: 查("首次录入"), 已转审批: true })).toMatchObject({ 色: "warn", 判定话: "这个号码已转上级审批，批准后再来提交" });
});

it("公海：按服务端给的可领分槽；销售领取收起客户资料；不能领置灰", () => {
  const 撞 = { id: "c1", name: "示例贸易公司" };
  expect(算({ 查: 查("公海待捞", 撞, { 销售可领: "c1" }) })).toMatchObject({ 结果: "公海", 判定话: "示例贸易公司 · 在公海", 键字: "领取并保存", 能存: true, 槽: "销售领取", 摆: { 客户资料: false } });
  expect(算({ 查: 查("公海待捞", 撞, { 市场可领: true }) })).toMatchObject({ 槽: "市场领取", 键字: "分配并保存", 摆: { 客户资料: true } });
  expect(算({ 查: 查("公海待捞", 撞, { 不能领: true }) })).toMatchObject({ 能存: false, 槽: null });
});

it("别人名下：置灰写是谁的；放行了照常能建", () => {
  const r = 查("重复", { id: null, name: "示例制造公司", salesOwnerName: "李样例" });
  expect(算({ 查: r })).toMatchObject({ 结果: "别人名下", 判定话: "示例制造公司 · 负责人：李样例。本次不能录入，请找李样例沟通", 能存: false, 原因: "客户在李样例名下，不能重复建档" });
  expect(算({ 查: r, 放行: true })).toMatchObject({ 能存: true });
  // 能走重复咨询：不再写「本次不能录入」
  const 出 = (交销售?: boolean) => 算({ 查: { ...r, 出口C: { 负责人名: "李样例", 交销售 } } as typeof r }).判定话;
  expect(出()).toBe("示例制造公司 · 负责人是李样例。确认是重复咨询，按下面的说明办");
  expect(出(true)).toBe("示例制造公司 · 负责人是李样例。确认是重复咨询，按下面的说明办");
});

it("自己的老客户：给老客户加项目；只记现有时主键是记沟通；领到手没存上接着存", () => {
  const 老客户 = { name: "示例科技公司" };
  expect(算({ 老客户 })).toMatchObject({ 结果: "老客户", 判定话: "这是你的客户：示例科技公司。下面给 TA 加一个项目，这次沟通记在新项目上", 键字: "给老客户加项目", 能存: true, 槽: "老客户", 摆: { 号码格: false } });
  expect(算({ 老客户, 只记现有: true })).toMatchObject({ 键字: "只记这次沟通", 能存: true, 槽: "老客户" });
  expect(算({ 老客户, 领过: "已领取，归你" }).判定话).toBe("已领取，归你。项目和沟通还没存，接着点「给老客户加项目」");
});

it("别线公海：只给客户名、置灰", () => {
  expect(算({ 查: 查("公海待捞", { name: "示例出口公司", 别线公海: "外贸" }) })).toMatchObject({ 结果: "别线", 判定话: "这个号码的客户「示例出口公司」在外贸公海，本次录入已拦截", 能存: false, 槽: null });
});

it("号码不全：照服务端的格式提示，置灰", () => {
  const r = { ok: false, 状态: "格式错误", 提示: "手机号要 11 位" } as 查号码结果;
  expect(算({ 号: "1380", 查: r })).toMatchObject({ 结果: "号码不全", 判定话: "手机号要 11 位", 能存: false, 原因: "号码不全" });
});

it("没号码只有名字：存为草稿", () => {
  expect(算({ 号: "", 只有名字: true })).toMatchObject({ 结果: "没号码", 键字: "存为草稿", 能存: true });
  expect(算({ 号: "" })).toMatchObject({ 结果: "未查", 键字: "新建客户" });
});

it("换号码后旧结果作废", () => {
  expect(算({ 号: "13800000001", 查过: false, 查: 查("重复", { salesOwnerName: "李样例" }) })).toMatchObject({ 结果: "未查", 判定话: "", 能存: true, 槽: null });
});

it("查重没回来不能存", () => {
  expect(算({ 查中: true, 查: 查("首次录入") })).toMatchObject({ 结果: "查重中", 能存: false, 原因: "正在查重", 槽: null });
});

it("重复咨询确认卡：按客户状态说清点下去的去向", () => {
  expect(重复咨询去向话("活跃")).toContain("会推给负责人处理；负责人接不了，就请其直属上级指定销售");
  expect(重复咨询去向话("活跃")).not.toContain("收回公海");
  for (const 状态 of ["沉睡", "即将回收"]) expect(重复咨询去向话(状态)).toContain("收回公海重新分配（没挑到人就留在公海等分配），收不回的推给负责人");
  expect(重复咨询去向话("活跃")).toContain("什么都不存");
});
