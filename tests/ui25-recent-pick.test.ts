/**
 * T-0280：新建客户 / 项目里国家、币种、业务线把本人最近用过的前 3 项置顶（不预填），取数和「常用渠道」同一套、同一次查询。
 * 测试里的时刻全是相对的（整数毫秒偏移），不写日历日期。
 */
import fs from "node:fs";
import { describe, it, expect, vi, beforeEach } from "vitest";

const 项目查 = vi.fn();
const 客户查 = vi.fn();
vi.mock("@/lib/prisma", () => ({ prisma: { project: { findMany: (...a: unknown[]) => 项目查(...a) }, customer: { findMany: (...a: unknown[]) => 客户查(...a) } } }));

import { 我的最近用过, 我的常用渠道ids } from "@/lib/enterprise/channel-recent";
import { 置顶 } from "@/lib/enterprise/recent-pick";
import { 币种选项 } from "@/lib/currency";

const 起 = 1_000_000;
const 时 = (n: number) => new Date(起 + n * 1000);

beforeEach(() => { 项目查.mockReset(); 客户查.mockReset(); });

describe("取数：一对查询带出渠道、国家、币种、业务线", () => {
  it("按时间合并两边、去重取前 3；停用的 / 脏的值（非内贸外贸、不认识的币种）不进", async () => {
    项目查.mockResolvedValue([
      { channelId: "k1", currency: "USD", bizLine: "外贸", createdAt: 时(50) },
      { channelId: null, currency: "CNY", bizLine: "暂不分配", createdAt: 时(40) },
      { channelId: "k2", currency: "USD", bizLine: "内贸", createdAt: 时(10) },
    ]);
    客户查.mockResolvedValue([
      { channelId: "k3", addrCountry: " 德国 ", bizLine: "外贸", createdAt: 时(45) },
      { channelId: "k1", addrCountry: "中国", bizLine: "垃圾值", createdAt: 时(30) },
      { channelId: "k4", addrCountry: "德国", bizLine: null, createdAt: 时(20) },
      { channelId: "k5", addrCountry: "法国", bizLine: null, createdAt: 时(5) },
    ]);
    const r = await 我的最近用过("u1");
    expect(r.渠道).toEqual(["k1", "k3", "k4"]);
    expect(r.国家).toEqual(["德国", "中国", "法国"]);
    expect(r.币种).toEqual(["USD", "CNY"]);
    expect(r.业务线).toEqual(["外贸", "内贸"]);
    expect(项目查).toHaveBeenCalledTimes(1);
    expect(客户查).toHaveBeenCalledTimes(1);
  });
  it("同一个人并发要两次（渠道常用 + 向导）只查一对；各自拿到同一份", async () => {
    项目查.mockResolvedValue([{ channelId: "k1", currency: "CNY", bizLine: "内贸", createdAt: 时(1) }]);
    客户查.mockResolvedValue([]);
    const [甲, 乙, 渠道] = await Promise.all([我的最近用过("u2"), 我的最近用过("u2"), 我的常用渠道ids("u2")]);
    expect(甲).toBe(乙);
    expect(渠道).toEqual(["k1"]);
    expect(项目查).toHaveBeenCalledTimes(1);
    expect(客户查).toHaveBeenCalledTimes(1);
    // 查完不留缓存：下一次再要会重新查（新建过一条之后立刻看得到）
    await 我的最近用过("u2");
    expect(项目查).toHaveBeenCalledTimes(2);
  });
  it("查询只按本人：项目按创建人、客户按负责人，都排除已删", async () => {
    项目查.mockResolvedValue([]); 客户查.mockResolvedValue([]);
    await 我的最近用过("u3");
    expect(项目查.mock.calls[0][0].where).toMatchObject({ creatorId: "u3", deletedAt: null });
    expect(客户查.mock.calls[0][0].where).toMatchObject({ salesOwnerId: "u3", deletedAt: null });
    expect(项目查.mock.calls[0][0].take).toBe(30);
  });
});

describe("置顶：只挪位置，不预填，不补没有的", () => {
  const 线 = [{ value: "内贸", label: "内贸" }, { value: "外贸", label: "外贸" }, { value: "暂不分配", label: "暂不分配" }];
  it("平铺：常用的挪到前面，按常用顺序；没给组名不另开组", () => {
    expect(置顶(线, ["外贸"]).map((x) => x.value)).toEqual(["外贸", "内贸", "暂不分配"]);
    expect(置顶(线, ["外贸", "内贸"]).map((x) => x.value)).toEqual(["外贸", "内贸", "暂不分配"]);
  });
  it("灰掉的（不能选）和选项里没有的值不挪、不补", () => {
    const 灰 = [{ value: "内贸", label: "内贸" }, { value: "外贸", label: "外贸（不能选）", disabled: true }];
    expect(置顶(灰, ["外贸", "不存在"]).map((x) => x.value)).toEqual(["内贸", "外贸"]);
  });
  it("分组长列表：前面另开「最近用过」小组，原位置去掉，空组去掉；混着平铺项也认", () => {
    const 国 = [{ value: "中国" }, { label: "亚洲", options: [{ value: "日本" }, { value: "韩国" }] }, { label: "欧洲", options: [{ value: "德国" }] }];
    const r = 置顶(国, ["德国", "中国", "火星"], "最近用过");
    expect(r[0]).toEqual({ label: "最近用过", options: [{ value: "德国" }, { value: "中国" }] });
    expect(r.slice(1)).toEqual([{ label: "亚洲", options: [{ value: "日本" }, { value: "韩国" }] }]);
  });
  it("常用为空 / undefined = 原样（不预填、不加组）", () => {
    expect(置顶(线, [])).toEqual(线);
    expect(置顶(线, undefined, "最近用过")).toEqual(线);
  });
  it("币种沿用现成的「最近用过」组", () => {
    const g = 币种选项(["USD", "CNY"]);
    expect(g[0].label).toBe("最近用过");
    expect(g[0].options.map((o) => o.value)).toEqual(["USD", "CNY"]);
  });
});

describe("入口清单（读源码）", () => {
  const 读 = (p: string) => fs.readFileSync(p, "utf8");
  it("向导：业务线、币种、国家三处都接了常用；建档数据带「常用」", () => {
    const 向导 = 读("src/app/(app)/projects/new/ProjectWizard.tsx");
    expect(向导).toContain("企业?.常用?.业务线");
    expect(向导).toContain("币种选项(企业?.常用?.币种)");
    expect(向导).toContain("常用国家={企业.常用?.国家}");
    expect(读("src/app/(app)/projects/new/wizard-data.ts")).toContain("我的最近用过(me.id)");
  });
  it("没有任何一处预填：向导不因常用改 d.项目 的默认值", () => {
    expect(读("src/app/(app)/projects/new/ProjectWizard.tsx")).not.toMatch(/常用\?\.(业务线|币种|国家)\[0\]/);
  });
});
