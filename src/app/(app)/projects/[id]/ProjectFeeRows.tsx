"use client";

/**
 * 项目金额总览卡里「居间费 / 其他费用」后面的自定义费用字段行（1217A-196）：按设置里的顺序摆；
 * 能填的人点开填金额和币种（服务端 存项目费用值 再判一遍），不能填的只读，看不到的字段服务端根本没给（整行没有）。
 * 停用的字段只有填过值才出，只读、标「已停用」。可开票金额那一行下面的「有 N 项币种不同，没有减」也在这里（币种不同话）
 */
import { useRouter } from "next/navigation";
import { 金额 } from "@/lib/currency";
import { 空值符 } from "@/lib/empty-value";
import { 币种不同话 } from "@/lib/project/fee-formula";
import type { 钱格值 } from "@/lib/project/inline-edit";
import type { 金额格上下文 } from "./ProjectAmountCard";
import ProjectInlineField from "./ProjectInlineField";
import { 存费用值Action } from "./fee-actions";
import { 钱编辑器, 钱字, 钱格挡话 } from "./money-cell";

export function FeeRows({ c }: { c: 金额格上下文 }) {
  const router = useRouter();
  const { p, 资料行, 键 } = c;
  return (
    <>
      {(p.结算?.费用卡?.字段们 ?? []).map((f) => (
        <div key={f.字段Id} {...资料行()} data-testid={`proj-fee-${f.字段Id}`}>
          <span {...键}>{f.名称}{f.启用 ? "" : "（已停用）"}</span>
          <ProjectInlineField<钱格值>
            名={f.名称}
            值={{ 数: f.金额, 币: f.币种 }}
            能改={f.能填 && f.启用}
            回车存
            显示={(v) => (v.数 !== null ? 钱字(金额(v.数, v.币)) : <span className="proj-one" style={{ color: "var(--empty-fg)" }} data-empty={f.名称}>{空值符}</span>)}
            存={async (v) => {
              const 挡 = 钱格挡话(f.名称, v);
              if (挡) return 挡;
              const r = await 存费用值Action(p.id, f.字段Id, v.数, v.币);
              if (!r.ok) return r.error ?? "没存上，请稍后再试";
              router.refresh();
              return null;
            }}
            编辑器={钱编辑器(f.名称)}
          />
        </div>
      ))}
    </>
  );
}

/** 可开票金额下面那句：有自定义费用币种和合同币种不同、没减时写，没有就没有（返回 null） */
export const 币种不同提示 = (n: number | undefined) => (n ? <span className="muted proj-fee-note" data-testid="proj-fee-fx-note">{币种不同话(n)}</span> : null);
