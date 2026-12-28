/**
 * 1213A 小改包 4（源码结构，不连库、不依赖今天）：
 *   3. 客户编辑框（CustomerForm）点保存没过校验：和新建弹窗同一套——底栏「还差 N 项」小签（.cr-miss）、滚到第一处缺的格子居中、焦点跳过去；
 *   6. 导入遇到分配方式已锁定的客户：说明句来自 assign-lock.ts 一处，再导入（apply.ts）、定冲突（resolve.ts）都写进「没写进去的」。
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";

const 读 = (p: string) => fs.readFileSync(p, "utf8");

describe("件3 客户编辑框保存没过：缺什么小签 + 定位", () => {
  const cf = 读("src/app/(app)/customers/CustomerForm.tsx");
  const wz = 读("src/app/(app)/projects/new/ProjectWizard.tsx");
  it("小签用新建弹窗同一个类 cr-miss、同一句式「还差 N 项」", () => {
    expect(wz).toMatch(/className="cr-miss" role="status"><button[^\n]*?>还差 \{差们\.length\} 项/);
    expect(cf).toContain('className="cr-miss" role="status"');
    expect(cf).toContain("还差 {还差} 项");
  });
  it("点保存校验没过：记还差几项、滚到第一处缺的格子居中（按减弱动态选滚法）、焦点照旧跳过去", () => {
    expect(cf).toContain("set还差(们.length)");
    expect(cf).toContain('form.scrollToField(们[0].name, { block: "center", behavior: 滚法() })');
    expect(cf).toContain("跳到第一处(form)(e)");
  });
  it("填好一格数跟着减；通过校验 / 关框收掉", () => {
    expect(cf).toContain("onFieldsChange={() => { if (还差 > 0) set还差(form.getFieldsError().filter((f) => f.errors.length > 0).length); }}");
    expect(cf).toContain("set还差(0);");
    expect(cf).toContain("set还差(0); // 关框就收掉小签");
  });
  it("不新造：没有新的 CSS 类、没有新 hook 文件", () => {
    expect(cf).not.toMatch(/className="[^"]*cf-miss/);
    expect(fs.existsSync("src/lib/use-miss.ts")).toBe(false);
  });
});

describe("件6 导入遇到分配方式已锁定：说明写进「没写进去的」", () => {
  const lock = 读("src/lib/enterprise/assign-lock.ts");
  it("说明句只在 assign-lock.ts 写一处", () => {
    expect(lock).toContain('export const 导入分配方式已锁话 = "分配方式已锁定，没有改";');
    expect(读("src/lib/enterprise-import/apply.ts")).not.toContain("分配方式已锁定，没有改");
    expect(读("src/lib/enterprise-import/resolve.ts")).not.toContain("分配方式已锁定，没有改");
  });
  it("再导入、采用原系统两处都记（记没写的格），锁定的判断函数没改", () => {
    const ap = 读("src/lib/enterprise-import/apply.ts");
    const rs = 读("src/lib/enterprise-import/resolve.ts");
    expect(ap).toContain("await 去掉锁定的分配方式(tx, w.实体, ref.targetId, 改动, before, 冲, 现值, 上次, 新上次)) await 记没写的格(tx, 现.批次Id, w, 导入分配方式已锁话)");
    expect(rs).toContain("await 去掉锁定的分配方式(tx, e, c.targetId, 改动, before, {}, 现值!, 上次, 新上次))) await 记没写的格(tx, 批.id, { 实体: e, 外部ID: c.externalId }, 导入分配方式已锁话)");
    expect(ap).toContain("锁定类(现, await 锁定名们(tx))"); // 1213A-assignstock M2：判定改认 锁定类 + 锁定名表（设置里改名后仍认）
  });
});

describe("1213A-small9 件2 导入明细：合并的锁定那条固定放最前", () => {
  it("展示前按「是不是锁定合并条」排前，再截前 50 条", () => {
    const 源 = 读("src/app/(app)/settings/enterprise-import-actions.ts");
    const 排 = 源.indexOf(".sort((a, c) => Number(c.原因.startsWith(导入分配方式已锁话)) - Number(a.原因.startsWith(导入分配方式已锁话)))");
    const 截 = 源.indexOf(".slice(0, 50)");
    expect(排).toBeGreaterThan(0);
    expect(截).toBeGreaterThan(排);
  });
  it("排序规则本身：锁定条在后面也排到最前，其余保持原顺序", () => {
    const 锁 = "分配方式已锁定，没有改";
    const 们 = [...Array.from({ length: 60 }, (_, i) => ({ 原因: `别的${i}` })), { 原因: `${锁}：共 3 位` }];
    const 排 = [...们].sort((a, c) => Number(c.原因.startsWith(锁)) - Number(a.原因.startsWith(锁))).slice(0, 50);
    expect(排[0].原因.startsWith(锁)).toBe(true);
    expect(排[1].原因).toBe("别的0");
    expect(排).toHaveLength(50);
  });
});
