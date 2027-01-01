import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { 设置项们, 搜设置, 只个人可见段 } from "@/lib/enterprise/settings-registry";
import { 规则, 规则名们 } from "@/lib/biz-core/rules-table";
import { 开关of } from "@/lib/enterprise/switch-table";
import { 旧深链们, 段别名 } from "@/lib/enterprise/settings-groups";

const 目录 = path.join(__dirname, "../src/app/(app)/settings");
/** 各功能包自己的设置卡，键同样是相对 settings/ 的路径 */
const 包设置 = fs.readdirSync(path.join(__dirname, "../src/packs")).map((n) => path.join(__dirname, "../src/packs", n, "ui/settings")).filter((d) => fs.existsSync(d));
/** 挪出页面目录、给功能包共用的小件 */
const 公用件 = path.join(__dirname, "../src/components/settings");
/** 递归读：段文件在 settings/seg/*.tsx（单 2 拆段），键是相对 settings/ 的路径 */
const 读树 = (子: string, 底 = 目录): string[] => fs.readdirSync(path.join(底, 子), { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? 读树(path.join(子, d.name), 底) : d.name.endsWith(".tsx") ? [path.join(子, d.name)] : []));
const 源码 = Object.fromEntries([目录, ...包设置, 公用件].flatMap((底) => 读树("", 底).map((f) => [f, fs.readFileSync(path.join(底, f), "utf8")])));
const 源文件 = Object.keys(源码);
const 全部源码 = Object.values(源码).join("\n");

/** 现行段 + 并进别段的旧 key（settings-groups） */
const 全部段 = 旧深链们;

