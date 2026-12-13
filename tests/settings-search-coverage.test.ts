/**
 * 设置页搜索覆盖（1213A，E-957 / E-974 / E-1026）：每个开关 × 搜得到吗 × 员工会说的词搜得到吗。
 * 一处登记：开关表（switch-table）每个开关的「名 + 搜索别名」自动并进它在设置项注册表里那一项的别名（settings-registry 的 开关项id）；
 * 新加开关没在注册表里有对应项、或员工词搜不到 = 红。注册表本身的「每个控件带 data-set-id」守门见 tests/settings-registry.test.ts。
 * 不依赖日期、不碰库。
 */
import { describe, it, expect } from "vitest";
import { 设置项们, 搜设置, 开关项id, 开关搜索词 } from "@/lib/enterprise/settings-registry";
import { 开关表 } from "@/lib/enterprise/switch-table";
import { 规则名们 } from "@/lib/enterprise/rules-table";
import { 字典种类们, 字典定义 } from "@/lib/enterprise/dict-kinds";

const 全段 = new Set(设置项们.flatMap((x) => [x.段, ...(x.也在段 ?? [])]));
const 搜到 = (词: string) => 搜设置(词, 全段).map((h) => h.项.id);

describe("开关表每个开关都在设置项注册表里有一项（新加开关没登记 = 红）", () => {
  it("每个开关键对得上一条注册表里的项", () => {
    const 缺 = 开关表.filter((s) => !开关项id(s.k)).map((s) => s.k);
    expect(缺, "这些开关在注册表里没有对应项：在 settings-registry 的 开关对应项 里补一行，并给控件写 data-set-id").toEqual([]);
    const ids = new Set(设置项们.map((x) => x.id));
    for (const s of 开关表) expect(ids.has(开关项id(s.k)!), `${s.k} → ${开关项id(s.k)}`).toBe(true);
  });

  it("每个开关：名字、名字里括号前的部分、搜索别名里每个词，都搜得到它自己那一项", () => {
    const 搜不到: string[] = [];
    for (const s of 开关表) {
      const id = 开关项id(s.k)!;
      for (const 词 of 开关搜索词(s)) if (!搜到(词).includes(id)) 搜不到.push(`${s.k}（${s.名}）搜「${词}」`);
    }
    expect(搜不到).toEqual([]);
  });

  it("搜索别名里的无意义写法（纯数字、英文连字符标识）不进注册表别名", () => {
    for (const s of 开关表) for (const 词 of 开关搜索词(s)) {
      expect(词, s.k).not.toMatch(/^[\d\s]+$/);
      expect(词, s.k).not.toMatch(/^[a-z]+(-[a-z]+)+$/);
      expect([...词].length, s.k).toBeGreaterThanOrEqual(2);
    }
  });
});

describe("员工会说的词 → 该搜到哪一项（表里每行都是一句员工的话）", () => {
  const 表: [string, string[]][] = [
    // 业务配置里的选项窗口（E-1026：客户类型、客户属性）
    ["客户类型", ["dict.custType"]], ["客户属性", ["dict.custAttr"]], ["属性", ["dict.custAttr"]],
    ["客户类型选项", ["dict.custType"]], ["客户类型窗口", ["dict.custType"]], ["属性窗口", ["dict.custAttr"]], ["自定义窗口", ["dict.custType", "dict.custAttr"]],
    ["加选项", ["dict.custType"]],
    ["选项字典", ["dict.custType"]], ["字典", ["dict.custAttr"]], ["字段选项", ["dict.custType"]],
    // 本批新加的几块
    ["能力打分", ["business.skill_score"]], ["打分", ["business.skill_score"]], ["能力矩阵", ["business.skill_score"]], ["打分权重", ["business.skill_score_weights"]],
    ["周末计时", ["org.rule.weekend_clock"]], ["周末", ["org.rule.weekend_clock", "profile.receive_weekend"]], ["节假日计时", ["org.rule.weekend_clock"]],
    ["教练范围", ["org.switch.coach_scope", "org.coach_scope.list"]], ["销售教练范围", ["org.switch.coach_scope"]], ["教练带哪些人", ["org.coach_scope.list"]],
    ["财务管理", ["org.switch.finance_mgmt"]], ["结算金额", ["org.switch.finance_mgmt"]], ["谁能标已开票", ["org.invoice_markers"]],
    // 常被问的老开关
    ["免打扰", ["org.rule.quiet_hours"]], ["夜里不打扰", ["org.rule.quiet_hours"]], ["持有上限", ["project.limit.switch"]], ["客户回收", ["recycle.switch"]], ["沉睡", ["recycle.switch"]],
    ["飞书推送", ["org.feishu_push"]], ["通讯录同步", ["org.sync.switch"]], ["录音转文字", ["asr.switch"]], ["话术库", ["org.switch.script_library"]],
    ["粘贴聊天", ["org.switch.paste_direct_write"]], ["谁能推进", ["project.stage.push"]], ["前两个进程", ["project.stage.talk"]],
  ];
  it.each(表)("搜「%s」", (词, 应有) => {
    const got = 搜到(词);
    for (const id of 应有) expect(got, `搜「${词}」应含 ${id}`).toContain(id);
  });

  it("共享确认这条规则登记后（有 共享确认 规则才查）：共享、待确认、别人的客户都搜得到", () => {
    if (!(规则名们 as readonly string[]).includes("共享确认")) return;
    for (const 词 of ["共享确认", "待确认", "别人的客户"]) expect(搜到(词), 词).toContain("org.rule.share_confirm");
  });
});

describe("字典每一类：名字和「{名}窗口」都搜得到（新加一类自动覆盖）", () => {
  it("每类", () => {
    const 缺: string[] = [];
    for (const k of 字典种类们) for (const 词 of [字典定义[k].名, `${字典定义[k].名}窗口`]) if (!搜到(词).includes(`dict.${k}`)) 缺.push(`${k} 搜「${词}」`);
    expect(缺).toEqual([]);
  });
});

describe("每个开关类的项都带搜索词（没别名 = 红）", () => {
  it("类型=开关、不是弹窗里的按钮项，别名不为空", () => {
    const 无 = 设置项们.filter((x) => x.类型 === "开关" && !x.id.includes(".act.") && x.别名.length === 0).map((x) => x.id);
    expect(无).toEqual([]);
  });
});
