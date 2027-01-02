/** 守卫（T-1906）：用到功能包的接口，每个写方法都要自己问停没停；不用问的，在文件里写一行「底层已拦：理由」。 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

const 根 = path.join(process.cwd(), "src/app/api");
const 文件们 = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? 文件们(path.join(d, e.name)) : e.name === "route.ts" ? [path.join(d, e.name)] : []));

const 漏的 = (文: string): string[] => {
  if (!/@\/packs|包没装/.test(文) || /底层已拦：\S/.test(文)) return [];
  return 文.split(/^(?=export )/m).flatMap((段) => {
    const m = /^export (?:async )?(?:function|const) (POST|PUT|PATCH|DELETE)\b/.exec(段);
    return m && !/(包停了|停付拒)\(/.test(段) ? [m[1]] : [];
  });
};

it("用到功能包的写接口都问过停没停", () => {
  expect(文件们(根).flatMap((f) => 漏的(readFileSync(f, "utf8")).map((m) => `${path.relative(根, f)} ${m}`)).sort()).toEqual([]);
});

it("判法认得出漏的和写明理由的", () => {
  const 样 = 'import { x } from "@/packs/finance/lib/x";\nexport async function POST() { return x(); }\n';
  expect(漏的(样)).toEqual(["POST"]);
  expect(漏的(`// 底层已拦：x 里先判\n${样}`)).toEqual([]);
});

/*
 * 装配口（src/packs/*.ts）：给底座的每一格要么问停没停（不让写 / 用 / 在用 / 包停了），要么记在下面两张表里。
 * 新加一格两样都没有就红：会写公共表、往外发的去问；确实不用问的记进表并归对类。
 */
const 只读: Record<string, string> = {
  "agent-ports.ts": "开票条件 项目字段按开票开关 AI改合同提示 回款直答 结清会清取消金额 取消要财务确认 取消前没发批数 录音点评开着 复盘沟通数 飞书直写开着",
  "agent-slots.ts": "工具们 渠道签约 刷新费用镜像 换开票字 平台单账 红冲清零号们 回款合计 钱表收到项目 没算出来的提成 打不开的本人提成 提成行补齐",
  "assembly.ts": "通知判表",
  "attach-upload.ts": "列凭证",
  "attachment-steps.ts": "已确认凭证不能删话 待办原件 认凭证挂件 凭证所在 能看改价全部 认批次附件 原文附件名",
  "board-steps.ts": "复盘点阵of 看板三态点",
  "channel-steps.ts": "带常用 我的最近用过",
  "coach-topics.ts": "复盘主题of",
  "contract-ocr.ts": "useContractOcr",
  "customer-history.ts": "开票和结算动作们 费用值动作 已开票历史文 已开票明细人 提成负责人 能看提成 底价对我隐藏 我看得到的费用字段ids 我看得到的费用字段集",
  "feishu-push-hook.ts": "useFeishuPush",
  "guards.ts": "过拦 合并数钱 合并已开票 合并改写开票 合并开票条件",
  "misc-server-steps.ts": "飞书登录凭据 飞书推送开着 推送凭据 从飞书写入中 卡键of",
  "needs.ts": "包要看",
  "project-actions.ts": "清看到的 结清会清取消金额 只提醒话",
  "project-page.ts": "读财务挂载 读未到账 读验收日格 挂备货灰项 事务里负责人的口径 读底价提示 读项目提成 底价谁填 商机漏底价 结算格of 费用卡取 确认后提成取 读算法包 其他费用已迁出 关着可开票格of 读项目主题 列回款 列已退 已开票格of 已开票了 开票按金额开着 费用口径of 改写已开票列 凭证卡数据of 待判定改由谁办 撤销确认入口of",
  "project-steps.ts": "结局带往前话 其他费用已迁出 是导入单不计 一律看得到底价 遮日志底价 读可见费用日志页带扫到 看得到金额 看得到金额的",
  "recording-gate.ts": "能开始点评",
  "settings-server.ts": "设置页两道拦 读费用设置 读提成比例 能改提成比例 能配每人提成比例 读按人提成数据 导入后没固定 读飞书表配置 主表们",
  "shell-entries.ts": "岗位登录人 能用开票列表 教练台入口of 能力矩阵入口of 能进话术库 能进待确认 能看打法页 待回复主题of",
};
/** 会写或往外发，但这一格不用问：格名后面是理由 */
const 不用问: Record<string, string> = {
  "agent-ports.ts 记回款": "动作自己问（payment-actions）",
  "agent-ports.ts 删回款": "动作自己问（payment-actions）",
  "attachment-steps.ts 删到账凭证": "接口 attachments/[id] 先问",
  "channel-form.ts saveChannel": "渠道动作自己问",
  "channel-steps.ts saveChannel": "渠道动作自己问",
  "misc-steps.ts 起草邀请": "渠道动作自己问",
  "channel-tenure-steps.ts 换人": "底座换负责人，历任照记（记历任段放行，T-1813）",
  "channel-visit-steps.ts 删来访": "撤销导入删客户，来访跟着删（删来访放行，T-1629）",
  "node-steps.ts 跑节点步": "装 默认就是 在用",
  "push.ts 包": "外推表里的字段，挨个推 按 在用 滤",
  "push.ts 开着": "外推表里的字段，挨个推 按 在用 滤",
  "push.ts 推几条": "外推表里的字段，挨个推 按 在用 滤",
  "push.ts 推通知们": "换.装 默认是 在用",
  "push.ts 推汇总": "换.装 默认是 在用",
  "push.ts 外推开着": "装 默认是 在用",
  "settings-server.ts 测试飞书连接": "feishu-connect-actions 先问",
  "settings-server.ts 存飞书表": "feishu-connect-actions 先问",
  "settings-server.ts 解绑飞书": "停付仍能用飞书登录，管理员解绑成员身份要照做",
};

const 问过 = /不让写\(\)|包停了\(|在用\(|(?<![\p{L}\p{N}_])用\(/u;
const 没问的格 = (文: string): string[] => {
  const 名们 = [
    ...文.split(/^(?=export )/m).map((段) => [/^export (?:const|async function|function) ([^\s(<:=]+)/.exec(段)?.[1], 段] as const),
    ...文.split(/^(?= {0,4}\S)/m).map((段) => [/^ {4}([^\s/:(){}[\].,'"`?|&]+)\s*[:(]/.exec(段)?.[1], 段] as const),
  ];
  return 名们.flatMap(([名, 段]) => (名 && !/口(of)?$/.test(名) && !/^(if|for)$/.test(名) && !问过.test(段) ? [名] : []));
};
const 口目录 = path.join(process.cwd(), "src/packs");

it("装配口里没问停没停的，都在表里写明了", () => {
  const 漏 = readdirSync(口目录).filter((f) => f.endsWith(".ts") && f !== "installed.ts").flatMap((f) =>
    没问的格(readFileSync(path.join(口目录, f), "utf8"))
      .filter((名) => !只读[f]?.split(" ").includes(名) && !不用问[`${f} ${名}`])
      .map((名) => `${f} ${名}`));
  expect(漏).toEqual([]);
});

it("装配口判法认得出漏的", () => {
  const 样 = 'export function x口of() {\n  return {\n    写一笔: async () => (装("财务") ? 写() : null),\n    问过的: async () => 不让写() ?? 写(),\n  };\n}\n';
  expect(没问的格(样)).toEqual(["写一笔"]);
});
