/** 作废发票：服务端「申请没退回待开」那句要回给界面显示（T-1056） */
import { describe, it, expect, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "u1", name: "测试财务" }) }));
vi.mock("@/packs/finance/lib/proof-db", () => ({ 作废发票: async () => ({ ok: true, id: "i1", projectId: "p1", 提醒: "这一单已有新申请在途" }) }));

import { 作废发票Action } from "@/packs/finance/ui/projects/id/proof-actions";

describe("作废发票的提示", () => {
  it("回给界面", async () => {
    expect(await 作废发票Action("i1", "开错了")).toEqual({ ok: true, 提醒: "这一单已有新申请在途" });
  });
});
