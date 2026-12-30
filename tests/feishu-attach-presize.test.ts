/**
 * T-0394 飞书写前确认卡：超上限的附件点「写入」之前就写「没存进附件」并说原因，不进勾选；多到一条放不下的同理。
 * 判断用暂存时记下的大小，不读文件。纯函数 + 画卡，不连库、不连飞书；全是编造的文件名。
 */
import { describe, it, expect } from "vitest";
import { 初始态, 先挑掉存不了的附件, 项们of, 画卡 } from "@/packs/feishu/lib/feishu-card-flow";
import { 附件上限字节, 每条最多 } from "@/lib/attachment-rules";

const 项 = (序号: number, 大小: number, 名 = `f${序号}.pdf`) => ({ 序号, 类: "文件" as const, 名, 识出: null, 大小 });

describe("写前就挑出存不了的附件", () => {
  it("刚好等于上限的照常勾；超 1 字节的进没存，不进勾选", () => {
    const r = 先挑掉存不了的附件([项(0, 附件上限字节, "刚好.pdf"), 项(1, 附件上限字节 + 1, "超了.pdf")], []);
    expect(r.附.map((a) => a.名)).toEqual(["刚好.pdf"]);
    expect(r.没存).toHaveLength(1);
    expect(r.没存[0].名).toBe("超了.pdf");
    expect(r.没存[0].原因).toContain("上限");
  });

  it("没记大小的老项照旧当能存（不猜）", () => {
    const r = 先挑掉存不了的附件([{ 序号: 0, 类: "图片", 名: "老.png", 识出: null }], []);
    expect(r.附).toHaveLength(1);
    expect(r.没存).toHaveLength(0);
  });

  it(`多于一条上限（${每条最多}）：多的进没存，先到先得`, () => {
    const 附 = Array.from({ length: 每条最多 + 2 }, (_, i) => 项(i, 10));
    const r = 先挑掉存不了的附件(附, []);
    expect(r.附).toHaveLength(每条最多);
    expect(r.没存.map((m) => m.名)).toEqual([`f${每条最多}.pdf`, `f${每条最多 + 1}.pdf`]);
    expect(r.没存[0].原因).toContain(String(每条最多));
  });

  it("写前确认卡和选人卡：卡上有「没存进附件」那一行，勾选里没有它；已有的没存不丢", () => {
    const 态 = 初始态({
      模式: "写前确认", 客户名: "星河", 要点: "要点",
      附: [项(0, 10, "好的.pdf"), 项(1, 附件上限字节 + 5, "大的.pdf")],
      微: { 条: [], 附: [], 图字: new Map(), 没存: [{ 名: "丢了.png", 原因: "存盘失败" }] },
    });
    expect(态.附.map((a) => a.名)).toEqual(["好的.pdf"]);
    expect(态.没存.map((m) => m.名)).toEqual(["丢了.png", "大的.pdf"]);
    for (const 模式 of ["写前确认", "选人"] as const) {
      const 卡 = JSON.stringify(画卡({ ...态, 模式 }, ["甲"], null));
      expect(卡, 模式).toContain("没存进附件：");
      expect(卡, 模式).toContain("《大的.pdf》");
    }
    expect(项们of({ ...态, 模式: "写前确认" }).map((x) => x.文).join("")).not.toContain("大的");
  });
});
