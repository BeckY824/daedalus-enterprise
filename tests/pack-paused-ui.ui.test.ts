/** 停付费界面（T-1813 丙）：整页提示条、页面归哪个停着的包 */
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import PackPausedBar from "@/components/PackPausedBar";
import { useFollowRec } from "@/components/FollowRec/use-follow-rec";
import { 读沟通录音入口, 通知录音不能填话 } from "@/lib/enterprise/follow-rec-entry";
import { 页面停着 } from "@/lib/pack-keys";
import { 停用话 } from "@/lib/packs-off";
import { 财务卡口of } from "@/packs/project-cards";

let 地址 = "/invoicing";
vi.mock("next/navigation", () => ({ usePathname: () => 地址 }));

// 卡本身换成记 props 的假件：这里只验停着时传下去的旗
const 收到 = vi.hoisted(() => ({ 值: null as unknown }));
const 假 = vi.hoisted(() => () => (p: unknown) => {
  收到.值 = p;
  return "卡";
});
vi.mock("@/packs/finance/ui/projects/id/finance/PaymentsCard", () => ({ ProjectPaymentsCard: 假() }));
vi.mock("@/packs/finance/ui/projects/id/ProjectInvoiceCard", () => ({ ProjectInvoiceCard: 假() }));
vi.mock("@/packs/finance/ui/projects/id/ProjectCommission", () => ({ ProjectCommissionCard: 假() }));
vi.mock("@/app/(app)/projects/[id]/ProjectContractsCard", () => ({ ProjectContractsCard: 假() }));

const 停 = (v: string) => vi.stubEnv("CRM_PACKS_PAUSED", v);
const 画 = () => renderToStaticMarkup(h(PackPausedBar));

afterEach(() => {
  vi.unstubAllEnvs();
  地址 = "/invoicing";
});

describe("整页提示条", () => {
  it("没停任何包：一个节点都不画", () => {
    停("");
    expect(画()).toBe("");
  });

  it("停财务，打开发票管理：顶上一行提示；放开折行（390 宽不横滚）", () => {
    停("财务");
    const 出 = 画();
    expect(出).toContain(停用话("财务"));
    expect(出.startsWith('<div class="sc-bar-multi">')).toBe(true);
  });

  it("停了又打开：提示没了", () => {
    停("财务");
    expect(画()).not.toBe("");
    停("");
    expect(画()).toBe("");
  });

  it("各包的页归各包；别的页、看板页不提示", () => {
    停("财务,教练,飞书,渠道,看板");
    expect(["/invoicing", "/shipping/1", "/coach-desk", "/script-library", "/feishu-inbox", "/channels/1"].map(页面停着)).toEqual(["财务", "财务", "教练", "教练", "飞书", "渠道"]);
    expect(["/customers", "/overview", "/channels-x"].map(页面停着)).toEqual([undefined, undefined, undefined]);
  });
});

