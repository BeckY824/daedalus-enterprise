/** 名片建档的原图归「名片」格（T-1419）：认出是名片的那张，确认后传到联系人上带分类「名片」。数据是编的 */
import { afterEach, describe, expect, it, vi } from "vitest";

const 传附件 = vi.fn(async (..._: unknown[]) => ({ ok: true as const }));
vi.mock("@/lib/attachment-upload", () => ({ 传附件: (...a: unknown[]) => 传附件(...a) }));

import { 记下名片原图, 标名片图 } from "@/lib/card-scan/originals";
import { 存名片原图 } from "@/components/proposal-attach-upload";

afterEach(() => { 传附件.mockClear(); });

const 图 = (n: string) => new File(["x"], n, { type: "image/jpeg" });
const 传了 = () => 传附件.mock.calls.map((c) => [(c[1] as File).name, c[2] ?? null]);

describe("名片原图的分类", () => {
  const 备 = (卡: string) => {
    const 名片 = 图("card.jpg");
    标名片图(名片);
    记下名片原图(卡, [图("product.jpg"), 名片]);
  };
  it("挂联系人：名片标「名片」，同一批里的别的图不标", async () => {
    备("c-a");
    await 存名片原图("c-a", { contactId: "c1" }, vi.fn(), vi.fn());
    expect(传了()).toEqual([["product.jpg", null], ["card.jpg", "名片"]]);
  });
  it("只建了线索：挂线索，名片照样记上分类（打码的人靠它挡住原图）", async () => {
    备("c-b");
    await 存名片原图("c-b", { leadId: "l1" }, vi.fn(), vi.fn());
    expect(传附件.mock.calls[0][0]).toEqual({ leadId: "l1" });
    expect(传了()).toEqual([["product.jpg", null], ["card.jpg", "名片"]]);
  });
});
