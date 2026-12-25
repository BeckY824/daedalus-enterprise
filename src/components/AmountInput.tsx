"use client";

import { InputNumber, Tooltip, type InputNumberProps } from "antd";
import { useEffect, useRef, useState } from "react";
import { 千分位, 币种对不上话, 拆金额, 读金额原文, 金额格式, type 金额原文 } from "@/lib/money-input";

/** 表单校验、保存挡住时说的那句（框上悬停 / 聚焦时另有带原文的那句） */
export const 金额框认不出提示 = "金额认不出：只填不小于 0 的数字，可带千分位、¥、万 / 千 / k / w，或字里的币种记号和选的币种对不上";

/**
 * 保存挡住时那句（就地改钱格、渠道投入表单）：拿着框里敲的原文（on原文 报上来的）和选的币种，
 * 字认得出、只是币种记号和选的对不上（选美元敲「5000元」）就说对不上，不说「可带 ¥」那句和浮层打架（审查 11-20 第二轮）；其余用通用句
 */
export function 金额框挡住话(原文: string | null | undefined, 币种?: string | null): string {
  const r = 原文 ? 拆金额(原文) : null;
  return r?.币 && 币种 && !r.可为.includes(币种) ? 币种对不上话(原文!.trim(), r.币, 币种) : 金额框认不出提示;
}

/** 金额框交上来的 NaN = 敲了认不出的字：保存要挡住 */
export const 金额认不出 = (v: unknown): boolean => typeof v === "number" && Number.isNaN(v);

type 透传 = Omit<InputNumberProps<number>, "value" | "defaultValue" | "onChange" | "formatter" | "parser" | "stringMode" | "suffix">;

/**
 * 页面上的金额框（11-20）：项目卡就地改、编辑项目、补必填、提成、回款、渠道投入共用。
 *
 * 原来直接用 antd InputNumber：它默认的 parser 把非 \w 的字删掉，「5万」「12.5万」悄悄存成 5、12.5；
 * 「3w」认不出就停在敲到一半的 3，失焦后框里也变回 3；「-500」失焦被压成 0 —— 都没有一句提示（no-silent-input-rewrite 第 1 类）。
 * 现在用 认金额（和导入、AI 卡同一个）认：
 * - 认得出：带「万 / 千 / k / w / 亿」的，敲的时候框上方浮一句「「12.5万」= 125,000」，失焦后框里就是换算后的数（千分位）；
 * - 认不出（负数、「约5万」「5万5」、超上限）：框标红，聚焦 / 悬停时框上方说为什么；失焦后框里空着、占位写「认不出「…」」；
 *   交上去的是 NaN，各处保存按 金额认不出 挡住（表单走校验），绝不把敲到一半的数或上一个数当成人要的。清空 = null（没填）。
 * 原因在格下（合同表单，T-0983）：认不出的原因写在框下面，不浮在框上方盖住上一行的格；换算那句照旧浮。
 * 提示浮在框上方、不放进框里：项目卡就地改的金额框连币种只有一百来宽，放框里会把敲的字挤没（11-20 生产构建实量）。
 * 拼音输入（敲 wan 选「万」）中途不判，选完再认。
 * on原文 = 每敲一下报一声框里的原文（在交 onChange 之前、同步），保存挡住时拿它配 金额框挡住话 说清是认不出还是币种对不上。
 * 允许算式 / on算式（1218A T-0507，只有结算金额、结算底价框传）：敲的是算式（「=100*1.06」）就算出数填进框里，on算式 报原式（不是算式 / 认不出 = null），页面把原式写在框下；不传 = 老行为。
 * currency = 旁边选的币种（审查 11-20）：敲的字里带了币种记号（「5000元」「USD 5000」「¥5万」）又和选的对不上，算认不出、说清楚，
 *   不悄悄按选的币种存；改了币种对上了就照常认。没写记号的照常按选的币种。
 */
