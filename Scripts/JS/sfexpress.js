/**
 * 顺丰速运 · 顺丰速运 App 会员每日签到 + 积分任务
 *
 * 抓取:打开顺丰速运 App →「我的」→ 点会员/积分入口,自动抓登录凭据
 * 签到:cron 每日签到,完成可自动完成的积分任务并领取积分
 *
 * 多账号:sfexpress_data 用 JSON 数组只保存各账号的 token(如 ["token1","token2"]),
 *         抓新号自动追加、同 token 不重复写入;兼容旧版整条请求格式并自动迁移
 * 只持久化 sfexpress_data 一个键,且里面只有 token;不保存请求头/请求体/签到状态/通知明细等任何其他数据
 *
 * @Author: MaYIHEI <https://github.com/MaYIHEI/paperclip>
 * @Channel: Telegram 频道 https://t.me/mayihei
 * @Updated: 2026-12-11
 *
 * ===== Loon =====
 * [MITM]
 * hostname = ccsp-egmas.sf-express.com
 * [Script]
 * request if ${url} ~= /^https:\/\/ccsp-egmas\.sf-express\.com\/cx-app-member\/member\/app\/user\/universalSign/i then script("https://raw.githubusercontent.com/MaYIHEI/paperclip/refs/heads/main/app/sfexpress/sfexpress.js") with tag="顺丰速运 Cookie", img_url="https://raw.githubusercontent.com/MaYIHEI/pin/refs/heads/main/app/sfexpress.png", requires_body=true
 * cron "45 8 * * *" then script("https://raw.githubusercontent.com/MaYIHEI/paperclip/refs/heads/main/app/sfexpress/sfexpress.js") with tag="顺丰速运签到", img_url="https://raw.githubusercontent.com/MaYIHEI/pin/refs/heads/main/app/sfexpress.png"
 *
 * ===== Surge =====
 * [MITM]
 * hostname = %APPEND% ccsp-egmas.sf-express.com
 * [Script]
 * 顺丰速运 Cookie = type=http-request,pattern=^https:\/\/ccsp-egmas\.sf-express\.com\/cx-app-member\/member\/app\/user\/universalSign,requires-body=true,max-size=0,script-path=https://raw.githubusercontent.com/MaYIHEI/paperclip/refs/heads/main/app/sfexpress/sfexpress.js,img-url=https://raw.githubusercontent.com/MaYIHEI/pin/refs/heads/main/app/sfexpress.png
 * 顺丰速运签到 = type=cron,cronexp=45 8 * * *,timeout=60,script-path=https://raw.githubusercontent.com/MaYIHEI/paperclip/refs/heads/main/app/sfexpress/sfexpress.js,img-url=https://raw.githubusercontent.com/MaYIHEI/pin/refs/heads/main/app/sfexpress.png
 *
 * ===== Quantumult X =====
 * [MITM]
 * hostname = ccsp-egmas.sf-express.com
 * [rewrite_local]
 * ^https:\/\/ccsp-egmas\.sf-express\.com\/cx-app-member\/member\/app\/user\/universalSign url script-request-body https://raw.githubusercontent.com/MaYIHEI/paperclip/refs/heads/main/app/sfexpress/sfexpress.js
 * [task_local]
 * 45 8 * * * https://raw.githubusercontent.com/MaYIHEI/paperclip/refs/heads/main/app/sfexpress/sfexpress.js, tag=顺丰速运签到, img-url=https://raw.githubusercontent.com/MaYIHEI/pin/refs/heads/main/app/sfexpress.png, enabled=true
 *
 * ===== Stash =====
 * cron:
 *   script:
 *     - name: 顺丰速运签到
 *       cron: '45 8 * * *'
 *       timeout: 60
 * http:
 *   mitm:
 *     - "ccsp-egmas.sf-express.com"
 *   script:
 *     - match: ^https:\/\/ccsp-egmas\.sf-express\.com\/cx-app-member\/member\/app\/user\/universalSign
 *       name: 顺丰速运 Cookie
 *       type: request
 *       require-body: true
 * script-providers:
 *   顺丰速运签到:
 *     url: https://raw.githubusercontent.com/MaYIHEI/paperclip/refs/heads/main/app/sfexpress/sfexpress.js
 *     interval: 86400
 */

const $ = new Env("顺丰速运");

