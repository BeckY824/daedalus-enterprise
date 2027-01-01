/** kind "fill"：点了只把 question 填进输入框、光标放到末尾，等人自己改完按回车（企业版首页的示例问题） */
export type Suggestion = { label: string; question: string; kind?: "ask" | "prep" | "recap" | "fill"; 记?: () => void; /** 按钮名带客户名：不计常问、不存进本机 */ 不记?: true };
