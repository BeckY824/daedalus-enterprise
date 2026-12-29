/** AI 查询工具里各包的接法（解耦，T-1703 乙二）：agent/tools.ts 只经 packs/agent-slots 取包里的东西 */
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { TOOLS } from "@/lib/agent/tools";
import { agent口 } from "@/packs/agent-slots";

const 指纹 = (x: unknown) => createHash("sha256").update(JSON.stringify(x)).digest("hex");

describe("工具名单和改前一样", () => {
  it("名字、次序、说明、参数逐字不变", () => {
    expect(指纹(TOOLS.map((t) => [t.name, t.description, t.args]))).toBe("0f299aeed9142967055eb0c00942424cc995a9450e7157c3f1932f388c096123");
  });
});

describe("包没装", () => {
  it("教练没装：没有那件工具；装着就有", () => {
    expect(agent口(() => false).工具们()).toEqual([]);
    expect(agent口((包) => 包 !== "教练").工具们()).toEqual([]);
    expect(agent口().工具们().map((t) => t.name)).toEqual(["list_coach_topics"]);
  });
});
