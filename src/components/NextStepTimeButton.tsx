"use client";

import { useState } from "react";
import { Button, DatePicker } from "antd";
import { dayjs, fmtDateTime } from "@/lib/utils";
import { 截止说法, 已过期 } from "@/lib/deadline";
import { 选择器取值 } from "@/lib/project-core/next-step-time";
import { 下一步选择器属性 } from "@/lib/project-core/next-step-picker";
import { 空值符 } from "@/lib/empty-value";

export type 改下一步结果 = { ok: true } | { ok: false; error: string };

/** 父组件传入的写库。组件自己不引用 server action，免得现有界面测试把真动作打进浏览器包 */
export type 存下一步时间 = (projectId: string, 墙钟: string) => Promise<改下一步结果>;

/**
 * 项目下一步时刻（F-062 s3b）。能改时是按钮，点开和记沟通同一套选择器；不能改时是纯文字。
 * 没填显示「—」。确定后只改本行，不刷新整页。失败把动作返回的原话写在这一行，时刻不动。
 */
/** 函数名用英文：react-hooks 只把「大写字母开头」认成组件，汉字名会让本文件整条规则失效。页面仍从 下一步时刻 引进 */
export function NextStepTimeButton({
  projectId,
  墙钟,
  能改,
  存,
  className,
  空字 = 空值符,
}: {
  /** 没填时摆什么 */
  空字?: React.ReactNode;
  projectId: string;
  /** 北京墙钟 YYYY-MM-DD HH:mm；没填 null */
  墙钟: string | null;
  能改: boolean;
  存?: 存下一步时间;
  className?: string;
}) {
  const [现, set现] = useState(墙钟);
  // T-1539：页面刷新带下来新时间（记完沟通）就跟着换；只在传入值变了时换，刚在这里改的不被旧值盖掉
  const [原, set原] = useState(墙钟);
  if (原 !== 墙钟) {
    set原(墙钟);
    set现(墙钟);
  }
  const [开, set开] = useState(false);
  const [错, set错] = useState<string | null>(null);
  const [忙, set忙] = useState(false);
  const 文 = 现 ? 截止说法(现) : 空字;
  const 标题 = 现 ? fmtDateTime(现) : undefined;
  const 晚 = !!(现 && 已过期(现));
  const 字 = ["nst-text", 晚 ? "nst-late" : "", !现 && 空字 === 空值符 ? "nst-empty" : ""].filter(Boolean).join(" ");
  // 布局类（行尾、flex）放外层；不能改时没有外层，类直接在这一行文字上
  if (!能改 || !存) {
    return <span className={[className, 字].filter(Boolean).join(" ")} title={标题}>{文}</span>;
  }
  const 存下 = async (v: { format: (f: string) => string } | null) => {
    if (!v || 忙) return;
    const 新 = v.format("YYYY-MM-DD HH:mm");
    set忙(true);
    const r = await 存(projectId, 新).catch(() => ({ ok: false as const, error: "没改成，请重试" }));
    set忙(false);
    set开(false);
    if (!r.ok) {
      set错(r.error);
      return;
    }
    set错(null);
    set现(新);
  };
  return (
    <span className={["nst-wrap", className].filter(Boolean).join(" ")}>
      <Button
        type="text"
        htmlType="button"
        className={`row-act nst-btn ${字}`}
        title={标题}
        aria-label="改下一步时间"
        disabled={忙}
        onClick={() => set开(true)}
      >{文}</Button>
      <DatePicker
        {...下一步选择器属性()}
        needConfirm
        allowClear={false}
        open={开}
        className="nst-picker"
        value={现 ? dayjs(选择器取值(现)!) : null}
        disabledDate={(x) => x.isBefore(dayjs(), "day")}
        onOpenChange={set开}
        onOk={(v) => { void 存下(v); }}
      />
      {错 && <span role="alert" className="nst-err" title={错}>{错}</span>}
    </span>
  );
}

export const 下一步时刻 = NextStepTimeButton;
