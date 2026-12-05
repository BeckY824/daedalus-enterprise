/** K-02：读占位词 读的设置键 必须就是 判定词表键们（手写数组将来加键会漏）；读行造词表的行为不变 */
import { describe, it, expect } from "vitest";
import { 判定词表键们, 读占位词 } from "@/lib/enterprise/tri-state-db";
import { 默认占位词 } from "@/lib/enterprise/tri-state-quota";

describe("读占位词 读的键集合", () => {
  it("等于 判定词表键们（顺序不论、不重复）", async () => {
    let 读到: string[] = [];
    const db = {
      setting: {
        findMany: async (a: { where: { key: { in: string[] } } }) => {
          读到 = a.where.key.in;
          return [];
        },
      },
    };
    const 词 = await 读占位词(db as never);
    expect([...读到].sort()).toEqual([...判定词表键们].sort());
    expect(new Set(读到).size).toBe(读到.length);
    expect([...词]).toEqual([...默认占位词]);
  });
});
