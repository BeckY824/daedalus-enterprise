/**
 * 撞单时这一单归哪位渠道运营、记哪一种奖（T-1629 甲）。纯函数：事实由调用方查好传进来，不读库、不取现在。
 * 规则全文见回给 Even 的《撞单渠道归属和奖励》第一、二部分（判归属）；渠道运营换人（第三部分）在 credit-tenure.ts，经 判归属到人 接上。
 * 时刻一律是毫秒数。
 */
import type { 客户状态 } from "@/lib/enterprise/repeat-inquiry-v1";
import { 判运营, type 任期 } from "./credit-tenure";

/** 这次来的那一刻，客户（归属方那一位）是什么状态 */
export type 当时状态 = 客户状态 | "新客户";
const 状态们: Record<当时状态, true> = { 新客户: true, 活跃: true, 沉睡: true, 即将回收: true, 公海: true };
/** 库里的字认成状态；认不出的当「活跃」：不算带回，不多发奖 */
export const 认状态 = (字: string): 当时状态 => (Object.hasOwn(状态们, 字) ? (字 as 当时状态) : "活跃");

export type 渠道来访 = {
  id: string;
  时刻: number;
  /** 这次的渠道负责人；没有就是 null */
  负责人Id: string | null;
  状态: 当时状态;
  /** 沉睡、即将回收但收不回来（例如已到订单阶段） */
  收不回来?: boolean;
  /** 和客户不是同一个号码 */
  不同号码?: boolean;
  /** 不同号码的，核实为同一位客户（已合并）的时刻；没核实的这次来访不算 */
  合并核实时刻?: number | null;
  /** 旧系统导入、当时就没有负责人（负责人是后来补的） */
  导入时无负责人?: boolean;
};

export type 进公海 = {
  时刻: number;
  /** 放回的人自己选的，不影响判定 */
  原因: string;
  /** 这次进公海是哪次来访触发的（沉睡收回）：算在那次来访里，不另算一次 */
  因来访Id?: string;
};

/** 线索验证的最后判定 */
export type 最后判定 = { 时刻: number; 结果: "有效" | "无效"; 无效原因?: string | null };

export type 归属事实 = {
  来访: readonly 渠道来访[];
  进公海: readonly 进公海[];
  判定: readonly 最后判定[];
  /** 客户在公海里被标无效的时刻 */
  标无效时刻: readonly number[];
  /** 没成交传 null：贡献奖、小额奖照出，协助奖不出 */
  成交时刻: number | null;
};

export type 奖 = {
  种类: "贡献奖" | "协助奖" | "小额奖";
  给: string;
  时刻: number;
  因来访Id: string;
  要市场管理确认: boolean;
};

export type 归属结果 = { 运营Id: string | null; 来访Id: string | null; 理由: string; 奖: 奖[] };

const 重复线索 = "重复线索";

/** A 那条线索算不算「本身无效」：最后判定成立（重复线索不算），或最近一次进公海以后被标过无效 */
function 线索无效(事: 归属事实, A起: number, 进公海时刻: number | null, 到: number): boolean {
  if (进公海时刻 !== null && 事.标无效时刻.some((t) => t >= 进公海时刻 && t <= 到)) return true;
  const 末 = 事.判定
    .filter((v) => v.时刻 >= A起 && v.时刻 <= 到 && !(v.结果 === "无效" && v.无效原因 === 重复线索))
    .sort((a, b) => a.时刻 - b.时刻)
    .at(-1);
  return 末?.结果 === "无效";
}

