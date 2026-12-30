/**
 * 企业版去桌面端遗留（2026-10-28，A2 / B1 / B3 / B5 / B6）：
 *   - A2 记跟进：客户有在推项目时「关联项目」必选、不能清空；一个都没有时照旧能记，只提示先建项目
 *   - B1 渠道页：只留渠道清单（10-29 渠道改版起两边都没有转介绍雷达、推荐链三列、副标题了）
 *   - B3 「起草转介绍邀请」：企业版和外贸一样不摆（首页 AI 回答里的客户行、记录页 AI 面板、设置 → AI 说明）
 *   - B5 隐私页：企业版写 简报名()，不写「客户简报」
 *   - B6 客户侧栏来源：企业版只认渠道名，没有就留空，不回落成「转介绍」
 * 都挂在 企业版() 后面；开关关着时文案、行为一字不变。界面部分读源码断言。
 */
import { describe, it, expect, afterEach, vi } from "vitest";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";

const 读 = (p: string) => readFile(p, "utf8");

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("开关本身", () => {
  it("开着：企业版() 为真，简报名() 是「智能总结」", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    const { 企业版 } = await import("@/lib/enterprise/switch");
    const { 简报名 } = await import("@/lib/ai-usage");
    expect(企业版()).toBe(true);
    expect(简报名()).toBe("智能总结");
  });

  it("关着：企业版() 为假，简报名() 是「简报」", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "");
    const { 企业版 } = await import("@/lib/enterprise/switch");
    const { 简报名 } = await import("@/lib/ai-usage");
    expect(企业版()).toBe(false);
    expect(简报名()).toBe("简报");
  });
});

describe("A2 记跟进的关联项目", () => {
  it("有在推项目：必选、不能清空；没有：写明先建项目（11-17 沟通必须挂项目，取代 P-界面-35）", async () => {
    const s = await 读("src/app/(app)/customers/[id]/FollowUpForm.tsx");
    // 11-25 售后回访（E-283）：有在推项目、或有能记售后回访的交付结清项目，都摆「关联项目」必选；两样都没有才是 没项目块
    expect(s).toContain("const 没项目 = !!projects && projects.length === 0 && !售后项目?.length && !record?.id;");
    // T-0763：两处摆法共用一个「项目格」，没项目时换成 没项目块
    expect(s).toContain("const 项目格 = 没项目 ? 没项目块 : (");
    expect(s.split("{项目格}").length - 1).toBe(2);
    expect(s).toContain('rules={[{ required: true, message: "请选择关联项目" }]}');
    expect(s).toContain('<span className="fu-np-note">{没项目说法}</span>');
    // 关联项目那格不再能清空、不再有「不挂项目」
    expect(s).not.toContain('placeholder="不挂项目"');
    const 段 = s.slice(s.indexOf('name="projectId"'), s.indexOf("const 方式格 = ("));
    expect(段.length).toBeGreaterThan(100);
    expect(段).not.toContain("allowClear");
    // 没项目、要记沟通：前端先拦，不发请求
    expect(s).toContain("if (没项目 && 要挂项目的类型(v.type)) return { ok: false, error: 没项目说法 };");
  });

  it("开关关着：projects 只在企业版只用项目时才非空（记录页传 null 时不渲染这一格）", async () => {
    const s = await 读("src/app/(app)/customers/[id]/FollowUpForm.tsx");
    expect(s).toContain("{projects ? !record?.id && (");
    expect(s).toContain("projects: 给的项目 = null,");
    // 一键建好的只在给了项目时并进去，没给仍是 null（T-0763）
    expect(s).toContain("const projects = 给的项目 && 刚建 ? [");
  });
});

describe("B1 渠道页（2026-10-29 渠道改版后）", () => {
  it("页面：不再算转介绍链和雷达，统计走 读渠道统计（2D 起按看板各档各算一份：读渠道分期统计，全部 = 读渠道统计）", async () => {
    const s = await 读("src/app/(app)/channels/page.tsx");
    expect(s).not.toContain("buildReferralRadar");
    expect(s).not.toContain("radar");
    expect(s).toContain('import { 读渠道分期统计, 取渠道底, 读客户数们, 读回收站用量 } from "@/packs/channels/lib/channel-stats-db";');
    // 11-18 提速：项目、投入、名单落点只读一趟（取渠道底），列表统计和看板共用
    expect(s).toContain("const 底 = 取渠道底(渠道ids, me);");
    expect(s).toContain("读渠道分期统计(统计渠道们, new Date(), 区间, me, 底)");
    expect(s).toContain("读看板底数(渠道ids, new Date(), 区间, me, 底)");
  });

  it("列表：推荐链三列、雷达、副标题都没了；空态只讲渠道清单和投入", async () => {
    const s = await 读("src/packs/channels/ui/ChannelsView.tsx");
    for (const k of ['key: "directCount"', 'key: "chainCount"', 'key: "chainAmount"', "ReferralRadar", "radar", "外部推荐来源与转介绍"]) expect(s).not.toContain(k);
    expect(s).toContain("在渠道详情里录投入，这里就算得出投入产出比。不再用的渠道停用即可。");
    expect(s).toContain("之后由该渠道新增的${b.customer}归此人；已有的归属不变");
    expect(existsSync("src/packs/channels/ui/ReferralRadar.tsx")).toBe(false);
  });
});