describe("项目详情的财务卡", () => {
  const 口 = 财务卡口of(() => true);
  const 入参 = {
    ProjectPaymentsCard: {
      能改: true,
      汇率能改: true,
      撤销入口: ["a"],
      回款们: [1],
      凭证: { 能确认: true, 能撤销: true, 能传: true, 能管回款: true, 到账截图: true, 各笔: {} },
      归份: { 归: {}, 可改: ["a"] },
    },
    ProjectInvoiceCard: { 数据: { 能写: true, 锁话: null, 发票们: [1] }, 开票: { 能改意向: true, 能提: true, 能撤: true, 能退: true } },
    ProjectCommissionCard: { t: { 能改: true, 能填底价: true, 能标线下结清: true, 能判待判定: true, 能更正: true, 组员: [1] } },
    ProjectContractsCard: { 数据: { 能写: true, 识别: {}, 变更: { 可发起: true }, 合同们: [1] } },
  };
  const 画卡 = (名: keyof typeof 入参) => {
    收到.值 = null;
    return renderToStaticMarkup(h(口[名] as unknown as (p: object) => null, 入参[名]));
  };
  const 名们 = Object.keys(入参) as (keyof typeof 入参)[];
  /** 传下去的值里还开着的写旗 */
  const 开着的 = (v: unknown): string[] =>
    v && typeof v === "object"
      ? Object.entries(v).flatMap(([k, x]) => [...(x === true || (/撤销入口|可改$/.test(k) && Array.isArray(x) && x.length) ? [k] : []), ...开着的(x)])
      : [];

  it("没停任何包、只停别的包：节点和 props 原样", () => {
    for (const v of ["", "教练"]) {
      停(v);
      for (const 名 of 名们) {
        expect(画卡(名), 名).toBe("卡");
        expect(收到.值, 名).toEqual(入参[名]);
      }
    }
  });

  it("停财务：写旗全关，数据照传，卡上面一行原因", () => {
    停("财务");
    for (const 名 of 名们.filter((x) => x !== "ProjectContractsCard")) {
      const 出 = 画卡(名);
      expect(出, 名).toContain(停用话("财务"));
      expect(出.endsWith("卡"), 名).toBe(true);
      expect(开着的(收到.值), 名).toEqual([]);
    }
    画卡("ProjectPaymentsCard");
    expect((收到.值 as { 回款们: number[] }).回款们).toEqual([1]);
    // 合同是底座的，停财务不拦签合同
    expect(画卡("ProjectContractsCard")).toBe("卡");
    expect(收到.值).toEqual(入参.ProjectContractsCard);
  });

  it("停了又打开：原因行没了，按钮的旗回来", () => {
    停("财务");
    画卡("ProjectInvoiceCard");
    停("");
    expect(画卡("ProjectInvoiceCard")).toBe("卡");
    expect(开着的(收到.值)).toContain("能写");
  });
});

describe("停教练时的沟通录音", () => {
  const 我 = { id: "u1" } as Parameters<typeof 读沟通录音入口>[0];
  const 交的编号 = () => {
    let 号: string | undefined;
    const Probe = () => { // 英文名：钩子规则只认大写字母开头的组件
      号 = useFollowRec("p1", { 初: "r1", 入口: "t", 附件: { 们: [], 改: () => {} } as unknown as Parameters<typeof useFollowRec>[1]["附件"] }).id;
      return null;
    };
    renderToStaticMarkup(h(Probe));
    return 号;
  };

  it("录音块不摆（连草稿一起）；点旧通知进来看到停用的原话", async () => {
    停("教练");
    expect(await 读沟通录音入口(我, "p1")).toBeNull();
    expect(await 通知录音不能填话(我, "p1", "r1")).toBe(停用话("教练"));
  });

  it("停着时带回的录音编号不交；没停、打开以后照交", () => {
    停("教练");
    expect(交的编号()).toBeUndefined();
    停("财务");
    expect(交的编号()).toBe("r1");
    停("");
    expect(交的编号()).toBe("r1");
  });
});

describe("停着时点了写的按钮：回停用的原话，不是「出错了」", () => {
  it("发货、批量放行、老订单提成、教练台、打分、打法", async () => {
    停("财务,教练");
    const 财 = { ok: false, error: 停用话("财务") }, 教 = { ok: false, error: 停用话("教练") };
    const 发 = await import("@/packs/finance/ui/projects/id/finance/shipment-actions");
    expect(await 发.签收动作("p", "s")).toEqual(财);
    expect(await 发.批量放行动作([{ id: "s1", version: "v" }])).toEqual([{ id: "s1", ...财 }]);
    expect(await (await import("@/packs/finance/ui/invoicing/board/pending-judge-actions")).批量判项目提成待判定(["p"], "线下")).toEqual(财);
    expect(await (await import("@/packs/coach/ui/settings/coach-desk-actions")).设教练台开关(true)).toEqual(教);
    expect(await (await import("@/packs/coach/ui/settings/skill-score-actions")).设打分开关(true)).toEqual(教);
    expect(await (await import("@/packs/coach/ui/playbook-actions")).送审打法("v")).toEqual(教);
  });
});
