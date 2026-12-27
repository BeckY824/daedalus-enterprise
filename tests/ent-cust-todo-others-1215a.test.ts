/**
 * 1215A-20 第 5 条：客户页待办卡里别人名下的待办不算进「我的待办」、写上负责人名字（写法同旁边的计划）。
 * 源码结构守卫，不连库、不依赖今天的日期。
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";

const 读 = (p: string) => fs.readFileSync(p, "utf8");
const rv = 读("src/app/(app)/customers/[id]/RecordView.tsx");
const page = 读("src/app/(app)/customers/[id]/page.tsx");

describe("别人名下的待办：标「他人」+ 负责人名字，不进我的数", () => {
  it("page：只要待办负责人不是我（含能动的项目组员 / 系统管理员）就标 他人 和「某某的待办」；可操作 另按权限", () => {
    expect(page).toContain('t.ownerId !== me.id ? { 他人: true, 标签: (归属人们[t.ownerId]?.name ?? "同事") + "的待办" }');
    expect(page).toContain("...(!待办可操作(t.ownerId, me.id, 我是系统管理员, 只动自己的) ? { 可操作: false } : {})");
  });
  it("RecordView：我的数不含 他人 的待办，他人 的待办摆进「同事」组并计入组数", () => {
    expect(rv).toContain("const openTasks = tasks.filter((t) => !t.done && !t.他人);");
    expect(rv).toContain("const 同事组数 = 同事计划.length + 同事待办数 + tasks.filter((t) => !t.done && t.他人).length;");
    expect(rv).toContain("{同事待办行.map(待办一行)}");
    expect(rv).toContain("const [待办行, 同事待办行] = [排好的待办.filter((t) => !t.他人), 排好的待办.filter((t) => t.他人)];");
  });
  it("RecordView：这一行不是自己的就写负责人名字（标签），淡显", () => {
    expect(rv).toContain('{(t.他人 || t.可操作 === false) && t.标签 && <span className="rec-task-who"');
    expect(rv).toContain('t.他人 || t.可操作 === false ? " is-others" : ""');
  });
});

describe("别人名下的待办能不能动跟服务端 客户事项挡 一致", () => {
  it("page：可操作 用服务端那一句（客户事项挡of）收紧，挡着的人本人名下的也不给改删", () => {
    // 取挡话收进了 follow-perm 的 页面客户事项挡：页面只调它，它里面仍是服务端那一句
    expect(page).toContain('const { 事项挡话, 事项锁改删 } = 企 ? await 计("改联系人权限", 页面客户事项挡(me, customer, 组织, 项目行P))');
    const 挡 = 读("src/lib/enterprise/follow-perm.ts").split("export async function 页面客户事项挡")[1].split("\n}")[0];
    expect(挡).toContain("await 客户事项挡of(me,");
    expect(挡).toContain("return { 事项挡话, 事项锁改删: !!事项挡话 && !c.pool };");
    expect(page).toContain("const 只动自己的 = 我是客户负责人 || 我是项目负责人 || (!!事项挡话 && !在公海);");
    expect(page).toContain("...(事项锁改删 ? { 可改删: false } : {}),");
  });
});