// 补签入口:请求 http://1.1.1.1/checkin/sfexpress 时现跑一次签到,跑完把本次结果作为响应返回(只在内存里,不落盘)
let runResult = null;
const CHECKIN_RUN = typeof $request !== "undefined" && /^http:\/\/1\.1\.1\.1\/checkin\//.test($request.url);
if (CHECKIN_RUN) { const end = $.done.bind($); $.done = () => end({ response: { status: 200, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify(runResult || {}) } }); }

const SCRIPT_VERSION = "2026-12-25.multi.4-token"; // 改一次 +1,确认拉到最新版
$.log(`[INFO] 脚本版本 ${SCRIPT_VERSION}`);

const CK_KEY = "sfexpress_data"; // 唯一持久化的键
const APP_URL = "https://ccsp-egmas.sf-express.com/cx-app-member/member/app/user/universalSign";
const APP_BODY = JSON.stringify({ name: "mcs-mimp-web.sf-express.com" });
const WEB = "https://mcs-mimp-web.sf-express.com";
const API = `${WEB}/mcs-mimp/commonPost/~memberNonactivity~`;
const SIGN_TOKEN = "wwesldfs29aniversaryvdld29";
const WEB_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 mediaCode=SFEXPRESSAPP-iOS-ML";

if (typeof $request !== "undefined" && !CHECKIN_RUN) {
    getCookie();
    $.done();
} else {
    (async () => {
        try {
            await main();
        } catch (e) {
            runResult = { v: 1, t: Date.now(), name: $.name, s: "fail", msg: String(e) };
            $.msg($.name, "❌ 运行异常", String(e));
        }
    })().finally(() => $.done());
}

// ─── 抓 Cookie ───────────────────────────────────────────────────────────────
// 只保存 App 换取会员页登录态用的 token,签到时用固定请求模板重放,换出当天的网页登录态
function getCookie() {
    $.log(`[INFO] 抓取钩子触发 ${$request.url}`);
    const body = parseJSON($request.body);
    // App 也会为其他网页换登录态,只要会员页这条
    if (!body || body.name !== "mcs-mimp-web.sf-express.com") {
        $.log(`[INFO] 不是会员页的登录请求(${body && body.name}),跳过`);
        return;
    }
    const reqHeaders = $request.headers || {};
    const tokenKey = Object.keys(reqHeaders).find((k) => k.toLowerCase() === "token");
    const token = tokenKey ? String(reqHeaders[tokenKey] || "").trim() : "";
    if (!token) {
        $.log("[WARN] 请求头没有 token,跳过");
        return;
    }
    const { tokens, legacy } = loadTokens();
    if (legacy) saveTokens(tokens); // 旧版整条请求只迁出 token,其余字段丢弃

    // 打开会员页会连发几次,登录 token 没变就不重复通知
    const idx = tokens.indexOf(token);
    if (idx >= 0) {
        $.log(`[INFO] 第 ${idx + 1} 个账号 token 未变化,不重复写入`);
        return;
    }

    // 新账号:token 追加到列表末尾
    tokens.push(token);
    saveTokens(tokens);
    $.msg($.name, "✅ 顺丰速运 Cookie 获取成功", `${tokens.length > 1 ? `账号${tokens.length} · ` : ""}token: ${mask(token)}`);
}

// ─── 签到 ────────────────────────────────────────────────────────────────────
async function main() {
    const { tokens, legacy } = loadTokens();
    if (!tokens.length) {
        runResult = { v: 1, t: Date.now(), name: $.name, s: "none", msg: "未抓取 Cookie" };
        $.msg($.name, "🚫 缺少 Cookie", "请先开启重写规则，打开顺丰速运 App →「我的」→ 点会员/积分入口");
        return;
    }
    if (legacy) saveTokens(tokens); // 旧版整条请求只保留 token
    const multi = tokens.length > 1;
    $.log(`[INFO] 共 ${tokens.length} 个账号`);

    const results = [];
    for (let i = 0; i < tokens.length; i++) {
        let r;
        try {
            r = await runAccount(tokens[i], i, multi);
        } catch (e) {
            const tag = multi ? `账号${i + 1}` : "";
            const msg = String(e);
            r = { tag, status: "fail", msg, asset: "" };
            $.msg($.name, multi ? `${tag} ❌ 运行异常` : "❌ 运行异常", msg);
        }
        results.push(r);
        $.log(`[INFO] ${multi ? r.tag + " " : ""}完成: ${r.status}${r.msg ? ` ${r.msg}` : ""}`);
    }

    // 汇总:单个账号失败不影响其他账号;优先级 fail > cookie > ok
    const overall = results.some((r) => r.status === "fail") ? "fail" : results.some((r) => r.status === "cookie") ? "cookie" : "ok";
    const msg = results.map((r) => (multi ? `${r.tag} ${r.msg}` : r.msg)).join(" · ");
    const assets = results.filter((r) => r.asset).map((r) => (multi ? `${r.tag} ${r.asset}` : r.asset));
    // 本次运行结果只留在内存里,供补签入口直接返回;不写任何持久化键
    runResult = { v: 1, t: Date.now(), name: $.name, s: overall, msg: msg.slice(0, 300) };
    if (assets.length) runResult.asset = assets.join(" · ");
}

