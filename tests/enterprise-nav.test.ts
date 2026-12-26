/**
 * 企业版项目模式的左栏（lib/enterprise/nav.ts，10-29 客户定稿）：
 * 根目录这个顺序；11-12 去掉「项目」（客户和项目页合并）；不在左栏的项目、新线索、跟进、联系人亮「客户」；公海是 /pool，客户页带 pool=1 的老链接也亮公海。
 */
import { describe, it, expect } from "vitest";
import { 企业版根目录, 企业版亮项, 企业版页名, 公海入口, 能力矩阵入口 } from "@/lib/enterprise/nav";

describe("企业版根目录", () => {
  it("五项：常用 首页 / 客户 / 公海 / 复盘，业务工作台 渠道（12-25 分组），客户跟着业务叫法（11-12 去掉「项目」）", () => {
    const r = 企业版根目录("学员");
    expect(r.map((x) => x.label)).toEqual(["首页", "学员", "公海", "复盘", "渠道"]);
    expect(r.map((x) => x.key)).toEqual(["/dashboard", "/customers", 公海入口, "/overview", "/channels"]);
  });

  it("没有项目、新线索、跟进、联系人；键不重复；要跟的红数挂在「客户」上（11-12 C1）", () => {
    const r = 企业版根目录("客户");
    for (const k of ["/projects", "/leads", "/follow-ups/plans", "/contacts"]) expect(r.map((x) => x.key)).not.toContain(k);
    expect(new Set(r.map((x) => x.key)).size).toBe(r.length);
    expect(r.filter((x) => x.挂要跟).map((x) => x.key)).toEqual(["/customers"]);
  });

  it("有资格且开关开才多一项「能力矩阵」，排在教练台后；不传没有；亮项、页名都认", () => {
    expect(企业版根目录("客户", false, false, true, true).map((x) => x.label)).toEqual(["首页", "客户", "公海", "复盘", "渠道", "教练台", "能力矩阵"]);
    expect(企业版根目录("客户", false, false, false, true).map((x) => x.key)).toContain(能力矩阵入口);
    expect(企业版根目录("客户").map((x) => x.label)).not.toContain("能力矩阵");
    expect(企业版亮项("/skill-score", null)).toBe(能力矩阵入口);
    expect(企业版页名("/skill-score", null, "客户")).toBe("能力矩阵");
  });

  it("财务和系统管理员多一项「开票」（E-593），别人的左栏不变；开票页亮开票、页名叫开票", () => {
    expect(企业版根目录("客户", true).map((x) => x.label)).toEqual(["首页", "客户", "公海", "复盘", "渠道", "开票"]);
    expect(企业版根目录("客户").map((x) => x.label)).not.toContain("开票");
    expect(企业版亮项("/invoicing", null)).toBe("/invoicing");
    expect(企业版页名("/invoicing", null, "客户")).toBe("开票");
  });

  it("公海指统一公海 /pool（P7）", () => {
    expect(公海入口).toBe("/pool");
  });
});

describe("左栏分组（12-25）：谁看得到哪些项一项不多一项不少", () => {
  // 改版前的左栏（按固定顺序拼）。四个开关 = 外壳按角色算出的入口资格，16 种组合盖住所有角色
  const 改版前 = (票: boolean, 话: boolean, 教: boolean, 矩: boolean) =>
    ["/dashboard", "/overview", "/channels", 公海入口, "/customers", ...(票 ? ["/invoicing"] : []), ...(教 ? ["/coach-desk"] : []), ...(矩 ? ["/skill-score"] : []), ...(话 ? ["/script-library"] : [])];
  const 组合 = Array.from({ length: 16 }, (_, i) => [!!(i & 1), !!(i & 2), !!(i & 4), !!(i & 8)] as const);

  it("每种组合：键的集合和改版前一样，不重复", () => {
    for (const [票, 话, 教, 矩] of 组合) {
      const 现 = 企业版根目录("客户", 票, 话, 教, 矩).map((x) => x.key);
      expect([...现].sort()).toEqual(改版前(票, 话, 教, 矩).sort());
    }
  });

  it("常用固定是首页、客户、公海、复盘；其余全在业务工作台", () => {
    for (const [票, 话, 教, 矩] of 组合) {
      const r = 企业版根目录("客户", 票, 话, 教, 矩);
      expect(r.filter((x) => !x.区).map((x) => x.label)).toEqual(["首页", "客户", "公海", "复盘"]);
      expect(r.filter((x) => x.区 === "业务工作台").map((x) => x.label)).toEqual(["渠道", ...(票 ? ["开票"] : []), ...(教 ? ["教练台"] : []), ...(矩 ? ["能力矩阵"] : []), ...(话 ? ["话术库"] : [])]);
    }
  });
});

describe("企业版亮项", () => {
  it("/pool 亮公海；客户页带 pool=1 的老链接也亮公海；客户档案页亮客户", () => {
    expect(企业版亮项("/pool", null)).toBe("/pool");
    expect(企业版亮项("/poolX", null)).toBeNull();
    expect(企业版亮项("/customers", "1")).toBe(公海入口);
    expect(企业版亮项("/customers", null)).toBe("/customers");
    expect(企业版亮项("/customers", "")).toBe("/customers");
    expect(企业版亮项("/customers/abc", "1")).toBe("/customers");
  });

  it("不在左栏的页挂到客户：项目、新线索、跟进（11-12 原来亮项目）、联系人", () => {
    expect(企业版亮项("/leads", null)).toBe("/customers");
    expect(企业版亮项("/follow-ups/plans", null)).toBe("/customers");
    expect(企业版亮项("/projects", null)).toBe("/customers");
    expect(企业版亮项("/projects/p1", null)).toBe("/customers");
    expect(企业版亮项("/projects/handover", null)).toBe("/customers");
    expect(企业版亮项("/contacts", null)).toBe("/customers");
    expect(企业版亮项("/contacts/c1", null)).toBe("/customers");
  });

  it("根目录各自亮；前缀相同的别的路径不误亮；认不出的交回去", () => {
    expect(企业版亮项("/dashboard", null)).toBe("/dashboard");
    expect(企业版亮项("/overview", null)).toBe("/overview");
    expect(企业版亮项("/channels/x", null)).toBe("/channels");
    expect(企业版亮项("/customersX", null)).toBeNull();
    expect(企业版亮项("/settings", null)).toBeNull();
    expect(企业版亮项("/admin", null)).toBeNull();
  });
});

describe("企业版页名", () => {
  it("标签页标题：不在左栏的页写自己的名字，不跟着亮项叫「项目」", () => {
    expect(企业版页名("/customers", "1", "客户")).toBe("公海");
    expect(企业版页名("/pool", null, "客户")).toBe("公海");
    expect(企业版页名("/customers", null, "学员")).toBe("学员");
    expect(企业版页名("/leads", null, "客户")).toBe("新线索");
    expect(企业版页名("/follow-ups/plans", null, "客户")).toBe("跟进");
    expect(企业版页名("/contacts", null, "客户")).toBe("联系人");
    expect(企业版页名("/overview", null, "客户")).toBe("复盘");
    expect(企业版页名("/projects", null, "客户")).toBe("项目");
    expect(企业版页名("/projects/handover", null, "客户")).toBe("离职交接");
    expect(企业版页名("/settings", null, "客户")).toBe("设置");
    expect(企业版页名("/admin", null, "客户")).toBe("");
  });
});
