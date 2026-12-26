/**
 * 顶部全局搜索（⌘K / Ctrl+K）里的「设置」一组（E-1026）：复用设置页的注册表（settings-registry 搜设置）和设置页的身份判定（settings-scope 设置范围of，
 * 由调用方先算好传进来），不另写一份词表、不另写一份「谁能看什么」。
 *
 * 只收「有这个身份就一定摆出来的栏」：和 SettingsView 目录里不依赖数据的那几栏一致——
 *   成员（只个人）：个人资料、登录与密码、快捷键、外观、我能做什么、全公司规则
 *   系统管理员 / 只读管理员（可看）：再加团队成员、AI 接入、业务配置、组织架构、项目模式、操作日志
 * 依赖数据才摆的栏（线索配额、导入记录、回收站、导出记录、合并台账、必填拦截记录、客户回收）这里不收，进了设置页照常用设置页自己的搜索。
 * 注册表里的 企业版专属 项照常过滤；全局搜索本来只在企业版开，这里按企业版算。
 */
import { 搜设置 } from "./settings-registry";
import type { 设置范围 } from "./settings-scope";
import { 组们, 段别名, 段新位置 } from "./settings-groups";

/** 设置页目录里各栏的先后（SettingsView 目录顺序） */
const 目录序 = ["profile", "password", "keymap", "appearance", "perm", "rules", "members", "visibility", "editwho", "duties", "feishu", "lead", "project", "comm", "blockers", "recycle", "commission", "business", "dicts", "ai", "audit"];
const 栏序 = (段: string) => {
  const 组 = 组们.findIndex((g) => g.key === (段新位置[段] ?? 段新位置[段别名[段] ?? ""])?.组);
  const 目 = 目录序.indexOf(段);
  return (组 < 0 ? 99 : 组) * 100 + (目 < 0 ? 99 : 目);
};

const 档次: Record<string, number> = { 名: 0, 别名: 1, 说明: 2 };

export type 设置命中 = { id: string; name: string; 附注: string | null; 去: string };

export function 设置可进栏(范围: Pick<设置范围, "可看" | "只个人">, 项目模式: boolean): string[] {
  // keymap、rules 是并进别段的旧 key：这里照列，注册表里这几项仍记原 key
  const 个人 = ["profile", "password", "keymap", "appearance", "perm"];
  if (范围.只个人) return [...个人, "rules"];
  if (!范围.可看) return 个人;
  return [...个人, "members", "visibility", "editwho", "duties", "feishu", "lead", "comm", "commission", "business", "dicts", "ai", "audit", ...(项目模式 ? ["project", "blockers", "recycle"] : [])];
}

/** 每组最多几条（同客户 / 项目 / 联系人三组） */
export const 设置组上限 = 6;

/** 生效能力：现在真生效的能力开关（settings-effective-caps 生效能力of）；关着的功能那张卡不渲染，搜索也不给，不传 = 不按开关滤。财务管理开：「可标已开票」那项的说明按开关取（不传 = 关着） */
export function 全局设置命中(词: string, 范围: Pick<设置范围, "可看" | "只个人" | "只读">, 项目模式: boolean, 生效能力?: ReadonlySet<string>, 财务管理开 = false, 不渲染?: ReadonlySet<string>): 设置命中[] {
  const 栏 = new Set(设置可进栏(范围, 项目模式));
  return 搜设置(词, 栏, { 企业版: true, 只读: 范围.只读, 生效能力, 财务管理开, 不渲染 })
    // 弹窗里的「保存」「还原」这类按钮项（.act.）每个字典卡都有，搜出来分不清是哪张，不进全局搜索
    .filter((h) => !h.项.id.includes(".act."))
    // 按设置页栏顺序排（组顺序、再目录顺序）；同一栏里保持注册表原顺序（sort 稳定）
    // 先按命中档次（名 > 别名 > 说明）、再按栏顺序，免得靠前栏里只在说明 / 节标题命中的项把按名字命中的挤出前 6
    .sort((a, b) => 档次[a.命中] - 档次[b.命中] || 栏序(a.段) - 栏序(b.段))
    .slice(0, 设置组上限)
    .map((h) => ({
      id: h.项.id,
      name: h.项.名,
      附注: [h.项.newSection, h.项.位置, h.提示 ?? null, h.只能看 ? "只能看" : null].filter(Boolean).join(" · ") || null,
      去: `/settings?tab=${h.段}#${h.项.id}`,
    }));
}
