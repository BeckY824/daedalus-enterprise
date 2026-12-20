/**
 * 市场成员建线索时当场判「合格 / 不合格」（E-951，MQL = 市场判定）的纯函数：口径、校验、渠道页合格率。不碰库。
 *
 * - 不再让市场成员当场判（Even 12-18）：建线索时只选去向，合不合格按去向推出，界面没有「合不合格」一格。
 * - 同一个动作：选「分配」（指定 / 自动）= 记合格；选「暂不分配」（潜客培育，下一步必填）或「终止」= 记不合格。
 * - 和销售在线索验证落定的有效 / 无效（SQL，现「有效率」）分开各算，不合并不折算。
 * - 开关默认关；打开那一刻存成起算时刻（Setting，写法同待认领提醒的 since）；起算时刻之前的线索不回溯、不进分母。
 * - 存储：不加迁移，一行 EntLeadVerifyLog（step「市场判定」，verdict 合格 / 不合格，reason = 不合格后的去向）。
 */
export const 市场判定开关key = "enterprise.market_judge.on";
export const 市场判定起点key = "enterprise.market_judge.since";
export const 市场判定步 = "市场判定";
export const 判合格 = "合格";
export const 判不合格 = "不合格";
export type 判定结论 = typeof 判合格 | typeof 判不合格;
export type 不合格去向 = "潜客培育" | "终止";

/** 指定给自己（负责人留着默认的自己）按暂不分配记时，没写下一步的话 */
export const 自指话 = "负责人是你自己，按暂不分配记（潜客培育）：请写下一步计划；要交给销售请把负责人换成一位销售";

export const 分配方式序号 = { 指定: 0, 自动: 1, 暂不分配: 3 } as const;

/** 终止前确认一次的话（建档保存前弹） */
export const 终止确认话 = "终止后这条线索按线索流失结束，不能再记沟通；只是先放一放请选暂不分配";
/** 终止原因里不收的占位词：这些是「先放一放」，该选暂不分配 */
const 终止占位词 = ["稍等", "暂缓", "等等", "再等", "待定", "再看", "先放着", "先放一放"];
export const 终止占位话 = "「稍等 / 暂缓 / 等等」这类是先放一放，请选暂不分配；终止请写真正的原因";
export function 是终止占位原因(原因: string): boolean {
  const t = 原因.replace(/[\s，。,.！!、]/g, "");
  return !!t && 终止占位词.some((w) => t === w || t === w + "一下" || t === w + "再说");
}

/** 老前端还会交「结论」「去向」；现在只认 去向=终止（和原因），结论一律以分配方式推出的为准 */
export type 市场判定交 = { 结论?: unknown; 去向?: unknown; 原因?: unknown };
/** 原因：只有去向「终止」才有（线索流失的原因，必填，同现有终止进程） */
export type 认好的判定 = { 结论: 判定结论; 去向: 不合格去向 | null; 原因?: string | null };

/**
 * 认市场成员建线索的去向，合不合格按去向推出（Even 12-18：市场成员无权判合格 / 不合格，那是销售线索判定环节的事）：
 * 指定 / 自动分配 = 合格（交给销售）；暂不分配 = 不合格·潜客培育（下一步必填）；终止（分配方式暂不分配 + 去向终止 + 原因）= 不合格·终止。
 * 开关关着 = 不认（一律当没这一步，交了也忽略，行为同现在）。老前端交的「结论」忽略、不报错。
 * 指定给自己：调用方传进来的 分配方式 已是暂不分配（F-083，定分配方式 已这么记），这里就按暂不分配推。
 */
export function 认市场判定(
  开着: boolean, 交: 市场判定交 | null | undefined,
  a: { 分配方式: number; 下一步已填: boolean; 指定给自己?: boolean },
): { ok: true; 判: 认好的判定 | null } | { ok: false; error: string } {
  if (!开着) return { ok: true, 判: null };
  if (交?.去向 === "终止") {
    const 原因 = typeof 交?.原因 === "string" ? 交.原因.trim() : "";
    if (!原因) return { ok: false, error: "选终止要填终止原因" };
    if (是终止占位原因(原因)) return { ok: false, error: 终止占位话 };
    if (a.分配方式 !== 分配方式序号.暂不分配) return { ok: false, error: "选终止，分配方式要是暂不分配" };
    return { ok: true, 判: { 结论: 判不合格, 去向: "终止", 原因 } };
  }
  if (a.分配方式 === 分配方式序号.指定 || a.分配方式 === 分配方式序号.自动) return { ok: true, 判: { 结论: 判合格, 去向: null } };
  if (a.分配方式 !== 分配方式序号.暂不分配) return { ok: false, error: "请选分配方式：指定分配、自动分配、暂不分配或终止" };
  if (!a.下一步已填) return { ok: false, error: a.指定给自己 ? 自指话 : "暂不分配转潜客培育，要填下一步（培育计划）" };
  return { ok: true, 判: { 结论: 判不合格, 去向: "潜客培育" } };
}

export type 判定行 = { projectId: string; verdict: string; at: Date };

/** 每个项目只认起算时刻之后最近的一次市场判定；未判的不进来 */
export function 起算后的判定(行们: 判定行[], 起算: Date | null): Map<string, 判定结论> {
  const out = new Map<string, { v: 判定结论; t: number }>();
  if (!起算) return new Map();
  for (const r of 行们) {
    if (r.verdict !== 判合格 && r.verdict !== 判不合格) continue;
    const t = r.at.getTime();
    if (t < 起算.getTime()) continue;
    const 旧 = out.get(r.projectId);
    if (!旧 || t >= 旧.t) out.set(r.projectId, { v: r.verdict, t });
  }
  return new Map([...out].map(([k, x]) => [k, x.v]));
}

/** MQL 合格率 = 市场判合格条数 ÷ 市场判过的总条数（未判不进分母）；一条没判 = null（界面「—」） */
export function 算MQL合格率(判们: Map<string, 判定结论>, 项目ids?: Iterable<string>): { 合格: number; 已判: number; 率: number | null } {
  const 范围 = projectIdsOf(项目ids);
  let 合格 = 0, 已判 = 0;
  for (const [id, v] of 判们) {
    if (范围 && !范围.has(id)) continue;
    已判++;
    if (v === 判合格) 合格++;
  }
  return { 合格, 已判, 率: 已判 ? 合格 / 已判 : null };
}
const projectIdsOf = (x?: Iterable<string>) => (x ? new Set(x) : null);

/** 判不合格选终止、终止也成了之后弹层底部那句（线索已流失，不再说「已记在你名下」）；终止没成功的话由调用方附在原提示后 */
export const 市场终止成功提示 = "已按线索流失终止，终止原因已记下";

/** 首页背调「新建客户并存入」：要判的人不能直接建，请这位先去「新增客户」判（T-0449 审后） */
export const 背调要先判话 = "请先在「新增客户」建档并判合格 / 不合格，再回来存到这位客户";

/**
 * 建好后弹层提示合成：判不合格选终止且终止成功 = 只说终止；终止没成功 = 原提示 + 失败原因；别的情况原样。
 * 回 undefined 表示没有提示（调用方不带这一项）
 */
export function 合成建档提示(判: Pick<认好的判定, "结论"> & Partial<Pick<认好的判定, "去向">> | null | undefined, 终止话: string | null, 原提示?: string | null): string | undefined {
  if (终止话) return [原提示, 终止话].filter(Boolean).join("；");
  if (判 && 判.结论 === 判不合格 && 判.去向 === "终止") return 市场终止成功提示;
  return 原提示 || undefined;
}