// 单个账号:用 token 换登录态 → 签到 → 积分任务 → 查余额。返回本次结果,通知/汇总由 main 统一处理
async function runAccount(token, index, multi) {
    let tag = multi ? `账号${index + 1}` : "";
    const res = { tag, status: "ok", msg: "", asset: "" };
    const lines = [];
    const notify = (subtitle, body) => $.msg($.name, multi ? `${tag} ${subtitle}` : subtitle, body);
    const fail = (msg, title) => {
        // 会员页提示用户信息失效时,按需要重新抓取处理
        res.status = /用户信息失效|重新进入/.test(msg) ? "cookie" : "fail";
        res.msg = msg;
        notify(title, msg);
        return res;
    };

    // 1. 用 token 重放 App 请求,换会员页登录态
    const loginRes = await login(token);
    if (!loginRes.cookie) {
        res.status = loginRes.status;
        res.msg = loginRes.msg;
        notify(loginRes.title, loginRes.body || loginRes.msg);
        return res;
    }
    const cookie = loginRes.cookie;
    const mobile = cookieVal(cookie, "_login_mobile_");
    if (multi && mobile) { tag = maskMobile(mobile); res.tag = tag; }

    // 2. 签到
    const today = await call("integralSignV2Service~getTodaySign", {}, cookie);
    if (!today) return fail("查询签到状态无响应", "❌ 网络无响应");
    if (!today.success) return fail(`查询签到状态失败 ${errMsg(today)}`, "❌ 查询签到状态失败");
    let signText, days, prizes = [];
    if (today.obj && today.obj.signed) {
        days = today.obj.dayCount;
        signText = `今日已签到，连签 ${days} 天`;
    } else {
        const s = await call("integralSignV2Service~sign", { tab: 2 }, cookie);
        if (!s) return fail("签到请求无响应", "❌ 网络无响应");
        if (!s.success || !s.obj) return fail(`签到失败 ${errMsg(s)}`, "❌ 签到失败");
        prizes = ((s.obj.award && s.obj.award.productDTOList) || []).map((p) => p.productName).filter(Boolean);
        days = s.obj.dayCount;
        signText = `成功，连签 ${days} 天` + (prizes.length ? `，获得 ${prizes.join("、")}` : "");
    }
    lines.push(`✅ 签到:${signText}`);

    // 3. 积分任务:未完成的逐个完成(要寄件等真实操作的会失败,跳过),再一次领取全部奖励
    const list = await call("integralTaskStrategyService~queryPointTaskAndSignFromES", { channelType: "1" }, cookie);
    const tasks = (list && list.success && list.obj && list.obj.taskTitleLevels) || [];
    if (!list || !list.success) $.log(`[WARN] 任务列表获取失败 ${list ? errMsg(list) : "无响应"}`);
    let done = 0;
    for (const t of tasks) {
        if (t.status !== 2) continue;
        const r = await post(`${WEB}/mcs-mimp/commonRoutePost/memberEs/taskRecord/finishTask`, { taskCode: t.taskCode }, cookie);
        const ok = r && r.success && r.obj === true;
        $.log(`[INFO] 任务「${t.title}」${ok ? "已完成" : "跳过," + (!r ? "无响应" : r.success ? "需要在 App 里实际操作" : errMsg(r))}`);
        if (ok) done++;
    }
    const reward = await post(`${WEB}/mcs-mimp/commonNoLoginPost/~memberNonactivity~integralTaskStrategyService~fetchTasksReward`, { channelType: "1" }, cookie);
    const got = ((reward && reward.success && reward.obj) || []).reduce((n, x) => n + (Number(x.point) || 0), 0);
    if (!reward || !reward.success) $.log(`[WARN] 领取任务积分失败 ${reward ? errMsg(reward) : "无响应"}`);
    lines.push(`${reward && reward.success ? "✅" : "⚠️"} 积分任务:完成 ${done} 个，领取 +${got} 积分`);

    // 4. 查积分余额
    const after = await call("integralTaskStrategyService~queryPointTaskAndSignFromES", { channelType: "1" }, cookie);
    const total = after && after.success && after.obj ? after.obj.totalPoint : undefined;
    if (total !== undefined) lines.push(`ℹ️ 当前积分:${total}`);

    const signed = !/^今日已签到/.test(signText);
    // 摘要:奖励在前、连签在后,40 字内;有领到任务积分时不用「今日已」开头,免得同一天再跑时被「今日已签到」的旧记录规则当成无奖励
    const parts = [prizes.length && `获得 ${prizes.join("、")}`, got && `任务 +${got} 积分`, days != null && `连签 ${days} 天`].filter(Boolean);
    let msg = (signed || got ? parts.join(" · ") : `今日已签到${days != null ? ` · 连签 ${days} 天` : ""}`).slice(0, 40) || "签到完成";
    const asset = total !== undefined ? `积分 ${total}` : undefined;
    res.status = "ok";
    res.msg = msg;
    res.asset = asset || "";
    notify(signed ? "✅ 签到成功" : "✨ 今日已签到", lines.join("\n"));
    return res;
}

