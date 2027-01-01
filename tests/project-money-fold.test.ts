import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { 折叠合同与财务 } from "../src/lib/project-core/money-fold";

const 空 = { 定金: null, 合同: null, 居间费: null, 其他费用: null, 可开票手改: null, 本节点必填: [] as string[] };

describe("项目资料「合同与财务」默认折叠（P2-3）", () => {
  it("钱格全空、本节点没配这几项必填：折", () => {
    expect(折叠合同与财务(空)).toBe(true);
    expect(折叠合同与财务({ ...空, 本节点必填: ["需求描述"] })).toBe(true);
  });
  it("本节点必填里有钱格：不折（必填的不折）", () => {
    expect(折叠合同与财务({ ...空, 本节点必填: ["合同金额"] })).toBe(false);
    expect(折叠合同与财务({ ...空, 本节点必填: ["定金金额", "需求描述"] })).toBe(false);
  });
  it("任何一格有值（含 0）：不折", () => {
    expect(折叠合同与财务({ ...空, 合同: 5000 })).toBe(false);
    expect(折叠合同与财务({ ...空, 居间费: 0 })).toBe(false);
    expect(折叠合同与财务({ ...空, 可开票手改: 1 })).toBe(false);
  });
});

const 读 = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

describe("P2-3 项目资料「合同与财务」按空和必填折叠", () => {
  it("折叠由纯函数决定，页面按它切换展开", () => {
    // 1217A-179：「合同与财务」那组的行搬进 ProjectAmountCard.tsx（总览卡开着 / 关着共用），折叠判断仍由详情页算好传进去
    const s = 读("src/app/(app)/projects/[id]/ProjectDetail.tsx");
    expect(s).toMatch(/折叠合同与财务\(\{/);
    const 卡 = 读("src/packs/finance/ui/projects/id/ProjectAmountCard.tsx");
    expect(卡).toMatch(/\{\(!折钱 \|\| 钱展开\) && \(<>/);
    expect(卡).toMatch(/if \(!p\.企业版 \|\| !钱 \|\| p\.钱不给\) return null;/);
    expect(卡).toMatch(/data-testid="proj-money-fold"/);
  });
});
