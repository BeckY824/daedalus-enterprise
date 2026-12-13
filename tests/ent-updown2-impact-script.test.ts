/**
 * scripts/ent-updown2-impact.cjs 里的「全部下级」是 org-core 全部下级 的镜像：随机造组织对拍，防两份算法跑偏。
 * 纯函数，不碰库；用固定种子的伪随机，不依赖时钟。
 */
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { 全部下级, type 组织, type 组织成员 } from "@/lib/enterprise/org-core";

const 脚本 = createRequire(import.meta.url)("../scripts/ent-updown2-impact.cjs") as {
  全部下级: (实边: Map<string, string[]>, 虚边: Map<string, string[]>, 我: string) => { 实线: Set<string>; 经虚线: Set<string> };
};

function 伪随机(种子: number) {
  let s = 种子;
  return () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
}

describe("上下级第二步报影响脚本的全部下级 = org-core 全部下级", () => {
  it("40 个随机组织（含成环、停用上级缺位）对拍一致", () => {
    for (let 种子 = 1; 种子 <= 40; 种子++) {
      const 随 = 伪随机(种子);
      const n = 8 + Math.floor(随() * 8);
      const ids = Array.from({ length: n }, (_, i) => `u${i}`);
      const 成员 = new Map<string, 组织成员>();
      for (const id of ids) {
        const 取 = () => (随() < 0.4 ? null : ids[Math.floor(随() * n)]);
        成员.set(id, { userId: id, deptId: null, bizRole: "sales", 角色们: ["sales"], line: null, managerId: 取(), dottedManagerId: 随() < 0.6 ? null : ids[Math.floor(随() * n)], 不管设置: false } as 组织成员);
      }
      const org: 组织 = { 成员, 部门: new Map() };
      // 脚本的边：只认在职、不是自己（org-core 的 直属上级of / 虚线上级of 同口径）
      const 实边 = new Map<string, string[]>(), 虚边 = new Map<string, string[]>();
      for (const id of ids) {
        const m = 成员.get(id)!;
        if (m.managerId && m.managerId !== id) 实边.set(m.managerId, [...(实边.get(m.managerId) ?? []), id]);
        if (m.dottedManagerId && m.dottedManagerId !== id) 虚边.set(m.dottedManagerId, [...(虚边.get(m.dottedManagerId) ?? []), id]);
      }
      for (const 我 of ids) {
        const 业务 = 全部下级(org, 我), 镜像 = 脚本.全部下级(实边, 虚边, 我);
        expect([...镜像.实线].sort()).toEqual([...业务.实线].sort());
        expect([...镜像.经虚线].sort()).toEqual([...业务.经虚线].sort());
      }
    }
  });
});
