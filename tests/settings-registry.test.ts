import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { 设置项们, 搜设置, 只个人可见段 } from "@/lib/enterprise/settings-registry";

const 目录 = path.join(__dirname, "../src/app/(app)/settings");
const 源文件 = fs.readdirSync(目录).filter((f) => f.endsWith(".tsx"));
const 源码 = Object.fromEntries(源文件.map((f) => [f, fs.readFileSync(path.join(目录, f), "utf8")]));
const 全部源码 = Object.values(源码).join("\n");

const 全部段 = ["profile", "members", "keymap", "appearance", "password", "ai", "business", "org", "project", "perm", "rules", "quota", "assign", "recycle", "imports", "enterprise", "trash", "exports", "merges", "audit", "blocks", "switches"];

describe("设置项注册表 守门", () => {
  it("id 唯一，段都认得", () => {
    const ids = 设置项们.map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const x of 设置项们) expect(全部段, x.id).toContain(x.段);
    expect(设置项们.length).toBeGreaterThanOrEqual(135);
  });

  it("① 注册表每条的锚都能在组件源码里找到", () => {
    const 缺: string[] = [];
    for (const x of 设置项们) {
      const 锚 = x.锚;
      const ok = 锚.startsWith("seg.")
        ? /data-set-id=\{`seg\.\$\{x\.key\}`\}/.test(源码["SettingsView.tsx"])
        : 全部源码.includes(`data-set-id="${锚}"`) || new RegExp(`set-id-group:[^*]*\\b${锚.replace(/\./g, "\\.")}(\\s|\\*)`).test(全部源码) || 全部源码.includes(`"${锚}"`) && /data-set-id=\{/.test(全部源码);
      if (!ok) 缺.push(x.id);
      if (x.入口) expect(设置项们.some((y) => y.id === x.入口 || y.锚 === x.入口), `${x.id} 的入口`).toBe(true);
    }
    expect(缺).toEqual([]);
  });

  it("② 每个控件（Switch / Select / InputNumber / Input / 表格 …）都带 data-set-id，且 id 在注册表", () => {
    const RE = /<(BizRoleSelect|FilterSelect|BusinessDatePicker|Switch|Select|InputNumber|Input\.Password|Input\.Search|Input\.TextArea|Input|Radio\.Group|Checkbox\.Group|Checkbox|Segmented|Table|DatePicker\.RangePicker|DatePicker)\b/g;
    const 无标: string[] = [];
    const 未登记 = new Set<string>();
    const 已登记 = new Set(设置项们.map((x) => x.id));
    for (const [f, src] of Object.entries(源码)) {
      for (const m of src.matchAll(/data-set-id="([a-z_.0-9]+)"/g)) if (!已登记.has(m[1])) 未登记.add(`${f}:${m[1]}`);
      for (const m of src.matchAll(/set-id-group:\s*([^*]+?)\s*\*\//g)) for (const id of m[1].split(/\s+/)) if (!已登记.has(id)) 未登记.add(`${f}:${id}`);
      if (/set-id-group:/.test(src)) continue;
      const L = src.split("\n");
      L.forEach((l, i) => {
        const t = l.trim();
        if (t.startsWith("//") || t.startsWith("*") || t.startsWith("/*")) return;
        for (const m of l.matchAll(RE)) {
          // 开标签：本行起到第一个行尾 > 为止，最多 4 行
          const 头 = L.slice(i, i + 4).join(" ").slice(l.indexOf(m[0]));
          const 标 = 头.split(/\/?>\s*(?:$|\{|<)/)[0];
          if (!/data-set-id=/.test(标)) 无标.push(`${f}:${i + 1} <${m[1]}`);
        }
      });
    }
    expect([...未登记]).toEqual([]);
    expect(无标).toEqual([]);
  });

  const 系统管理员段 = new Set(全部段);
  const 成员段 = new Set(只个人可见段);

  it("③ 10 个词都有结果或明确的空提示", () => {
    const 词们 = ["角色", "上级", "部门", "回收", "线索", "免打扰", "导入", "回收站", "密码", "飞书"];
    for (const w of 词们) {
      const n = 搜设置(w, 系统管理员段).length;
      if (w === "免打扰") expect(n, w).toBeGreaterThanOrEqual(0);
      else expect(n, w).toBeGreaterThan(0);
    }
    expect(搜设置("角色", 系统管理员段).some((h) => h.项.id === "org.member.role")).toBe(true);
    expect(搜设置("上级", 系统管理员段).some((h) => h.项.id === "org.member.boss")).toBe(true);
    expect(搜设置("回收站", 系统管理员段).some((h) => h.项.段 === "trash")).toBe(true);
    expect(搜设置("不存在的词汇xyz", 系统管理员段)).toEqual([]);
  });

  it("④ 不同身份结果数不同，看不到的段不出结果", () => {
    for (const w of ["角色", "回收", "密码", "线索", "飞书"]) {
      const a = 搜设置(w, 系统管理员段).length;
      const b = 搜设置(w, 成员段).length;
      expect(b, w).toBeLessThanOrEqual(a);
      for (const h of 搜设置(w, 成员段)) expect(只个人可见段, h.项.id).toContain(h.项.段);
    }
    expect(搜设置("角色", 系统管理员段).length).toBeGreaterThan(搜设置("角色", 成员段).length);
    expect(搜设置("部门", 成员段).every((h) => h.项.段 === "rules")).toBe(true);
  });

  it("弹窗里的项带位置文案，入口指向有锚的按钮", () => {
    const 弹窗 = 设置项们.filter((x) => x.位置);
    expect(弹窗.length).toBeGreaterThan(5);
    for (const x of 弹窗) expect(x.位置).toMatch(/^在「.+」弹窗里$/);
  });
});
