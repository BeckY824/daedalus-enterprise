/** 单独一个文件：复盘页的浏览器代码只要这一个换编号的函数，不能把 money.ts 整份带进首页首屏 */
export const 转抵尾 = "|转抵";
/** 冲抵结果里的到账编号换回库里那笔 */
export const 原到账编号 = (id: string): string => (id.endsWith(转抵尾) ? id.slice(0, -转抵尾.length) : id);
