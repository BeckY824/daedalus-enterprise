/**
 * 设置页 6 组一组一页（单 2a）：旧 ?tab= 深链永久保留、逐条断言落点；注册表「新位置」；通用按钮名不进搜索。
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { 落点, 组们, 段新位置, 段别名, 旧深链们, 新位置of } from "@/lib/enterprise/settings-groups";
import { 设置项们, 搜设置, 通用按钮名, 只个人可见段 } from "@/lib/enterprise/settings-registry";

const 全部段 = Object.keys(段新位置);
const 源 = path.join(__dirname, "../src");
function 走(dir: string, out: string[]) {
  for (const n of fs.readdirSync(dir)) {
    const p = path.join(dir, n);
    if (fs.statSync(p).isDirectory()) 走(p, out); else if (/\.tsx?$/.test(n)) out.push(p);
  }
  return out;
}

describe("设置页 6 组一组一页", () => {
  it("6 组，每个旧 key 都落在某一组：还在的落自己那段，并掉的落并进去的段", () => {
    expect(组们.map((g) => g.key)).toEqual(["people", "switches", "lead", "project", "biz", "data", "me"]);
    // 段数不写死：合 main 带进新段（如桌面端）会变；只认不重名、不少于单 2 拆完的 21
    expect(new Set(旧深链们).size).toBe(旧深链们.length);
    expect(旧深链们.length).toBeGreaterThanOrEqual(21);
    for (const k of 旧深链们) {
      const 点 = 落点(k, 全部段);
      const 段 = 段新位置[k] ? k : 段别名[k];
      expect(点, k).toEqual({ 组: 段新位置[段].组, 段 });
      expect(组们.some((g) => g.key === 点!.组), k).toBe(true);
    }
  });

  it("全仓 settings?tab= 的引用逐条断言落点", () => {
    const 找到: { 文件: string; key: string }[] = [];
    for (const f of 走(源, [])) {
      const s = fs.readFileSync(f, "utf8");
      for (const m of s.matchAll(/settings\?tab=([a-z_]+)/g)) 找到.push({ 文件: path.relative(源, f), key: m[1] });
    }
    expect(找到.length).toBeGreaterThanOrEqual(7);
    const 期望: Record<string, string> = { enterprise: "data", org: "people", project: "project", ai: "biz" };
    for (const { 文件, key } of 找到) {
      const 点 = 落点(key, 全部段);
      expect(点, `${文件} ?tab=${key}`).not.toBeNull();
      expect(点!.段, 文件).toBe(段新位置[key] ? key : 段别名[key]);
      if (期望[key]) expect(点!.组, `${文件} ?tab=${key}`).toBe(期望[key]);
    }
  });

  it("新组 key 也能当 ?tab=；不在场的段 / 不认的 key 落 null（调用方落到第一个可见组第一段）", () => {
    expect(落点("data", 全部段)).toEqual({ 组: "data", 段: null });
    expect(落点("org", 只个人可见段)).toBeNull();
    // 旧 ?tab=switches：现在就是「功能开关」页；看不到它的身份落回默认
    expect(落点("switches", 全部段)).toEqual({ 组: "switches", 段: "switches" });
    expect(落点("switches", 只个人可见段)).toBeNull();
    expect(落点("people", 只个人可见段)).toBeNull();
    expect(落点("乱写", 全部段)).toBeNull();
    expect(落点(null, 全部段)).toBeNull();
    expect(落点("rules", 只个人可见段)).toEqual({ 组: "me", 段: "perm" });
    // 各身份的旧链接落点：销售管理的 quota 照旧、市场管理的 quota 落 assign、系统管理员落 lead、财务的 rates 照旧
    expect(落点("quota", 只个人可见段)).toEqual({ 组: "lead", 段: "quota" });
    expect(落点("quota", ["profile", "assign"])).toEqual({ 组: "lead", 段: "assign" });
    expect(落点("assign", 全部段.filter((k) => k !== "assign" && k !== "quota"))).toEqual({ 组: "lead", 段: "lead" });
    expect(落点("rates", 只个人可见段)).toEqual({ 组: "project", 段: "rates" });
    for (const [旧, 新] of [["keymap", "appearance"], ["enterprise", "imports"], ["org", "members"]]) expect(落点(旧, 全部段)?.段, 旧).toBe(新);
  });

  it("注册表新位置：每条都有，路径 = 组 › 新段，与段表一致", () => {
    for (const x of 设置项们) {
      expect(x.newSection, x.id).toBe(新位置of(x.段));
      expect(x.newSection, x.id).toMatch(/ › /);
    }
    expect(设置项们.find((x) => x.id === "ai.model")!.newSection).toBe("业务与 AI › AI 与录音点评");
  });

  it("跨组搜索：结果覆盖多组，点谁都能由段算出所在组", () => {
    const 组集 = new Set(搜设置("线索", new Set(全部段)).map((h) => 段新位置[h.段].组));
    expect(组集.size).toBeGreaterThan(1);
  });

  it("通用按钮名（取消 / 保存 / 确定 / 删除 …）不出现在搜索结果里", () => {
    const 全 = new Set(全部段);
    for (const w of ["取消", "保存", "确定", "删除", "编辑", "添加", "恢复"]) {
      expect(通用按钮名).toContain(w);
      expect(搜设置(w, 全).filter((h) => 通用按钮名.includes(h.项.名.trim())), w).toEqual([]);
    }
  });
  it("拆段后按 id 前缀逐项映射到新段（方案第 6 节）", () => {
    const 要: Record<string, string> = {
      "org.rule.switch": "线索分配 › 线索分配",
      "org.history_from": "线索分配 › 线索分配",
      "org.line_dept": "线索分配 › 线索分配",
      "org.orphan_reviewer": "线索分配 › 线索分配",
      "business.holiday": "线索分配 › 线索分配",
      "project.assign_use": "线索分配 › 线索分配",
      "org.sync.cred": "成员与部门 › 飞书通讯录与推送",
      "org.feishu_push": "成员与部门 › 飞书通讯录与推送",
      "org.field_perm": "成员与部门 › 谁能看什么",
      "org.settings_who": "成员与部门 › 谁能改设置",
      "org.trash_helpers": "成员与部门 › 特殊职责",
      "org.invoice_markers": "成员与部门 › 特殊职责",
      "org.dept.name": "成员与部门 › 成员与部门",
      "org.member.role": "成员与部门 › 成员与部门",
      "member.table": "成员与部门 › 成员与部门",
      "dict.custType": "业务与 AI › 下拉选项",
      "project.dict_tabs": "业务与 AI › 下拉选项",
      "project.roles": "业务与 AI › 下拉选项",
      // 三个标签框和业务基础是同一张表单、同一个保存，没拆去下拉选项
      "business.sources": "业务与 AI › 业务基础",
      "org.rule.field_perm": "成员与部门 › 谁能看什么",
      "org.rule.block_meaningless": "功能开关 › 功能开关",
      "recycle.label": "项目与公海 › 沟通质量",
      "org.stats_start": "成员与部门 › 成员与部门",
      "business.intro": "业务与 AI › 业务基础",
      "project.limit.switch": "项目与公海 › 公海与回收",
      "project.timeout.days": "项目与公海 › 公海与回收",
      "recycle.days": "项目与公海 › 公海与回收",
      "project.advance.switch": "项目与公海 › 阶段与推进",
      "project.stage.push": "项目与公海 › 阶段与推进",
      "project.block_type": "项目与公海 › 卡点与阻碍",
      "project.reason.new": "项目与公海 › 卡点与阻碍",
      "project.commission.floor": "项目与公海 › 提成与财务",
    };
    for (const [id, 位] of Object.entries(要)) expect(设置项们.find((x) => x.id === id)?.newSection, id).toBe(位);
  });

  it("B5：切组 / 搜索跳转保留 ?as= 等其他参数；支持 #<set-id> 定位；B4：离开有改动的组先问", () => {
    const v = fs.readFileSync(path.join(__dirname, "../src/app/(app)/settings/SettingsView.tsx"), "utf8");
    expect(v).toContain("new URLSearchParams(window.location.search)");
    expect(v).not.toMatch(/replaceState\(null, "", `\$\{pathname\}\?tab=\$\{key\}`\)/);
    expect(v).toContain('window.addEventListener("hashchange"');
    expect(v).toContain("没存数()");
    expect(v).toContain('data-testid="set-leave-guard"');
  });
  it("B4 守门：一组一页卸载会丢草稿，这些卡都登记未保存；跳转不绕过 去；有未保存挂 beforeunload；离开提示三个按钮", () => {
    const 根 = path.join(__dirname, "../src/app/(app)/settings");
    const 卡们 = ["Timeout", "StageRule", "Advance", "HoldCap", "Rates", "PerUserRates", "BlockerDefaults", "BlockerRoles", "AssignTable", "BlockerReasons", "DeptSeg"];
    const 根们 = [根, path.join(__dirname, "../src/components/settings"), ...fs.readdirSync(path.join(__dirname, "../src/packs")).map((n) => path.join(__dirname, "../src/packs", n, "ui/settings"))].filter((d) => fs.existsSync(d)); // 功能包的设置卡在各自的包里
    expect(根们, "设置小件目录要在名单里").toContain(path.join(__dirname, "../src/components/settings"));
    for (const d of 根们) expect(走(d, []).length, `${d} 一个文件都没扫到：目录挪了就改名单`).not.toBe(0);
    const keys: string[] = [];
    for (const n of 卡们) {
      const src = fs.readFileSync(根们.map((d) => path.join(d, "seg", `${n}.tsx`)).find((p) => fs.existsSync(p))!, "utf8");
      const m = [...src.matchAll(/useDirtyMark\(\s*[`"]([^`"]+)[`"]/g)];
      expect(m.length, n).toBeGreaterThan(0);
      keys.push(...m.map((x) => x[1]));
    }
    const 全 = walkKeys();
    function walkKeys() {
      const out: string[] = [];
      for (const f of 根们.flatMap((d) => 走(d, []))) for (const x of fs.readFileSync(f, "utf8").matchAll(/useDirtyMark\(\s*[`"]([^`"]+)[`"]/g)) out.push(x[1]);
      return out;
    }
    expect(new Set(全).size, "useDirtyMark 的 key 不能重名").toBe(全.length);
    const v = fs.readFileSync(path.join(根, "SettingsView.tsx"), "utf8");
    expect(v).not.toContain("跳到Ref.current");
    expect(v).toContain("去Ref.current?.(栏, { 锚: 项.锚, 项id: id, 闪: true })");
    expect(v).toContain("去Ref.current = 去");
    expect(v).toMatch(/if \(首 && 去\(首\.key\)\) (\{ )?window\.scrollTo/); // 只有 去 放行了才滚回顶
    expect(v).toContain("beforeunload");
    expect(v).toContain('data-testid="set-leave-back"');
    expect(v).toContain('data-testid="set-leave-drop"');
    expect(v).toContain('data-testid="set-leave-stay"');
    expect(v).toContain("去保存");
  });
});