describe("设置项注册表 守门", () => {
  it("id 唯一，段都认得", () => {
    const ids = 设置项们.map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const x of 设置项们) expect(全部段, x.id).toContain(x.段);
    expect(设置项们.length).toBeGreaterThanOrEqual(200);
  });

  /** 动态 data-set-id（值不是字面量）的白名单：文件 + 锚前缀。该文件里要能找到带引号的字面锚；别处不许再有动态锚 */
  const 动态锚白名单: { 文件: string; 前缀: string[] }[] = [
    { 文件: "AuditTab.tsx", 前缀: ["audit.", "exports."] },
    // 接入命令的复制钮（T-1247 两块共用）：锚由外面写死传进来（ai.mcp / profile.mcp），两个都在各自文件里有字面量
    { 文件: "McpCommands.tsx", 前缀: [] },
    { 文件: "seg/BizOptions.tsx", 前缀: ["business."] },
    // 企业选项每一类一个锚（dict.<种类>，E-1026）：模板写法，种类由 字典种类们 生成；每类都能搜到见 tests/ent-dict-search.test.ts
    { 文件: "seg/EntDictSeg.tsx", 前缀: ["dict."] },
    // 组织规则每条一个锚（org.rule.<规则 key 末段>，挂在每条规则的外层 div 上，12-09 3703）：地图写成字面量，见 seg/OrgRules.tsx 的 规则锚
    { 文件: "seg/OrgRules.tsx", 前缀: ["org.rule.org_scope", "org.rule.lead_assign", "org.rule.field_perm", "org.rule.market_review", "org.rule.reply_overdue", "org.rule.quiet_hours", "org.rule.lead_giveup", "org.rule.block_meaningless", "org.rule.short_judge", "org.rule.wa_need_phone", "org.rule.weekend_clock", "org.rule.share_confirm", "org.rule.return_judge", "org.rule.no_reach"] },
  ];

  it("① 注册表每条的锚都能在组件源码里找到；动态锚只许白名单里的文件", () => {
    const 缺: string[] = [];
    for (const x of 设置项们) {
      const 锚 = x.锚;
      const 白 = 动态锚白名单.find((w) => w.前缀.some((p) => 锚.startsWith(p)));
      const ok = 锚.startsWith("seg.")
        ? /data-set-id=\{`seg\.\$\{x\.key\}`\}/.test(源码["SettingsView.tsx"])
        : 全部源码.includes(`data-set-id="${锚}"`) || new RegExp(`set-id-group:[^*]*\\b${锚.replace(/\./g, "\\.")}(\\s|\\*)`).test(全部源码) || (!!白 && (锚.startsWith("dict.") ? 源码[白.文件].includes("data-set-id={`dict.${") : 源码[白.文件].includes(`"${锚}"`)) && /data-set-id=\{/.test(源码[白.文件]));
      if (!ok) 缺.push(x.id);
      if (x.入口) expect(设置项们.some((y) => y.id === x.入口 || y.锚 === x.入口), `${x.id} 的入口`).toBe(true);
    }
    expect(缺).toEqual([]);
    // 动态锚只在白名单文件和 SettingsView 的 seg.* 里出现
    const 动态文件 = 源文件.filter((f) => /data-set-id=\{/.test(源码[f]) && f !== "SettingsView.tsx").sort();
    expect(动态文件).toEqual(动态锚白名单.map((w) => w.文件).sort());
  });

  it("② 每个控件（Switch / Select / InputNumber / Input / Upload / 原生 input、select / 表格 / 有 onClick 的按钮 …）都带 data-set-id，且 id 在注册表", () => {
    const RE = /<(RateInput|BizRoleSelect|FilterSelect|BusinessDatePicker|Switch|Select|InputNumber|Input\.Password|Input\.Search|Input\.TextArea|Input|Radio\.Group|Checkbox\.Group|Checkbox|Segmented|Table|DatePicker\.RangePicker|DatePicker|Upload\.Dragger|Upload|input|select|textarea|Button)\b/g;
    const 无标: string[] = [];
    const 未登记 = new Set<string>();
    const 已登记 = new Set(设置项们.map((x) => x.id));
    for (const [f, src] of Object.entries(源码)) {
      for (const m of src.matchAll(/data-set-id="([a-z_.0-9]+)"/g)) if (!已登记.has(m[1])) 未登记.add(`${f}:${m[1]}`);
      for (const m of src.matchAll(/set-id-group:\s*([^*]+?)\s*\*\//g)) for (const id of m[1].split(/\s+/)) if (!已登记.has(id)) 未登记.add(`${f}:${id}`);
      // set-id-group 只放行注释之后的第一个控件（组件根节点），文件里其余控件照扫
      const 组行 = src.split("\n").findIndex((l) => /set-id-group:/.test(l));
      let 放行过 = false;
      const L = src.split("\n");
      L.forEach((l, i) => {
        const t = l.trim();
        if (t.startsWith("//") || t.startsWith("*") || t.startsWith("/*")) return;
        for (const m of l.matchAll(RE)) {
          // 开标签：本行起到第一个行尾 > 为止，最多 6 行
          const 头 = L.slice(i, i + 6).join(" ").slice(l.indexOf(m[0]));
          const 标 = 头.split(/\/?>\s*(?:$|\{|<)/)[0];
          // Button 只管「有 onClick 的独立操作」；type="submit" 的提交按钮随表单，不单列
          if (m[1] === "Button" && !/onClick=/.test(标)) continue;
          // 场景包页（h2）里的「搜开关」筛选框和二次确认的「输入包名」框不是设置项（场景包本身靠整页段 scene 搜到）
          if (f === "ScenePackTab.tsx" && m[1] === "Input") continue;
          // 设置页自己的搜索框不是设置项
          if (m[1] === "input" && f === "SettingsView.tsx" && /type="search"/.test(标)) continue;
          if (组行 >= 0 && i > 组行 && !放行过) { 放行过 = true; continue; }
          // 把 props 展开给 antd 的包装组件：data-set-id 由调用方写，调用方（<BizRoleSelect …>）本身在这个表里被扫
          if (f === "BizRoleSelect.tsx" && m[1] === "Select" && /\{\.\.\.rest\}/.test(L.slice(i, i + 8).join(" "))) continue;
          if (!/data-set-id=/.test(标)) 无标.push(`${f}:${i + 1} <${m[1]}`);
        }
      });
    }
    expect([...未登记]).toEqual([]);
    expect(无标).toEqual([]);
  });

  const 系统管理员段 = new Set(全部段);
  // 同 SettingsView 可搜段：并进别段的旧 key 对只个人身份也算在场
  const 成员段 = new Set([...只个人可见段, "keymap", "rules"]);

  it("③ 10 个词都有结果或明确的空提示", () => {
    const 词们 = ["角色", "上级", "部门", "回收", "线索", "免打扰", "导入", "回收站", "密码", "飞书"];
    for (const w of 词们) {
      const n = 搜设置(w, 系统管理员段).length;
      expect(n, w).toBeGreaterThan(0);
    }
    // 免打扰：12-09 起是组织规则里的一条开关（org.rule.quiet_hours），搜得到、锚落在那一条上；飞书推送不挂它
    const 免 = 搜设置("免打扰", 系统管理员段);
    expect(免.map((h) => h.项.id)).toEqual(["org.rule.quiet_hours", "org.rule.quiet_hours_start", "org.rule.quiet_hours_end"]); // T-0469 起多了起止两格
    expect(免[0].项.锚).toBe("org.rule.quiet_hours");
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
      for (const h of 搜设置(w, 成员段)) expect([h.段, 段别名[h.段] ?? h.段].some((k) => 只个人可见段.includes(k)), h.项.id).toBe(true);
    }
    expect(搜设置("角色", 系统管理员段).length).toBeGreaterThan(搜设置("角色", 成员段).length);
    expect(搜设置("部门", 成员段).every((h) => h.项.段 === "rules")).toBe(true);
  });

  it("⑤ 一项挂多段：销售、销售管理在「全公司规则」段搜放假、补班能搜到 HolidayCard", () => {
    for (const w of ["放假", "补班"]) {
      const 个人 = 搜设置(w, 成员段);
      const h = 个人.find((x) => x.项.id === "business.holiday");
      expect(h, w).toBeTruthy();
      expect(h!.段, w).toBe("rules");
      const 管 = 搜设置(w, 系统管理员段).find((x) => x.项.id === "business.holiday");
      expect(管!.段, w).toBe("lead");
    }
    // 个人在场段里没有 lead 也没有 rules（比如不是企业版的成员）：搜不到
    expect(搜设置("放假", new Set(["profile"])).length).toBe(0);
  });

  it("⑥b 成员与部门段的部门 / 成员 / 批量 / 抽屉 / 树项都是企业版专属：非企业版搜不到", () => {
    const 们 = 设置项们.filter((x) => /^(org\.dept\.|org\.member\.|member\.batch\.|member\.drawer\.|member\.tree_)/.test(x.id));
    expect(们.length).toBeGreaterThan(10);
    for (const x of 们) expect(x.企业版专属, x.id).toBe(true);
    for (const w of ["批量", "部门名字", "虚线", "关闭抽屉", "按部门筛选"]) {
      expect(搜设置(w, 系统管理员段, { 企业版: false }).some((h) => /^(org\.dept\.|org\.member\.|member\.batch\.|member\.drawer\.|member\.tree_)/.test(h.项.id)), w).toBe(false);
    }
  });

  it("⑥ 团队版过滤企业版专属项；只读管理员的写入口标只能看", () => {
    for (const w of ["录音", "飞书", "教练点评", "放假"]) {
      const 团 = 搜设置(w, 系统管理员段, { 企业版: false });
      for (const h of 团) expect(h.项.企业版专属, `${w} ${h.项.id}`).toBeFalsy();
      expect(搜设置(w, 系统管理员段).some((h) => h.项.企业版专属), w).toBe(true);
    }
    expect(搜设置("录音", 系统管理员段, { 企业版: false }).some((h) => h.项.id.startsWith("asr."))).toBe(false);
    expect(搜设置("教练点评", 系统管理员段, { 企业版: false }).some((h) => h.项.id === "ai.coach_review")).toBe(false);
    const 只读 = (w: string, 段: ReadonlySet<string>) => 搜设置(w, 段, { 只读: true });
    expect(只读("添加成员", 系统管理员段).find((h) => h.项.id === "member.add")!.只能看).toBe(true);
    expect(只读("重置密码", 系统管理员段).find((h) => h.项.id === "member.form.password")!.只能看).toBe(true);
    expect(只读("解绑飞书", 系统管理员段).find((h) => h.项.id === "member.unbind_feishu")!.只能看).toBe(true);
    expect(只读("本位币", 系统管理员段).find((h) => h.项.id === "business.currency")!.只能看).toBe(true);
    expect(搜设置("添加成员", 系统管理员段).find((h) => h.项.id === "member.add")!.只能看).toBe(false);
    // 只读管理员不带只能看的不会误标
    expect(只读("快捷键", 系统管理员段).every((h) => !h.只能看)).toBe(true);
  });

  it("④b 只读管理员、销售管理、销售教练三种身份的结果", () => {
    // 只读管理员（含销售教练只读）：进得了设置、看得到成员 / AI / 业务配置，（12-07 起不再有开关总览一栏）
    const 只读段 = new Set(全部段);
    const 销管段 = new Set([...只个人可见段, "audit", "blocks"]);
    const 教练段 = new Set([...只个人可见段, "audit"]);
    // 只读管理员：能搜到成员、AI；搜不到已删的开关总览
    expect(搜设置("添加成员", 只读段, { 只读: true }).length).toBeGreaterThan(0);
    expect(搜设置("开关总览", 只读段, { 只读: true }).length).toBe(0); // 12-07 起没有这一栏了
    // 销售管理：多出操作日志、必填拦截；看不到成员、组织
    expect(搜设置("拦截", 销管段).some((h) => h.项.id === "blocks.table")).toBe(true);
    expect(搜设置("日志", 销管段).some((h) => h.项.id === "audit.table")).toBe(true);
    expect(搜设置("拦截", 成员段).some((h) => h.段 === "blocks")).toBe(false);
    expect(搜设置("添加成员", 销管段).length).toBe(0);
    // 销售教练：有操作日志，没有必填拦截
    expect(搜设置("日志", 教练段).some((h) => h.项.id === "audit.table")).toBe(true);
    expect(搜设置("拦截", 教练段).some((h) => h.段 === "blocks")).toBe(false);
    // 三种身份的结果集互不相同：教练 ⊂ 销管
    expect(搜设置("必填", 销管段).length).toBeGreaterThan(搜设置("必填", 教练段).length);
  });

  it("弹窗 / 抽屉 / 批量条 / 部门菜单里的项带位置文案，入口指向有锚的按钮", () => {
    const 弹窗 = 设置项们.filter((x) => x.位置);
    expect(弹窗.length).toBeGreaterThan(5);
    for (const x of 弹窗) expect(x.位置).toMatch(/^(在(「.+」弹窗|成员抽屉|勾选后的批量条|部门的「⋯」菜单)里|点部门树底的「.+」后)$/);
  });

  it("只开关筛选：只留类型=开关的项；词为空时全部开关都列；含功能开关页（T-1106）这一段", () => {
    const 全 = new Set(设置项们.map((x) => x.段));
    expect(全.has("switches")).toBe(true);
    const 全开关 = 搜设置("", 全, { 只开关: true });
    expect(全开关.length).toBeGreaterThan(5);
    for (const h of 全开关) expect(h.项.类型).toBe("开关");
    expect(搜设置("", 全).length).toBe(0);
    const 带词 = 搜设置("教练", 全, { 只开关: true });
    expect(带词.length).toBeGreaterThan(0);
    for (const h of 带词) expect(h.项.类型).toBe("开关");
    expect(搜设置("教练", 全).length).toBeGreaterThan(带词.length);
  });
});

describe("设置项能被自己的名字搜到（12-09 3703：搜「免打扰」暂无此设置）", () => {
  const 全段 = new Set(设置项们.flatMap((x) => [x.段, ...(x.也在段 ?? [])]));
  it("注册表每一项，用它自己的名字搜，结果里有它", () => {
    const 漏 = 设置项们.filter((x) => 搜设置(x.名, 全段, { 企业版: true }).every((h) => h.项.id !== x.id) && 搜设置(x.名, 全段, { 企业版: true }).length === 0).map((x) => x.id);
    // 通用按钮名（保存 / 还原 …）按设计不进搜索，只看有名字却一条都搜不出的
    expect(漏.filter((id) => !id.includes(".act."))).toEqual([]);
  });
  it("每条组织规则、每个单键开关都有注册项：用规则名 / 开关名搜得到", () => {
    for (const 名 of 规则名们) {
      const 中 = 搜设置(规则[名].名, 全段, { 企业版: true }).find((h) => h.项.id.startsWith("org.rule.") && h.项.名 === 规则[名].名);
      expect(中, 规则[名].名).toBeTruthy();
      expect(源码["seg/OrgRules.tsx"], 规则[名].名).toContain(`"${中!.项.锚}"`);
    }
    expect(搜设置("免打扰", 全段, { 企业版: true }).some((h) => h.项.id === "org.rule.quiet_hours")).toBe(true);
    for (const k of ["market_judge", "scan_detect", "repeat_sleep_assign", "pending_claim_remind"] as const) {
      const s = 开关of[k];
      expect(搜设置(s.名, 全段, { 企业版: true }).some((h) => h.项.id.startsWith("org.switch.")), s.名).toBe(true);
    }
  });

  it("旧笼统项 org.rule.switch 只留「规则」别名；规则项说明超长补「…」、别名不写死钟点", () => {
    const 旧 = 设置项们.find((x) => x.id === "org.rule.switch")!;
    expect(旧.别名).toEqual(["规则"]);
    for (const 名 of 规则名们) {
      const 项 = 设置项们.find((x) => x.id.startsWith("org.rule.") && x.名 === 规则[名].名)!;
      const 全 = 规则[名].说明;
      expect(项.说明, 名).toBe(全.length > 40 ? `${全.slice(0, 40)}…` : 全);
      expect(项.别名.some((b) => /\d{1,2}:\d{2}/.test(b)), 名).toBe(false);
    }
  });
});
