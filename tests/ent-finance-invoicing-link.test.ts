/** 财务通知直达财务页：按「进得了财务页」分两拨，进不了的、财务板块关着时链接逐字不变 */
import { describe, it, expect, vi, afterEach } from "vitest";

const mocks = vi.hoisted(() => ({ 开: true, 能进: new Set<string>(["fin"]) }));
vi.mock("@/lib/project-core/finance-board/switch", () => ({ 财务板块开着: () => mocks.开 }));
vi.mock("@/lib/enterprise/permissions", () => ({ 能进开票名单: (id: string) => mocks.能进.has(id) }));

import { 按财务页分 } from "@/packs/finance/lib/board/invoicing-link";

afterEach(() => { mocks.开 = true; });

describe("按财务页分", () => {
  const 原 = "/projects/p1";
  it("有权限的换成页签，没权限的原样", () => {
    expect(按财务页分(null, ["fin", "sales"], 原, "开票")).toEqual([
      { 直达: true, 人们: ["fin"], link: `/invoicing?tab=${encodeURIComponent("开票")}` },
      { 直达: false, 人们: ["sales"], link: 原 },
    ]);
  });
  it("板块关着：一个不换", () => {
    mocks.开 = false;
    expect(按财务页分(null, ["fin", "sales"], 原, "待办")).toEqual([{ 直达: false, 人们: ["fin", "sales"], link: 原 }]);
  });
});