// 用 token 调 App 换 sign,再用 sign 换会员页登录 Cookie;失败时返回 { status, msg, title, body },成功返回 { cookie }
async function login(token) {
    const headers = {
        "content-type": "application/json;charset=UTF-8",
        "accept": "application/json, text/plain, */*",
        "token": token,
    };
    const r = await request("POST", APP_URL, headers, APP_BODY);
    if (!r) return { status: "fail", msg: "登录请求无响应", title: "❌ 网络无响应" };
    const sign = r.json && r.json.success && r.json.obj && r.json.obj.sign;
    if (!sign) {
        const m = r.json ? errMsg(r.json) : `HTTP ${r.status}`;
        return { status: "cookie", msg: `登录失效 ${m}`, title: "🚫 Cookie 已失效", body: `${m}\n请打开顺丰速运 App →「我的」→ 点会员/积分入口重新抓取` };
    }
    const biz = JSON.stringify({ path: "/up-member/newHome", supportShare: "YES", from: "autoappmy" });
    const url = `${WEB}/mcs-mimp/share/app/activityRedirect?sign=${encodeURIComponent(sign)}&source=SFAPP&bizCode=${encodeURIComponent(biz)}`;
    const jump = await request("GET", url, { "user-agent": WEB_UA }, undefined, true);
    const cookie = pickCookies(jump && jump.headers, ["sessionId", "JSESSIONID", "_login_user_id_", "_login_mobile_"]);
    if (!/sessionId=/.test(cookie)) {
        const msg = `换取会员页登录态失败 HTTP ${jump ? jump.status : "无响应"}`;
        return { status: /用户信息失效|重新进入/.test(msg) ? "cookie" : "fail", msg, title: "❌ 登录会员页失败" };
    }
    return { cookie };
}

// ─── 多账号 token 存储 ───────────────────────────────────────────────────────
// 新格式:JSON 字符串数组,如 ["token1","token2"],只含 token,不存任何请求头/请求体
// 旧版兼容:曾经是 JSON.stringify(ck1)@JSON.stringify(ck2)@...,按花括号深度切分
function splitLegacy(raw) {
    raw = String(raw || "").trim();
    if (!raw) return [];
    const parts = [];
    let depth = 0, inStr = false, esc = false, start = 0;
    for (let i = 0; i < raw.length; i++) {
        const ch = raw[i];
        if (inStr) {
            if (esc) esc = false;
            else if (ch === "\\") esc = true;
            else if (ch === '"') inStr = false;
            continue;
        }
        if (ch === '"') inStr = true;
        else if (ch === "{") depth++;
        else if (ch === "}") depth--;
        else if (ch === "@" && depth === 0) {
            parts.push(raw.slice(start, i));
            start = i + 1;
        }
    }
    parts.push(raw.slice(start));
    return parts.map((s) => s.trim()).filter(Boolean);
}

