/** T-1798：项目模块经 biz-core 的开机登记口调企业版：加载企业版模块即登记；没登记只打日志、不报错 */
import { describe, it, expect, vi } from "vitest";
import { 按能开发, 登记按能开发, 发通知, 登记发通知 } from "@/lib/biz-core/notice-open-enroll";
import { 读渠道筛选选项, 登记渠道筛选选项 } from "@/lib/biz-core/channel-options-enroll";
import { 记重复标记, 登记记重复标记 } from "@/lib/biz-core/follow-dup-enroll";
import "@/lib/enterprise/notice-open";
import "@/lib/enterprise/meaningless-dup";
import "@/lib/enterprise/notify";
import "@/lib/enterprise/channel-options";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";

const 通知 = { kind: "验证时限", title: "测试", body: "测试" };
const 假库 = () => {
  const findUnique = vi.fn(async () => null);
  return { db: { followUp: { findUnique } } as unknown as Parameters<typeof 记重复标记>[0], findUnique };
};

describe("开机登记口", () => {
  it("代判通知：加载过走原做法，没登记打日志回 0", async () => {
    const 日志 = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await 按能开发([], 通知)).toBe(0);
    expect(日志).not.toHaveBeenCalled();
    登记按能开发(null);
    expect(await 按能开发(["甲"], 通知)).toBe(0);
    expect(日志).toHaveBeenCalledTimes(1);
    日志.mockRestore();
  });

  it("重复标记：加载过走原做法，没登记打日志不标", async () => {
    const 日志 = vi.spyOn(console, "warn").mockImplementation(() => {});
    const 一 = 假库();
    expect(await 记重复标记(一.db, "x")).toBe(false);
    expect(一.findUnique).toHaveBeenCalledTimes(1);
    expect(日志).not.toHaveBeenCalled();
    登记记重复标记(null);
    const 二 = 假库();
    expect(await 记重复标记(二.db, "x")).toBe(false);
    expect(二.findUnique).not.toHaveBeenCalled();
    expect(日志).toHaveBeenCalledTimes(1);
    日志.mockRestore();
  });

  it("历史待补通知：加载过走原做法，没登记打日志回 0", async () => {
    const 日志 = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await 发通知([], 通知)).toBe(0);
    expect(日志).not.toHaveBeenCalled();
    登记发通知(null);
    expect(await 发通知(["甲"], 通知)).toBe(0);
    expect(日志).toHaveBeenCalledTimes(1);
    日志.mockRestore();
  });

  it("渠道筛选选项：加载过读得到清单，没登记打日志给空", async () => {
    await resetDb();
    const 甲 = await prisma.user.create({ data: { email: "a", name: "甲", title: "", role: "SALES", password: "x" } });
    await prisma.channel.create({ data: { name: "渠道甲", channelOwnerId: 甲.id } });
    const 日志 = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect((await 读渠道筛选选项()).map((x) => x.label)).toEqual(["渠道甲"]);
    expect(日志).not.toHaveBeenCalled();
    登记渠道筛选选项(null);
    expect(await 读渠道筛选选项()).toEqual([]);
    expect(日志).toHaveBeenCalledTimes(1);
    日志.mockRestore();
  });
});
