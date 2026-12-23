import StatePage from "@/components/StatePage";

/**
 * 话术库开关开着、但这个人不在「谁能用话术库」名单里（也不是录音确认人）：直开地址时说清原因和去哪里解决，不再落到通用 404。
 * 开关关着、记录不存在照旧 404。
 */
export default function NoScriptAccess() {
  return (
    <div className="wmod-page"><div className="wmod wmod-pad">
    <StatePage
      标题="你没有话术库的权限"
      说明="你没有话术库的权限，需要的话找系统管理员在「谁能用话术库」里加上。"
      动作={{ label: "回首页", href: "/dashboard" }}
    />
    </div></div>
  );
}
