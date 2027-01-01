/** 「建一个培育项目」按钮的两个回值类型：界面件、动作、检查都认这一份（T-0763） */
export type 能一键 = { 能: true } | { 能: false; 原因?: string };
/** 项目们 = 建好（或已有）、我能记沟通的在推项目；进程 = 新项目那格显示的名字（客户成交过写后售培育，库里仍是潜客培育）；提示 = 限时那句「请在 X 前记录一条有效沟通」（和向导同一处算，E-577） */
export type 一键建结果 = { ok: true; projectId: string; 项目们: { id: string; name: string }[]; 进程: string; 提示?: string; 已有?: true } | { ok: false; error: string };