describe("B3 起草转介绍邀请", () => {
  // 设计语言 HC-2b（#441）把回答下面的客户卡片（CustomerRow，转介绍邀请就在那里）整个删了，「涉及」一行只有起草跟进话术：
  // 首页 AI 回答里哪种版本都不再有转介绍邀请，开关也不用再往 TurnLog / TurnView 传
  it("首页 AI 回答里没有转介绍邀请（客户卡片 HC-2b 已删）", async () => {
    const s = await 读("src/app/(app)/dashboard/TurnView.tsx");
    expect(s).not.toContain("转介绍");
    expect(s).not.toContain("CustomerRow");
  });

  it("开关一路传下去：layout → AppShell → AiDock → HomeChat", async () => {
    const 布局 = await 读("src/app/(app)/layout.tsx");
    expect(布局).toContain('const 是企业版 = 有规矩("首页和外壳");');
    expect(布局).toContain("企业版={是企业版}");
    expect(await 读("src/components/AppShell.tsx")).toContain("企业版={企业版}");
    expect(await 读("src/components/AiDock.tsx")).toMatch(/<HomeChat[\s\S]*?企业版=\{企业版\}/);
    // 首页那条原本就传
    expect(await 读("src/app/(app)/dashboard/page.tsx")).toContain('企业版={有规矩("首页和外壳")}');
  });

  it("记录页 AI 面板：企业版菜单和结果里都没有邀请；没传开关时按「智能总结」认", async () => {
    const s = await 读("src/app/(app)/customers/[id]/AiPanel.tsx");
    expect(s).toContain('const 企业 = 企业版 ?? 简报叫 === "智能总结";');
    expect(s).toContain("const 能邀转介绍 = signed && !企业;");
    expect(s).toContain('...(能邀转介绍 ? [{ key: "invite"');
    expect(s).toMatch(/\.\.\.\(企业 \? \[\] : \[\{ kind: "invite" as const/);
    // 开关关着：记录页传的一定是默认「简报」→ 企业 为假，签约客户照旧有邀请
    expect(s).toContain('简报叫 = "简报",');
  });

  it("设置 → AI：企业版说明不列转介绍；开关关着原文一字不变", async () => {
    const s = await 读("src/app/(app)/settings/AiSettingsTab.tsx");
    expect(s).toContain('"选一家、填一个 Key 并保存，跟进速记、智能总结、问数据、盯盘话术四个功能会立刻出现。其余功能不受影响。"');
    expect(s).toContain('"选一家、填一个 Key 并保存，跟进速记、临战简报、问数据、盯盘话术、转介绍邀请五个功能会立刻出现。其余功能不受影响。"');
    expect(s).toContain('usage.filter((u) => !(企业版 && u.feature === "invite" && u.count === 0))');
  });
});


describe("B6 客户侧栏名字上方", () => {
  it("企业版显示客户所在国家地区（11-04 用户：从「来源」改成国家地区）；关着照旧 渠道 > 转介绍 > 跟进方式", async () => {
    // 名单的数据跳转优化 PR-A 起挪进 @pane/roster-data.ts（layout 和名单接口共用一个函数）
    const s = await 读("src/app/(app)/@pane/roster-data.ts");
    expect(s).toContain('const 企业 = 有规矩("首页和外壳");');
    expect(s).toContain(
      'source: 企业 ? 拼地址({ addrCountry: c.addrCountry, addrProvince: c.addrProvince, addrCity: c.addrCity }) || null : c.channel?.name ?? (c.referrerCustomerId ? "转介绍" : c.followUps[0] ? (FOLLOW_TYPE_MAP[c.followUps[0].type]?.label ?? null) : null),',
    );
  });
  it("国家地区怎么拼：国内省市不带区、直辖市只写一遍，国外国家城市，没填空串", async () => {
    const { 拼地址 } = await import("@/lib/enterprise/customer-v2");
    expect(拼地址({ addrCountry: "中国", addrProvince: "广东省", addrCity: "深圳市" })).toBe("广东省 深圳市");
    expect(拼地址({ addrCountry: "中国", addrProvince: "北京市", addrCity: "北京市" })).toBe("北京市");
    expect(拼地址({ addrCountry: "摩洛哥", addrProvince: null, addrCity: "卡萨布兰卡" })).toBe("摩洛哥 卡萨布兰卡");
    expect(拼地址({ addrCountry: "美国", addrProvince: null, addrCity: null })).toBe("美国");
    expect(拼地址({ addrCountry: null, addrProvince: null, addrCity: null })).toBe("");
  });
});
