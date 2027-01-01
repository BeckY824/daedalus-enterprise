/**
 * 「放回公海」改叫「退回公海」（T-0947）后，库里旧词写的记录仍要认得出：
 * 存库的键（留痕字段、理由、台账状态）不跟着改字；验证摘要新旧两种结尾都换步名；非企业版的句子保持原字。
 * 旧留痕在项目历史页读得出，见 ent-pool-release-trace-wired.test.ts。
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { 操作日志显示, 步叫法 } from "@/lib/project-core/lead-verify-words";
import { 放回留痕字段, 放回留痕标识 } from "@/lib/enterprise/pool-release-trace";
import { 三选一放回状态, 撤销放回说明, 客户不在名下说明 } from "@/lib/enterprise/release-cap";
import { 停用项目进公海理由 } from "@/lib/biz-core/offboard-db";
import { 离职理由们 } from "@/lib/biz-core/leave-reasons";
import { 选择结果文字 } from "@/lib/enterprise/cold-project-remind";
import { 换人文字 } from "@/lib/project/node-log-text";

describe("退回公海改字：旧词的历史记录仍认得出", () => {
  it.each(["放回公海", "退回公海", "认领继续推进"])("验证摘要结尾「%s」：旧步名照换，结尾照原样", (尾) => {
    expect(操作日志显示(`项目「甲」终判有效后${尾}`)).toBe(`项目「甲」${步叫法.总管理终判}有效后${尾}`);
  });

  it("放回留痕字段、停用放回理由、台账状态和说明：存库的值没跟着改字", () => {
    expect(放回留痕字段).toBe("放回公海");
    expect(放回留痕标识).toBe('"字段":"放回公海"');
    expect(停用项目进公海理由).toBe("成员停用，放回项目公海");
    expect(离职理由们).toContain(停用项目进公海理由);
    expect([三选一放回状态, 撤销放回说明, 客户不在名下说明]).toEqual(["三选一放回", "撤销放回", "这位客户已经不在他名下或已在公海，没有放回"]);
  });

  it("三选一：界面传的和服务端比的仍是「放回公海」，给人看的结果换成「退回公海」", () => {
    expect(readFileSync("src/app/(app)/projects/ColdChoiceCard.tsx", "utf8")).toContain('开框("放回公海")');
    expect(readFileSync("src/app/(app)/projects/cold-choice-actions.ts", "utf8")).toContain('选 === "放回公海"');
    expect(选择结果文字({ 客户名: "甲", 负责人: "u", 选: "放回公海", 数: 1, 序: "p" }, () => "乙")).toBe("「甲」冷项目：负责人 乙 选了退回公海");
  });

  it("节点记录那句：企业版说退回，别的版本保持原字", () => {
    const 行 = { kind: "pool-release" as const, who: "乙", reason: null, transfer: { from: "乙", to: "没人" } };
    expect(换人文字(行, true)).toBe("乙 把项目退回线索公海");
    expect(换人文字(行, false)).toBe("乙 把项目放回线索公海");
  });
});
