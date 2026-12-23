/**
 * 首页 AI「系统用法」意图（P2-7.3 小单 1）：读当前开关和角色，直接答「这个系统怎么用 / 这个开关是什么 / 我能做什么」，
 * 并给出去处（设置 › 哪一栏 / 我能做什么）。「按钮」数据保留供下一单 UI 用，首页 AI 目前不出按钮。
 *
 * 纯函数：不查库、不引 next。开关现值和角色由调用方（工具）读好传进来，判据能一条条钉在用例上。
 * 谁能看开关现值：只有总管理（系统管理员，能进设置的人）；别人只给用法，不给现值，现值要找总管理。
 */
import { 开关表, 开关of, 开关话, 改的人, type 开关键 } from "@/lib/enterprise/switch-table";
import { 按时段写, type 免打扰时段 } from "@/lib/enterprise/quiet-hours";
import { 角色名, type 业务角色 } from "@/lib/sync/dept-policy";

export type 用法按钮 = { 文: string; 去: string };
export type 用法回答 = { 文: string; 按钮: 用法按钮[]; 命中开关: 开关键[] };
export type 用法入参 = {
  问题: string;
  角色们: readonly 业务角色[];
  /** 当前人能不能进设置、看开关现值（总管理）。不能时不给现值 */
  能看开关: boolean;
  /** 开关现值；能看开关才有 */
  开关值?: Readonly<Partial<Record<开关键, boolean | string>>>;
  /** 场景包能力开着（能力("场景包")）且当前人是总管理 */
  场景包可用: boolean;
  /** 现在设的免打扰起止：说明里的钟点照它写；不给 = 按默认写 */
  免打扰时段?: 免打扰时段;
  /** 没开通每人每月限额：名和说明不写「配额」（同设置页，T-0920） */
  没限额?: boolean;
};

/** 字符串值（往前推权限）已是中文选项；认不得的不原样露出，说读不到 */
const 字值中文: Record<string, string> = { 负责人可推: "负责人可推", 仅上级推: "仅上级推" };
/** 开关值没读到（没给 / 读失败）= 不说开着还是关着，免得把默认值说成现值 */
const 值字 = (v: boolean | string | undefined): string => {
  if (v === undefined) return "暂时读不到";
  if (typeof v === "string") return 字值中文[v] ?? "暂时读不到";
  return v ? "开着" : "关着";
};

/** 问句里点到了哪几个开关（按名字和别名）。最多 3 个，再多说明问得太泛 */
export function 点到的开关(问题: string): 开关键[] {
  const q = 问题.replace(/\s+/g, "");
  const 中: 开关键[] = [];
  for (const s of 开关表) {
    const 词们 = [s.名, ...s.alias.split(/\s+/).filter((w) => w.length >= 3)];
    if (词们.some((w) => q.includes(w.replace(/\s+/g, "")))) 中.push(s.k);
  }
  return 中.slice(0, 3);
}

export function 造用法回答(a: 用法入参): 用法回答 {
  const 命中 = 点到的开关(a.问题);
  const 角色 = a.角色们.length ? a.角色们.map((r) => 角色名[r]).join("、") : "未设业务角色";
  const 行: string[] = [];
  const 按钮: 用法按钮[] = [];
  if (命中.length) {
    for (const k of 命中) {
      const d = 开关of[k];
      行.push(开关话(`「${d.名}」：${按时段写(d.what, a.免打扰时段)}`, !!a.没限额));
      行.push(`影响：${d.影响.replace("{全员}", "全员")}；生效：${按时段写(d.when, a.免打扰时段)}。`);
      if (a.能看开关) 行.push(`现在：${值字(a.开关值?.[k])}。`);
      if (d.位) 行.push(`在哪改：设置 → ${d.位}。`);
    }
    if (!a.能看开关) 行.push(`开关由${改的人}管，你这个账号（${角色}）看不到现值，要看或要改请找他。`);
  } else {
    行.push(`你现在的角色是：${角色}。`);
    行.push(a.能看开关
      ? "设置里「开关总览」一处能看到全部影响全公司的开关：每项写了开了会怎样、影响谁、什么时候生效。"
      : `影响全公司的开关由${改的人}在设置里管；你能做什么，看设置 →「我能做什么」。`);
  }
  if (a.能看开关) 按钮.push({ 文: "去设置", 去: "/settings?tab=switches" });
  else 按钮.push({ 文: "我能做什么", 去: "/settings?tab=perm" });
  if (a.场景包可用 && a.能看开关) 按钮.push({ 文: "启用场景包", 去: "/settings?tab=switches" });
  return { 文: 行.join("\n"), 按钮, 命中开关: 命中 };
}
