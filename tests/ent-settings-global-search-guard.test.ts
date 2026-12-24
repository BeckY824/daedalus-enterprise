/**
 * 静态守卫（E-1026）：全局搜索「系统管理员那份」栏清单（settings-global-search.ts 设置可进栏）的每个 key，
 * 在 SettingsView 目录里必须无条件摆出，或只挂 isAdmin；挂了别的条件（数据在不在）的，必须在下面白名单里写明为什么系统管理员一定有。
 * 否则全局搜索会把人带到设置页里没有的那一栏。只读源码文本，不连库。
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { 段别名 } from "@/lib/enterprise/settings-groups";

const 白名单: Record<string, string> = {
  visibility: "组织架构各段：企业版 + 开关 + 字段权限 + 改权限，系统管理员恒有（SettingsBody 组织架构）",
  editwho: "同 visibility",
  duties: "同 visibility",
  feishu: "同 visibility；另看 能改 / 功能开关，系统管理员恒有其一",
  lead: "同 visibility",
  comm: "组织架构或客户回收有一个就摆，系统管理员恒有组织架构",
  commission: "项目模式提成比例或组织架构有一个就摆，系统管理员恒有组织架构",
  dicts: "项目设置或企业选项块有一个就摆，企业版进得了设置的人有企业选项块",
  perm: "我能做什么：企业版才摆，全局搜索本来只在企业版开",
  project: "项目模式：全局搜索只在 项目模式 开着时才收 project，和 SettingsBody 项目设置底 同一条件",
  blockers: "同 project",
  recycle: "同 project",
};

describe("全局设置搜索的栏清单 vs SettingsView 目录", () => {
  const 搜 = fs.readFileSync(path.join(__dirname, "../src/lib/enterprise/settings-global-search.ts"), "utf8");
  const 视图 = fs.readFileSync(path.join(__dirname, "../src/app/(app)/settings/SettingsView.tsx"), "utf8");

  it("清单里的每个 key 在目录里无条件摆出或只挂 isAdmin（或在白名单写明）", () => {
    const 体 = 搜.slice(搜.indexOf("export function 设置可进栏"), 搜.indexOf("设置组上限"));
    const 全部 = [...new Set([...体.matchAll(/"([a-z_]+)"/g)].map((m) => m[1]))];
    expect(全部.length).toBeGreaterThanOrEqual(10);
    for (const 原 of 全部) {
      // 并进别段的旧 key（keymap、rules）：目录里看它并到的那一段
      const k = 段别名[原] ?? 原;
      const 行 = 视图.split("\n").find((l) => l.includes(`key: "${k}"`));
      expect(行, `目录里没有 ${k}`).toBeTruthy();
      const 前 = 行!.slice(0, 行!.indexOf(`key: "${k}"`));
      const 无条件 = !前.includes("...(");
      const 只管理员 = /\.\.\.\(isAdmin \? \[/.test(前);
      expect(无条件 || 只管理员 || k in 白名单, `${k} 在目录里挂了别的条件：${行!.trim().slice(0, 80)}`).toBe(true);
    }
  });
});