// 读取全部 token;兼容旧版整条请求(只取出 headers.token),也接受直接粘贴的单个 token
function loadTokens() {
    const raw = String($.getdata(CK_KEY) || "").trim();
    const out = [], seen = new Set();
    const add = (t) => {
        t = String(t || "").trim();
        if (t && !seen.has(t)) { seen.add(t); out.push(t); }
    };
    if (!raw) return { tokens: [], legacy: false };
    let legacy = false;
    if (raw[0] === "[") {
        const arr = parseJSON(raw);
        if (Array.isArray(arr)) {
            for (const x of arr) {
                if (typeof x === "string") add(x);
                else if (x && x.headers && x.headers.token) { add(x.headers.token); legacy = true; }
                else $.log("[WARN] sfexpress_data 里有一条不是 token 的记录,已跳过");
            }
        } else {
            $.log("[WARN] sfexpress_data 不是有效的 token 列表,已跳过");
        }
    } else if (raw[0] === "{") {
        // 旧版整条请求:单账号一个 JSON 对象,多账号用 @ 连接多个 JSON 对象
        legacy = true;
        for (const part of splitLegacy(raw)) {
            const ck = parseJSON(part);
            const t = ck && ck.headers && ck.headers.token;
            if (typeof t === "string" && t.trim()) add(t);
            else $.log("[WARN] sfexpress_data 里有一条旧记录无法解析出 token,已跳过");
        }
    } else {
        // 纯 token 字符串(单个账号直接粘贴)
        add(raw);
    }
    return { tokens: out, legacy };
}

function saveTokens(tokens) {
    $.setdata(JSON.stringify([...new Set(tokens)]), CK_KEY);
}

// ─── 工具函数 ─────────────────────────────────────────────────────────────────
function call(path, body, cookie) {
    return post(API + path, body, cookie);
}

// 会员页接口:带 signature 请求头的 JSON POST
async function post(url, body, cookie) {
    const ts = String(Date.now());
    const headers = {
        "content-type": "application/json",
        "accept": "application/json, text/plain, */*",
        "cookie": cookie,
        "timestamp": ts,
        "signature": md5(`token=${SIGN_TOKEN}&timestamp=${ts}&sysCode=MCS-MIMP-CORE`),
        "syscode": "MCS-MIMP-CORE",
        "platform": "SFAPP",
        "channel": "autoappmy",
        "origin": WEB,
        "user-agent": WEB_UA,
    };
    const r = await request("POST", url, headers, JSON.stringify(body));
    if (!r) return null;
    return r.json || { success: false, errorMessage: `HTTP ${r.status} ${String(r.body).slice(0, 100)}` };
}

// 返回 { status, headers, body, json };网络错误返回 null
function request(method, url, headers, body, noRedirect) {
    return new Promise((resolve) => {
        const req = { url, headers };
        if (body !== undefined) req.body = body;
        if (noRedirect) {
            req["auto-redirect"] = false; // Loon / Surge
            req.opts = { redirection: false }; // Quantumult X
        }
        (method === "POST" ? $.post : $.get)(req, (err, resp, data) => {
            if (err) {
                $.log(`[ERROR] ${url.split("?")[0]} ${err}`);
                return resolve(null);
            }
            const status = resp && (resp.status || resp.statusCode);
            const json = parseJSON(data);
            if (!json && !noRedirect) $.log(`[ERROR] ${url.split("?")[0]} 响应不是 JSON: ${String(data).slice(0, 300)}`);
            resolve({ status, headers: (resp && resp.headers) || {}, body: data, json });
        });
    });
}

// 从响应头的 Set-Cookie 里取指定名字的 Cookie(各平台可能合并成一个字符串)
function pickCookies(headers, names) {
    const key = Object.keys(headers || {}).find((k) => k.toLowerCase() === "set-cookie");
    const raw = key ? [].concat(headers[key]).join("\n") : "";
    const out = [];
    for (const n of names) {
        const m = raw.match(new RegExp(`(?:^|[\\n,]\\s*)${n}=([^;\\s,]+)`));
        if (m) out.push(`${n}=${m[1]}`);
    }
    return out.join("; ");
}

// 从拼好的 Cookie 串里取单个值(用于读 _login_mobile_ 标人)
function cookieVal(cookie, name) {
    const m = String(cookie || "").match(new RegExp(`(?:^|;\\s*)${name}=([^;]*)`));
    if (!m) return "";
    let v = m[1];
    try { v = decodeURIComponent(v); } catch (e) {}
    return v.replace(/^"|"$/g, "");
}

function maskMobile(s) {
    s = String(s || "");
    if (!s) return "";
    if (s.includes("*")) return s;
    return s.length >= 7 ? s.slice(0, 3) + "****" + s.slice(-4) : s;
}

function errMsg(j) {
    return j.errorMessage || j.message || JSON.stringify(j).slice(0, 200);
}

