/**
 * 合同状态、备货状态接进选项字典（1213A-4.1）的纯规矩，不碰库，界面、校验、测试共用。
 *
 * 存法：Project.contractStatus / stockStatus 存的是「值」。默认项（种子）的值永远是它的默认名（起草中、已生效……），
 * 管理员改名只改显示名，老数据、导入、筛选照认原值；自己加的项值 = 它的名字（改名时库里同值的项目跟着改，见 status-dict-write.ts）。
 * 种子 = 原来写死的值、原来的顺序（dict-kinds.ts 默认），没动过字典时每个页面逐字不变。
 *
 * 系统用：有逻辑跟着走的默认项，只能改显示名、不能停用（也没有删）。新加的值按普通值处理，各处逻辑对新值怎么算见 新值怎么算。
 */
import { 字典定义, 默认序号of, type 字典种类 } from "@/lib/biz-core/dict-kinds";

export const 状态类们 = ["contractStatus", "stockStatus"] as const;
export type 状态类 = (typeof 状态类们)[number];
export const 是状态类 = (k: unknown): k is 状态类 => typeof k === "string" && (状态类们 as readonly string[]).includes(k);

/** 系统用的默认项（按值）→ 界面上写的原因 */
export const 系统用项: Readonly<Record<状态类, Readonly<Record<string, string>>>> = {
  contractStatus: {
    起草中: "新建项目（含建档向导、线索转项目、导入）默认落在这一项",
    已生效: "必填项「合同已生效」和合并项目时的「已签合同」拦截都按这一项认",
  },
  stockStatus: {
    已备货: "必填项「已备货」按这一项认",
  },
};

/** 各处逻辑对「新加的值」怎么算（写进设置页提示和交回清单，用例钉住） */
export const 新值怎么算: Readonly<Record<状态类, string>> = {
  contractStatus: "新加的合同状态是普通值：能选、能存、显示、导出、AI 查询都认；不算「已生效」，所以不满足必填「合同已生效」，也不挡合并项目",
  stockStatus: "新加的备货状态是普通值：能选、能存、显示、导出、AI 查询都认；不算「已备货」，必填「已备货」不通过；必填「备货状态（选了任一项）」认任何有值的项",
};

export type 状态选项 = { 值: string; 名: string; 停用: boolean; 系统用: string | null };

/** 一项字典行的值：默认项 = 默认名，自己加的 = 它的名字 */
export function 项值(kind: 状态类, 行: { id: string; name: string }): string {
  const m = /^dict-([A-Za-z]+)-(\d+)$/.exec(行.id);
  if (m && m[1] === kind) {
    const i = 默认序号of(kind as 字典种类, Number(m[2]));
    if (i >= 0) return 字典定义[kind].默认[i];
  }
  return 行.name;
}

/** 是不是默认项（种子，固定 id）：默认项改名不动项目，自己加的项改名要连带 */
export function 是默认项(kind: 状态类, 行: { id: string }): boolean {
  const m = /^dict-([A-Za-z]+)-(\d+)$/.exec(行.id);
  return !!m && m[1] === kind && 默认序号of(kind as 字典种类, Number(m[2])) >= 0;
}

/** 字典行（已按排序）→ 选项 */
export function 状态选项们(kind: 状态类, 行们: readonly { id: string; name: string; active: boolean }[]): 状态选项[] {
  return 行们.map((x) => {
    const 值 = 项值(kind, x);
    return { 值, 名: x.name, 停用: !x.active, 系统用: 系统用项[kind][值] ?? null };
  });
}

/** 这一类默认项里「系统用」的行 id 集（设置页标记用，不读库） */
export function 系统用行id们(kind: 状态类): Set<string> {
  const 出 = new Set<string>();
  字典定义[kind].默认.forEach((n, i) => {
    if (系统用项[kind][n]) 出.add(`dict-${kind}-${i}`);
  });
  return 出;
}

/** 存的值 → 显示名：认不出的、空的 = null（界面写「—」） */
export function 状态显示名(选项: readonly 状态选项[], 值: string | null | undefined): string | null {
  if (!值) return null;
  return 选项.find((o) => o.值 === 值)?.名 ?? null;
}

/** 下拉里能选的：启用着的，加上这条记录现在存的那一项（停用了也得显示在框里）；value 是值、label 是显示名 */
export function 状态下拉(选项: readonly 状态选项[], 现值?: string | null): { value: string; label: string }[] {
  return 选项.filter((o) => !o.停用 || o.值 === 现值).map((o) => ({ value: o.值, label: o.名 }));
}

/** 能存的值：启用着的 + 原值（原来那项后来停用了，没改它照样能存） */
export function 状态可存(选项: readonly 状态选项[], 原值?: string | null): string[] {
  return 选项.filter((o) => !o.停用 || o.值 === 原值).map((o) => o.值);
}

/**
 * 外面交进来的写法（导入、AI、接口）→ 值：值本身、现在的显示名、改过名的旧名都认；认不出 = null。
 * 旧名表 = { 旧名: 值 }，改名时写进 Setting（status-dict-write.ts）
 */
export function 认状态输入(选项: readonly 状态选项[], 输入: unknown, 旧名表: Readonly<Record<string, string>> = {}): string | null {
  if (typeof 输入 !== "string") return null;
  const t = 输入.trim();
  if (!t) return null;
  return 选项.find((o) => o.值 === t)?.值 ?? 选项.find((o) => o.名 === t)?.值 ?? (Object.prototype.hasOwnProperty.call(旧名表, t) ? 旧名表[t] : null);
}

/** 新加 / 改成的名字撞了别的默认项的值（默认项的值不会随改名释放，撞了就分不清）：返回提示，没撞 = null */
export function 撞预设值(kind: 状态类, 名: string, 自己id?: string): string | null {
  const i = 字典定义[kind].默认.indexOf(名);
  if (i < 0) return null;
  return 自己id === `dict-${kind}-${i}` ? null : `「${名}」是系统预设的值，换个名字（预设的项改了名也还占着它原来的叫法）`;
}

/** 停用拦截：系统用的项不能停用；没拦 = null */
export function 挡系统用停用(kind: 状态类, 行: { id: string; name: string }): string | null {
  const 因 = 系统用项[kind][项值(kind, 行)];
  return 因 ? `「${行.name}」是系统用的项（${因}），只能改显示名，不能停用` : null;
}

export const 旧名表key = (kind: 状态类) => `entDict.alias.${kind}`;
