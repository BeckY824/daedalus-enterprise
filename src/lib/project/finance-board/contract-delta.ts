/** 补充协议是另加一份：正的写加、负的写减；别的种类（真改总价）回 null。待办行和右侧面板共用，客户端也引 */
export const 补充 = (种类: string | undefined, n: number | null) => (种类 === "补充协议" && n != null ? (n < 0 ? "减" : "加") : null);