export default function AmountInput({
  value, onChange, onInput, onFocus, onBlur, onCompositionStart, onCompositionEnd, onMouseEnter, onMouseLeave, max, status, currency, on原文, 允许算式, on算式, 原因在格下, 收负数, ...rest
}: 透传 & { /** 只有红字发票传：开头带「-」的认成负数；不传 = 老行为（负数认不出） */ 收负数?: boolean; 原因在格下?: boolean; value?: number | null; onChange?: (v: number | null) => void; currency?: string | null; on原文?: (s: string) => void; 允许算式?: boolean; on算式?: (原式: string | null) => void }) {
  const [原文, set原文] = useState<string | null>(null);
  const [聚焦, set聚焦] = useState(false);
  const [悬停, set悬停] = useState(false);
  const 拼 = useRef(false);
  const 上限 = typeof max === "number" ? max : undefined;
  const 错 = 金额认不出(value);
  const 认 = (s: string): 金额原文 => {
    const 负 = 收负数 ? /^\s*[-－−]/.exec(s) : null;
    if (!负) return 读金额原文(s, 上限, currency, 允许算式);
    const r = 读金额原文(s.slice(负[0].length), 上限, currency);
    return r.类 === "数" || r.类 === "换算" ? { ...r, 值: -r.值 } : r;
  };
  const 读 = 原文 === null ? null : 认(原文);
  const 话 = 错 ? (读?.类 === "错" ? 读.话 : 金额框认不出提示) : null;
  const 换算 = !错 && (读?.类 === "换算" || 读?.类 === "算式") && 读.值 === value ? 读.值 : null;
  // 认不出的说为什么（聚焦、悬停都出）；换算只在敲的时候出
  const 浮 = 话 ?? (换算 !== null && 原文 ? `「${原文.trim()}」= ${千分位(换算)}` : null);
  const 浮着 = 话 ? !原因在格下 && (聚焦 || 悬停) : 聚焦 && !!浮;

  /** 敲的每一下（拼音选完那一下也算）：认不出就交 NaN；认不出之后清空交 null。认得出的由 InputNumber 自己交数 */
  const 收 = (s: string) => {
    if (拼.current) return;
    set原文(s);
    on原文?.(s);
    const r = 认(s);
    on算式?.(r.类 === "算式" ? r.原式 : null);
    if (r.类 === "错") {
      if (!错) onChange?.(Number.NaN);
    } else if (r.类 === "空" && 错) onChange?.(null);
  };

  /*
    敲完再改币种：框里还留着认不出的原文就按新币种重认一遍——「5000元」配美元认不出，币种改成人民币就交 5000。
    认得出的失焦后原文已清、框里是数，之后改币种是人明着改的，照新币种存
  */
  const 上回币 = useRef(currency);
  useEffect(() => {
    if (上回币.current === currency) return;
    上回币.current = currency;
    if (原文 === null || 拼.current) return;
    const r = 认(原文);
    if (r.类 === "错") {
      if (!错) onChange?.(Number.NaN);
    } else if (r.类 !== "空" && 错) onChange?.(r.值);
  }, [currency, 原文, 上限, 错, onChange, 允许算式]);

  const 框 = (
    <Tooltip open={浮着} title={浮}>
      <InputNumber<number>
        {...rest}
        max={max}
        // 认不出时 InputNumber 那边当空：失焦不会拿 min / max 把它压成 0 或上限
        value={错 ? null : value}
        formatter={金额格式}
        parser={(s) => {
          const r = 认(s ?? "");
          return (r.类 === "空" ? "" : r.类 === "错" ? "NaN" : String(r.值)) as unknown as number;
        }}
        status={错 ? "error" : status}
        // 失焦后框里空着：占位直接写认不出的原文，不悬停也看得到
        placeholder={错 && 原文?.trim() ? `认不出「${原文.trim()}」` : rest.placeholder}
        onChange={(v) => onChange?.(v ?? null)}
        onInput={(s) => {
          onInput?.(s);
          收(s);
        }}
        onCompositionStart={(e) => {
          拼.current = true;
          onCompositionStart?.(e);
        }}
        onCompositionEnd={(e) => {
          拼.current = false;
          onCompositionEnd?.(e);
        }}
        onFocus={(e) => {
          set聚焦(true);
          onFocus?.(e);
        }}
        onBlur={(e) => {
          set聚焦(false);
          // 认得出的失焦后框里已经是换算后的数，不再挂「= …」；认不出的留着原文好说为什么
          if (!错) set原文(null);
          onBlur?.(e);
        }}
        onMouseEnter={(e) => {
          set悬停(true);
          onMouseEnter?.(e);
        }}
        onMouseLeave={(e) => {
          set悬停(false);
          onMouseLeave?.(e);
        }}
      />
    </Tooltip>
  );
  if (!原因在格下) return 框;
  return <div className="amt-cell">{框}{话 && <div className="fm-err" role="alert">{话}</div>}</div>;
}
