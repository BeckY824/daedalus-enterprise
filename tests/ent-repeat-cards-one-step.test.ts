/** F-081 重复咨询「我自己继续跟」点一下就提交；成功留一句话；二次新建批准 / 拒绝仍两步确认。 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const 源 = readFileSync("src/app/(app)/projects/attach/RepeatCards.tsx", "utf8");

describe("RepeatCards 一步选", () => {
  it("我自己继续跟不再包 InlineConfirm，直接 onClick 提交，转圈 + 在跑锁防连点", () => {
    expect(源).not.toMatch(/<InlineConfirm[^>]*自己继续跟/);
    expect(源).toMatch(/loading=\{忙 === r\.id && 忙哪颗 === "自己"\} onClick=\{\(\) => void 跑\(r\.id, "自己"/);
    expect(源).toMatch(/if \(在跑\.current\)/);
  });
  it("成功后留一句话（自己继续跟 / 已邀请协同），待办清空也不整栏返回 null", () => {
    expect(源).toContain("`已选：自己继续跟（${r.客户名}）`");
    expect(源).toMatch(/已邀请\$\{[^}]*\}协同/);
    expect(源).toMatch(/!栏\.待审\.length && !成了\) return null/);
    expect(源).toMatch(/成了 && <div role="status" className="cu-said wmod wmod-bar">/);
  });
  it("二次新建批准 / 拒绝仍是两步确认", () => {
    expect((源.match(/<InlineConfirm/g) ?? []).length).toBe(1);
    expect(源).toMatch(/是="批准"/);
    // 拒绝改成就地原因框（T-1685）：点「拒绝」只展开，框里的确认键才提交
    expect(源).toMatch(/<RejectReason [^\n]*审二次新建申请\(r\.id, false, 因\)/);
    const 框 = readFileSync("src/app/(app)/projects/attach/RejectReason.tsx", "utf8");
    expect(框).toMatch(/if \(!开\) return <Button size="small" disabled=\{禁\} onClick=\{\(\) => set开\(true\)\}>拒绝<\/Button>;/);
  });
});
