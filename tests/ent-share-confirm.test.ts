/**
 * 1213A-H10 共享确认：纯判断（不连库）。时间全部由固定毫秒数 + 偏移推出来，不碰真实今天；
 * 周几 / 钟点只靠「毫秒 0 = 北京 08:00 的周四」这一个事实推（周六 = +2 天）。
 */
import { describe, it, expect } from "vitest";
import {
  作废小时, 提醒分钟, 剩余话, 剩余毫秒, 该作废, 该提醒, 走待确认, 自建的分配方式, 拒绝要写理由话, 理由最长, 共享确认通知种类,
} from "@/lib/enterprise/share-confirm-core";

const 分 = 60_000;
const 时 = 60 * 分;
const T = new Date(0);
const 过 = (毫: number) => new Date(T.getTime() + 毫);

describe("90 分钟提醒、24 小时作废的边界（按申请那一刻算，周末不停表）", () => {
  it("89 分不提醒，满 90 分提醒，提醒过不再提醒，满 24 小时不再提醒而是作废", () => {
    expect(该提醒(T, null, 过(提醒分钟 * 分 - 1))).toBe(false);
    expect(该提醒(T, null, 过(提醒分钟 * 分))).toBe(true);
    expect(该提醒(T, 过(提醒分钟 * 分), 过(提醒分钟 * 分 + 分))).toBe(false);
    expect(该提醒(T, null, 过(作废小时 * 时 - 1))).toBe(true);
    expect(该提醒(T, null, 过(作废小时 * 时))).toBe(false);
    expect(该作废(T, 过(作废小时 * 时 - 1))).toBe(false);
    expect(该作废(T, 过(作废小时 * 时))).toBe(true);
  });
  it("周六申请照样满 24 小时作废（2B：周末、节假日照常计时）", () => {
    const 周六 = new Date(2 * 24 * 时 + 2 * 时);
    expect(该作废(周六, new Date(周六.getTime() + 作废小时 * 时 - 分))).toBe(false);
    expect(该作废(周六, new Date(周六.getTime() + 作废小时 * 时))).toBe(true);
  });
  it("剩余话：整小时向上取整，不足 1 小时说分钟，到点说马上作废", () => {
    expect(剩余话(T, T)).toBe("还剩 24 小时");
    expect(剩余话(T, 过(90 * 分))).toBe("还剩 23 小时");
    expect(剩余话(T, 过(23 * 时 + 30 * 分))).toBe("还剩 30 分钟");
    expect(剩余话(T, 过(24 * 时 - 10_000))).toBe("还剩 1 分钟");
    expect(剩余话(T, 过(24 * 时))).toBe("已到时间，马上自动作废");
    expect(剩余毫秒(T, 过(时))).toBe(23 * 时);
  });
});

describe("要不要走待确认（自建 + 客户有别的负责人）", () => {
  const 基 = { 我: "me", 项目负责人: "me", 客户负责人: "owner", 自建: true };
  it("自建、客户是别人负责的 → 走", () => expect(走待确认(基)).toBe(true));
  it("客户负责人就是自己 → 不走（E-1137 第 5 点）", () => expect(走待确认({ ...基, 客户负责人: "me" })).toBe(false));
  it("客户没有负责人 → 不走", () => expect(走待确认({ ...基, 客户负责人: null })).toBe(false));
  it("项目负责人不是自己（指定给别人）→ 不走", () => expect(走待确认({ ...基, 项目负责人: "other" })).toBe(false));
  it("不是自建（自动分配 / 公海 / 定时）→ 不走", () => expect(走待确认({ ...基, 自建: false })).toBe(false));
  it("分配方式：没带 / 暂不分配 / 个人自持算自建；指定、自动、公海捞取不算", () => {
    for (const i of [undefined, null, 3, 4]) expect(自建的分配方式.has(i)).toBe(true);
    for (const i of [0, 1, 2]) expect(自建的分配方式.has(i)).toBe(false);
  });
});

describe("常量", () => {
  it("拒绝理由的提示句、长度、通知种类", () => {
    expect(拒绝要写理由话).toContain("理由");
    expect(理由最长).toBe(200);
    expect(共享确认通知种类).toBe("共享确认");
  });
});
