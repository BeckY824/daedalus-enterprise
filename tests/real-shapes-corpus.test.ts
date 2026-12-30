/** T-0608：real-shapes 语料，每种来源一条，调现有解析入口断言关键字段。内容全虚构。 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { 解析判官回答, 打码, 提示词用户 } from "@/lib/enterprise/ai-judge";
import { 解析DSML } from "@/lib/llm-dsml";
import { 去裸JSON } from "@/lib/bare-json";
import { 解析聊天记录 } from "@/lib/enterprise/wechat-zip";
import { 加密飞书事件, 解密飞书事件 } from "@/packs/feishu/lib/feishu-events";

const 读 = (p: string) => readFileSync(join(process.cwd(), "tests/fixtures/real-shapes", p), "utf8");

describe("real-shapes 语料", () => {
  it("判官回答：代码块包的 JSON 去壳后解出 认真=true", () => {
    const 壳 = 读("judge/judge-reply.txt").trim().replace(/^```(?:json)?\s*/, "").replace(/\s*```$/, "");
    expect(解析判官回答(JSON.parse(壳))).toBe(true);
  });
  it("沟通记录：号码、邮箱被打码，进提示词", () => {
    const 文 = 读("judge/follow-note.txt");
    expect(打码(文)).toContain("[号码]");
    expect(打码(文)).toContain("[邮箱]");
    expect(提示词用户(文)).not.toContain("19900001234");
  });
  it("DSML：认出 find_person 调用和参数，余下人话", () => {
    const r = 解析DSML(读("ai/dsml-call.txt"));
    expect(r.调用).toHaveLength(1);
    expect(r.调用[0].function.name).toBe("find_person");
    expect(JSON.parse(r.调用[0].function.arguments)).toEqual({ name: "王测试" });
    expect(r.余下).toBe("好的，我先找一下这位客户。");
  });
  it("裸 JSON 气泡：摊成键：值，不剩花括号", () => {
    const 出 = 去裸JSON(读("ai/bare-json-bubble.txt"));
    expect(出).toContain("summary：本月新增线索 3 条");
    expect(出).not.toContain("{");
  });
  it("微信导出：切成 3 条，类型和昵称对", () => {
    const 条 = 解析聊天记录(读("im/wechat-export.txt"), { has: (n: string) => n === "现场.jpg" });
    expect(条.map((x) => x.类)).toEqual(["文字", "图片", "语音"]);
    expect(条[0].谁).toBe("虚构甲方王测试");
    expect(条[0].文).toContain("40座方案");
    expect(条[2].秒).toBe(26);
  });
  it("飞书文本事件：加解密往返后仍能取出文字", () => {
    const 原 = 读("im/feishu-text-event.json").trim();
    const 回 = JSON.parse(解密飞书事件(加密飞书事件(原, "fake-encrypt-key"), "fake-encrypt-key"));
    expect(回.header.event_type).toBe("im.message.receive_v1");
    expect(JSON.parse(回.event.message.content).text).toContain("40座方案");
  });
});
