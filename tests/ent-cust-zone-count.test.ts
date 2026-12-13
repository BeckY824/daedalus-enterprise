import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { 空态项目数 } from "@/lib/project/customer-zone-count";

// U-08 ⑥：市场 / 渠道运营看客户页，页头写「项目 0」、正文却写「有 1 个项目已分给销售」。页头数和正文数同出一处，且只数「我能看到的」三类（页签、创建人只读、只看进度），锁着的同事项目不露条数
describe("客户页空态页头项目数", () => {
  it("三类可见的相加：页签 + 创建人只读 + 只看进度", () => {
    expect(空态项目数({ 页签数: 0, 创建人看的数: 0, 只看进度数: 1 })).toBe(1);
    expect(空态项目数({ 页签数: 2, 创建人看的数: 1, 只看进度数: 0 })).toBe(3);
    expect(空态项目数({ 页签数: 0, 创建人看的数: 0 })).toBe(0);
  });
  it("没有「锁数」入参：看不到的同事项目不进条数（可见范围不放宽）", () => {
    expect(空态项目数.length).toBe(1);
    expect(空态项目数({ 页签数: 0, 创建人看的数: 0, 只看进度数: 0, ...{ 锁数: 5 } })).toBe(0);
  });
  it("ProjectZone 空态页头和空标题都走这一处，不再各自拼", () => {
    const src = readFileSync("src/app/(app)/customers/[id]/ProjectZone.tsx", "utf8");
    expect(src).toMatch(/计数=\{空态项目数\(/);
    expect(src).not.toMatch(/计数=\{数据\.页签们\.length \+/);
  });
});
