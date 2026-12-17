import { describe, it, expect } from "vitest";
import { 卡_已写入, 卡_选客户, 卡_写前确认, 卡_结果, 卡消息体, 勾选项们, 读键, 读表单勾选, 键of } from "@/lib/enterprise/feishu-card";

const 项们 = 勾选项们({
  文字条数: 6,
  附件们: [
    { 类: "图片", 序号: 0, 名: "a.jpg", 识出: "场地 12m x 18m 层高 6.5m 预算三十万美元" },
    { 类: "图片", 序号: 1, 名: "b.jpg", 识出: null },
    { 类: "视频", 序号: 2, 名: "现场.mp4" },
    { 类: "文件", 序号: 3, 名: "方案.pdf" },
  ],
});
const 递归找 = (o: unknown, 条: (x: Record<string, unknown>) => boolean, 出: Record<string, unknown>[] = []) => {
  if (Array.isArray(o)) o.forEach((x) => 递归找(x, 条, 出));
  else if (o && typeof o === "object") { if (条(o as Record<string, unknown>)) 出.push(o as Record<string, unknown>); Object.values(o).forEach((x) => 递归找(x, 条, 出)); }
  return 出;
};

describe("飞书卡片 JSON 2.0", () => {
  it("已写入卡快照：全勾、表单内有勾选与提交按钮、有撤销与待办", () => {
    const 卡 = 卡_已写入({ 客户名: "示例客户", 要点: "要点一句", 项们, 语音: { 段数: 1, 总秒: 26 }, 有待办卡: true, 没存: [{ 名: "炸.bin", 原因: "超了" }] });
    expect(卡).toMatchSnapshot();
    expect(项们.every((x) => x.勾)).toBe(true);
    expect(递归找(卡, (x) => x.tag === "checker").length).toBe(5);
    expect(递归找(卡, (x) => x.form_action_type === "submit").length).toBe(1);
  });
  it("没待办卡不出待办按钮；回调 value 不带任何 id", () => {
    const 卡 = 卡_已写入({ 客户名: "甲", 要点: "x", 项们 });
    expect(JSON.stringify(卡)).not.toContain("todo");
    const 值们 = 递归找(卡, (x) => "value" in x && x.type === "callback").map((x) => Object.keys(x.value as object));
    for (const ks of 值们) expect(ks.every((k) => ["act", "i"].includes(k))).toBe(true);
  });
  it("选客户卡快照：候选最多 5 个、只传序号", () => {
    const 卡 = 卡_选客户({ 原因: "对上了 7 位客户", 候选名们: ["甲", "乙", "丙", "丁", "戊", "己", "庚"], 搜索链接: "https://crm.example/feishu-inbox", 收到: "收到：聊天文字 3 条", 重名: true });
    expect(卡).toMatchSnapshot();
    expect(递归找(卡, (x) => (x.value as { act?: string } | undefined)?.act === "pick").length).toBe(5);
  });
  it("写前确认卡快照：写入 + 不是这位", () => {
    expect(卡_写前确认({ 客户名: "示例客户", 项们 })).toMatchSnapshot();
  });
  it("不可信内容不进 markdown：客户名写 <at id=all> 不会变成 @ 所有人", () => {
    const 坏 = "<at id=all></at>[点我](http://x.example)**粗**";
    for (const 卡 of [卡_已写入({ 客户名: 坏, 要点: 坏, 项们: 勾选项们({ 文字条数: 1, 附件们: [{ 类: "文件", 序号: 0, 名: 坏 }] }), 没存: [{ 名: 坏, 原因: 坏 }] }), 卡_写前确认({ 客户名: 坏, 要点: 坏, 项们 }), 卡_选客户({ 原因: 坏, 候选名们: [坏], 搜索链接: null, 收到: 坏 }), 卡_结果({ 标题: "x", 正文: 坏 })]) {
      expect(递归找(卡, (x) => x.tag === "markdown").length).toBe(0);
      expect(递归找(卡, (x) => typeof x.content === "string" && String(x.content).includes("<at") && x.tag !== "plain_text").length).toBe(0);
    }
  });
  it("写前确认卡显示 AI 要点；表单 name 是 ASCII 且卡里不重名", () => {
    const 卡 = 卡_写前确认({ 客户名: "甲", 要点: "要点 ABC", 项们 });
    expect(JSON.stringify(卡)).toContain("要点 ABC");
    const 名们 = 递归找(卡, (x) => typeof x.name === "string").map((x) => String(x.name));
    expect(new Set(名们).size).toBe(名们.length);
    for (const n of 名们) expect(n).toMatch(/^[A-Za-z0-9_-]+$/);
  });
  it("结果卡没有按钮；消息体是 interactive", () => {
    const 卡 = 卡_结果({ 标题: "已变动", 正文: "已变动，请到系统里改" });
    expect(递归找(卡, (x) => x.tag === "button").length).toBe(0);
    const 体 = 卡消息体(卡);
    expect(体.msg_type).toBe("interactive");
    expect(JSON.parse(体.content).schema).toBe("2.0");
  });
  it("图片项只露前十几个字；键可往返；表单勾选只认合法键", () => {
    expect(项们[1].文).toBe("图片 1：场地 12m x 18m 层…（原图存附件）");
    expect(读键(键of("视频", 2))).toEqual({ 类: "视频", 序号: 2 });
    expect(读键("img-../x")).toBeNull();
    expect([...读表单勾选({ text: true, "img-0": false, evil: true }, ["text", "img-0"])]).toEqual(["text"]);
  });
});

describe("1217e 审后：选人卡的回名提示只在单聊出现", () => {
  const 含提示 = (可回名?: boolean) => JSON.stringify(卡_选客户({ 原因: "x", 候选名们: ["示例甲"], 搜索链接: null, 收到: "收到：1 条聊天文字", ...(可回名 === undefined ? {} : { 可回名 }) })).includes("也可以直接回复客户名");
  it("单聊（默认）有；群聊没有", () => {
    expect(含提示()).toBe(true);
    expect(含提示(true)).toBe(true);
    expect(含提示(false)).toBe(false);
  });
});