function parseJSON(s) {
    try { return JSON.parse(s); } catch (e) { return null; }
}

function mask(s) {
    if (!s || s.length < 12) return "***";
    return s.slice(0, 6) + "..." + s.slice(-4);
}

/**
 * 轻量 MD5 实现 (基于 Joseph Myers 公版实现 v2.2,~3KB)
 * 输入 utf-8 字符串,输出 32 位小写 hex
 */
function md5(str) {
    function rotateLeft(lValue, iShiftBits) {
        return (lValue << iShiftBits) | (lValue >>> (32 - iShiftBits));
    }
    function addUnsigned(lX, lY) {
        const lX8 = (lX & 0x80000000), lY8 = (lY & 0x80000000);
        const lX4 = (lX & 0x40000000), lY4 = (lY & 0x40000000);
        const lResult = (lX & 0x3FFFFFFF) + (lY & 0x3FFFFFFF);
        if (lX4 & lY4) return (lResult ^ 0x80000000 ^ lX8 ^ lY8);
        if (lX4 | lY4) {
            if (lResult & 0x40000000) return (lResult ^ 0xC0000000 ^ lX8 ^ lY8);
            else return (lResult ^ 0x40000000 ^ lX8 ^ lY8);
        }
        return (lResult ^ lX8 ^ lY8);
    }
    function F(x, y, z) { return (x & y) | ((~x) & z); }
    function G(x, y, z) { return (x & z) | (y & (~z)); }
    function H(x, y, z) { return (x ^ y ^ z); }
    function I(x, y, z) { return (y ^ (x | (~z))); }
    function FF(a, b, c, d, x, s, ac) {
        a = addUnsigned(a, addUnsigned(addUnsigned(F(b, c, d), x), ac));
        return addUnsigned(rotateLeft(a, s), b);
    }
    function GG(a, b, c, d, x, s, ac) {
        a = addUnsigned(a, addUnsigned(addUnsigned(G(b, c, d), x), ac));
        return addUnsigned(rotateLeft(a, s), b);
    }
    function HH(a, b, c, d, x, s, ac) {
        a = addUnsigned(a, addUnsigned(addUnsigned(H(b, c, d), x), ac));
        return addUnsigned(rotateLeft(a, s), b);
    }
    function II(a, b, c, d, x, s, ac) {
        a = addUnsigned(a, addUnsigned(addUnsigned(I(b, c, d), x), ac));
        return addUnsigned(rotateLeft(a, s), b);
    }
    function convertToWordArray(str) {
        let lWordCount;
        const lMessageLength = str.length;
        const lNumberOfWords_temp1 = lMessageLength + 8;
        const lNumberOfWords_temp2 = (lNumberOfWords_temp1 - (lNumberOfWords_temp1 % 64)) / 64;
        const lNumberOfWords = (lNumberOfWords_temp2 + 1) * 16;
        const lWordArray = Array(lNumberOfWords - 1);
        let lBytePosition = 0;
        let lByteCount = 0;
        while (lByteCount < lMessageLength) {
            lWordCount = (lByteCount - (lByteCount % 4)) / 4;
            lBytePosition = (lByteCount % 4) * 8;
            lWordArray[lWordCount] = (lWordArray[lWordCount] | (str.charCodeAt(lByteCount) << lBytePosition));
            lByteCount++;
        }
        lWordCount = (lByteCount - (lByteCount % 4)) / 4;
        lBytePosition = (lByteCount % 4) * 8;
        lWordArray[lWordCount] = lWordArray[lWordCount] | (0x80 << lBytePosition);
        lWordArray[lNumberOfWords - 2] = lMessageLength << 3;
        lWordArray[lNumberOfWords - 1] = lMessageLength >>> 29;
        return lWordArray;
    }
    function wordToHex(lValue) {
        let WordToHexValue = "", WordToHexValue_temp = "", lByte, lCount;
        for (lCount = 0; lCount <= 3; lCount++) {
            lByte = (lValue >>> (lCount * 8)) & 255;
            WordToHexValue_temp = "0" + lByte.toString(16);
            WordToHexValue = WordToHexValue + WordToHexValue_temp.substr(WordToHexValue_temp.length - 2, 2);
        }
        return WordToHexValue;
    }
    function utf8Encode(string) {
        string = string.replace(/\r\n/g, "\n");
        let utftext = "";
        for (let n = 0; n < string.length; n++) {
            const c = string.charCodeAt(n);
            if (c < 128) utftext += String.fromCharCode(c);
            else if ((c > 127) && (c < 2048)) {
                utftext += String.fromCharCode((c >> 6) | 192);
                utftext += String.fromCharCode((c & 63) | 128);
            } else {
                utftext += String.fromCharCode((c >> 12) | 224);
                utftext += String.fromCharCode(((c >> 6) & 63) | 128);
                utftext += String.fromCharCode((c & 63) | 128);
            }
        }
        return utftext;
    }
    let x = [], k, AA, BB, CC, DD, a, b, c, d;
    const S11 = 7, S12 = 12, S13 = 17, S14 = 22;
    const S21 = 5, S22 = 9, S23 = 14, S24 = 20;
    const S31 = 4, S32 = 11, S33 = 16, S34 = 23;
    const S41 = 6, S42 = 10, S43 = 15, S44 = 21;
    str = utf8Encode(str);
    x = convertToWordArray(str);
    a = 0x67452301; b = 0xEFCDAB89; c = 0x98BADCFE; d = 0x10325476;
    for (k = 0; k < x.length; k += 16) {
        AA = a; BB = b; CC = c; DD = d;
        a = FF(a, b, c, d, x[k + 0], S11, 0xD76AA478);
        d = FF(d, a, b, c, x[k + 1], S12, 0xE8C7B756);
        c = FF(c, d, a, b, x[k + 2], S13, 0x242070DB);
        b = FF(b, c, d, a, x[k + 3], S14, 0xC1BDCEEE);
        a = FF(a, b, c, d, x[k + 4], S11, 0xF57C0FAF);
        d = FF(d, a, b, c, x[k + 5], S12, 0x4787C62A);
        c = FF(c, d, a, b, x[k + 6], S13, 0xA8304613);
        b = FF(b, c, d, a, x[k + 7], S14, 0xFD469501);
        a = FF(a, b, c, d, x[k + 8], S11, 0x698098D8);
        d = FF(d, a, b, c, x[k + 9], S12, 0x8B44F7AF);
        c = FF(c, d, a, b, x[k + 10], S13, 0xFFFF5BB1);
        b = FF(b, c, d, a, x[k + 11], S14, 0x895CD7BE);
        a = FF(a, b, c, d, x[k + 12], S11, 0x6B901122);
        d = FF(d, a, b, c, x[k + 13], S12, 0xFD987193);
        c = FF(c, d, a, b, x[k + 14], S13, 0xA679438E);
        b = FF(b, c, d, a, x[k + 15], S14, 0x49B40821);
        a = GG(a, b, c, d, x[k + 1], S21, 0xF61E2562);
        d = GG(d, a, b, c, x[k + 6], S22, 0xC040B340);
        c = GG(c, d, a, b, x[k + 11], S23, 0x265E5A51);
        b = GG(b, c, d, a, x[k + 0], S24, 0xE9B6C7AA);
        a = GG(a, b, c, d, x[k + 5], S21, 0xD62F105D);
        d = GG(d, a, b, c, x[k + 10], S22, 0x2441453);
        c = GG(c, d, a, b, x[k + 15], S23, 0xD8A1E681);
        b = GG(b, c, d, a, x[k + 4], S24, 0xE7D3FBC8);
        a = GG(a, b, c, d, x[k + 9], S21, 0x21E1CDE6);
        d = GG(d, a, b, c, x[k + 14], S22, 0xC33707D6);
        c = GG(c, d, a, b, x[k + 3], S23, 0xF4D50D87);
        b = GG(b, c, d, a, x[k + 8], S24, 0x455A14ED);
        a = GG(a, b, c, d, x[k + 13], S21, 0xA9E3E905);
        d = GG(d, a, b, c, x[k + 2], S22, 0xFCEFA3F8);
        c = GG(c, d, a, b, x[k + 7], S23, 0x676F02D9);
        b = GG(b, c, d, a, x[k + 12], S24, 0x8D2A4C8A);
        a = HH(a, b, c, d, x[k + 5], S31, 0xFFFA3942);
        d = HH(d, a, b, c, x[k + 8], S32, 0x8771F681);
        c = HH(c, d, a, b, x[k + 11], S33, 0x6D9D6122);
        b = HH(b, c, d, a, x[k + 14], S34, 0xFDE5380C);
        a = HH(a, b, c, d, x[k + 1], S31, 0xA4BEEA44);
        d = HH(d, a, b, c, x[k + 4], S32, 0x4BDECFA9);
        c = HH(c, d, a, b, x[k + 7], S33, 0xF6BB4B60);
        b = HH(b, c, d, a, x[k + 10], S34, 0xBEBFBC70);
        a = HH(a, b, c, d, x[k + 13], S31, 0x289B7EC6);
        d = HH(d, a, b, c, x[k + 0], S32, 0xEAA127FA);
        c = HH(c, d, a, b, x[k + 3], S33, 0xD4EF3085);
        b = HH(b, c, d, a, x[k + 6], S34, 0x4881D05);
        a = HH(a, b, c, d, x[k + 9], S31, 0xD9D4D039);
        d = HH(d, a, b, c, x[k + 12], S32, 0xE6DB99E5);
        c = HH(c, d, a, b, x[k + 15], S33, 0x1FA27CF8);
        b = HH(b, c, d, a, x[k + 2], S34, 0xC4AC5665);
        a = II(a, b, c, d, x[k + 0], S41, 0xF4292244);
        d = II(d, a, b, c, x[k + 7], S42, 0x432AFF97);
        c = II(c, d, a, b, x[k + 14], S43, 0xAB9423A7);
        b = II(b, c, d, a, x[k + 5], S44, 0xFC93A039);
        a = II(a, b, c, d, x[k + 12], S41, 0x655B59C3);
        d = II(d, a, b, c, x[k + 3], S42, 0x8F0CCC92);
        c = II(c, d, a, b, x[k + 10], S43, 0xFFEFF47D);
        b = II(b, c, d, a, x[k + 1], S44, 0x85845DD1);
        a = II(a, b, c, d, x[k + 8], S41, 0x6FA87E4F);
        d = II(d, a, b, c, x[k + 15], S42, 0xFE2CE6E0);
        c = II(c, d, a, b, x[k + 6], S43, 0xA3014314);
        b = II(b, c, d, a, x[k + 13], S44, 0x4E0811A1);
        a = II(a, b, c, d, x[k + 4], S41, 0xF7537E82);
        d = II(d, a, b, c, x[k + 11], S42, 0xBD3AF235);
        c = II(c, d, a, b, x[k + 2], S43, 0x2AD7D2BB);
        b = II(b, c, d, a, x[k + 9], S44, 0xEB86D391);
        a = addUnsigned(a, AA); b = addUnsigned(b, BB);
        c = addUnsigned(c, CC); d = addUnsigned(d, DD);
    }
    return (wordToHex(a) + wordToHex(b) + wordToHex(c) + wordToHex(d)).toLowerCase();
}

