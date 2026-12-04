/**
 * E-843 首条有效统一超时（30 提醒 / 60 再提醒 / 90 收回）+ 统一有效沟通尺子（新门槛只管启用后写的、历史不重判、附件认法）。纯函数，不连库
 */
import { describe, expect, it } from "vitest";
import { 首条步后, 首条提醒到期, 首条转出到期, 首条该做 } from "@/lib/enterprise/reply-overdue";
import { 无效沟通原因of, 默认占位词, 门槛of, 判沟通无意义, type 判定词表 as 词表类型 } from "@/lib/enterprise/tri-state-quota";

const 北京 = (m: number, d: number, h: number, mi = 0) => new Date(Date.UTC(2026, m - 1, d, h - 8, mi));

describe("首条有效 30 / 60 / 90", () => {
  it("工作时段拿到：+30 提醒、+60 再提醒、+90 收回", () => {
    const 起 = 北京(12, 8, 10, 0); // 周二
    expect(首条提醒到期(起)).toEqual(北京(12, 8, 10, 30));
    expect(首条该做({ since: 起, overdueAt: null }, 北京(12, 8, 10, 29))).toBeNull();
    expect(首条该做({ since: 起, overdueAt: null }, 北京(12, 8, 10, 30))).toBe("提醒");
    const 一 = 北京(12, 8, 10, 30);
    expect(首条该做({ since: 起, overdueAt: 一 }, 北京(12, 8, 10, 59))).toBeNull();
    expect(首条该做({ since: 起, overdueAt: 一 }, 北京(12, 8, 11, 0))).toBe("再提醒");
    const 二 = 北京(12, 8, 11, 0);
    expect(首条该做({ since: 起, overdueAt: 一, overdue2At: 二 }, 北京(12, 8, 11, 29))).toBeNull();
    expect(首条该做({ since: 起, overdueAt: 一, overdue2At: 二 }, 北京(12, 8, 11, 30))).toBe("转");
    expect(首条转出到期({ overdueAt: 一 })).toEqual(北京(12, 8, 11, 30));
  });
  it("夜间顺延：21:50 拿到 → 次日 08:00 提醒、08:30 再提醒、09:00 收回", () => {
    const 起 = 北京(12, 8, 21, 50);
    expect(首条提醒到期(起)).toEqual(北京(12, 9, 8, 0));
    expect(首条步后(北京(12, 9, 8, 0))).toEqual(北京(12, 9, 8, 30));
    expect(首条转出到期({ overdueAt: 北京(12, 9, 8, 0) })).toEqual(北京(12, 9, 9, 0));
    expect(首条该做({ since: 起, overdueAt: null }, 北京(12, 8, 23, 0))).toBeNull(); // 夜里什么都不做
  });
  it("90 分钟内补有效沟通 = 链停（由调用方不再调 首条该做），夜里不执行", () => {
    expect(首条该做({ since: 北京(12, 8, 10), overdueAt: null }, 北京(12, 8, 22, 30))).toBeNull();
  });
});

describe("统一有效沟通尺子", () => {
  const 启用 = (起: Date, 字 = 10, 词 = 5, 附件全算 = false): 词表类型 =>
    Object.defineProperty([...默认占位词], "首条", { value: { 起, 字, 词, 附件全算 }, enumerable: false });
  const 起 = 北京(12, 5, 0, 0);
  it("没启用 = 老门槛 4 字；启用后新写的 10 字，历史（早于启用）仍 4 字不重判", () => {
    expect(无效沟通原因of("客户在忙回头联系", {})).toBeNull(); // 8 字，老门槛
    expect(无效沟通原因of("客户在忙回头联系", { 占位词: 启用(起), 写入: 北京(12, 6, 9) })).toBe("太短");
    expect(无效沟通原因of("客户在忙回头联系", { 占位词: 启用(起), 写入: 北京(12, 4, 9) })).toBeNull();
    expect(无效沟通原因of("客户在忙回头联系下周再约时间", { 占位词: 启用(起), 写入: 北京(12, 6, 9) })).toBeNull();
  });
  it("阈值设置生效：字数 6 时 8 字算有效；英文 5 词门槛", () => {
    expect(无效沟通原因of("客户在忙回头联系", { 占位词: 启用(起, 6), 写入: 北京(12, 6, 9) })).toBeNull();
    expect(门槛of({ 占位词: 启用(起, 12, 7), 写入: 北京(12, 6, 9) })).toEqual({ 字: 12, 词: 7 });
    expect(无效沟通原因of("call back later", { 占位词: 启用(起), 写入: 北京(12, 6, 9) })).toBe("太短");
    expect(无效沟通原因of("call the client back later today", { 占位词: 启用(起), 写入: 北京(12, 6, 9) })).toBeNull();
  });
  it("附件：录音 / 通话记录直接算有效，单张截图不够字数不算，设置项「所有附件都算」开了才算", () => {
    const 选 = (附件全算: boolean, 附件: { 录音通话?: boolean; 图片?: boolean }) => ({ 占位词: 启用(起, 10, 5, 附件全算), 写入: 北京(12, 6, 9), 附件 });
    expect(无效沟通原因of("", 选(false, { 录音通话: true }))).toBeNull();
    expect(无效沟通原因of("太短了", 选(false, { 录音通话: true }))).toBeNull();
    expect(无效沟通原因of("太短了", 选(false, { 图片: true }))).toBe("太短");
    expect(无效沟通原因of("太短了", 选(true, { 图片: true }))).toBeNull();
  });
  it("客户端填写时提示用同一门槛（服务端传来的 门槛）", () => {
    const 判 = 判沟通无意义("客户在忙回头联系", "PHONE", { 门槛: { 字: 10, 词: 5 } });
    expect(判).toMatchObject({ 无意义: true, 种: "太短", 还差: 2, 门: { 字: 10, 词: 5 } });
    expect(判沟通无意义("客户在忙回头联系", "PHONE", {}).无意义).toBe(false);
  });
});
