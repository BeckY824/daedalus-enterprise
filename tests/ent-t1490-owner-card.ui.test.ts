/** E-1603：原因填写开着时，首页 AI 换负责人的确认卡一出来就说清去客户转让，卡上别的改动照常能确认 */
import { describe, it, expect, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {}, prefetch: () => {} }), usePathname: () => "/dashboard", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/app/(app)/dashboard/apply", () => ({}));

import ProposalCard from "@/components/ProposalCard";

const 话 = "换负责人要写原因，请到客户页点「客户转让」";
const 出 = (changes: { field: string; value: string }[], 换人须转让?: boolean) =>
  renderToStaticMarkup(createElement(ProposalCard, {
    proposal: { id: "u1", kind: "update_customer", customerId: "c1", customerName: "测试客户", reason: "说要换人", changes, 换人须转让 } as never,
  }));
const 确认键 = (h: string) => h.match(/<button[^>]*class="prop-ok"[^>]*>/)![0];

describe("换负责人的确认卡（E-1603）", () => {
  it("只换负责人：卡出来就写明去客户转让，确认点不了", () => {
    const h = 出([{ field: "salesOwnerName", value: "同事甲" }], true);
    expect(h).toContain(话);
    expect(确认键(h)).toContain("disabled");
  });
  it("还改了备注：备注照常能确认，换人那项不在其中", () => {
    const h = 出([{ field: "salesOwnerName", value: "同事甲" }, { field: "remark", value: "周末方便接电话" }], true);
    expect(h).toContain(话);
    expect(h).toContain("确认选中 1 项");
  });
  it("开关关着（出卡没给记号）照旧", () => {
    const h = 出([{ field: "salesOwnerName", value: "同事甲" }]);
    expect(h).not.toContain(话);
  });
});