// ─── Env（轻量版，兼容 Loon / Surge / QX / Stash）────────────────────────────
function Env(s) {
    this.name = s;
    this.isSurge = () => typeof $httpClient !== 'undefined';
    this.isQuanX = () => typeof $task !== 'undefined';
    this.isLoon  = () => typeof $loon !== 'undefined';
    this.log = (...a) => console.log(a.join('\n'));
    this.msg = (t = this.name, s = '', b = '') => {
        if (this.isSurge() || this.isLoon()) $notification.post(t, s, b);
        else if (this.isQuanX()) $notify(t, s, b);
        console.log(['', '====📣' + t + '====', s, b].filter(Boolean).join('\n'));
    };
    this.getdata = (k) => {
        if (this.isSurge() || this.isLoon()) return $persistentStore.read(k);
        if (this.isQuanX()) return $prefs.valueForKey(k);
        return null;
    };
    this.setdata = (v, k) => {
        if (this.isSurge() || this.isLoon()) return $persistentStore.write(v, k);
        if (this.isQuanX()) return $prefs.setValueForKey(v, k);
        return false;
    };
    this.get  = (req, cb) => this.send(req, 'GET',  cb);
    this.post = (req, cb) => this.send(req, 'POST', cb);
    this.send = (req, method, cb) => {
        if (this.isSurge() || this.isLoon()) {
            const fn = method === 'POST' ? $httpClient.post : $httpClient.get;
            fn(req, (err, resp, data) => {
                if (resp) { resp.body = data; resp.statusCode = resp.status || resp.statusCode; }
                cb(err, resp, data);
            });
        } else if (this.isQuanX()) {
            req.method = method;
            $task.fetch(req).then(
                (r) => { r.status = r.statusCode; cb(null, r, r.body); },
                (e) => cb(e.error || e, null, null)
            );
        }
    };
    this.done = (v = {}) => { if (typeof $done !== 'undefined') $done(v); };
}