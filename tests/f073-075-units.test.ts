import { describe, expect, it, beforeEach } from "vitest";
import fs from "node:fs";
import { 漏斗链接, 漏斗渠道上限 } from "@/packs/channels/lib/channel-stats";
import { 北京日 } from "./helpers/beijing-date";
import { 读看板位置, 写看板位置, 清看板位置, 还原上限, 设看板用户 } from "@/lib/board-more-keep";

/* F-073 漏斗链接、F-075 看板「再看」位置记忆的纯函数 */
describe("F-073 漏斗链接", () => {
  it("一个渠道走 channelId，多个走 channelIds；总线索带时段 + onlyNew，商机 / 订单带阶段不带时间", () => {
    // 日期按输入的时间戳推算，不写年份字面量
    const 起 = 北京日(new Date(86400000 * 400));
    const 止 = 北京日(new Date(86400000 * 430));
    expect(漏斗链接(["a"], "", { createdFrom: 起 })).toBe(`/projects?channelId=a&stat=1&createdFrom=${起}&onlyNew=1`);
    expect(漏斗链接(["a", "b"], "商机", { createdFrom: 起 })).toBe("/projects?channelIds=a%2Cb&phase=%E5%95%86%E6%9C%BA&stat=1");
    expect(漏斗链接(["a", "b"], "订单")).toContain("phase=%E8%AE%A2%E5%8D%95");
    expect(漏斗链接(["a", "b"], "", { createdFrom: 起, createdTo: 止 })).toBe(`/projects?channelIds=a%2Cb&stat=1&createdFrom=${起}&createdTo=${止}&onlyNew=1`);
    expect(漏斗链接(["a", "b"], "")).toBe("/projects?channelIds=a%2Cb&stat=1");
  });
  it("没有渠道、超过上限都不给链接（界面不做成可点）", () => {
    expect(漏斗链接([], "")).toBeNull();
    expect(漏斗链接(Array.from({ length: 漏斗渠道上限 + 1 }, (_, i) => `c${i}`), "")).toBeNull();
    expect(漏斗链接(Array.from({ length: 漏斗渠道上限 }, (_, i) => `c${i}`), "")).not.toBeNull();
  });
  it("项目列表认 channelIds：只认 id 形状的值、去重、最多 150 个，不放宽可见范围（仍走原来的客户可见条件）", () => {
    const src = fs.readFileSync("src/lib/project/list.ts", "utf8");
    expect(src).toMatch(/sp\.channelIds\.split\(","\)[\s\S]{0,120}\/\^\[\\w-\]\{1,40\}\$\/[\s\S]{0,80}slice\(0, 150\)/);
    expect(src).toMatch(/for \(const 段 of 分片\(来源们, 400\)\) 渠道支\.push\(\{ channelId: \{ in: 段 \} \}, 看得到的\(\{ channelId: null, customer: \{ channelId: \{ in: 段 \}, \.\.\.\(非别 \? \{ AND: \[非别\] \} : \{\}\) \} \}\)\)/);
    // 公海按业务线（be1ebeee5f）：借客户渠道带出的那支再收一道「不含别线公海客户」，只收窄不放宽
    expect(src).toMatch(/const 非别 = 来源们\.length \? await 非别线公海客户条件\(me\) : null;/);
    expect(src).toMatch(/const 客户范围 = 客户 \|\| 号码 \|\| 来源们\.length \? await 客户读条件/);
    expect(src).toMatch(/const 露 = 词 \|\| 来源们\.length \|\|/);
  });
});

describe("F-075 看板位置记忆", () => {
  beforeEach(() => 清看板位置());
  it("按路径 + 筛选记；换筛选那份清掉；坏数据当没记", () => {
    写看板位置("/projects", "phase=商机", { 多: { 谈判: 30 }, y: 640, x: 120 });
    expect(读看板位置("/projects", "phase=商机")).toEqual({ 多: { 谈判: 30 }, y: 640, x: 120 });
    expect(读看板位置("/projects", "?phase=商机")?.y).toBe(640);
    expect(读看板位置("/projects", "phase=线索")).toBeNull();
    写看板位置("/projects", "phase=线索", { 多: { 新: 10 }, y: 0, x: 0 });
    expect(读看板位置("/projects", "phase=商机")).toBeNull(); // 换了筛选，旧的清掉
    expect(读看板位置("/projects", "phase=线索")?.多).toEqual({ 新: 10 });
  });
  it("键带当前用户 id：同一标签页换账号读不到上一位的展开数", () => {
    设看板用户("u1");
    写看板位置("/projects", "", { 多: { a: 30 }, y: 5, x: 0 });
    expect(读看板位置("/projects", "")?.多).toEqual({ a: 30 });
    设看板用户("u2");
    expect(读看板位置("/projects", "")).toBeNull();
    设看板用户("u1");
    expect(读看板位置("/projects", "")?.多).toEqual({ a: 30 });
    设看板用户(undefined);
  });
  it("没展开过也没滚过的不留；展开条数封顶、非法值丢掉", () => {
    写看板位置("/projects", "", { 多: {}, y: 0, x: 0 });
    expect(读看板位置("/projects", "")).toBeNull();
    写看板位置("/projects", "", { 多: { a: 99999, b: -3, c: 1.5 }, y: 10, x: 0 });
    expect(读看板位置("/projects", "")?.多).toEqual({ a: 还原上限 });
  });
  it("刷新清整批", () => {
    写看板位置("/projects", "", { 多: { a: 10 }, y: 1, x: 1 });
    写看板位置("/customers", "x=1", { 多: { a: 10 }, y: 1, x: 1 });
    清看板位置();
    expect(读看板位置("/projects", "")).toBeNull();
    expect(读看板位置("/customers", "x=1")).toBeNull();
  });
  it("看板接上了：挂载读、再看后写、刷新清；同类列表排查——别的列表是翻页（地址栏）或已走地址栏参数", () => {
    const v = fs.readFileSync("src/app/(app)/projects/ProjectsView.tsx", "utf8");
    expect(v).toMatch(/读看板位置\(location\.pathname, location\.search\)/);
    expect(v).toMatch(/useEffect\(\(\) => \{ 记位\(\); \}, \[追加\]\)/);
    expect(v).toMatch(/刷新则清\(\)/);
    // 跟进计划「再看 50 条」写在地址栏 n=，ListReturn 记完整地址，回来本来就是展开后的条数
    expect(fs.readFileSync("src/app/(app)/follow-ups/plans/PlansView.tsx", "utf8")).toMatch(/p\.set\("n", 写每组/);
  });
});
