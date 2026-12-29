/**
 * 设置项注册表（12-07 设置页改版 单 1）：设置页里每个控件 / 表格列 / 弹窗里的项一条。
 * 搜索从这份表生成（SettingsView），页面元素带 data-set-id 对应（锚）；守门见 tests/settings-registry.test.ts。
 * 加新控件：给它写 data-set-id="<id>"，并在这里登记一条，否则守门红。
 * 谁看得到：只按「段」判断，段在不在场由 SettingsView 的目录（来自 设置范围of 等现有能力函数）决定，这里不另写一套。
 * 不做拼音首字母：仓库里没有现成的拼音 helper。
 */
import { 新位置of, 项段, 跨段按钮 } from "./settings-groups";
import { 字典种类们, 字典定义 } from "./dict-kinds";
import { 规则, 规则名们, 规则名话, 规则说明话, type 规则名 } from "./rules-table";
import { 开关表, type 开关定义 } from "./switch-table";
import { 规则别名 } from "./settings-rule-alias";
export { 接收日历项ids, 本版不渲染项 } from "./settings-hidden-items";

export type 设置项 = {
  id: string;
  段: string;
  名: string;
  别名: string[];
  说明: string;
  类型: string;
  /** 页面上 data-set-id 的值；表格列、弹窗里的项指向入口（表 / 按钮） */
  锚: string;
  /** 弹窗里的项：搜索结果里写「在 X 里」 */
  位置?: string;
  入口?: string;
  /** 拆段前所在的大段（org / project / business …）：只读管理员整栏灰掉的判断用 */
  原段?: string;
  /** 新位置「组 › 段」，由 settings-groups 生成（单 2a 已切换） */
  newSection?: string;
  /** 一项挂多段：同一个组件在别的段里也摆了一份（如 HolidayCard 在 business 和 rules）。主段不在场时按这里的顺序找第一个在场的 */
  也在段?: string[];
  /** 只在企业版渲染：团队版搜不出来 */
  企业版专属?: boolean;
  /** 写操作入口（添加成员、重置密码 …）：只读管理员搜到时标「只能看」 */
  写?: boolean;
  /**
   * 这一项所在的卡 / 控件要这些能力开关都真生效（新功能开着，键 = capability-data 能力表的值）才会渲染；缺任一个就不渲染，搜索也不该给（点过去没内容）。
   * 搜设置按 搜设置选项.生效能力 过滤，设置页搜索和顶部全局搜索共用；开关本身（org.switch.* / 打分总开关）不写，关着也要搜得到、好打开。
   */
  需能力?: string[];
  /** 搜到某个别名时多给的一句说明（别名 → 说明）：设置里没有这一项时，告诉人最近的是什么 */
  别名提示?: Record<string, string>;
};

export const 只个人可见段: readonly string[] = ["profile", "password", "appearance", "perm", "quota", "assign", "trash", "license", "rates"];

/**
 * 企业选项字典的每一类一条（E-1026）：由 字典定义 生成，不手抄；新加一类自动能搜到。
 * 锚 dict.<种类> 落在 EntDictSeg 里那一类的字典卡上，打开设置页带 #dict.<种类> 就切到那一类（seg/EntDictSeg.tsx 听地址栏和跳转事件）
 */
// 只按标点和空白切，不按「的 / 时 / 是 / 和」这类单字切（切了会让每个字典都搜到一堆无关词）
/**
 * 整栏（页签）的搜索别名：只参与「整栏命中」，不在左栏显示（T-0322 ②）。
 * 场景包页的三个包名、一键套用、开关全览，授权页的「试验田」，没有对应的具体设置项，靠这里搜到整栏
 */
export const 栏别名: Record<string, string> = { scene: "轻量 协同 强管控 开关全览 一键 套用 场景包", license: "试验田 授权 席位 有效期" };
export const 说明关键词 = (说明: string): string[] => 说明.split(/[，。、；：（）()\s]/).map((x) => x.trim()).filter((x) => x.length >= 2);
export const 字典设置项们: readonly 设置项[] = 字典种类们.map((k) => {
  const 定义 = 字典定义[k];
  const 别名 = [...new Set(["选项", "下拉", "自定义", "字典", `${定义.名}选项`, `自定义${定义.名}`, `${定义.名}下拉`, `${定义.名}窗口`, "窗口", "自定义窗口", "加选项", ...说明关键词(定义.说明)])].filter((a) => a !== 定义.名);
  return { id: `dict.${k}`, 段: "business", 名: 定义.名, 别名, 说明: 定义.说明, 类型: "字典", 锚: `dict.${k}`, 企业版专属: true };
});


export const 规则锚后缀 = (名: 规则名): string => 规则[名].key.split(".").pop() ?? 名;
export const 规则设置项们: readonly 设置项[] = 规则名们.map((名) => ({
  id: `org.rule.${规则锚后缀(名)}`, 段: "org", 名: 规则[名].名, 别名: ["规则", "组织规则", 名, ...规则别名[名]], 说明: 规则[名].说明.length > 40 ? `${规则[名].说明.slice(0, 40)}…` : 规则[名].说明, 类型: "开关", 锚: `org.rule.${规则锚后缀(名)}`,
}));

