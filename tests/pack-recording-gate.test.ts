import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import { 建组织 } from "@/lib/project-core/org-core";
import { 录音口of } from "@/packs/recording-gate";
import { 能发主题 } from "@/packs/coach/lib/coach-topic";

const 目录 = "src/lib/enterprise/recording";

describe("录音在底座（T-1706）", () => {
  beforeAll(() => { vi.stubEnv("CRM_ENTERPRISE", "1"); });
  afterAll(() => { vi.unstubAllEnvs(); });
  const 人 = { id: "coach", role: "SALES" };
  const org = 建组织([{ id: "coach", role: "SALES", active: true }, { id: "s1", role: "SALES", active: true }], [
    { userId: "coach", deptId: null, bizRole: "coach", line: null, managerId: null, dottedManagerId: null },
    { userId: "s1", deptId: null, bizRole: "sales", line: "外贸", managerId: null, dottedManagerId: null },
  ], []);
  const 项目 = { ownerId: "s1", pooledAt: null, deletedAt: null, result: null } as unknown as Parameters<typeof 能发主题>[1];

  it("装着教练时和能发主题一样；没装谁都不能开始点评", () => {
    expect(能发主题(人, 项目, org)).toBe(true);
    expect(录音口of(() => true).能开始点评(人, 项目, org)).toBe(true);
    expect(录音口of(() => false).能开始点评(人, 项目, org)).toBe(false);
  });

  it("录音目录不直接引教练、飞书的文件", () => {
    const 坏 = fs.readdirSync(目录).filter((f) => /from "[^"]*\/(coach-|script-|skill-score|feishu-)/.test(fs.readFileSync(`${目录}/${f}`, "utf8")));
    expect(坏).toEqual([]);
  });
});
