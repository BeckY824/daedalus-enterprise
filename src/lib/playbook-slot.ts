/**
 * 打法插口（T-1642）：底座只写约定，不引任何包。
 * 三层：行业 = 什么时候该出声、底线；教练 = 怎么出招、怎么说；本人 = 语气。打架时 公司规则 > 行业 > 教练 > 本人。
 * 打法只影响「怎么回、怎么谈」的话，不碰数字、权限、该不该看到。教练包没装 = 取不到任何一条，麦麦照旧答。
 */
export const 打法层们 = ["行业", "教练", "本人"] as const;
export type 打法层 = (typeof 打法层们)[number];

/** 取打法时问的：谁在问、哪条线、项目在哪个阶段、问题原话（只用来挑哪几条，不落库） */
export type 打法问 = { userId: string; 业务线: "内贸" | "外贸" | null; 阶段: string | null; 问题: string };

export type 一条打法 = {
  id: string;
  层: 打法层;
  标题: string;
  /** 和标题、阶段一起拿来对客户这句话 */
  什么情况用: string;
  阶段: string | null;
  怎么判断: string;
  怎么说: string;
  不许说: string;
  /** 给回答末尾那行出处用；行业层没有作者 */
  出处: { 作者: string | null; 第几版: number };
};

/** 最多带进一次回答的条数：多了模型会照单全抄 */
export const 一次最多几条 = 5;

export type 打法口 = (问: 打法问) => Promise<一条打法[]>;