export function 判归属(事: 归属事实): 归属结果 {
  const 止 = 事.成交时刻 ?? Infinity;
  const 步 = [
    ...事.进公海.filter((p) => !p.因来访Id && p.时刻 <= 止).map((p) => ({ 时刻: p.时刻, 序: 0, 访: null })),
    ...事.来访
      .filter((x) => x.时刻 <= 止 && (!x.不同号码 || x.合并核实时刻 != null))
      .map((x) => ({ 时刻: x.时刻, 序: 1, 访: x })),
  ].sort((a, b) => a.时刻 - b.时刻 || a.序 - b.序);

  const 奖们: 奖[] = [];
  let 本轮: 渠道来访 | null = null; // 当前这一单挂在哪次来访上
  let 上轮: 渠道来访 | null = null; // 进公海之前最近一次挂着的
  let 进过: number | null = null;
  let 带回的 = false;
  let 协助: 渠道来访[] = [];

  for (const { 时刻, 访: B } of 步) {
    if (!B) {
      上轮 = 本轮 ?? 上轮;
      本轮 = null;
      协助 = [];
      进过 = 时刻;
      continue;
    }
    const 带回 = B.状态 === "公海" || ((B.状态 === "沉睡" || B.状态 === "即将回收") && !B.收不回来);
    if (带回) {
      const A: 渠道来访 | null = 本轮 ?? 上轮;
      // 同一位客户只记一次贡献奖
      if (
        A?.负责人Id && !A.导入时无负责人 && A.负责人Id !== B.负责人Id &&
        !奖们.some((j) => j.种类 === "贡献奖") && !线索无效(事, A.时刻, 进过, B.时刻)
      ) {
        奖们.push({ 种类: "贡献奖", 给: A.负责人Id, 时刻: B.时刻, 因来访Id: B.id, 要市场管理确认: false });
      }
      本轮 = B;
      带回的 = true;
      协助 = [];
    } else if (B.状态 === "新客户" && !本轮) {
      本轮 = B;
      带回的 = false;
    } else if (本轮 && B.负责人Id && B.负责人Id !== 本轮.负责人Id) {
      if (!B.不同号码) 协助.push(B);
      else if (!奖们.some((j) => j.种类 === "小额奖" && j.给 === B.负责人Id)) {
        奖们.push({ 种类: "小额奖", 给: B.负责人Id, 时刻: B.合并核实时刻!, 因来访Id: B.id, 要市场管理确认: false });
      }
    }
  }

  if (事.成交时刻 !== null) {
    for (const B of 协助) {
      if (奖们.some((j) => j.种类 === "协助奖" && j.给 === B.负责人Id)) continue;
      奖们.push({ 种类: "协助奖", 给: B.负责人Id!, 时刻: 事.成交时刻, 因来访Id: B.id, 要市场管理确认: true });
    }
  }

  const 理由 = !本轮
    ? 进过 !== null
      ? "进公海以后没有渠道再带回来，这一单不算渠道提成"
      : "这位客户不是渠道带来的，这一单不算渠道提成"
    : !本轮.负责人Id
      ? "带来这一单的渠道当时没有负责人，这一单不归任何渠道运营"
      : 带回的
        ? "客户进公海（或沉睡收回）后由这个渠道带回，归这个渠道的运营"
        : "这位客户由这个渠道先带来、还没丢过公海，归这个渠道的运营";

  return { 运营Id: 本轮?.负责人Id ?? null, 来访Id: 本轮?.id ?? null, 理由, 奖: 奖们 };
}

/**
 * 出口：先判归哪个渠道（判归属），再按那个渠道的历任运营判归哪位。运营Id 为 null 且理由写「由部门分配」即部门分配。
 * 没成交、或判归属本来就没有归到人的，照原结果、不查历任。奖给谁不受换人影响（照 判归属）。
 */
export function 判归属到人(事: 归属事实, 取历任: (来访: 渠道来访) => readonly 任期[]): 归属结果 & { 提示?: string } {
  const 果 = 判归属(事);
  const 访 = 事.来访.find((x) => x.id === 果.来访Id);
  if (事.成交时刻 === null || !访 || !果.运营Id) return 果;
  const 人 = 判运营(取历任(访), 访.时刻, 事.成交时刻);
  return { ...果, 运营Id: 人.归, 理由: `${果.理由}；${人.理由}`, ...(人.提示 ? { 提示: 人.提示 } : {}) };
}