const 原表: readonly 设置项[] = [
  ...字典设置项们,
  ...规则设置项们,
  {"id":"profile.name","段":"profile","名":"名字","别名":["姓名","昵称"],"说明":"改自己的显示名","类型":"字段","锚":"profile.name"},
  {"id":"profile.title","段":"profile","名":"职位","别名":["岗位"],"说明":"职位由系统管理员改","类型":"字段","锚":"seg.profile"},
  {"id":"profile.mcp","段":"profile","名":"接外部 AI 工具","别名":["MCP","钥匙","令牌","Claude","Codex"],"说明":"生成、撤销自己的钥匙","类型":"按钮","锚":"profile.mcp","企业版专属":true},
  {"id":"profile.receive","段":"profile","名":"接收新线索","别名":["接收设置","暂停接收","不接收","本人开关"],"说明":"关了不再分给你，也不能自己去公海领","类型":"开关","锚":"profile.receive","企业版专属":true},
  {"id":"profile.receive_weekend","段":"profile","名":"周末、节假日也接收","别名":["接收设置","周末","节假日","休息日"],"说明":"默认接收；关了周末、节假日不分给你","类型":"开关","锚":"profile.receive_weekend","企业版专属":true},
  {"id":"profile.receive_night","段":"profile","名":"夜间也接收","别名":["接收设置","夜间接收","接收日历"],"说明":"付费档：开 = 夜间也接收、照常计时；关 = 夜间停表（起止以管理员那边的夜间设置为准）","类型":"开关","锚":"profile.receive_night","企业版专属":true},
  {"id":"profile.receive_cal_weekend","段":"profile","名":"周末也接收（日历）","别名":["接收设置","周末","接收日历"],"说明":"付费档：关 = 周末不接收、停表；日历里可点亮 / 点灭某一天","类型":"开关","锚":"profile.receive_cal_weekend","企业版专属":true},
  {"id":"profile.receive_holiday","段":"profile","名":"节假日也接收","别名":["接收设置","节假日","接收日历"],"说明":"付费档：关 = 法定节假日不接收、停表","类型":"开关","锚":"profile.receive_holiday","企业版专属":true},
  {"id":"profile.receive_leave_on","段":"profile","名":"请假期间也接收","别名":["接收设置","请假"],"说明":"付费档：默认关；请假的日子不派新线索、停表","类型":"开关","锚":"profile.receive_leave_on","企业版专属":true},
  {"id":"profile.receive_leave_from","段":"profile","名":"请假开始日期","别名":["接收设置","请假","起止日期"],"说明":"付费档：按天选请假起止","类型":"输入框","锚":"profile.receive_leave_from","企业版专属":true},
  {"id":"profile.receive_leave_to","段":"profile","名":"请假结束日期","别名":["接收设置","请假","起止日期"],"说明":"付费档：按天选请假起止","类型":"输入框","锚":"profile.receive_leave_to","企业版专属":true},
  {"id":"profile.ai_usage","段":"profile","名":"我的 AI 用量","别名":["AI 次数","用了几次","AI 用量"],"说明":"自己本月用了几次 AI、最近 14 天每天几次","类型":"字段","锚":"profile.ai_usage","企业版专属":true},
  {"id":"profile.login","段":"profile","名":"登录名","别名":["账号","邮箱"],"说明":"建好后不能改","类型":"字段","锚":"profile.login"},
  {"id":"appearance.theme","段":"appearance","名":"明暗主题","别名":["深色","浅色","黑夜","暗色"],"说明":"切换深浅色","类型":"开关","锚":"appearance.theme"},
  {"id":"keymap.keys","段":"keymap","名":"快捷键","别名":["键位","热键"],"说明":"查看和试按快捷键","类型":"表格","锚":"seg.keymap"},
  {"id":"password.old","段":"password","名":"原密码","别名":["旧密码"],"说明":"改密码先填原密码","类型":"字段","锚":"password.old"},
  {"id":"password.new","段":"password","名":"新密码","别名":["修改密码","改密码"],"说明":"至少 8 位","类型":"字段","锚":"password.new"},
  {"id":"password.confirm","段":"password","名":"确认新密码","别名":["重复密码"],"说明":"再填一遍","类型":"字段","锚":"password.confirm"},
  {"id":"password.machines","段":"password","名":"已登录的机器","别名":["退出机器","踢下线","设备"],"说明":"退出某台机器","类型":"表格","锚":"password.machines"},
  {"id":"ai.mode","段":"ai","名":"AI 来源","别名":["用自己的","Key","平台额度","服务器配好"],"说明":"选用服务器的还是自己的 Key","类型":"选项","锚":"ai.mode"},
  {"id":"ai.provider","段":"ai","名":"用哪一家","别名":["供应商","DeepSeek"],"说明":"选择模型服务商","类型":"下拉","锚":"ai.provider"},
  {"id":"ai.baseurl","段":"ai","名":"接口地址","别名":["API","地址","base","url"],"说明":"自带 Key 时的接口地址","类型":"字段","锚":"ai.baseurl"},
  {"id":"ai.key","段":"ai","名":"API Key","别名":["密钥","令牌","key"],"说明":"留空沿用已保存的","类型":"字段","锚":"ai.key"},
  {"id":"ai.model","段":"ai","名":"模型","别名":["模型名"],"说明":"选择或填写模型","类型":"字段","锚":"ai.model"},
  {"id":"ai.test","段":"ai","名":"测试连接","别名":["试连"],"说明":"测试 AI 是否通","类型":"按钮","锚":"ai.test"},
  {"id":"ai.balance_low","段":"ai","名":"AI 余额提醒","别名":["余额","积分","充值","提醒"],"说明":"AI 账户余额低于多少积分时提醒","类型":"数字","锚":"ai.balance_low","企业版专属":true},
  {"id":"ai.import_clean","段":"ai","名":"导入 AI 清洗","别名":["让","AI","认一下","认列"],"说明":"导入时让 AI 认表头","类型":"开关","锚":"ai.import_clean"},
  {"id":"ai.mcp","段":"ai","名":"MCP 接入令牌","别名":["让别的","agent","连进来","令牌"],"说明":"生成、关掉接入令牌；企业版开关、勾人、撤钥匙","类型":"按钮","锚":"ai.mcp"},
  {"id":"ai.usage_report","段":"ai","名":"每人每次 AI 用量","别名":["用量","token","明细","点数"],"说明":"最近 14 天每人每次的 AI 用量表","类型":"表格","锚":"ai.usage_report"},
  {"id":"ai.coach_review","段":"ai","名":"教练点评","别名":["销售教练","点评"],"说明":"AI 点评开关","类型":"开关","锚":"ai.coach_review","企业版专属":true},
  {"id":"asr.switch","段":"ai","名":"录音点评","别名":["录音转文字","腾讯云","语音转文字"],"说明":"录音交给腾讯云转文字","类型":"开关","锚":"asr.switch","企业版专属":true},
  {"id":"asr.mode","段":"ai","名":"录音点评方式","别名":["转写模式"],"说明":"选转写方式","类型":"选项","锚":"asr.mode","企业版专属":true},
  {"id":"asr.follow","段":"ai","名":"沟通录音","别名":["会议纪要","录音转文字"],"说明":"记沟通时录音、传录音、贴会议纪要","类型":"开关","锚":"asr.follow","企业版专属":true},
  {"id":"asr.follow_days","段":"ai","名":"沟通录音保留天数","别名":["录音保留","录音到期"],"说明":"声音保存后留几天，到期只删声音","类型":"数字","锚":"asr.follow_days","企业版专属":true},
  {"id":"asr.test","段":"ai","名":"录音点评测试","别名":["测试录音识别"],"说明":"测试密钥和 ffmpeg","类型":"按钮","锚":"asr.test","企业版专属":true},
  {"id":"asr.retry","段":"ai","名":"重试转写失败","别名":["重试失败的"],"说明":"重试近 30 天转写失败的录音","类型":"按钮","锚":"asr.retry","企业版专属":true},
  {"id":"business.template","段":"business","名":"行业模版","别名":["模版","套用"],"说明":"套用一套叫法","类型":"选项","锚":"business.template"},
  {"id":"business.currency","段":"business","名":"本位币","别名":["币种","货币"],"说明":"新建项目默认币种","类型":"下拉","锚":"business.currency"},
  {"id":"business.autopool","段":"business","名":"自动放进公海天数","别名":["公海","多少天"],"说明":"多少天没动静自动进公海","类型":"字段","锚":"business.autopool"},
  {"id":"business.project_mode","段":"business","名":"项目模式","别名":["项目","开关"],"说明":"开关项目模式","类型":"开关","锚":"business.project_mode"},
  {"id":"business.intro","段":"business","名":"业务简介","别名":["公司介绍"],"说明":"写给 AI 看的业务简介","类型":"字段","锚":"business.intro"},
  {"id":"business.customer","段":"business","名":"客户叫什么","别名":["叫法","学员","会员"],"说明":"客户的叫法","类型":"字段","锚":"business.customer"},
  {"id":"business.field1","段":"business","名":"档案字段 1","别名":["公司"],"说明":"第一个档案字段名","类型":"字段","锚":"business.field1"},
  {"id":"business.field2","段":"business","名":"档案字段 2","别名":["职位"],"说明":"第二个档案字段名","类型":"字段","锚":"business.field2"},
  {"id":"business.field3","段":"business","名":"档案字段 3","别名":["行业"],"说明":"第三个档案字段名","类型":"字段","锚":"business.field3"},
  {"id":"business.grades","段":"business","名":"档案字段 2 的选项","别名":["职位选项"],"说明":"下拉候选","类型":"字段","锚":"business.grades"},
  {"id":"business.sources","段":"business","名":"线索来源选项","别名":["来源","渠道"],"说明":"线索来源候选","类型":"字段","锚":"business.sources"},
  {"id":"business.industries","段":"business","名":"行业选项","别名":["行业"],"说明":"行业候选","类型":"字段","锚":"business.industries"},
  {"id":"business.status_labels","段":"business","名":"状态显示名","别名":["状态叫法","状态名"],"说明":"改状态的显示名","类型":"字段","锚":"business.status_labels"},
  {"id":"business.stage_labels","段":"business","名":"阶段显示名","别名":["阶段叫法","步骤名"],"说明":"改阶段的显示名","类型":"字段","锚":"business.stage_labels"},
  {"id":"business.holiday","段":"business","名":"公司自定放假日 补班日","别名":["放假","节假日","调休","补班"],"说明":"公司自己的休息日","类型":"卡片","锚":"business.holiday","企业版专属":true,"也在段":["rules"]},
  {"id":"business.holiday_date","段":"business","名":"放假日期","别名":["日期","加入"],"说明":"选日期加入","类型":"字段","锚":"business.holiday_date","企业版专属":true,"也在段":["rules"]},
  {"id":"business.holiday_kind","段":"business","名":"放假或补班","别名":["休息","上班"],"说明":"选放假还是补班","类型":"选项","锚":"business.holiday_kind","企业版专属":true,"也在段":["rules"]},
  {"id":"business.holiday_note","段":"business","名":"放假说明","别名":["备注"],"说明":"说明可不写","类型":"字段","锚":"business.holiday_note","企业版专属":true,"也在段":["rules"]},
  {"id":"business.important_days","段":"business","名":"重要日子提醒","别名":["生日","节假日提醒","祝福","自定义日期"],"说明":"节假日和生日前提醒","类型":"卡片","锚":"business.important_days","企业版专属":true},
  {"id":"business.important_days_on","段":"business","名":"重要日子提醒总开关","别名":["生日提醒","节日提醒"],"说明":"打开后才发；默认关","类型":"开关","锚":"business.important_days_on","企业版专属":true},
  {"id":"business.important_days_item","段":"business","名":"重要日子提前几天","别名":["提前天数","联系人生日","自定义日期"],"说明":"每个节日和日期各设提前几天","类型":"字段","锚":"business.important_days_item","企业版专属":true},
  {"id":"business.star_confirmers","段":"business","名":"录音加精确认人","别名":["录音","加精","确认人","话术库","提名"],"说明":"谁能确认录音加精、写成话术","类型":"卡片","锚":"business.star_confirmers","企业版专属":true,"需能力":["script-library","recording-star"]},
  {"id":"business.coach_desk","段":"business","名":"销售管理工作台开关","别名":["教练台","带人","销售管理工作台","主管工作台","教练"],"说明":"打开后销售管理看得到「我带的人」要不要教练；默认关","类型":"开关","锚":"business.coach_desk","企业版专属":true},
  {"id":"business.coach_desk_no_contact_on","段":"business","名":"销售管理工作台触发：没沟通","别名":["教练台","触发条件","没沟通","沟通间隔"],"说明":"7 天没沟通这条要不要算；系统管理员改","类型":"开关","锚":"business.coach_desk_no_contact_on","企业版专属":true},
  {"id":"business.coach_desk_no_contact_days","段":"business","名":"销售管理工作台触发天数：没沟通","别名":["教练台","天数","没沟通","沟通间隔"],"说明":"7 天没沟通的天数","类型":"字段","锚":"business.coach_desk_no_contact_days","企业版专属":true},
  {"id":"business.coach_desk_next_overdue_on","段":"business","名":"销售管理工作台触发：下一步过期","别名":["教练台","触发条件","下一步","逾期"],"说明":"下一步过期这条要不要算；系统管理员改","类型":"开关","锚":"business.coach_desk_next_overdue_on","企业版专属":true},
  {"id":"business.coach_desk_next_overdue_days","段":"business","名":"销售管理工作台触发天数：下一步过期","别名":["教练台","天数","下一步","逾期"],"说明":"下一步过期的天数","类型":"字段","锚":"business.coach_desk_next_overdue_days","企业版专属":true},
  {"id":"business.coach_desk_node_stuck_on","段":"business","名":"销售管理工作台触发：同节点停滞","别名":["教练台","触发条件","节点","停滞","卡住"],"说明":"同一节点停滞这条要不要算；系统管理员改","类型":"开关","锚":"business.coach_desk_node_stuck_on","企业版专属":true},
  {"id":"business.coach_desk_node_stuck_days","段":"business","名":"销售管理工作台触发天数：同节点停滞","别名":["教练台","天数","节点","停滞","卡住"],"说明":"同一节点停滞的天数","类型":"字段","锚":"business.coach_desk_node_stuck_days","企业版专属":true},
  {"id":"business.coach_desk_topic_no_reply_on","段":"business","名":"销售管理工作台触发：教练主题没回","别名":["教练台","触发条件","主题","没回复"],"说明":"教练主题没回复这条要不要算；系统管理员改","类型":"开关","锚":"business.coach_desk_topic_no_reply_on","企业版专属":true},
  {"id":"business.coach_desk_topic_no_reply_days","段":"business","名":"销售管理工作台触发天数：教练主题没回","别名":["教练台","天数","主题","没回复"],"说明":"教练主题没回复的天数","类型":"字段","锚":"business.coach_desk_topic_no_reply_days","企业版专属":true},
  {"id":"business.coach_desk_blocker_over_on","段":"business","名":"销售管理工作台触发：卡点超时限","别名":["教练台","触发条件","卡点","超时"],"说明":"卡点超解决时限这条要不要算；系统管理员改","类型":"开关","锚":"business.coach_desk_blocker_over_on","企业版专属":true},
  {"id":"business.coach_desk_blocker_over_days","段":"business","名":"销售管理工作台触发天数：卡点超时限","别名":["教练台","天数","卡点","超时"],"说明":"卡点超解决时限的天数","类型":"字段","锚":"business.coach_desk_blocker_over_days","企业版专属":true},
  {"id":"business.skill_score","段":"business","名":"能力打分开关","别名":["能力矩阵","五项能力","认知力","专业力","关系力","谈判力","执行力"],"说明":"打开后主管看得到「能力矩阵」；默认关；系统管理员改","类型":"开关","锚":"business.skill_score","企业版专属":true},
  {"id":"business.skill_score_weights","段":"business","名":"能力打分公司默认权重","别名":["权重","五项能力","合计100"],"说明":"五项权重合计必须 100；改了从下个月起生效，这个月仍用原来的；系统管理员改","类型":"卡片","锚":"business.skill_score_weights","企业版专属":true,"需能力":["skill-score"]},
  {"id":"business.skill_score_person","段":"business","名":"能力打分按人单独设权重","别名":["权重","单独一套","按人"],"说明":"给某个人（角色里含销售的人才打分）单独设一套权重，其余人用公司默认；从下个月起生效","类型":"选项","锚":"business.skill_score_person","企业版专属":true,"需能力":["skill-score"]},
  {"id":"business.skill_score_parties","段":"business","名":"能力打分参与方","别名":["上级评","自评","比例"],"说明":"上级评、自评各一个开关（马上生效），两边都开时可配上级占比（从下个月起生效）；只有直属上级能打分","类型":"开关","锚":"business.skill_score_parties","企业版专属":true,"需能力":["skill-score"]},
  {"id":"business.act.skillscorecard1","段":"business","名":"放弃修改","别名":[],"说明":"「放弃修改」按钮（能力打分公司默认权重）","类型":"按钮","锚":"business.act.skillscorecard1","需能力":["skill-score"]},
  {"id":"business.act.skillscorecard2","段":"business","名":"改回公司默认","别名":[],"说明":"「改回公司默认」按钮（能力打分按人单独一套）","类型":"按钮","锚":"business.act.skillscorecard2","需能力":["skill-score"]},
  {"id":"business.act.skillscorecard3","段":"business","名":"放弃修改","别名":[],"说明":"「放弃修改」按钮（能力打分按人单独一套）","类型":"按钮","锚":"business.act.skillscorecard3","需能力":["skill-score"]},
  {"id":"business.act.skillscorecard4","段":"business","名":"放弃修改","别名":[],"说明":"「放弃修改」按钮（能力打分参与方）","类型":"按钮","锚":"business.act.skillscorecard4","需能力":["skill-score"]},
  {"id":"org.rule.switch","段":"org","名":"组织规则开关","别名":["规则"],"说明":"每条组织规则一个开关","类型":"开关","锚":"org.rule.switch"},
  {"id":"org.rule.lead_giveup_monthly","段":"org","名":"每人每月豁免次数","别名":["豁免","次数","放弃"],"说明":"豁免开着时，每人每月能用几次（1–10）","类型":"输入框","锚":"org.rule.lead_giveup_monthly"},
  {"id":"org.rule.no_reach_max","段":"org","名":"没联系上顺延次数上限","别名":["没联系上","顺延","次数"],"说明":"首次跟进没联系上最多顺延几次（1–5）","类型":"输入框","锚":"org.rule.no_reach_max"},
  {"id":"org.rule.quiet_hours_start","段":"org","名":"免打扰开始","别名":["免打扰时段","夜间时段","夜里几点开始"],"说明":"夜里从几点起不发超时提醒、不计超时","类型":"下拉","锚":"org.rule.quiet_hours_start"},
  {"id":"org.rule.quiet_hours_end","段":"org","名":"免打扰结束","别名":["免打扰时段","夜间时段","早上几点发提醒","每日汇总时间"],"说明":"早上几点起恢复提醒，每日汇总也在这个时刻发","类型":"下拉","锚":"org.rule.quiet_hours_end"},
  {"id":"org.rule.no_quota","段":"org","名":"不设配额","别名":["配额","不限额"],"说明":"线索分配下不设配额","类型":"开关","锚":"org.rule.no_quota","需能力":["lead-quota"]},
  {"id":"org.switch.market_judge","段":"org","名":"市场建线索按去向记合格 / 不合格（MQL）","别名":["市场判定","MQL","合格","不合格","当场判","潜客培育","合格率"],"说明":"市场成员新建线索时，选分配或暂不分配 / 终止，系统按去向记合格 / 不合格","类型":"开关","锚":"org.switch.market_judge","企业版专属":true},
  {"id":"org.switch.scan_detect","段":"org","名":"扫库检测","别名":["扫库","撞号","查重","刷库","通知上级"],"说明":"记查询次数，撞号率高时通知直属上级","类型":"开关","锚":"org.switch.scan_detect","企业版专属":true},
  {"id":"org.switch.repeat_sleep","段":"org","名":"重复咨询遇沉睡客户自动分配","别名":["重复咨询","同号","沉睡","自动分配","换负责人"],"说明":"同号再次录入撞到沉睡客户时自动分给别的销售","类型":"开关","锚":"org.switch.repeat_sleep","企业版专属":true},
  {"id":"org.switch.pending_claim","段":"org","名":"待认领提醒","别名":["待认领","14 天","28 天","堆积","没人领"],"说明":"待认领满 14 天提醒负责人，满 28 天抄给直属上级","类型":"开关","锚":"org.switch.pending_claim","企业版专属":true},
  {"id":"org.switch.pool_by_line","段":"org","名":"公海按业务线","别名":["公海","业务线","内贸","外贸","别线","只给名字","跨线"],"说明":"开着：别线公海客户在全局搜索、首页 AI 里只显示客户名，详情页只读","类型":"开关","锚":"org.switch.pool_by_line","企业版专属":true},
  {"id":"org.switch.pool_rating","段":"org","名":"认领评级","别名":["公海","认领","评级","打分"],"说明":"开着：公海客户显示 A / B / C 认领评级，可按评级排序和筛选","类型":"开关","锚":"org.switch.pool_rating","企业版专属":true},
  {"id":"org.switch.create_roles","段":"org","名":"新建客户、线索限销售和运营","别名":["新建","谁能新建","建档","线索","客户","角色","销售","渠道运营","项目运营","限制"],"说明":"开着：只有销售、渠道运营、项目运营角色的人能新建客户和线索；关着和现在一样","类型":"开关","锚":"org.switch.create_roles","企业版专属":true},
  {"id":"org.switch.coach_scope","段":"org","名":"销售教练只看被设的人","别名":["教练","销售教练","范围","收窄","带哪些人","名单","看全部"],"说明":"开着：给每位销售教练设带哪些人，设了名单的教练只看名单里的人负责的客户和项目，没设的一位也看不到；关着和现在一样","类型":"开关","锚":"org.switch.coach_scope","企业版专属":true},
  {"id":"org.switch.paste_direct_write","段":"org","名":"粘贴聊天自动写跟进","别名":["粘贴","聊天","直写","自动写跟进","首页","微信","聊天记录"],"说明":"首页粘贴聊天认得出客户时直接写成跟进","类型":"开关","锚":"org.switch.paste_direct_write","企业版专属":true},
  {"id":"org.switch.paste_confirm_first","段":"org","名":"写入前确认","别名":["确认卡","先确认","粘贴","直写"],"说明":"粘贴聊天先出确认卡再写","类型":"开关","锚":"org.switch.paste_confirm_first","企业版专属":true},
  {"id":"org.switch.paste_autofill","段":"org","名":"自动填入字段（付费）","别名":["自动填入","项目画像","补画像","字段","只补空"],"说明":"首页粘贴、飞书转发、手动记沟通后，说到的画像字段填进空格","类型":"开关","锚":"org.switch.paste_autofill","企业版专属":true},
  {"id":"org.switch.paste_autoadvance","段":"org","名":"自动推进（付费）","别名":["推进","进程","必填","补画像"],"说明":"首页粘贴、飞书转发、手动记沟通后，必填填齐就往前推一格","类型":"开关","锚":"org.switch.paste_autoadvance","企业版专属":true},
  {"id":"org.switch.feishu_inbound","段":"org","名":"飞书消息直写（总入口）","别名":["飞书","消息","直写","入站","机器人","待挑","待确认"],"说明":"飞书消息进待挑页，挑客户后再写","类型":"开关","锚":"org.switch.feishu_inbound","企业版专属":true},
  {"id":"org.switch.script_library","段":"org","名":"话术库","别名":["话术","话术库","场景","首次联系","价格异议","催回复","复购","教练"],"说明":"左栏话术库入口和页面，默认关","类型":"开关","锚":"org.switch.script_library","企业版专属":true},
  {"id":"org.switch.feishu_notice_card","段":"org","名":"飞书提醒带按钮","别名":["飞书","提醒","按钮","卡片","完成","顺延","跟进计划"],"说明":"名单里的人在飞书的跟进到期、逾期提醒上直接点完成或顺延，默认关","类型":"开关","锚":"org.switch.feishu_notice_card","企业版专属":true},
  {"id":"org.switch.recording_star","段":"org","名":"录音加精","别名":["录音","加精","提名","话术","话术库","确认人"],"说明":"沟通录音提名加精、确认后进话术库；话术库也开着才生效，默认关","类型":"开关","锚":"org.switch.recording_star","企业版专属":true},
  {"id":"org.switch.finance_mgmt","段":"org","名":"财务管理","别名":["财务","结算","结算金额","结算底价","确认","已开票金额","开票"],"说明":"订单阶段由财务填结算金额并确认，确认后各处金额按它算，默认关","类型":"开关","锚":"org.switch.finance_mgmt","企业版专属":true},
  {"id":"org.switch.multi_contract","段":"org","名":"多合同","别名":["合同","多份合同","补充协议","主合同","合同合计"],"说明":"一个项目可以录多份合同（主合同加补充协议），合同金额按生效合同合计，随财务管理，默认关","类型":"开关","锚":"org.switch.multi_contract","企业版专属":true},
  {"id":"org.switch.invoice_ocr","段":"org","名":"发票自动识别","别名":["发票","识别","自动填","上传发票","发票识别"],"说明":"新增发票时可上传图片或 PDF，由本机识别后填进空着的格子，财务核对后自己保存，随财务管理，默认关","类型":"开关","锚":"org.switch.invoice_ocr","企业版专属":true},
  {"id":"org.switch.finance_board","段":"org","名":"财务板块","别名":["财务","开票申请","付款阶段","合同变更","发货放行","平台单","退款","参考底价","应收"],"说明":"财务的新流程的整套开关，随财务管理，默认关","类型":"开关","锚":"org.switch.finance_board","企业版专属":true},
  {"id":"org.switch.receipt_ocr","段":"org","名":"到账截图识别","别名":["到账","收款","截图","识别","认金额","回款"],"说明":"记回款时可传到账截图，由本机识别后列出金额和日期，点了才填；随财务板块，默认关","类型":"开关","锚":"org.switch.receipt_ocr","企业版专属":true},
  {"id":"org.switch.contract_ocr","段":"org","名":"合同自动识别","别名":["合同","识别","自动填","总金额","付款阶段"],"说明":"传合同图片或 PDF，由本机识别后给出总金额、币种、合同号和付款阶段的建议，只给建议不写入，随财务板块，默认关","类型":"开关","锚":"org.switch.contract_ocr","企业版专属":true},
  {"id":"org.switch.payment_fx","段":"org","名":"回款汇率","别名":["回款","汇率","外币","美元","折人民币","中间价","赢单日汇率"],"说明":"外币回款按款到当天官方中间价取汇率、折合人民币，随财务管理，默认关","类型":"开关","锚":"org.switch.payment_fx","企业版专属":true},
  {"id":"org.switch.settle_pick","段":"org","名":"每人选结算口径","别名":["结算口径","底价","结算金额","提成","按人","每人"],"说明":"每人选按结算底价还是结算金额结算提成，随财务管理，默认关","类型":"开关","锚":"org.switch.settle_pick","企业版专属":true},
  {"id":"org.switch.settle_base_off","段":"org","名":"隐藏结算底价","别名":["销售底价","隐藏底价","结算底价","不显示底价"],"说明":"隐藏结算底价，只有财务、系统管理员和按底价提成的负责人本人看得到，不强制口径，随每人选结算口径，默认关","类型":"开关","锚":"org.switch.settle_base_off","企业版专属":true},
  {"id":"org.switch.attach_usage","段":"org","名":"附件占比","别名":["附件","占比","体积","存储","空间"],"说明":"设置里多一个附件占比页签，只有系统管理员看得到，默认关","类型":"开关","锚":"org.switch.attach_usage","企业版专属":true},
  {"id":"org.switch.onboarding_guide","段":"org","名":"新人场景引导","别名":["引导","新人","新成员","场景引导","视频"],"说明":"新成员按场景看到引导卡，可跳过，默认关","类型":"开关","锚":"org.switch.onboarding_guide","企业版专属":true},
  {"id":"org.switch.dedup_trace_card","段":"org","名":"查重留痕卡","别名":["查重","留痕","重复","客户详情"],"说明":"客户详情多一张只读的查重留痕卡，默认关","类型":"开关","锚":"org.switch.dedup_trace_card","企业版专属":true},
  {"id":"org.switch.stop_clock","段":"org","名":"按人停表","别名":["停表","按人","接收设置","夜间","周末","节假日","请假","暂停计时","超时提醒","转人"],"说明":"按每个人的接收设置停表：他不接收的时段、关掉接收新线索时，分线索、提醒、转人、作废的计时暂停；默认关","类型":"开关","锚":"org.switch.stop_clock","企业版专属":true},
  {"id":"org.switch.receive_calendar","段":"org","名":"接收日历（付费）","别名":["接收","日历","请假","点亮","夜间","周末","节假日","付费","停表"],"说明":"接收设置里多出日历、请假和夜间 / 周末 / 节假日三个时段开关，默认关","类型":"开关","锚":"org.switch.receive_calendar","企业版专属":true},
  {"id":"org.switch.prebrief_push","段":"org","名":"见面提醒（付费）","别名":["见面","拜访","会前","1小时","跟进计划","战前速览","付费"],"说明":"见面类跟进计划开始前 1 小时提醒本人，没填几点的不发，默认关","类型":"开关","锚":"org.switch.prebrief_push","企业版专属":true},
  {"id":"org.switch.auto_assign","段":"org","名":"自动分配（付费）","别名":["自动分配","指定分配","分配方式","挑人","付费"],"说明":"由系统挑人分线索，关着只能指定分配，默认开","类型":"开关","锚":"org.switch.auto_assign","企业版专属":true},
  {"id":"org.switch.bulk_transfer","段":"org","名":"批量转让（付费）","别名":["批量转让","勾选","一起转","转让给同事","付费"],"说明":"客户列表勾几位一起转，关着只能一位一位转，默认开","类型":"开关","锚":"org.switch.bulk_transfer","企业版专属":true},
  {"id":"org.switch.lead_quota","段":"org","名":"每人每月限额（付费）","别名":["配额","限额","每月","满额","付费"],"说明":"每人每月分几条线索的上限，关着不设上限，默认开","类型":"开关","锚":"org.switch.lead_quota","企业版专属":true},
  {"id":"org.history_from","段":"org","名":"历史数据起算日期","别名":["历史起算","起算","超时自动转","历史"],"说明":"超时自动转从哪天算","类型":"字段","锚":"org.history_from"},
  {"id":"org.line_dept","段":"org","名":"各条线参与自动分配的部门","别名":["条线","分配部门","自动分配"],"说明":"每条线参与分配的部门","类型":"下拉","锚":"org.line_dept"},
  {"id":"org.sync.switch","段":"org","名":"通讯录同步开关","别名":["飞书同步","钉钉同步","同步"],"说明":"开关通讯录同步","类型":"开关","锚":"org.sync.switch","企业版专属":true},
  {"id":"org.sync.interval","段":"org","名":"同步频率","别名":["间隔","多久同步"],"说明":"同步多久一次","类型":"下拉","锚":"org.sync.interval","企业版专属":true},
  {"id":"org.sync.now","段":"org","名":"立即同步","别名":["同步一次"],"说明":"马上同步通讯录","类型":"按钮","锚":"org.sync.now","企业版专属":true},
  {"id":"org.sync.cred","段":"org","名":"连接凭据","别名":["App","ID","App","Secret","凭据"],"说明":"填飞书钉钉凭据","类型":"字段","锚":"org.sync.cred","企业版专属":true},
  {"id":"org.feishu_push","段":"org","名":"飞书推送","别名":["推送","通知"],"说明":"飞书消息推送开关","类型":"开关","锚":"org.feishu_push","企业版专属":true},
  {"id":"org.sync.role_map","段":"org","名":"职务对到的角色","别名":["职务","角色映射"],"说明":"通讯录职务对应业务角色","类型":"下拉","锚":"org.sync.role_map","企业版专属":true},
  {"id":"org.field_perm","段":"org","名":"字段权限","别名":["教练字段","销售教练","谁看哪些字段"],"说明":"每个角色对字段的权限","类型":"下拉","锚":"org.field_perm"},
  {"id":"org.list_cols","段":"org","名":"列表默认显示列","别名":["默认列","列表列","显示哪几列","列设置","默认显示"],"说明":"各列表按角色默认显示哪几列","类型":"选项","锚":"org.list_cols","企业版专属":true},
  {"id":"org.list_cols.clear","段":"org","名":"清掉这一套","别名":[],"说明":"「清掉这一套」按钮（列表默认显示列）","类型":"按钮","锚":"org.list_cols.clear","企业版专属":true},
  {"id":"org.settings_who","段":"org","名":"后台设置谁能改","别名":["谁能改","设置权限"],"说明":"哪些角色能改后台设置","类型":"选项","锚":"org.settings_who","需能力":["lead-quota"]},
  {"id":"org.dept.name","段":"members","名":"部门名字","别名":["改部门名","部门"],"说明":"改部门名字","类型":"字段","锚":"member.tree_sel","企业版专属":true},
  {"id":"org.dept.parent","段":"members","名":"上级部门","别名":["部门上级","层级"],"说明":"调整部门上级","类型":"下拉","锚":"member.tree_sel","企业版专属":true},
  {"id":"org.dept.new","段":"members","名":"新建部门","别名":["添加部门","一级部门"],"说明":"新的一级部门","类型":"字段","锚":"member.tree_sel","企业版专属":true},
  {"id":"org.dept.more","段":"members","名":"部门操作","别名":["删除部门","加子部门","改部门名"],"说明":"部门右边的「⋯」：加子部门、改名换上级、删除部门","类型":"按钮","锚":"member.tree_sel","企业版专属":true},
  {"id":"org.finance_gate","段":"org","名":"首款、结清没齐时拦不拦","别名":["首款","结清","拦","只提醒"],"说明":"财务板块开着时，首款和结清各选照旧拦还是只提醒","类型":"选项","锚":"org.finance_gate","需能力":["finance-board","finance-mgmt"]},
  {"id":"org.finance_low_price","段":"org","名":"低于参考底价时","别名":["参考底价","低价","同意截图"],"说明":"财务板块开着时，低于参考底价是写原因、附同意截图可继续，还是一律不能低于","类型":"选项","锚":"org.finance_low_price","需能力":["finance-board","finance-mgmt"]},
  {"id":"org.finance_days","段":"org","名":"到期提醒、催验收的天数","别名":["到期提醒","催验收","提前几天","应收"],"说明":"财务板块开着时，应收到期前几天提醒、发货后几个工作日催填验收日期","类型":"数字","锚":"org.finance_days","需能力":["finance-board","finance-mgmt"]},
  {"id":"org.coach_scope.list","段":"org","名":"销售教练带哪些人","别名":["教练","销售教练","带哪些人","名单","范围","收窄"],"说明":"给每位销售教练选他带的人；没选人的教练看不到任何人的客户和项目，只剩公海、看板和自己入组的（话术库按它自己的名单走）","类型":"下拉","锚":"org.coach_scope.list","企业版专属":true},
  {"id":"org.trash_helpers","段":"org","名":"回收站副手","别名":["副手","回收站"],"说明":"谁能进回收站","类型":"下拉","锚":"org.trash_helpers"},
  {"id":"org.invoice_markers","段":"org","名":"可标已开票","别名":["开票","已开票","财务名单"],"说明":"谁能标已开票（「财务管理」开着时叫财务名单，也是能填结算、确认的人）","类型":"下拉","锚":"org.invoice_markers"},
  {"id":"org.finance_people","段":"org","名":"财务、生产管理、发运名单","别名":["财务名单","生产管理","发运","发货待办","已开票"],"说明":"谁是财务、谁排生产、谁发运（财务板块开着时）","类型":"下拉","锚":"org.finance_people","需能力":["finance-board","finance-mgmt"]},
  {"id":"org.orphan_reviewer","段":"org","名":"无主线索复核人","别名":["复核","无主线索"],"说明":"无主线索谁复核","类型":"下拉","锚":"org.orphan_reviewer"},
  {"id":"org.member.hire_date","段":"members","名":"成员的入职日期","别名":["入职日期","入职","返岗","离职"],"说明":"填某个人的入职日期，这天以前建的线索不再算到 TA 个人名下","类型":"字段","位置":"在成员抽屉里","入口":"member.table","锚":"member.table","写":true,"企业版专属":true},
  {"id":"org.member.hire_date_restored","段":"members","名":"入职日期就用恢复那天","别名":["就用这天","恢复过账号"],"说明":"恢复过账号、还没填入职日期的人，一键从恢复那天算起","类型":"按钮","位置":"在成员抽屉里","入口":"member.table","锚":"member.table","写":true,"企业版专属":true},
  {"id":"org.member.dept","段":"members","名":"成员的部门","别名":["每个人的部门","部门"],"说明":"改某个人的部门","类型":"下拉","位置":"在成员抽屉里","入口":"member.table","锚":"member.table","写":true,"企业版专属":true},
  {"id":"org.member.role","段":"members","名":"成员的业务角色","别名":["角色","业务角色"],"说明":"改某个人的业务角色","类型":"下拉","位置":"在成员抽屉里","入口":"member.table","锚":"member.table","写":true,"企业版专属":true},
  {"id":"org.member.line","段":"members","名":"成员的业务线","别名":["业务线","条线"],"说明":"改某个人的业务线","类型":"下拉","位置":"在成员抽屉里","入口":"member.table","锚":"member.table","写":true,"企业版专属":true},
  {"id":"org.member.boss","段":"members","名":"直属上级","别名":["上级","领导"],"说明":"设某个人的直属上级","类型":"下拉","位置":"在成员抽屉里","入口":"member.table","锚":"member.table","写":true,"企业版专属":true},
  {"id":"org.member.dotted","段":"members","名":"虚线上级","别名":["虚线","汇报线"],"说明":"设某个人的虚线上级","类型":"下拉","位置":"在成员抽屉里","入口":"member.table","锚":"member.table","写":true,"企业版专属":true},
  {"id":"org.member.only_see","段":"members","名":"只看某人","别名":["只看","看某人"],"说明":"设某个人只能看谁","类型":"下拉","位置":"在成员抽屉里","入口":"member.table","锚":"member.table","写":true,"企业版专属":true},
  {"id":"member.tree_sel","段":"members","名":"按部门筛选","别名":["部门树","成员树","部门筛选"],"说明":"窄屏上按部门筛成员表","类型":"下拉","锚":"member.tree_sel","企业版专属":true},
  {"id":"member.tree_manage","段":"members","名":"部门管理","别名":["增删部门"],"说明":"窄屏上展开部门树","类型":"按钮","锚":"member.tree_sel","企业版专属":true},
  {"id":"member.batch.dept","段":"members","名":"批量改部门","别名":["批量","改部门"],"说明":"勾选多人后一起改部门","类型":"下拉","位置":"在勾选后的批量条里","入口":"member.table","锚":"member.table","写":true,"企业版专属":true},
  {"id":"member.batch.role","段":"members","名":"批量加角色","别名":["批量","加角色"],"说明":"勾选多人后一起加业务角色","类型":"下拉","位置":"在勾选后的批量条里","入口":"member.table","锚":"member.table","写":true,"企业版专属":true},
  {"id":"member.batch.boss","段":"members","名":"批量改上级","别名":["批量","改上级"],"说明":"勾选多人后一起改直属上级","类型":"下拉","位置":"在勾选后的批量条里","入口":"member.table","锚":"member.table","写":true,"企业版专属":true},
  {"id":"member.batch.receive","段":"members","名":"批量改接收设置","别名":["批量","批量接收","一键全员打开","接收新线索","周末节假日也接收"],"说明":"勾选多人后一起开关接收新线索、周末节假日也接收","类型":"下拉","位置":"在勾选后的批量条里","入口":"member.table","锚":"member.table","写":true,"企业版专属":true},
  {"id":"member.batch.clear","段":"members","名":"取消选择","别名":[],"说明":"清掉勾选","类型":"按钮","位置":"在勾选后的批量条里","入口":"member.table","锚":"member.table","企业版专属":true},
  {"id":"member.drawer.save","段":"members","名":"保存成员改动","别名":["抽屉保存"],"说明":"成员抽屉里一次保存部门、角色、上级","类型":"按钮","位置":"在成员抽屉里","入口":"member.table","锚":"member.table","写":true,"企业版专属":true},
  {"id":"member.drawer.cancel","段":"members","名":"关闭抽屉","别名":[],"说明":"关闭成员抽屉","类型":"按钮","位置":"在成员抽屉里","入口":"member.table","锚":"member.table","企业版专属":true},
  {"id":"member.table","段":"members","名":"成员表","别名":["团队成员","列表","登录名","姓名"],"说明":"成员列表，含各列","类型":"表格","锚":"member.table"},
  {"id":"member.search","段":"members","名":"搜成员","别名":["搜索","姓名","登录名"],"说明":"按姓名或登录名搜成员","类型":"字段","锚":"member.search","企业版专属":true},
  {"id":"member.role_filter","段":"members","名":"按业务角色筛","别名":["角色筛选","筛选"],"说明":"只看某个业务角色的成员","类型":"选项","锚":"member.role_filter","企业版专属":true},
  {"id":"member.status_filter","段":"members","名":"按在用停用筛","别名":["已停用","停用的人","筛选"],"说明":"默认只列在用的，停用的在这里筛出来","类型":"选项","锚":"member.status_filter","企业版专属":true},
  {"id":"member.col.bind","段":"members","名":"飞书绑定列","别名":["飞书","绑定"],"说明":"看谁绑了飞书","类型":"表格列","入口":"member.table","锚":"member.table","企业版专属":true},
  {"id":"member.col.status","段":"members","名":"账号状态列","别名":["在用","在职","停用"],"说明":"看账号在用还是停用","类型":"表格列","入口":"member.table","锚":"member.table"},
  {"id":"member.col.role","段":"members","名":"业务角色列","别名":["角色"],"说明":"成员表里的业务角色","类型":"表格列","入口":"member.table","锚":"member.table"},
  {"id":"member.fs_filter","段":"members","名":"飞书绑定筛选","别名":["筛选","绑定"],"说明":"按有没有绑飞书筛","类型":"选项","锚":"member.fs_filter","企业版专属":true},
  {"id":"member.add","段":"members","名":"添加成员","别名":["新增成员","邀请","创建账号"],"说明":"新增一个成员","类型":"按钮","锚":"member.add","写":true},
  {"id":"member.post_handover","段":"members","名":"岗位接任","别名":["接任","接任上级","原岗位人","离职上级可见","改挂下属"],"说明":"选原岗位人和接任者：接任者只读看原岗位人名下已停用成员建的客户和项目，可一并把在职下属改挂给接任者","类型":"按钮","锚":"member.post_handover","写":true,"企业版专属":true},
  {"id":"member.post_handover.from","段":"members","名":"原岗位人","别名":["岗位接任原岗位人"],"说明":"岗位接任弹窗里选原岗位人","类型":"下拉","位置":"在「岗位接任」弹窗里","入口":"member.post_handover","锚":"member.post_handover","写":true,"企业版专属":true},
  {"id":"member.post_handover.to","段":"members","名":"接任者","别名":["岗位接任接任者"],"说明":"岗位接任弹窗里选接任者","类型":"下拉","位置":"在「岗位接任」弹窗里","入口":"member.post_handover","锚":"member.post_handover","写":true,"企业版专属":true},
  {"id":"member.post_handover.move","段":"members","名":"在职下属一并改挂","别名":["改挂下属"],"说明":"岗位接任弹窗里勾上，把原岗位人的在职直属下属改挂到接任者名下","类型":"开关","位置":"在「岗位接任」弹窗里","入口":"member.post_handover","锚":"member.post_handover","写":true,"企业版专属":true},
  {"id":"member.post_handover.revoke","段":"members","名":"撤销岗位接任","别名":["撤销接任"],"说明":"岗位接任弹窗「已登记」里撤销一条接任，接任者马上看不到原岗位人名下的停用成员建的客户和项目","类型":"按钮","位置":"在「岗位接任」弹窗里","入口":"member.post_handover","锚":"member.post_handover","写":true,"企业版专属":true},
  {"id":"member.deactivate_bulk","段":"members","名":"批量停用","别名":["离职","停用","清点"],"说明":"停用并交接","类型":"按钮","锚":"member.deactivate_bulk","写":true},
  {"id":"member.handover","段":"members","名":"接手人","别名":["离职交接","交接"],"说明":"停用时选接手人","类型":"下拉","位置":"在「停用成员」弹窗里","入口":"member.deactivate_bulk","锚":"member.deactivate_bulk","写":true},
  {"id":"member.form.name","段":"members","名":"姓名","别名":["成员姓名"],"说明":"成员抽屉里的姓名","类型":"字段","位置":"在成员抽屉里","入口":"member.add","锚":"member.add","写":true},
  {"id":"member.form.login","段":"members","名":"登录名或邮箱","别名":["账号","邮箱"],"说明":"成员抽屉里的登录名","类型":"字段","位置":"在成员抽屉里","入口":"member.add","锚":"member.add","写":true},
  {"id":"member.form.title","段":"members","名":"职位","别名":["岗位"],"说明":"成员抽屉里的职位","类型":"字段","位置":"在成员抽屉里","入口":"member.add","锚":"member.add","写":true},
  {"id":"member.form.credit_cap","段":"members","名":"月上限点数","别名":["点数上限","AI 点数","月额度"],"说明":"成员抽屉里的每月点数上限（计量模式下才有）","类型":"字段","位置":"在成员抽屉里","入口":"member.add","锚":"member.add","写":true},
  {"id":"member.form.bizrole","段":"members","名":"业务角色","别名":["销售教练","教练","角色","销售","销售管理"],"说明":"成员抽屉里的业务角色","类型":"下拉","位置":"在成员抽屉里","入口":"member.add","锚":"member.add","写":true},
  {"id":"member.form.role","段":"members","名":"系统管理员","别名":["管理员","账号角色","设系统管理员"],"说明":"成员抽屉里的账号角色","类型":"下拉","位置":"在成员抽屉里","入口":"member.add","锚":"member.add","写":true},
  {"id":"member.form.password","段":"members","名":"重置密码","别名":["密码","初始密码"],"说明":"成员抽屉里设密码","类型":"字段","位置":"在成员抽屉里","入口":"member.add","锚":"member.add","写":true},
  {"id":"member.form.active","段":"members","名":"账号状态","别名":["停用","启用","离职"],"说明":"成员弹窗里的在职停用","类型":"开关","位置":"在「成员」弹窗里","入口":"member.add","锚":"member.add","写":true},
  {"id":"member.unbind_feishu","段":"members","名":"解绑飞书","别名":["飞书","解绑"],"说明":"解除成员飞书绑定","类型":"按钮","位置":"在成员抽屉里","入口":"member.add","锚":"member.add","企业版专属":true,"写":true},
  {"id":"project.roles","段":"project","名":"项目组员角色","别名":["组员角色","角色字典"],"说明":"拉人进项目组时选的角色","类型":"字典","锚":"project.roles"},
  {"id":"project.exc_types","段":"project","名":"异常类别","别名":["类别","异常","卡点类别"],"说明":"项目停住的类别","类型":"字典","锚":"project.exc_types"},
  {"id":"project.dict_tabs","段":"business","名":"选项类别","别名":["字典","分类"],"说明":"切换字典类别","类型":"选项","锚":"project.dict_tabs"},
  {"id":"project.assign_use","段":"business","名":"分配方式谁能用","别名":["分配方式"],"说明":"各分配方式谁能用","类型":"选项","锚":"project.assign_use"},
  {"id":"project.dict_new","段":"project","也在段":["business"],"名":"新增字典项","别名":["新增","新角色","新类别"],"说明":"加一个字典项","类型":"字段","锚":"project.dict_new"},
  {"id":"project.limit.switch","段":"project","名":"项目持有上限","别名":["持有上限","上限"],"说明":"开关项目持有上限","类型":"开关","锚":"project.limit.switch"},
  {"id":"project.limit.default","段":"project","名":"默认持有上限","别名":["默认上限","个数"],"说明":"每人默认能持有几个","类型":"字段","锚":"project.limit.default"},
  {"id":"project.limit.person","段":"project","名":"持有上限（按人）","别名":["个人上限","单独上限"],"说明":"给某人单独设上限","类型":"字段","锚":"project.limit.person"},
  {"id":"project.timeout.switch","段":"project","名":"超时回收","别名":["进程时限","超时","回收"],"说明":"开关超时回收","类型":"开关","锚":"project.timeout.switch"},
  {"id":"project.timeout.start","段":"project","名":"超时计时起算日","别名":["起算","计时"],"说明":"从哪天开始算超时","类型":"选项","锚":"project.timeout.start"},
  {"id":"project.timeout.days","段":"project","名":"超时天数","别名":["天数","进程时限"],"说明":"各进程超时天数","类型":"字段","锚":"project.timeout.days"},
  {"id":"project.timeout.warn","段":"project","名":"超时预警天数","别名":["预警","提前提醒"],"说明":"超时前几天提醒","类型":"字段","锚":"project.timeout.warn"},
  {"id":"project.advance.switch","段":"project","名":"节点推进","别名":["进程推进","推进","节点"],"说明":"开关节点推进","类型":"开关","锚":"project.advance.switch"},
  {"id":"project.advance.scope","段":"project","名":"节点推进管哪些项目","别名":["推进范围"],"说明":"节点推进管哪些项目","类型":"选项","锚":"project.advance.scope"},
  {"id":"project.advance.required","段":"project","名":"必填项","别名":["必填","节点必填"],"说明":"每个节点要填什么","类型":"下拉","锚":"project.advance.required"},
  {"id":"project.block_export","段":"project","名":"导出必填拦截记录","别名":["拦截","导出"],"说明":"导出近几天被拦记录","类型":"下拉","锚":"project.block_export"},
  {"id":"project.block_type","段":"project","名":"默认卡点类型","别名":["卡点","默认类型"],"说明":"新卡点默认类型","类型":"下拉","锚":"project.block_type"},
  {"id":"project.block_impact","段":"project","名":"默认影响","别名":["卡点","影响"],"说明":"新卡点默认影响","类型":"下拉","锚":"project.block_impact"},
  {"id":"project.block_roles.switch","段":"project","名":"卡点谁能用（开关）","别名":["卡点角色","谁能报卡点"],"说明":"各角色能否报卡点","类型":"开关","锚":"project.block_roles.switch"},
  {"id":"project.block_roles.scope","段":"project","名":"卡点谁能用（范围）","别名":["卡点范围"],"说明":"各角色报卡点的范围","类型":"选项","锚":"project.block_roles.scope"},
  {"id":"project.reason.rename","段":"project","名":"阻碍原因改名","别名":["阻碍原因","原因字典","回收原因"],"说明":"改阻碍原因名字","类型":"字段","锚":"project.reason.rename"},
  {"id":"project.reason.merge","段":"project","名":"阻碍原因合并","别名":["合并原因"],"说明":"把原因合并到另一个","类型":"下拉","锚":"project.reason.merge"},
  {"id":"project.reason.new","段":"project","名":"新增阻碍原因","别名":["新原因"],"说明":"加一个阻碍原因","类型":"字段","锚":"project.reason.new"},
  {"id":"project.commission.floor","段":"project","名":"底价提成比例","别名":["提成","底价"],"说明":"各档底价提成","类型":"字段","锚":"project.commission.floor"},
  {"id":"project.commission.premium","段":"project","名":"溢价提成比例","别名":["提成","溢价"],"说明":"各档溢价提成","类型":"字段","锚":"project.commission.premium"},
  {"id":"project.commission.find","段":"project","也在段":["rates"],"名":"提成按人找销售","别名":["按名字找","提成","按人"],"说明":"按名字找销售","类型":"字段","锚":"project.commission.find"},
  {"id":"project.commission.person_floor","段":"project","也在段":["rates"],"名":"提成（按人）底价","别名":["个人提成"],"说明":"按人设底价提成","类型":"字段","锚":"project.commission.person_floor"},
  {"id":"project.commission.person_premium","段":"project","也在段":["rates"],"名":"提成（按人）溢价","别名":["个人提成"],"说明":"按人设溢价提成","类型":"字段","锚":"project.commission.person_premium"},
  {"id":"project.commission.person_tier_on","段":"project","也在段":["rates"],"名":"提成（按人）溢价按金额分档","别名":["分档","溢价分档","累进","阶梯提成"],"说明":"溢价按金额分几档，每档一个比例","类型":"按钮","锚":"project.commission.person_tier_on"},
  {"id":"project.commission.person_tier_from","段":"project","也在段":["rates"],"名":"溢价分档的起点","别名":["分档","比底价多"],"说明":"比底价多多少元起算这一档","类型":"字段","锚":"project.commission.person_tier_from"},
  {"id":"project.commission.person_tier_rate","段":"project","也在段":["rates"],"名":"溢价分档的比例","别名":["分档","档位比例"],"说明":"这一档的溢价提成比例","类型":"字段","锚":"project.commission.person_tier_rate"},
  {"id":"project.commission.person_tier_add","段":"project","也在段":["rates"],"名":"加一档溢价","别名":["加一档"],"说明":"溢价分档再加一档","类型":"按钮","锚":"project.commission.person_tier_add"},
  {"id":"project.commission.person_tier_del","段":"project","也在段":["rates"],"名":"删一档溢价","别名":["删档"],"说明":"删掉一档溢价","类型":"按钮","锚":"project.commission.person_tier_del"},
  {"id":"project.commission.person_tier_off","段":"project","也在段":["rates"],"名":"溢价改回一个比例","别名":["不分档"],"说明":"溢价不分档，改回一个比例","类型":"按钮","锚":"project.commission.person_tier_off"},
  {"id":"project.commission.person_tier_calc","段":"project","也在段":["rates"],"名":"溢价分档算例","别名":["算例"],"说明":"填一个溢价金额试算提成","类型":"字段","锚":"project.commission.person_tier_calc"},
  {"id":"project.commission.person_basis","段":"project","也在段":["rates"],"名":"提成（按人）结算口径","别名":["结算口径","按结算底价","按结算金额","按公式"],"说明":"每人选按结算底价、按结算金额还是按公式结算提成（要「每人选结算口径」开关开着）","类型":"字段","锚":"project.commission.person_basis"},
  {"id":"project.commission.person_amount","段":"project","也在段":["rates"],"名":"提成（按人）结算金额比例","别名":["结算金额比例","整单比例"],"说明":"选了按结算金额的人，成交金额乘这个比例","类型":"字段","锚":"project.commission.person_amount"},
  {"id":"project.commission.person_formula_item","段":"project","也在段":["rates"],"名":"公式里的一项","别名":["自定义公式","提成公式"],"说明":"公式这一格算哪个金额：结算金额、结算底价、合同金额、可开票金额、居间费或费用项","类型":"字段","锚":"project.commission.person_formula_item"},
  {"id":"project.commission.person_formula_op","段":"project","也在段":["rates"],"名":"公式里加还是减","别名":["提成公式"],"说明":"这一项是加上还是减掉","类型":"字段","锚":"project.commission.person_formula_op"},
  {"id":"project.commission.person_formula_rate","段":"project","也在段":["rates"],"名":"公式这一行的比例","别名":["提成公式"],"说明":"这一行金额乘的比例","类型":"字段","锚":"project.commission.person_formula_rate"},
  {"id":"project.commission.person_formula_add","段":"project","也在段":["rates"],"名":"公式加一项或一行","别名":["提成公式"],"说明":"公式里再加减一项，或再加一行","类型":"按钮","锚":"project.commission.person_formula_add"},
  {"id":"project.commission.person_formula_del","段":"project","也在段":["rates"],"名":"公式删一项或一行","别名":["提成公式"],"说明":"删掉公式里的一项或一行","类型":"按钮","锚":"project.commission.person_formula_del"},
  {"id":"project.commission.person_formula_tpl","段":"project","也在段":["rates"],"名":"公式模板","别名":["底价加溢价","清空重拼"],"说明":"套用「底价 + 溢价」，或清空重拼","类型":"按钮","锚":"project.commission.person_formula_tpl"},
  {"id":"project.commission.person_formula_copy","段":"project","也在段":["rates"],"名":"复制某人的公式","别名":["抄公式"],"说明":"把另一个人的公式抄过来改，之后互不影响","类型":"字段","锚":"project.commission.person_formula_copy"},
  {"id":"project.commission.person_formula_limit","段":"project","也在段":["rates"],"名":"最低提成、最高提成","别名":["保底","封顶"],"说明":"公式算出来的提成最低、最高多少","类型":"字段","锚":"project.commission.person_formula_limit"},
  {"id":"project.commission.person_formula_trial","段":"project","也在段":["rates"],"名":"公式试算","别名":["试算","算例"],"说明":"拿他名下的项目看公式算出多少提成，看过才能保存","类型":"字段","锚":"project.commission.person_formula_trial"},
  {"id":"project.commission.person_formula_save","段":"project","也在段":["rates"],"名":"保存提成公式","别名":["自定义公式"],"说明":"试算出结果后保存这个人的提成公式","类型":"按钮","锚":"project.commission.person_formula_save"},
  {"id":"project.multi_pool","段":"project","名":"多项目客户的公海走法","别名":["多项目","公海走法"],"说明":"多项目客户怎么进公海","类型":"卡片","锚":"project.multi_pool"},
  {"id":"project.stage.push","段":"project","名":"往前推权限","别名":["推进权限","谁能推"],"说明":"谁能把项目往前推","类型":"选项","锚":"project.stage.push"},
  {"id":"project.stage.talk","段":"project","名":"前两个进程要沟通","别名":["沟通","必须沟通"],"说明":"前两个进程是否要沟通","类型":"开关","锚":"project.stage.talk"},
  {"id":"project.stage.hide_nurture","段":"project","名":"隐藏潜客培育","别名":["潜客培育","线索验证","暂不分配","待认领"],"说明":"潜客培育并入线索验证、不单列","类型":"开关","锚":"project.stage.hide_nurture"},
  {"id":"license.info","段":"license","名":"授权信息","别名":["授权","席位","有效期","版本","功能","试验田"],"说明":"看授权类型、席位、有效期和启用的功能","类型":"卡片","锚":"license.info"},
  {"id":"project.stage.days","段":"project","名":"补全期天数","别名":["补全期"],"说明":"补全期多少天","类型":"字段","锚":"project.stage.days"},
  {"id":"project.stage.label","段":"project","名":"阶段标签","别名":["阶段名"],"说明":"阶段的名称","类型":"字段","锚":"project.stage.label"},
  {"id":"recycle.switch","段":"recycle","名":"客户回收","别名":["回收","沉睡待定","即将回收","公海","三态"],"说明":"开关客户回收","类型":"开关","锚":"recycle.switch"},
  {"id":"recycle.days","段":"recycle","名":"回收天数","别名":["沉睡","即将回收","天数"],"说明":"各阶段天数","类型":"字段","锚":"recycle.days"},
  {"id":"recycle.label","段":"recycle","名":"占位词","别名":["加标签","占位"],"说明":"占位词","类型":"字段","锚":"recycle.label"},
  {"id":"recycle.onsite_owner","段":"recycle","名":"驻场暂缓负责人","别名":["驻场","暂缓"],"说明":"选暂缓的负责人","类型":"下拉","锚":"recycle.onsite_owner"},
  {"id":"recycle.onsite_date","段":"recycle","名":"驻场暂缓开始日期","别名":["驻场","开始日期"],"说明":"暂缓从哪天开始","类型":"字段","锚":"recycle.onsite_date"},
  {"id":"quota.person","段":"quota","名":"每月配额","别名":["线索配额","分配","配额"],"说明":"给下属设每月分几条线索","类型":"字段","锚":"quota.person","需能力":["lead-quota"]},
  {"id":"quota.recycle_cap.overdue","段":"quota","名":"超时转走每月上限","别名":["回收次数上限","回收上限","超时转走","回收"],"说明":"每人每月被超时转走几次后暂停接收新客户，留空不限","类型":"字段","锚":"quota.recycle_cap.overdue","也在段":["assign"]},
  {"id":"quota.recycle_cap.sleep","段":"quota","名":"沉睡进公海每月上限","别名":["回收次数上限","回收上限","沉睡","公海","回收"],"说明":"每人每月被沉睡收回进公海几次后暂停接收新客户，留空不限","类型":"字段","锚":"quota.recycle_cap.sleep","也在段":["assign"]},
  {"id":"quota.recycle_cap.self_claim","段":"quota","名":"暂停期间可自己去公海领","别名":["回收次数上限","自领","公海"],"说明":"回收次数满了暂停后，是否允许自己去公海领客户","类型":"开关","锚":"quota.recycle_cap.self_claim","也在段":["assign"]},
  {"id":"assign.auto","段":"assign","名":"参与自动分配","别名":["暂停","恢复","自动分配","参与"],"说明":"暂停或恢复销售参与自动分配","类型":"选项","锚":"assign.auto"},
  {"id":"assign.search","段":"assign","名":"参与名单搜姓名","别名":["参与名单","姓名","分配"],"说明":"在参与名单里按姓名找人","类型":"字段","锚":"assign.search","也在段":["quota"]},
  {"id":"assign.line","段":"assign","名":"参与名单按业务线看","别名":["参与名单","内贸","外贸","业务线"],"说明":"只看某条业务线的人","类型":"选项","锚":"assign.line","也在段":["quota"]},
  {"id":"assign.state","段":"assign","名":"参与名单按参与状态看","别名":["参与名单","参与","暂停","禁止"],"说明":"只看允许、暂停或禁止的人","类型":"选项","锚":"assign.state","也在段":["quota"]},
  {"id":"imports.table","段":"imports","名":"导入批次","别名":["导入","撤销","撤回导入"],"说明":"每次导入一批，整批可撤销","类型":"表格","锚":"imports.table"},
  {"id":"imports.search","段":"imports","名":"导入记录搜索","别名":["按文件名搜","导入人"],"说明":"按文件名、导入人搜","类型":"字段","锚":"imports.search"},
  {"id":"enterprise.batches","段":"enterprise","名":"导入批次","别名":["试跑","撤回","恢复","导入"],"说明":"企业版导入批次","类型":"表格","锚":"enterprise.batches"},
  {"id":"enterprise.source","段":"enterprise","名":"导入来源","别名":["飞书","钉钉","Excel"],"说明":"从哪来","类型":"表格","锚":"enterprise.source"},
  {"id":"enterprise.snapshot","段":"enterprise","名":"切换快照","别名":["快照","同步"],"说明":"切换数据快照","类型":"表格","锚":"enterprise.snapshot"},
  {"id":"enterprise.map_switch","段":"enterprise","名":"导入字段采用","别名":["映射","采用"],"说明":"字段映射开关","类型":"开关","锚":"enterprise.map_switch"},
  {"id":"enterprise.map_select","段":"enterprise","名":"导入字段对应","别名":["映射","对应列"],"说明":"字段对应哪一列","类型":"下拉","锚":"enterprise.map_select"},
  {"id":"enterprise.report","段":"enterprise","名":"导入报告","别名":["报告","试跑","问题"],"说明":"导入报告里的各项","类型":"表格","锚":"seg.enterprise"},
  {"id":"enterprise.feishu","段":"enterprise","名":"飞书多维表格连接","别名":["飞书","连接","测试并保存"],"说明":"连飞书多维表格","类型":"字段","锚":"enterprise.feishu","企业版专属":true},
  {"id":"enterprise.feishu_table","段":"enterprise","名":"飞书数据表对应","别名":["飞书","数据表"],"说明":"选对应的表","类型":"下拉","锚":"enterprise.feishu_table","企业版专属":true},
  {"id":"trash.table","段":"trash","名":"回收站","别名":["恢复","彻底删除","删了的"],"说明":"30 天内能恢复","类型":"表格","锚":"trash.table"},
  {"id":"trash.type","段":"trash","名":"回收站类型","别名":["回收站筛选"],"说明":"按类型筛回收站","类型":"下拉","锚":"trash.type"},
  {"id":"trash.search","段":"trash","名":"回收站搜索","别名":["找删掉的"],"说明":"按名称搜回收站","类型":"字段","锚":"trash.search"},
  {"id":"exports.table","段":"exports","名":"导出记录","别名":["导出","谁导出"],"说明":"最近 200 次导出","类型":"表格","锚":"exports.table"},
  {"id":"merges.range","段":"merges","名":"合并时间范围","别名":["合并","时间"],"说明":"按时间筛合并台账","类型":"字段","锚":"merges.range"},
  {"id":"merges.type","段":"merges","名":"合并类型","别名":["按类型筛","项目合并","公海合并"],"说明":"按类型筛","类型":"下拉","锚":"merges.type"},
  {"id":"merges.search","段":"merges","名":"合并台账搜索","别名":["搜客户名","确认人","原负责人"],"说明":"搜台账","类型":"字段","锚":"merges.search"},
  {"id":"merges.table","段":"merges","名":"合并台账","别名":["撤回","开票","对账","撤回路径"],"说明":"项目合并台账","类型":"表格","锚":"merges.table"},
  {"id":"attach-usage.dept","段":"attach-usage","名":"附件占比 按部门","别名":["附件","占比","体积","存储"],"说明":"附件按部门汇总","类型":"表格","锚":"attach-usage.dept","企业版专属":true},
  {"id":"attach-usage.type","段":"attach-usage","名":"附件占比 按文件类型","别名":["附件","占比","体积","存储"],"说明":"附件按文件类型汇总","类型":"表格","锚":"attach-usage.type","企业版专属":true},
  {"id":"attach-usage.person","段":"attach-usage","名":"附件占比 按人","别名":["附件","占比","体积","存储"],"说明":"附件按人汇总","类型":"表格","锚":"attach-usage.person","企业版专属":true},
  {"id":"feature-usage.table","段":"feature-usage","名":"功能使用情况","别名":["功能使用","使用统计","使用情况","没人用","用了几次"],"说明":"每个功能每周几个人用、用了几次","类型":"表格","锚":"feature-usage.table","企业版专属":true},
  {"id":"feature-usage.weeks","段":"feature-usage","名":"功能使用情况 看几周","别名":["功能使用","使用统计","使用情况","没人用","用了几次"],"说明":"选最近几周","类型":"下拉","锚":"feature-usage.weeks","企业版专属":true},
  {"id":"feature-usage.status","段":"feature-usage","名":"功能使用情况 按状态筛","别名":["功能使用","使用统计","使用情况","没人用","用了几次"],"说明":"只看在用、没人用或没打开的","类型":"下拉","锚":"feature-usage.status","企业版专属":true},
  {"id":"merges.col.revert","段":"merges","名":"撤回路径列","别名":["撤回"],"说明":"台账里的撤回路径","类型":"表格列","入口":"merges.table","锚":"merges.table"},
  {"id":"audit.table","段":"audit","名":"操作日志","别名":["日志","谁改了","教练主题","点评录音"],"说明":"谁在什么时候改了什么","类型":"表格","锚":"seg.audit"},
  {"id":"audit.row.detail","段":"audit","名":"操作日志 详情","别名":["展开","明细"],"说明":"手机上点开某条日志看改了什么","类型":"按钮","锚":"seg.audit"},
  {"id":"audit.cust.input","段":"audit","名":"操作日志 客户编号","别名":["按客户查","客户编号","批量操作","批次号"],"说明":"输入客户编号，查碰过这位客户的所有操作（含批量）","类型":"字段","锚":"audit.cust.input","企业版专属":true},
  {"id":"audit.cust.btn","段":"audit","名":"操作日志 查这位客户","别名":["按客户查","客户编号"],"说明":"按客户编号查操作记录","类型":"按钮","锚":"audit.cust.btn","企业版专属":true},
  {"id":"audit.cust.table","段":"audit","名":"操作日志 客户的操作记录","别名":["按客户查","批次号","批量操作"],"说明":"这位客户的操作记录（时间、操作人、动作、批次号）","类型":"表格","锚":"audit.cust.table","企业版专属":true},
  {"id":"audit.fee.more","段":"audit","名":"操作日志 加载更早的","别名":["费用字段改动","更早","翻页"],"说明":"费用字段改动翻到页数上限后，继续往前加载更早的记录","类型":"按钮","锚":"audit.fee.more","企业版专属":true},
  {"id":"blocks.table","段":"blocks","名":"必填拦截记录","别名":["拦截","被拦","必填"],"说明":"被缺必填拦下的记录","类型":"表格","锚":"blocks.table"},
  {"id":"perm.list","段":"perm","名":"我能做什么","别名":["权限","能做和不能做"],"说明":"按身份列出能做的事","类型":"段","锚":"seg.perm"},
  {"id":"rules.list","段":"rules","名":"全公司规则","别名":["公海","回收天数","持有上限","进程时限","字段权限","市场部门"],"说明":"只能看的公司规则","类型":"段","锚":"seg.rules"},
  {"id":"project.dict_rename","段":"project","也在段":["business"],"名":"字典项改名","别名":["改名","角色改名","类别改名"],"说明":"给字典项改名字","类型":"字段","锚":"project.dict_rename"},
  {"id":"enterprise.rep.col_target","段":"enterprise","名":"列落到我们的哪一项","别名":["落到我们的","列对应"],"说明":"导入报告里的下拉","类型":"下拉","锚":"enterprise.rep.col_target"},
  {"id":"enterprise.rep.files","段":"enterprise","名":"报告里的文件","别名":["文件"],"说明":"导入报告里的表格","类型":"表格","锚":"enterprise.rep.files"},
  {"id":"enterprise.rep.file_kind","段":"enterprise","名":"文件是哪一类","别名":["是哪一类","文件类别"],"说明":"导入报告里的下拉","类型":"下拉","锚":"enterprise.rep.file_kind"},
  {"id":"enterprise.rep.sheets","段":"enterprise","名":"报告里的数据表","别名":["数据表"],"说明":"导入报告里的表格","类型":"表格","锚":"enterprise.rep.sheets"},
  {"id":"enterprise.rep.preview","段":"enterprise","名":"报告里的预演结果","别名":["预演","试跑结果"],"说明":"导入报告里的表格","类型":"表格","锚":"enterprise.rep.preview"},
  {"id":"enterprise.rep.issues","段":"enterprise","名":"报告里的问题","别名":["问题","试跑问题"],"说明":"导入报告里的表格","类型":"表格","锚":"enterprise.rep.issues"},
  {"id":"enterprise.rep.values","段":"enterprise","名":"值怎么换","别名":["阶段状态值","值映射"],"说明":"导入报告里的表格","类型":"表格","锚":"enterprise.rep.values"},
  {"id":"enterprise.rep.value_to","段":"enterprise","名":"值换成我们的","别名":["换成我们的"],"说明":"导入报告里的下拉","类型":"下拉","锚":"enterprise.rep.value_to"},
  {"id":"enterprise.rep.no_ai_clean","段":"enterprise","名":"整块不采用 AI 认的","别名":["不采用AI清洗"],"说明":"导入报告里的开关","类型":"开关","锚":"enterprise.rep.no_ai_clean"},
  {"id":"enterprise.rep.formats","段":"enterprise","名":"格式认作","别名":["格式"],"说明":"导入报告里的表格","类型":"表格","锚":"enterprise.rep.formats"},
  {"id":"enterprise.rep.format_as","段":"enterprise","名":"格式认作的写法","别名":["认作"],"说明":"导入报告里的字段","类型":"字段","锚":"enterprise.rep.format_as"},
  {"id":"enterprise.rep.same_firm","段":"enterprise","名":"是不是同一家","别名":["同一家","重复客户"],"说明":"导入报告里的表格","类型":"表格","锚":"enterprise.rep.same_firm"},
  {"id":"enterprise.rep.same_firm_pick","段":"enterprise","名":"同一家的取舍","别名":["是不是同一家"],"说明":"导入报告里的下拉","类型":"下拉","锚":"enterprise.rep.same_firm_pick"},
  {"id":"enterprise.rep.default_owner","段":"enterprise","名":"空着、对不上的落到谁名下","别名":["默认负责人","落到"],"说明":"导入报告里的下拉","类型":"下拉","锚":"enterprise.rep.default_owner"},
  {"id":"enterprise.rep.owners","段":"enterprise","名":"负责人对应","别名":["负责人"],"说明":"导入报告里的表格","类型":"表格","锚":"enterprise.rep.owners"},
  {"id":"enterprise.rep.owner_pick","段":"enterprise","名":"负责人对到的成员","别名":["对到成员"],"说明":"导入报告里的下拉","类型":"下拉","锚":"enterprise.rep.owner_pick"},
  {"id":"enterprise.rep.upload_sheet","段":"enterprise","名":"传回填好的对照表","别名":["对照表","上传对照表"],"说明":"导入报告里的上传","类型":"上传","锚":"enterprise.rep.upload_sheet"},
  {"id":"enterprise.rep.line","段":"enterprise","名":"新建客户项目归哪条业务线","别名":["业务线","内贸","外贸"],"说明":"导入报告里的选项","类型":"选项","锚":"enterprise.rep.line"},
  {"id":"enterprise.upload","段":"enterprise","名":"Excel 上传","别名":["上传","导入文件","Excel 上传","Excel"],"说明":"拖入或选择 Excel 文件导入","类型":"上传","锚":"enterprise.upload"},
  {"id":"ai.act.aisettingstab1","段":"ai","名":"保存","别名":[],"说明":"「保存」按钮","类型":"按钮","锚":"ai.act.aisettingstab1"},
  {"id":"ai.act.aisettingstab2","段":"ai","名":"删掉这把 Key","别名":[],"说明":"「删掉这把 Key」按钮","类型":"按钮","锚":"ai.act.aisettingstab2"},
  {"id":"ai.act.aisettingstab3","段":"ai","名":"关掉接入","别名":[],"说明":"「关掉接入」按钮","类型":"按钮","锚":"ai.act.aisettingstab3"},
  {"id":"ai.act.aisettingstab4","段":"ai","名":"生成接入令牌","别名":[],"说明":"「生成接入令牌」按钮","类型":"按钮","锚":"ai.act.aisettingstab4"},
  {"id":"ai.mcp.who","段":"ai","名":"谁能接外部 AI 工具","别名":["开通","MCP","勾人"],"说明":"勾上的人才能生成自己的钥匙","类型":"选项","锚":"ai.mcp.who","企业版专属":true},
  {"id":"ai.act.mcprevoke","段":"ai","名":"撤销钥匙","别名":[],"说明":"「撤销钥匙」按钮","类型":"按钮","锚":"ai.act.mcprevoke","企业版专属":true},
  {"id":"profile.act.mcpmake","段":"profile","名":"生成钥匙","别名":[],"说明":"「生成钥匙」按钮","类型":"按钮","锚":"profile.act.mcpmake","企业版专属":true},
  {"id":"profile.act.mcpremake","段":"profile","名":"重新生成","别名":[],"说明":"「重新生成」按钮","类型":"按钮","锚":"profile.act.mcpremake","企业版专属":true},
  {"id":"profile.act.mcprevoke","段":"profile","名":"撤销钥匙","别名":[],"说明":"「撤销钥匙」按钮","类型":"按钮","锚":"profile.act.mcprevoke","企业版专属":true},
  {"id":"profile.act.mcphide","段":"profile","名":"记好了，收起","别名":[],"说明":"「记好了，收起」按钮","类型":"按钮","锚":"profile.act.mcphide","企业版专属":true},
  {"id":"business.act.businesssettingstab1","段":"business","名":"放弃","别名":[],"说明":"「放弃」按钮","类型":"按钮","锚":"business.act.businesssettingstab1"},
  {"id":"business.act.businesssettingstab2","段":"business","名":"恢复默认","别名":[],"说明":"「恢复默认」按钮","类型":"按钮","锚":"business.act.businesssettingstab2"},
  {"id":"enterprise.act.enterpriseimportreport1","段":"enterprise","名":"下载对照表","别名":[],"说明":"「下载对照表」按钮","类型":"按钮","锚":"enterprise.act.enterpriseimportreport1"},
  {"id":"enterprise.act.enterpriseimportreport2","段":"enterprise","名":"传回填好的对照表","别名":[],"说明":"「传回填好的对照表」按钮","类型":"按钮","锚":"enterprise.act.enterpriseimportreport2"},
  {"id":"enterprise.act.enterpriseimportreport3","段":"enterprise","名":"确认，正式导入","别名":[],"说明":"「确认，正式导入」按钮","类型":"按钮","锚":"enterprise.act.enterpriseimportreport3"},
  {"id":"enterprise.act.enterpriseimporttab1","段":"enterprise","名":"重试","别名":[],"说明":"「重试」按钮","类型":"按钮","锚":"enterprise.act.enterpriseimporttab1"},
  {"id":"enterprise.act.enterpriseimporttab2","段":"enterprise","名":"看报告","别名":[],"说明":"「看报告」按钮","类型":"按钮","锚":"enterprise.act.enterpriseimporttab2"},
  {"id":"enterprise.act.enterpriseimporttab3","段":"enterprise","名":"接着导入","别名":[],"说明":"「接着导入」按钮","类型":"按钮","锚":"enterprise.act.enterpriseimporttab3"},
  {"id":"enterprise.act.enterpriseimporttab4","段":"enterprise","名":"报告","别名":[],"说明":"「报告」按钮","类型":"按钮","锚":"enterprise.act.enterpriseimporttab4"},
  {"id":"enterprise.act.enterpriseimporttab5","段":"enterprise","名":"接着撤回","别名":[],"说明":"「接着撤回」按钮","类型":"按钮","锚":"enterprise.act.enterpriseimporttab5"},
  {"id":"enterprise.act.enterpriseimporttab6","段":"enterprise","名":"接着恢复","别名":[],"说明":"「接着恢复」按钮","类型":"按钮","锚":"enterprise.act.enterpriseimporttab6"},
  {"id":"enterprise.act.enterpriseimporttab7","段":"enterprise","名":"← 返回","别名":[],"说明":"「← 返回」按钮","类型":"按钮","锚":"enterprise.act.enterpriseimporttab7"},
  {"id":"enterprise.act.enterpriseimporttab8","段":"enterprise","名":"读文件、认列、清洗中…","别名":[],"说明":"「读文件、认列、清洗中…」按钮","类型":"按钮","锚":"enterprise.act.enterpriseimporttab8"},
  {"id":"enterprise.act.enterpriseimporttab9","段":"enterprise","名":"采用原系统","别名":[],"说明":"「采用原系统」按钮","类型":"按钮","锚":"enterprise.act.enterpriseimporttab9"},
  {"id":"enterprise.act.enterpriseimporttab10","段":"enterprise","名":"保留我们","别名":[],"说明":"「保留我们」按钮","类型":"按钮","锚":"enterprise.act.enterpriseimporttab10"},
  {"id":"enterprise.act.enterpriseimporttab11","段":"enterprise","名":"出错","别名":[],"说明":"「出错」按钮","类型":"按钮","锚":"enterprise.act.enterpriseimporttab11"},
  {"id":"enterprise.act.enterpriseimporttab12","段":"enterprise","名":"行内操作","别名":[],"说明":"「操作」按钮","类型":"按钮","锚":"enterprise.act.enterpriseimporttab12"},
  {"id":"enterprise.act.enterpriseimporttab13","段":"enterprise","名":"下载","别名":[],"说明":"「下载」按钮","类型":"按钮","锚":"enterprise.act.enterpriseimporttab13"},
  {"id":"org.act.feishuconnectcard1","段":"org","名":"测试并保存","别名":[],"说明":"「测试并保存」按钮","类型":"按钮","锚":"org.act.feishuconnectcard1","企业版专属":true},
  {"id":"org.act.feishuconnectcard2","段":"org","名":"保存对照","别名":[],"说明":"「保存对照」按钮","类型":"按钮","锚":"org.act.feishuconnectcard2","企业版专属":true},
  {"id":"org.act.historyfromrow1","段":"org","名":"保存","别名":[],"说明":"「保存」按钮","类型":"按钮","锚":"org.act.historyfromrow1"},
  {"id":"org.act.historyfromrow2","段":"org","名":"改成不启用","别名":[],"说明":"「改成不启用」按钮","类型":"按钮","锚":"org.act.historyfromrow2"},
  {"id":"org.stats_start","段":"org","名":"数据核算起始时间","别名":["统计","数据统计","起算","起算日","统计起算日","数据页","留存"],"说明":"启用后所有统计一律从这个时间算起","类型":"字段","锚":"org.stats_start"},
  {"id":"org.act.statsstartrow1","段":"org","名":"保存","别名":[],"说明":"「保存」按钮","类型":"按钮","锚":"org.act.statsstartrow1"},
  {"id":"org.act.statsstartrow2","段":"org","名":"改成不启用","别名":[],"说明":"「改成不启用」按钮","类型":"按钮","锚":"org.act.statsstartrow2"},
  {"id":"org.act.statsstartrow3","段":"org","名":"试算","别名":[],"说明":"「试算」按钮","类型":"按钮","锚":"org.act.statsstartrow3"},
  {"id":"business.act.holidaycard1","段":"business","名":"加入","别名":[],"说明":"「加入」按钮","类型":"按钮","锚":"business.act.holidaycard1","也在段":["rules"],"企业版专属":true},
  {"id":"business.act.holidaycard2","段":"business","名":"删除","别名":[],"说明":"「删除」按钮","类型":"按钮","锚":"business.act.holidaycard2","也在段":["rules"],"企业版专属":true},
  {"id":"business.act.holidaycard3","段":"business","名":"放弃修改","别名":[],"说明":"「放弃修改」按钮","类型":"按钮","锚":"business.act.holidaycard3","也在段":["rules"],"企业版专属":true},
  {"id":"rules.act.identitytabs1","段":"rules","名":"找总管理开通","别名":[],"说明":"「找总管理开通」按钮","类型":"按钮","锚":"rules.act.identitytabs1"},
  {"id":"imports.act.importstab1","段":"imports","名":"再读一次","别名":[],"说明":"「再读一次」按钮","类型":"按钮","锚":"imports.act.importstab1"},
  {"id":"quota.act.leadassigncard1","段":"quota","名":"恢复","别名":[],"说明":"「恢复」按钮","类型":"按钮","锚":"quota.act.leadassigncard1","也在段":["assign"]},
  {"id":"quota.act.leadassigncard2","段":"quota","名":"保存","别名":[],"说明":"保存回收次数上限","类型":"按钮","锚":"quota.act.leadassigncard2","也在段":["assign"]},
  {"id":"org.act.linedeptcard1","段":"org","名":"放弃修改","别名":[],"说明":"「放弃修改」按钮","类型":"按钮","锚":"org.act.linedeptcard1"},
  {"id":"members.act.memberstab1","段":"members","名":"办离职","别名":[],"说明":"「办离职」按钮","类型":"按钮","锚":"members.act.memberstab1","写":true},
  {"id":"members.act.memberstab2","段":"members","名":"编辑","别名":[],"说明":"「编辑」按钮","类型":"按钮","锚":"members.act.memberstab2","写":true},
  {"id":"members.act.memberstab3","段":"members","名":"停用","别名":[],"说明":"「停用」按钮","类型":"按钮","锚":"members.act.memberstab3","写":true},
  {"id":"members.act.memberstab4","段":"members","名":"恢复","别名":[],"说明":"「恢复」按钮","类型":"按钮","锚":"members.act.memberstab4","写":true},
  {"id":"merges.act.mergeledgertab1","段":"merges","名":"导出","别名":[],"说明":"「导出」按钮","类型":"按钮","锚":"merges.act.mergeledgertab1"},
  {"id":"merges.act.mergeledgertab2","段":"merges","名":"重试","别名":[],"说明":"「重试」按钮","类型":"按钮","锚":"merges.act.mergeledgertab2"},
  {"id":"org.act.orgsynccard1","段":"org","名":"保存凭据","别名":[],"说明":"「保存凭据」按钮","类型":"按钮","锚":"org.act.orgsynccard1","企业版专属":true},
  {"id":"org.act.orgtab1","段":"org","名":"放弃修改","别名":[],"说明":"「放弃修改」按钮","类型":"按钮","锚":"org.act.orgtab1"},
  {"id":"org.act.orgtab2","段":"org","名":"用推荐表","别名":[],"说明":"「用推荐表」按钮","类型":"按钮","锚":"org.act.orgtab2"},
  {"id":"org.act.orgtab3","段":"members","名":"加子部门","别名":[],"说明":"部门右边「⋯」里的「加子部门」","类型":"按钮","位置":"在部门的「⋯」菜单里","入口":"org.dept.more","锚":"org.dept.more"},
  {"id":"org.act.orgtab4","段":"members","名":"改","别名":["改名","换上级"],"说明":"部门右边「⋯」里的「改名、换上级」","类型":"按钮","位置":"在部门的「⋯」菜单里","入口":"org.dept.more","锚":"org.dept.more"},
  {"id":"org.act.orgtab5","段":"members","名":"取消","别名":[],"说明":"「取消」按钮","类型":"按钮","锚":"org.act.orgtab5"},
  {"id":"business.act.savebar","段":"business","名":"保存改动","别名":["放弃改动","单独保存"],"说明":"页面底部浮条里保存、放弃没保存的改动","类型":"按钮","锚":"business.act.savebar"},
  {"id":"org.act.orgtab6","段":"members","名":"建部门","别名":[],"说明":"部门树底「新部门」点开后的「建部门」","类型":"按钮","位置":"点部门树底的「新部门」后","入口":"org.dept.new","锚":"org.dept.new"},
  {"id":"password.act.passwordtab1","段":"password","名":"退出","别名":[],"说明":"「退出」按钮","类型":"按钮","锚":"password.act.passwordtab1"},
  {"id":"project.act.projectsettingstab1","段":"business","名":"还原","别名":[],"说明":"「还原」按钮","类型":"按钮","锚":"project.act.projectsettingstab1"},
  {"id":"project.act.projectsettingstab2","段":"project","名":"保存","别名":[],"说明":"「保存」按钮","类型":"按钮","锚":"project.act.projectsettingstab2"},
  {"id":"project.act.projectsettingstab3","段":"project","名":"取消","别名":[],"说明":"「取消」按钮","类型":"按钮","锚":"project.act.projectsettingstab3"},
  {"id":"project.act.projectsettingstab4","段":"project","名":"改名","别名":[],"说明":"「改名」按钮","类型":"按钮","锚":"project.act.projectsettingstab4"},
  {"id":"project.act.projectsettingstab5","段":"project","名":"启用","别名":[],"说明":"「启用」按钮","类型":"按钮","锚":"project.act.projectsettingstab5"},
  {"id":"project.act.projectsettingstab6","段":"project","名":"加上","别名":[],"说明":"「加上」按钮","类型":"按钮","锚":"project.act.projectsettingstab6"},
  {"id":"project.act.projectsettingstab7","段":"project","名":"用建议清单","别名":[],"说明":"「用建议清单」按钮","类型":"按钮","锚":"project.act.projectsettingstab7"},
  {"id":"project.act.projectsettingstab8","段":"project","名":"导出","别名":[],"说明":"「导出」按钮","类型":"按钮","锚":"project.act.projectsettingstab8"},
  {"id":"project.act.projectsettingstab9","段":"project","名":"撤销修改","别名":[],"说明":"「撤销修改」按钮","类型":"按钮","锚":"project.act.projectsettingstab9"},
  {"id":"project.act.projectsettingstab10","段":"project","名":"停用","别名":[],"说明":"「停用」按钮","类型":"按钮","锚":"project.act.projectsettingstab10"},
  {"id":"project.act.projectsettingstab11","段":"project","名":"合并到…","别名":[],"说明":"「合并到…」按钮","类型":"按钮","锚":"project.act.projectsettingstab11"},
  {"id":"project.act.projectsettingstab12","段":"project","名":"行内操作","别名":[],"说明":"「操作」按钮","类型":"按钮","锚":"project.act.projectsettingstab12"},
  {"id":"project.act.projectsettingstab13","段":"project","名":"添加","别名":[],"说明":"「添加」按钮","类型":"按钮","锚":"project.act.projectsettingstab13"},
  {"id":"project.act.projectsettingstab14","段":"project","名":"撤销改动","别名":[],"说明":"「撤销改动」按钮","类型":"按钮","锚":"project.act.projectsettingstab14"},
  {"id":"recycle.act.recycletab1","段":"recycle","名":"放弃","别名":[],"说明":"「放弃」按钮","类型":"按钮","锚":"recycle.act.recycletab1"},
  {"id":"recycle.act.timeoutdrop","段":"recycle","名":"放弃","别名":[],"说明":"「放弃」按钮（项目超时回收）","类型":"按钮","锚":"recycle.act.timeoutdrop"},
  {"id":"recycle.act.recycletab2","段":"recycle","名":"保存","别名":[],"说明":"「保存」按钮","类型":"按钮","锚":"recycle.act.recycletab2"},
  {"id":"recycle.act.recycletab3","段":"recycle","名":"添加","别名":[],"说明":"「添加」按钮","类型":"按钮","锚":"recycle.act.recycletab3"},
  {"id":"recycle.act.recycletab4","段":"recycle","名":"续 14 天","别名":[],"说明":"「续 14 天」按钮","类型":"按钮","锚":"recycle.act.recycletab4"},
  {"id":"recycle.act.recycletab5","段":"recycle","名":"排上 14 天暂缓","别名":[],"说明":"「排上 14 天暂缓」按钮","类型":"按钮","锚":"recycle.act.recycletab5"},
  {"id":"project.act.reverttrial1","段":"project","名":"收起名单","别名":[],"说明":"「收起名单」按钮","类型":"按钮","锚":"project.act.reverttrial1"},
  {"id":"project.act.reverttrial2","段":"project","名":"改回上一版","别名":[],"说明":"「改回上一版」按钮","类型":"按钮","锚":"project.act.reverttrial2"},
  {"id":"trash.act.trashtab1","段":"trash","名":"再读一次","别名":[],"说明":"「再读一次」按钮","类型":"按钮","锚":"trash.act.trashtab1"},
  {"id":"trash.act.trashtab2","段":"trash","名":"恢复","别名":[],"说明":"「恢复」按钮","类型":"按钮","锚":"trash.act.trashtab2"},
  {"id":"trash.act.trashtab3","段":"trash","名":"彻底删除","别名":[],"说明":"「彻底删除」按钮","类型":"按钮","锚":"trash.act.trashtab3"},
  {"id":"enterprise.rep.cols","段":"enterprise","名":"报告里的列对应","别名":["列对应","表头对应","认列"],"说明":"导入报告里每一列落到哪一项","类型":"表格","锚":"enterprise.rep.cols"},
];

