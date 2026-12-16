/** T-0460 审后修 9：启用脚本——第一次写入并读回确认，第二次不覆盖（不带 --force），带 --force 才覆盖。库是临时文件，不碰真库。 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { describe, it, expect } from "vitest";
import { 整词起键 } from "@/lib/enterprise/tri-state-quota";

const 跑 = (库: string, ...额外: string[]) => {
  const r = spawnSync("npx", ["tsx", "scripts/ent-whole-word-start.ts", 库, ...额外], { encoding: "utf8" });
  return { 码: r.status, 出: JSON.parse(r.stdout.trim().split("\n").pop() ?? "{}") as Record<string, unknown> };
};

describe("整词重复启用脚本", () => {
  it("第一次写入并读回；第二次不覆盖；--force 才覆盖", () => {
    const 目录 = mkdtempSync(join(tmpdir(), "ww-"));
    try {
      const 库 = join(目录, "t.db");
      const db = new DatabaseSync(库);
      db.exec('CREATE TABLE "Setting" (key TEXT PRIMARY KEY, value TEXT NOT NULL, "updatedAt" INTEGER NOT NULL)');
      db.close();
      const 一 = 跑(库);
      expect(一.码).toBe(0);
      expect(一.出).toMatchObject({ 结果: "已写入", 读回对上: true });
      const 值 = 一.出[整词起键];
      const 二 = 跑(库);
      expect(二.码).toBe(0);
      expect(二.出).toMatchObject({ 结果: "已存在，未覆盖" });
      expect(二.出[整词起键]).toBe(值);
      const 三 = 跑(库, "--force");
      expect(三.出).toMatchObject({ 结果: "已覆盖", 读回对上: true });
    } finally {
      rmSync(目录, { recursive: true, force: true });
    }
  });
});
