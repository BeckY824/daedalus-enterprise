/**
 * 整页直开 /projects/{id}#project-price 这类旧链接时，锚点可能在转页或登录那几跳里丢掉，服务端又拿不到它。
 * <head> 里这段在第一次打开时把锚点记在本标签页，落到项目卡的那页由 link-focus 认领（换成 ?card=）。
 */
export const 落点记号 = "dl:card-hash";
/** 记下的落点多久内算数（够走一趟登录） */
export const 落点有效毫秒 = 10 * 60_000;

export const 落点保住脚本 = `(function(){try{var L=location,c=L.hash.slice(1);if(c!=="project-price"&&c!=="project-shipment")return;var q=new URLSearchParams(L.search),n=q.get("next"),m=/^\\/projects\\/([^\\/?#]+)/.exec(n||L.pathname),p=m?decodeURIComponent(m[1]):n?new URLSearchParams(n.split("#")[0].split("?")[1]||"").get("project"):q.get("project");if(p)sessionStorage.setItem(${JSON.stringify(落点记号)},JSON.stringify({c:c,p:p,t:Date.now()}))}catch(_){}})();`;