/** 注册表「新位置」字段：按 settings-groups 的段 → 组 / 新段一次切换（单 2a），词表回归按它断言 */
/**
 * 开关表（switch-table）每个开关对应注册表里哪一项（1213A，E-957 / E-974 / E-1026「设置页搜索全覆盖」）。
 * 组织规则里那几条（org.rule.<键>）不用写，按开关键自动对；别的在这里写一行。新加开关两头都没对上 = tests/settings-search-coverage.test.ts 红。
 * 对上之后，开关表里的「名 + 搜索别名」自动并进那一项的别名（开关搜索词）：员工在开关总览里能搜到的词，设置页搜索和顶部搜索也搜得到，不用抄两份。
 */
const 开关对应项: Partial<Record<string, string>> = {
  no_quota: "org.rule.no_quota", scan_detect: "org.switch.scan_detect", repeat_sleep_assign: "org.switch.repeat_sleep", pending_claim_remind: "org.switch.pending_claim",
  market_judge: "org.switch.market_judge", pool_by_line: "org.switch.pool_by_line", pool_rating: "org.switch.pool_rating", create_roles: "org.switch.create_roles", coach_scope: "org.switch.coach_scope",
  paste_direct_write: "org.switch.paste_direct_write", paste_confirm_first: "org.switch.paste_confirm_first", paste_autofill: "org.switch.paste_autofill",
  paste_autoadvance: "org.switch.paste_autoadvance", feishu_inbound: "org.switch.feishu_inbound", feishu_notice_card: "org.switch.feishu_notice_card", script_library: "org.switch.script_library",
  recording_star: "org.switch.recording_star", finance_mgmt: "org.switch.finance_mgmt", multi_contract: "org.switch.multi_contract", invoice_ocr: "org.switch.invoice_ocr", payment_fx: "org.switch.payment_fx", finance_board: "org.switch.finance_board", receipt_ocr: "org.switch.receipt_ocr", contract_ocr: "org.switch.contract_ocr", settle_pick: "org.switch.settle_pick", settle_base_off: "org.switch.settle_base_off", attach_usage: "org.switch.attach_usage", onboarding_guide: "org.switch.onboarding_guide", dedup_trace_card: "org.switch.dedup_trace_card", receive_calendar: "org.switch.receive_calendar", prebrief_push: "org.switch.prebrief_push", auto_assign: "org.switch.auto_assign", bulk_transfer: "org.switch.bulk_transfer", lead_quota: "org.switch.lead_quota", stop_clock: "org.switch.stop_clock",
  node_advance: "project.advance.switch", first_two: "project.stage.talk", hide_nurture: "project.stage.hide_nurture",
  push_perm: "project.stage.push", hold_cap: "project.limit.switch", node_timeout: "project.timeout.switch",
  tri_state: "recycle.switch", feishu_push: "org.feishu_push", sync_feishu: "org.sync.switch", coach_rec: "asr.switch", follow_rec: "asr.follow",
};
const 规则项ids = new Set(规则名们.map((名) => `org.rule.${规则锚后缀(名)}`));
export const 开关项id = (k: string): string | undefined => 开关对应项[k] ?? (规则项ids.has(`org.rule.${k}`) ? `org.rule.${k}` : undefined);
/** 一个开关的搜索词：名、名里括号前那段、搜索别名各词（去掉纯数字、英文连字符标识、单字） */
export const 开关搜索词 = (s: Pick<开关定义, "名" | "alias">): string[] => {
  const 括号前 = s.名.split(/[（(]/)[0].trim();
  const 词们 = [s.名, 括号前, ...s.alias.split(/\s+/)].map((t) => t.trim()).filter((t) => [...t].length >= 2 && !/^[\d\s]+$/.test(t) && !/^[a-z]+(-[a-z0-9]+)+$/i.test(t));
  return [...new Set(词们)];
};
const 开关词按项id = new Map<string, string[]>();
for (const s of 开关表) { const id = 开关项id(s.k); if (id) 开关词按项id.set(id, [...(开关词按项id.get(id) ?? []), ...开关搜索词(s)]); }
/**
 * 员工原话（1213A 逐项过设置页搜索，名字 / 别名里是拆开的词、连着说就搜不到的几处）：id → 员工会连着说的词。
 * 字典每一类另有统一的几个词（选项字典、字段选项…），不在这里逐条写
 */
const 员工说法: Record<string, string[]> = {
  "org.switch.coach_scope": ["教练范围", "销售教练范围", "教练看哪些人"],
  "org.coach_scope.list": ["教练范围", "销售教练范围", "教练带的人"],
  "business.skill_score_weights": ["打分权重", "能力权重"],
  "business.skill_score": ["能力打分", "打分"],
  "org.rule.weekend_clock": ["节假日计时", "休息日计时", "周末计时"],
  "org.rule.quiet_hours": ["夜里不打扰", "不打扰", "晚上不计时"],
  "project.stage.push": ["谁能推进", "推进权限", "谁能往前推"],
};
const 字典统一说法 = ["选项字典", "字段选项", "下拉选项", "自定义选项"];
export const 设置项们: readonly 设置项[] = 原表.map((x) => {
  const 并入 = [...(开关词按项id.get(x.id) ?? []), ...(员工说法[x.id] ?? []), ...(x.id.startsWith("dict.") ? 字典统一说法 : [])].filter((w) => w !== x.名 && !x.别名.includes(w));
  const 跨 = 跨段按钮[x.id];
  const 段 = 跨?.[0] ?? 项段(x.段, x.id);
  return { ...x, 段, ...(跨 ? { 也在段: 跨.slice(1) } : {}), 原段: x.段, 别名: 并入.length ? [...x.别名, ...并入] : x.别名, newSection: 新位置of(段) };
});

export const 注册表按id = new Map(设置项们.map((x) => [x.id, x]));

export type 搜到项 = {
  项: 设置项;
  命中: "名" | "别名" | "说明";
  /** 结果落在哪一栏：主段在场用主段，否则用 也在段 里第一个在场的 */
  段: string;
  /** 只读管理员搜到写操作入口：标「只能看」 */
  只能看: boolean;
  /** 命中的别名带的额外说明 */
  提示?: string;
};

/** 只读管理员看得到、但整栏灰掉的段（SettingsView 里 ConfigProvider componentDisabled） */
const 只读灰掉段: readonly string[] = ["ai", "business"];

/** 通用按钮名：每个弹窗、每张表都有，搜它没有意义，不进搜索结果（单 1 待办） */
export const 通用按钮名: readonly string[] = ["取消", "保存", "确定", "确认", "删除", "关闭", "提交", "返回", "编辑", "添加", "新增", "重试", "恢复", "刷新", "知道了", "清空", "重置", "再读一次"];

/** 只开关：只留 类型 = 开关 的项（搜索框旁的「只看开关」筛选，12-07）；词为空时列出全部开关 */

export type 搜设置选项 = {
  /** 本版不渲染的项 id（本版不渲染项 算）；不传 = 不滤 */
  不渲染?: ReadonlySet<string>;
  企业版?: boolean; 只读?: boolean; 只开关?: boolean;
  /** 现在真生效的能力键（生效能力of 算）；传了就把「需能力」没全在里面的项滤掉，不传 = 不按开关滤 */
  生效能力?: ReadonlySet<string>;
  /** 结算（财务管理）开关：「可标已开票」那项的说明按它取，不传 = 关着 */
  财务管理开?: boolean;
};

/**
 * 「可标已开票」这一项的说明和别名按「财务管理」开关取（登记的是开着的写法）：关着时和改前逐字一样，搜「财务名单」搜不到它。
 * 不传 财务管理开 = 关着
 */
const 开票名单关着 = { 说明: "谁能标已开票", 别名: ["开票", "已开票"] };
const 按开关取 = (项: 设置项, 开: boolean | undefined): 设置项 => (项.id === "org.invoice_markers" && !开 ? { ...项, ...开票名单关着 } : 项);

/** 没开通每人每月限额（付费，T-0834）：「线索分配」那条规则的名、说明、别名不带「配额」；不传生效能力 = 不按开关换 */
const 按限额取 = (项: 设置项, 能力?: ReadonlySet<string>): 设置项 => {
  if (项.id !== `org.rule.${规则锚后缀("线索分配")}` || !能力 || 能力.has("lead-quota")) return 项;
  const 说 = 规则说明话("线索分配", true);
  return { ...项, 名: 规则名话("线索分配", true), 别名: 项.别名.filter((a) => !a.includes("配额")), 说明: `${说.slice(0, 40)}…` };
};

/**
 * 按在场的段搜：看不到的段不出结果。名字、别名、说明、id 任一含词即中（不分大小写）。
 * 选项.企业版 === false（团队版）时过滤掉只在企业版渲染的项；选项.只读 时写操作入口标「只能看」。不传选项 = 企业版、非只读
 */
export function 搜设置(词: string, 在场段: ReadonlySet<string>, 选项: 搜设置选项 = {}): 搜到项[] {
  const w = 词.trim().toLowerCase();
  // 去空格再比：「字段 选项」「字段选项」都能命中节标题（T-0355）
  const 紧 = (t: string) => t.toLowerCase().replace(/\s+/g, "");
  const w紧 = 紧(w);
  if (!w && !选项.只开关) return [];
  const 结果: 搜到项[] = [];
  for (const 原项 of 设置项们) {
    // 财务板块开着时「可标已开票」那张卡换成三份名单，这一项搜了也没处去
    if (原项.id === "org.invoice_markers" && 选项.生效能力?.has("finance-board") && 选项.生效能力.has("finance-mgmt")) continue;
    const 项 = 按限额取(按开关取(原项, 选项.财务管理开), 选项.生效能力);
    if (项.企业版专属 && 选项.企业版 === false) continue;
    if (选项.不渲染?.has(项.id)) continue;
    if (通用按钮名.includes(项.名.trim())) continue;
    if (选项.只开关 && 项.类型 !== "开关") continue;
    if (选项.生效能力 && 项.需能力?.some((k) => !选项.生效能力!.has(k))) continue;
    const 段 = [项.段, ...(项.也在段 ?? [])].find((k) => 在场段.has(k));
    if (!段) continue;
    const 只能看 = !!选项.只读 && (!!项.写 || 只读灰掉段.includes(项.原段 ?? 段));
    const 别名 = 项.别名.find((a) => a.toLowerCase().includes(w));
    let 命中: 搜到项["命中"] | null = null;
    if (!w) 命中 = "名";
    else if (项.名.toLowerCase().includes(w)) 命中 = "名";
    else if (别名) 命中 = "别名";
    else if (项.说明.toLowerCase().includes(w) || 项.id.toLowerCase().includes(w)) 命中 = "说明";
    else if (w紧 && (紧(项.名).includes(w紧) || 项.别名.some((a) => 紧(a).includes(w紧)) || 紧(项.说明).includes(w紧) || (!项.也在段?.length && 紧((项.newSection ?? "").split("›").slice(1).join("›")).includes(w紧)))) 命中 = "说明";
    if (!命中) continue;
    结果.push({ 项, 命中, 段, 只能看, 提示: 命中 === "别名" && 别名 ? 项.别名提示?.[别名] : undefined });
  }
  return 结果;
}

/** 注册表里用到的所有「需能力」键（生效能力of 只问这些） */
export const 需能力键们: readonly string[] = [...new Set(设置项们.flatMap((x) => x.需能力 ?? []))];
