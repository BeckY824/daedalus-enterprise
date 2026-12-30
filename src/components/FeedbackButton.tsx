"use client";
/**
 * 侧栏最下面那枚反馈键：点了开 GitHub issues（那也是 README 里写的那条路）。
 * 坐在账号那一行的右端；平时很淡，指上去才明显。企业版不画它（AppShell 反馈去向 = none）。
 */
import { Tooltip } from "antd";
import { useEffect } from "react";

const ISSUES = "https://github.com/BeckY824/daedalus-crm/issues/new";
const 开 = () => window.open(ISSUES, "_blank", "noopener,noreferrer");

/**
 * 一只空的对话气泡。**不用小虫子**——那说的是「这里有 bug」，
 * 而这个口子收的多半不是 bug，是「这一步为什么要点两下」。空着不填三个点：
 * 里面该装的是你要说的话，图标先别替你说。
 * 自己画而不是拿现成图标。线原来是 1.3（账号那行最轻的一个东西），10-04 用户嫌不显眼，加到 1.6。
 */
function 气泡() {
  return (
    <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" strokeLinecap="round" aria-hidden>
      <path d="M2.6 2.5H13.4A1.6 1.6 0 0 1 15 4.1V9.9A1.6 1.6 0 0 1 13.4 11.5H6.9L4 13.8V11.5H2.6A1.6 1.6 0 0 1 1 9.9V4.1A1.6 1.6 0 0 1 2.6 2.5Z" />
    </svg>
  );
}

/** 叫开反馈的事件名：别处要开这条路时派发它 */
export const 反馈事件 = "feedback:open";

export default function FeedbackButton() {
  useEffect(() => {
    window.addEventListener(反馈事件, 开);
    return () => window.removeEventListener(反馈事件, 开);
  }, []);

  return (
    <Tooltip title="反馈：到 GitHub 提 issue" trigger={["hover", "focus"]}>
      <button type="button" className="rail-fb" onClick={开} aria-label="反馈：说说哪儿不好用">
        <气泡 />
      </button>
    </Tooltip>
  );
}
