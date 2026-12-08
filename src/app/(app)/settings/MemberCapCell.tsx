"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, InputNumber } from "antd";
import { 设成员月上限Action } from "./credit-cap-actions";

/**
 * 成员表「月上限」格（二阶段 8.2）：不限显示「—」；系统管理员点一下变输入框，回车 / 失焦保存，留空 = 清回不限，Esc 取消。
 * 提示走设置页就地条（方案 C），不用原生 title / 黑底提示。
 */
export default function MemberCapCell({ id, name, 值, 能改, 提示 }: {
  id: string;
  name: string;
  值: number | null;
  能改: boolean;
  提示: { success: (s: string) => void; error: (s: string) => void };
}) {
  const router = useRouter();
  const [改中, set改中] = useState(false);
  const [草, set草] = useState<number | null>(值);
  const [存着, set存着] = useState(false);
  const 取消 = useRef(false);
  const 显示 = 值 === null ? "—" : String(值);
  if (!能改) return <span className="num member-cap-val" data-testid={`member-cap-${id}`}>{显示}</span>;
  async function 存() {
    if (存着) return;
    if (取消.current) return;
    if (草 === 值) {
      set改中(false);
      return;
    }
    set存着(true);
    try {
      const r = await 设成员月上限Action(id, 草);
      if (!r.ok) {
        提示.error(r.error);
        return;
      }
      提示.success(r.新值 === null ? `${name} 的月上限已清除，不限` : `${name} 的月上限设为 ${r.新值} 点`);
      set改中(false);
      router.refresh();
    } finally {
      set存着(false);
    }
  }
  if (!改中) {
    return (
      <Button type="link" size="small" className="num member-cap-btn" aria-label={`${name} 月上限 ${值 === null ? "不限" : 值 + " 点"}，点击修改`} data-testid={`member-cap-${id}`} onClick={() => { set草(值); 取消.current = false; set改中(true); }}>
        {显示}
      </Button>
    );
  }
  return (
    <InputNumber
      autoFocus
      size="small"
      min={1}
      precision={0}
      controls={false}
      value={草}
      disabled={存着}
      aria-label={`${name} 月上限（点）`}
      placeholder="不限"
      className="member-cap-input"
      onChange={(v) => set草(typeof v === "number" ? v : null)}
      onPressEnter={() => void 存()}
      onBlur={() => void 存()}
      onKeyDown={(e) => { if (e.key === "Escape") { 取消.current = true; set改中(false); } }}
    />
  );
}
