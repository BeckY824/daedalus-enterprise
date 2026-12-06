/**
 * 拨钟 +400 天探测（12-05 用户：不准有时间炸弹；B1-6）：
 * 把系统时钟拨到「运行时真实今天 − 400 天 / 今天 / 今天 + 400 天」三点，对能力判定、授权读取、计量开关的核心纯函数各跑同一组输入，结果必须一致。
 * 某天起判定变了（写了「到某日自动生效 / 过某日失效」），只要那天落在今天前后 400 天内，就会在这里红。
 * 基准取 useFakeTimers 之前的真实 Date.now()，不写任何日历日期；「探针本身有信息量」那条用固定远期 2099（不是近期日期，不触发 date-guard-scope）。
 * 纯函数、不连库；它 import 业务代码，所以不进静态守门清单（hooks/static-guards.txt），由依赖图按 import 自动选中。
 * 现覆盖（main 上现有模块）：
 *   - 能力判定：org-core 的 是系统管理员of / 能管设置of / 直属上级of
 *   - 授权读取：ops-auth 的 运营名单 / 运营去处 / 发进门码 + 用进门码（默认取 Date.now，不传 now）
 *   - 计量开关：ai-quota 的 consumeAiQuota（窗口内第 31 次拦住，窗口过后放行——都按相对时间）
 * 待 B1-1 / B1-3 的模块进 main 后补：它们的能力判定 / 授权读取 / 计量开关函数（见交回单「待合后补」），在 探针们 里加一项即可。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { 是系统管理员of, 能管设置of, 直属上级of, type 组织, type 组织成员 } from "@/lib/enterprise/org-core";
import { 运营名单, 运营去处, 发进门码, 用进门码 } from "@/lib/ops-auth";
import { AI_LIMIT, AI_WINDOW_MS, consumeAiQuota, resetAiQuota } from "@/lib/ai-quota";

const 远期 = Date.parse("2099-01-01T00:00:00Z");
const 天 = 86_400_000;

function 成员(userId: string, 角色们: 组织成员["角色们"], managerId: string | null = null): 组织成员 {
  return { userId, deptId: null, bizRole: 角色们[0] ?? null, 角色们, line: null, managerId, dottedManagerId: null, 不管设置: false };
}
function 造组织(): 组织 {
  return { 成员: new Map([["a", 成员("a", ["director"])], ["b", 成员("b", ["sales"], "a")], ["c", 成员("c", ["sales"], "gone")]]), 部门: new Map() } as unknown as 组织;
}

const 探针们: Record<string, () => unknown> = {
  能力判定: () => {
    const org = 造组织();
    return ["a", "b", "c", "x"].map((id) => [是系统管理员of(org, id), 能管设置of(org, id), 直属上级of(org, id)]);
  },
  授权读取: () => {
    const 名单 = 运营名单({ OPS_ACCOUNTS: "A@x.com, 138 ;b@x.com" });
    const 码 = 发进门码("acc-1");
    return [名单, 运营去处("/admin/users/u1"), 运营去处("/other"), 用进门码(码), 用进门码(码), 用进门码(null)];
  },
  计量开关: () => {
    resetAiQuota();
    const 前 = Array.from({ length: AI_LIMIT + 1 }, () => consumeAiQuota("u-probe"));
    const 拦住秒数 = 前[AI_LIMIT];
    vi.setSystemTime(Date.now() + AI_WINDOW_MS + 1000);
    const 窗口后 = consumeAiQuota("u-probe");
    return [前.slice(0, AI_LIMIT).every((x) => x === null), 拦住秒数 !== null && 拦住秒数 >= 1, 窗口后];
  },
};

describe("拨钟 +400 天：判定和基准一致", () => {
  let 真今 = 0;
  beforeEach(() => {
    真今 = Date.now(); // 必须在 useFakeTimers 之前取
    vi.useFakeTimers({ toFake: ["Date"] });
  });
  afterEach(() => {
    vi.useRealTimers();
    resetAiQuota();
  });
  for (const [名, 跑] of Object.entries(探针们)) {
    it(`${名}：今天−400 天 / 今天 / 今天+400 天 结果相同`, () => {
      vi.setSystemTime(真今);
      const 基准结果 = 跑();
      vi.setSystemTime(真今 - 400 * 天);
      expect(跑()).toEqual(基准结果);
      vi.setSystemTime(真今 + 400 * 天);
      expect(跑()).toEqual(基准结果);
    });
  }
  it("探针本身有信息量（不是全空）", () => {
    vi.setSystemTime(远期);
    expect(探针们.授权读取()).toEqual([["a@x.com", "138", "b@x.com"], "/admin/users/u1", null, "acc-1", null, null]);
    expect(探针们.计量开关()).toEqual([true, true, null]);
  });
});
