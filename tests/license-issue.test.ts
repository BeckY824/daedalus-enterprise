/**
 * 授权签发工具（scripts/license-keygen.mjs、scripts/license-issue.mjs）：真跑 CLI，钥对全在临时目录里生成。
 * 时钟不涉及日历日期：到期用相对天数，断言按签发时刻 + 天数推。
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { 验授权文本, 内置公钥 } from "@/lib/license";
import { 开发公钥 } from "./fixtures/license-dev-key";
import { 二阶段前已有 } from "@/lib/capability-data";
import { 二阶段前已有 as 能力导出 } from "@/lib/capability";

const 根 = path.resolve(__dirname, "..");
const 生成脚本 = path.join(根, "scripts/license-keygen.mjs");
const 签发脚本 = path.join(根, "scripts/license-issue.mjs");
const 一天 = 86_400_000;
let 目录: string;
let 私: string;
let 公文件: string;

function 签(args: string[]) {
  return spawnSync("node", [签发脚本, ...args], { encoding: "utf8" });
}
const 基础 = () => ["--customer", "客户甲", "--mode", "按授权", "--private", 私, "--public-key", 公文件];

beforeAll(() => {
  目录 = fs.mkdtempSync(path.join(os.tmpdir(), "lic-issue-"));
  私 = path.join(目录, "test.pem");
  const out = execFileSync("node", [生成脚本, "--out", 私], { encoding: "utf8" });
  公文件 = path.join(目录, "pub.pem");
  fs.writeFileSync(公文件, out.slice(out.indexOf("-----BEGIN PUBLIC KEY-----")));
});
afterAll(() => fs.rmSync(目录, { recursive: true, force: true }));

describe("license-keygen", () => {
  it("私钥 0600、不打印私钥内容、已存在拒绝覆盖", () => {
    expect(fs.statSync(私).mode & 0o777).toBe(0o600);
    const 私内容 = fs.readFileSync(私, "utf8");
    const r = spawnSync("node", [生成脚本, "--out", 私], { encoding: "utf8" });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("拒绝覆盖");
    expect(r.stdout + r.stderr).not.toContain("PRIVATE");
    expect(fs.readFileSync(私, "utf8")).toBe(私内容);
  });
});

describe("license-issue", () => {
  it("签发 → 验签通过，默认清单 = 二阶段前已有全部，打印模式 / 项数 / 席位 / 到期", () => {
    const 出 = path.join(目录, "a.json");
    const r = 签([...基础(), "--seats", "30", "--days", "365", "--out", 出]);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain(`启用功能：${二阶段前已有.length} 项`);
    expect(r.stdout).toContain("席位：30");
    const 状 = 验授权文本(fs.readFileSync(出, "utf8"), fs.readFileSync(公文件, "utf8"));
    expect(状.状态).toBe("有效");
    if (状.状态 === "有效") {
      expect(状.授权.启用功能).toEqual([...二阶段前已有]);
      expect(Date.parse(状.授权.到期!) - Date.parse(状.授权.签发时间)).toBe(365 * 一天);
    }
  });

  it("--add 追加新增项；不认识的 key 拒绝", () => {
    const 出 = path.join(目录, "b.json");
    expect(签([...基础(), "--add", "prebrief,review-card", "--out", 出]).status).toBe(0);
    const 状 = 验授权文本(fs.readFileSync(出, "utf8"), fs.readFileSync(公文件, "utf8"));
    if (状.状态 !== "有效") throw new Error("应有效");
    expect(状.授权.启用功能).toEqual([...二阶段前已有, "prebrief", "review-card"]);
    const 坏 = 签([...基础(), "--add", "no-such-key", "--out", path.join(目录, "c.json")]);
    expect(坏.status).toBe(2);
    expect(fs.existsSync(path.join(目录, "c.json"))).toBe(false);
  });

  it("输出文件已存在：说清不覆盖（退出码 1），原文件不动", () => {
    const 出 = path.join(目录, "exists.json");
    fs.writeFileSync(出, "原内容");
    const r = 签([...基础(), "--out", 出]);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("已存在，不覆盖");
    expect(fs.readFileSync(出, "utf8")).toBe("原内容");
  });

  it("漏列旧 key 无 --allow-drop 拒绝（不写文件），加了才放行并警告", () => {
    const 清单 = 二阶段前已有.filter((k) => k !== "project").join(",");
    const 出 = path.join(目录, "d.json");
    const 拒 = 签([...基础(), "--features", 清单, "--out", 出]);
    expect(拒.status).toBe(2);
    expect(拒.stderr).toContain("project");
    expect(拒.stderr).toContain("--allow-drop");
    expect(fs.existsSync(出)).toBe(false);
    const 过 = 签([...基础(), "--features", 清单, "--allow-drop", "--out", 出]);
    expect(过.status).toBe(0);
    expect(过.stderr).toContain("project");
    expect(fs.existsSync(出)).toBe(true);
  });

  it("传 --public-key 时输出醒目提示：自检未用正式公钥，不可发给客户", () => {
    const 出 = path.join(目录, "pk.json");
    const r = 签([...基础(), "--out", 出]);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("自检未用正式公钥，此文件不可发给客户");
  });

  it("试验田带 --seats / --days / --credits 报用法错（退出码 2、不写文件）", () => {
    for (const 参 of [["--seats", "5"], ["--days", "30"], ["--credits", "100"]]) {
      const 出 = path.join(目录, `tr-${参[0].slice(2)}.json`);
      const r = 签(["--customer", "客户乙", "--mode", "试验田", "--private", 私, "--public-key", 公文件, ...参, "--out", 出]);
      expect(r.status).toBe(2);
      expect(fs.existsSync(出)).toBe(false);
    }
  });

  it("--seats 必须正整数：0 / 负数 / 小数 / 非数字都是用法错", () => {
    for (const v of ["0", "-1", "1.5", "abc"]) {
      const 出 = path.join(目录, "seat-bad.json");
      const r = 签([...基础(), "--seats", v, "--out", 出]);
      expect(r.status).toBe(2);
      expect(fs.existsSync(出)).toBe(false);
    }
  });

  it("试验田：全开、不限席位和到期", () => {
    const 出 = path.join(目录, "e.json");
    expect(签(["--customer", "客户乙", "--mode", "试验田", "--private", 私, "--public-key", 公文件, "--out", 出]).status).toBe(0);
    const 状 = 验授权文本(fs.readFileSync(出, "utf8"), fs.readFileSync(公文件, "utf8"));
    if (状.状态 !== "有效") throw new Error("应有效");
    expect(状.授权.试验田).toBe(true);
    expect(状.授权.启用功能).toEqual(["*"]);
    expect(状.授权.席位).toBeNull();
    expect(状.授权.到期).toBeNull();
  });

  it("不覆盖已有输出文件；缺参数 / 模式错 退出 2", () => {
    const 出 = path.join(目录, "a.json");
    expect(签([...基础(), "--out", 出]).status).toBe(1);
    expect(签(["--mode", "按授权", "--out", path.join(目录, "x.json")]).status).toBe(2);
    expect(签(["--customer", "k", "--mode", "随便", "--out", path.join(目录, "x.json")]).status).toBe(2);
  });

  it("默认走内置正式公钥自检：测试钥签的文件自检失败、不写文件", () => {
    const 出 = path.join(目录, "f.json");
    const r = spawnSync("node", [签发脚本, "--customer", "客户甲", "--mode", "按授权", "--private", 私, "--out", 出], { encoding: "utf8" });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("自检失败");
    expect(fs.existsSync(出)).toBe(false);
  });
});

describe("公钥与私钥不进仓库", () => {
  it("开发私钥签的文件，内置（正式）公钥验签失败；开发公钥只是另一把", () => {
    const 开发私 = path.join(os.homedir(), "CRM", ".license-private-dev.pem");
    if (!fs.existsSync(开发私)) return; // 别的机器没有开发私钥就跳过
    const 授权 = JSON.stringify({ 版本: 1, 客户: "t", 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 启用功能: ["*"], 签发时间: new Date(0).toISOString() }); // 签发时间是授权结构必填，固定值与日历无关
    const 签名 = crypto.sign(null, Buffer.from(授权, "utf8"), fs.readFileSync(开发私, "utf8")).toString("base64");
    const 文本 = JSON.stringify({ 授权, 签名 });
    expect(验授权文本(文本, 开发公钥).状态).toBe("有效");
    expect(验授权文本(文本).状态).toBe("签名不对");
    expect(内置公钥).not.toBe(开发公钥);
  });

  it("capability.ts 重新导出的清单与 capability-data 同一份", () => {
    expect(能力导出).toBe(二阶段前已有);
  });

  it("守卫：仓库内已跟踪文件没有私钥字样，.gitignore 含 *.pem", () => {
    const 字样 = ["PRIVATE", "KEY"].join(" ");
    const 文件 = execFileSync("git", ["ls-files", "-z"], { cwd: 根, encoding: "utf8" }).split("\0").filter(Boolean);
    const 命中: string[] = [];
    for (const f of 文件) {
      const p = path.join(根, f);
      if (!fs.existsSync(p) || fs.statSync(p).size > 5_000_000) continue;
      const b = fs.readFileSync(p);
      if (b.includes("\0")) continue;
      if (b.toString("utf8").includes(字样)) 命中.push(f);
    }
    expect(命中).toEqual([]);
    expect(fs.readFileSync(path.join(根, ".gitignore"), "utf8")).toMatch(/^\*\.pem$/m);
  });
});
