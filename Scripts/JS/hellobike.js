/**
 * 哈啰 · 哈啰 App 福利中心每日签到 + 定时开宝箱、领限时礼物(奖励金)【多账号版】
 *
 * 抓取:打开哈啰 App →「福利中心」页,自动抓登录 Cookie
 * 签到:cron 每 5 分钟运行:当天第一次签到并通知,之后宝箱、限时礼物到点就领(不通知,结果只写日志)
 *
 * ===== 多账号 =====
 * 持久化变量 hellobike_token 保存 CK 列表(JSON 数组):[{"mobile":"19098586685","token":"88712ee8..."}]
 * 抓 Cookie 时从请求头 token 和 Cookie 里的 h5_auth_userInfo_pro 解析手机号与 token:
 *   同一手机号再次抓取只更新它的 token(不会新增重复账号);新手机号追加到末尾;同一个 token 重复触发不处理。
 *   也可以手动在 BoxJS/持久化存储里按上面的 JSON 格式填。
 * 每个账号的当日进度按 mobile 分开保存在 hellobike_state({"19098586685": {进度}} 映射),换 token 或调换列表顺序都不会串号。
 * 这是多账号模式的运行必需状态(当天是否已签、宝箱/礼物冷却、失效只提醒一次),不是展示/汇总数据。
 * 兼容旧版:hellobike_token 还是单个 token 或 token1@token2 时自动转成 [{mobile:"",token}],下次抓到带手机号的请求自动补上 mobile;
 *   没有 mobile 的旧条目进度暂按 token 区分。
 *
 * 持久化只写两个键:hellobike_token 与 hellobike_state。
 * 不再写:hellobike_clear、hellobike_debug、hellobike_status、hellobike_detail、hellobike_ck、checkin_registry。
 * 需要清空时,手动删除 hellobike_token 与 hellobike_state 即可。
 *
 * @Author: MaYIHEI <https://github.com/MaYIHEI/paperclip>
 * @Channel: Telegram 频道 https://t.me/mayihei
 * @Updated: 2026-12-11（多账号改版 2026-12-25）
 *
 * ===== Loon =====
 * [MITM]
 * hostname = api.hellobike.com
 * [Script]
 * request if ${url} ~= /^https:\/\/api\.hellobike\.com\/api\?common\.welfare\./i then script("https://raw.githubusercontent.com/MaYIHEI/paperclip/refs/heads/main/app/hellobike/hellobike.js") with tag="哈啰 Cookie", img_url="https://raw.githubusercontent.com/MaYIHEI/pin/refs/heads/main/app/hellobike.png"
 * cron "0-59/5 * * * *" then script("https://raw.githubusercontent.com/MaYIHEI/paperclip/refs/heads/main/app/hellobike/hellobike.js") with tag="哈啰签到", img_url="https://raw.githubusercontent.com/MaYIHEI/pin/refs/heads/main/app/hellobike.png"
 *
 * ===== Surge =====
 * [MITM]
 * hostname = %APPEND% api.hellobike.com
 * [Script]
 * 哈啰 Cookie = type=http-request,pattern=^https:\/\/api\.hellobike\.com\/api\?common\.welfare\.,requires-body=false,max-size=0,script-path=https://raw.githubusercontent.com/MaYIHEI/paperclip/refs/heads/main/app/hellobike/hellobike.js,img-url=https://raw.githubusercontent.com/MaYIHEI/pin/refs/heads/main/app/hellobike.png
 * 哈啰签到 = type=cron,cronexp=0-59/5 * * * *,timeout=60,script-path=https://raw.githubusercontent.com/MaYIHEI/paperclip/refs/heads/main/app/hellobike/hellobike.js,img-url=https://raw.githubusercontent.com/MaYIHEI/pin/refs/heads/main/app/hellobike.png
 *
 * ===== Quantumult X =====
 * [MITM]
 * hostname = api.hellobike.com
 * [rewrite_local]
 * ^https:\/\/api\.hellobike\.com\/api\?common\.welfare\. url script-request-header https://raw.githubusercontent.com/MaYIHEI/paperclip/refs/heads/main/app/hellobike/hellobike.js
 * [task_local]
 * 0-59/5 * * * * https://raw.githubusercontent.com/MaYIHEI/paperclip/refs/heads/main/app/hellobike/hellobike.js, tag=哈啰签到, img-url=https://raw.githubusercontent.com/MaYIHEI/pin/refs/heads/main/app/hellobike.png, enabled=true
 *
 * ===== Stash =====
 * cron:
 *   script:
 *     - name: 哈啰签到
 *       cron: '0-59/5 * * * *'
 *       timeout: 60
 * http:
 *   mitm:
 *     - "api.hellobike.com"
 *   script:
 *     - match: ^https:\/\/api\.hellobike\.com\/api\?common\.welfare\.
 *       name: 哈啰 Cookie
 *       type: request
 *       require-body: false
 * script-providers:
 *   哈啰签到:
 *     url: https://raw.githubusercontent.com/MaYIHEI/paperclip/refs/heads/main/app/hellobike/hellobike.js
 *     interval: 86400
 */

const $ = new Env("哈啰");

// 签到合集开启「统一通知」时不单独弹通知,只写日志
$.merge = typeof $argument === "string" ? /(^|&)merge=true(&|$)/.test($argument) : typeof $argument === "object" && !!$argument && $argument.merge === true; // Surge 传字符串,Loon 传对象
{
    const post = $.msg.bind($);
    $.msg = (t = "", s = "", b = "", ...o) => {
        return $.merge ? console.log([t, s, b].filter((x) => typeof x === "string" && x).join("\n")) : post(t, s, b, ...o);
    };
}

// 补签入口:请求 http://1.1.1.1/checkin/hellobike 时现跑一次签到,跑完把本次内存结果作为响应返回(不落盘)
const CHECKIN_RUN = typeof $request !== "undefined" && /^http:\/\/1\.1\.1\.1\/checkin\//.test($request.url);
let runResult = null; // 仅本次运行的内存结果,供补签入口返回;不写入持久化存储
if (CHECKIN_RUN) { const end = $.done.bind($); $.done = () => end({ response: { status: 200, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify(runResult || {}) } }); }

const SCRIPT_VERSION = "2026-12-25.multi.3-clean"; // 改一次 +1,确认拉到最新版
$.log(`[INFO] 脚本版本 ${SCRIPT_VERSION}`);

const KEY_TOKEN = "hellobike_token"; // 多账号 CK 列表 JSON:[{mobile, token}]
const STATE_KEY = "hellobike_state"; // 每个账号的当天进度:{ mobile: { 进度 } }; 多账号运行必需,保留
// 只保留上面两个持久化键;以下展示/调试/清除/公共索引键全部删除
const API = "https://api.hellobike.com/api";
const HEADERS = {
    "accept": "application/json, text/plain, */*",
    "content-type": "application/json",
    "origin": "https://m.hellobike.com",
    "referer": "https://m.hellobike.com/",
    "accept-language": "zh-CN,zh-Hans;q=0.9",
    "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Ariver/1.0.15  NebulaSDK; app=easybike; version=7.0.95 WK RVKType(1) NebulaX/1.0.0",
};
const RECAPTURE = "ℹ️ 重新抓取:打开哈啰 App →「福利中心」页";

if (typeof $request !== "undefined" && !CHECKIN_RUN) {
    getCookie();
    $.done();
} else {
    (async () => {
        try {
            await main();
        } catch (e) {
            setResult("fail", String(e).slice(0, 40));
            $.msg($.name, "❌ 运行异常", `❌ ${String(e).slice(0, 200)}`);
        }
    })().finally(() => $.done());
}

// ─── 多账号 CK 列表 / 状态存取 ───────────────────────────────────────────────
// 账号在状态里的键:有手机号用 mobile,旧数据没有手机号时退回 token
function accountKey(acc) {
    return acc.mobile || acc.token;
}

// 往 CK 列表里加/更新一个账号:有 mobile 按 mobile 认人(同号换 token 是更新);没 mobile 按 token 去重
function upsertAccount(list, mobile, token) {
    mobile = String(mobile || "").trim();
    token = String(token || "").trim();
    if (!token) return -1; // 没有 token 的条目没用
    let idx = -1;
    if (mobile) idx = list.findIndex((a) => a.mobile === mobile);
    if (idx < 0) idx = list.findIndex((a) => a.token === token);
    if (idx >= 0) {
        if (mobile) list[idx].mobile = mobile;
        list[idx].token = token;
        return idx;
    }
    list.push({ mobile, token });
    return list.length - 1;
}

// 读取 CK 列表 [{mobile, token}]。兼容旧版:单个 token、token1@token2,或数组里混着纯 token 字符串
function loadAccounts() {
    const raw = String($.getdata(KEY_TOKEN) || "").trim();
    const list = [];
    if (!raw) return list;
    const arr = parseJSON(raw);
    if (Array.isArray(arr)) {
        arr.forEach((item) => {
            if (item && typeof item === "object") {
                upsertAccount(list, item.mobile, item.token);
            } else if (typeof item === "string") {
                upsertAccount(list, "", item);
            }
        });
        return list;
    }
    raw.split("@").forEach((t) => upsertAccount(list, "", t));
    return list;
}

// 读取全部账号状态。兼容旧版单账号状态对象 { day, signed, ... }:归到第一个账号名下
// 只保留当前 CK 列表里的账号,手动删掉的账号不残留进度;旧版按 token 存的进度在账号已有 mobile 时也能接上
function loadStateMap(accounts) {
    const raw = parseJSON($.getdata(STATE_KEY));
    let all = {};
    if (raw && typeof raw === "object" && !Array.isArray(raw)) {
        if (Object.prototype.hasOwnProperty.call(raw, "day")) {
            if (accounts.length) all[accountKey(accounts[0])] = raw;
        } else {
            all = raw;
        }
    }
    const map = {};
    accounts.forEach((a) => {
        const k = accountKey(a);
        if (all[k]) map[k] = all[k];
        else if (a.mobile && all[a.token]) map[k] = all[a.token];
    });
    return map;
}

// 当天进度,过了北京时间零点自动重置;warned(失效只提醒一次)跨天保留
function normalizeState(old) {
    const today = day(Date.now());
    old = old || {};
    const fresh = { day: today, signed: false, sign: 0, streak: "", boxN: 0, box: 0, boxNext: 0, boxDone: false, giftN: 0, giftNext: 0, warned: !!old.warned };
    if (old.day !== today) return fresh;
    const merged = Object.assign(fresh, old);
    delete merged.ckAt;
    return merged;
}

// ─── 抓 Cookie ───────────────────────────────────────────────────────────────
function getCookie() {
    $.log(`[INFO] 抓取钩子触发 ${$request.url}`);
    const h = $request.headers || {};
    const tokenHeader = getHeader(h, "token");
    const info = parseAuthCookie(getHeader(h, "cookie"));
    const token = tokenHeader || info.token;
    if (!token) {
        $.log("[WARN] 请求头里没有 token,跳过");
        return;
    }
    const mobile = info.mobile || "";
    if (!mobile) $.log("[WARN] Cookie 里没解析到 h5_auth_userInfo_pro 的 mobile,本次先按 token 记,下次抓到带手机号的请求会自动补上");

    const accounts = loadAccounts();
    const states = loadStateMap(accounts);
    // 认人:优先 mobile(同一手机号换 token 是更新);没有 mobile 时按 token 找旧条目
    let idx = -1;
    if (mobile) idx = accounts.findIndex((a) => a.mobile === mobile);
    if (idx < 0) idx = accounts.findIndex((a) => a.token === token);

    if (idx >= 0) {
        const acc = accounts[idx];
        const oldKey = accountKey(acc);
        const oldToken = acc.token;
        const sameToken = oldToken === token;
        const fillMobile = !!mobile && !acc.mobile;
        // 福利中心一进页面会连发十几个请求:同一个账号、同一个 token 不重复通知
        if (sameToken && !fillMobile) {
            $.log("[INFO] Cookie 未变化");
            return;
        }
        // 同手机号换了 token,或旧条目这次补上了手机号:更新条目,进度保留(键从 token 迁到 mobile)
        if (mobile) acc.mobile = mobile;
        acc.token = token;
        const newKey = accountKey(acc);
        if (newKey !== oldKey && states[oldKey]) {
            states[newKey] = states[oldKey];
            delete states[oldKey];
        }
        const st = normalizeState(states[newKey] || {});
        st.warned = false;
        states[newKey] = st;
        $.setdata(JSON.stringify(accounts), KEY_TOKEN);
        $.setdata(JSON.stringify(states), STATE_KEY);
        const lines = [];
        if (mobile) lines.push(`手机号: ${maskMobile(mobile)}`);
        lines.push(sameToken ? `token: ${mask(token)}` : `token 已更新: ${mask(oldToken)} → ${mask(token)}`);
        if (accounts.length > 1) lines.push(`当前已保存 ${accounts.length} 个账号`);
        $.msg($.name, "✅ 哈啰 Cookie 获取成功", lines.join("\n"));
        return;
    }

    // 新账号:追加到 CK 列表末尾
    accounts.push({ mobile, token });
    const key = accountKey(accounts[accounts.length - 1]);
    const st = normalizeState({});
    st.warned = false;
    states[key] = st;
    $.setdata(JSON.stringify(accounts), KEY_TOKEN);
    $.setdata(JSON.stringify(states), STATE_KEY);
    const lines = [];
    if (mobile) lines.push(`手机号: ${maskMobile(mobile)}`);
    lines.push(`token: ${mask(token)}`);
    if (accounts.length > 1) lines.push(`当前已保存 ${accounts.length} 个账号`);
    $.msg($.name, "✅ 哈啰 Cookie 获取成功", lines.join("\n"));
}

// ─── 多账号调度 ──────────────────────────────────────────────────────────────
async function main() {
    const accounts = loadAccounts();
    if (!accounts.length) {
        setResult("none", "未抓取 Cookie");
        $.msg($.name, "🚫 缺少 Cookie", "ℹ️ 抓取:开启重写规则，打开哈啰 App →「福利中心」页");
        return;
    }
    // 旧版单个 token / token1@token2 自动落成新格式 [{mobile, token}]
    if (String($.getdata(KEY_TOKEN) || "").trim() !== JSON.stringify(accounts)) $.setdata(JSON.stringify(accounts), KEY_TOKEN);
    const multi = accounts.length > 1;
    $.log(`[INFO] 账号数 ${accounts.length}`);
    const now = Date.now();
    const states = loadStateMap(accounts);
    const results = [];

    // 逐个账号顺序执行:某个账号登录失效/失败/异常不影响后面的账号
    for (let i = 0; i < accounts.length; i++) {
        let r;
        try {
            r = await runAccount(accounts[i], i, multi, now, states);
        } catch (e) {
            r = {
                tag: accounts[i].mobile ? maskMobile(accounts[i].mobile) : `账号${i + 1}`,
                lines: [`❌ ${String(e).slice(0, 200)}`],
                signedNow: false,
                asset: "",
                status: "fail",
                msg: String(e).slice(0, 40),
                notify: true,
                subtitle: "❌ 运行异常",
            };
        }
        results.push(r);
        $.log(`[INFO] ${r.tag} 完成: ${r.status}${r.msg ? ` ${r.msg}` : ""}`);
    }

    // 本次结果汇总:只统计本次实际执行了的账号(skip = 宝箱/礼物都没到时间,未请求),仅放内存供补签入口返回
    const active = results.filter((r) => r.status !== "skip");
    if (active.length) {
        const overall = active.some((r) => r.status === "fail") ? "fail" : active.some((r) => r.status === "cookie") ? "cookie" : "ok";
        const msg = active.map((r) => (multi ? `${r.tag} ${r.msg}` : r.msg)).join(" · ");
        const assets = active.filter((r) => r.asset).map((r) => (multi ? `${r.tag} ${r.asset}` : r.asset));
        setResult(overall, msg, assets.length ? assets.join(" · ") : undefined);
    }

    // 通知 / 日志:需要通知的账号各自一条;其余只写日志
    for (let i = 0; i < results.length; i++) {
        const r = results[i];
        const text = r.lines.join("\n");
        if (r.notify) {
            $.msg($.name, multi ? `${r.tag} ${r.subtitle}` : r.subtitle, text);
        } else if (text) {
            $.log(multi ? `[${r.tag}]\n${text}` : text);
        }
    }
}

// 单个账号:签到 / 宝箱 / 限时礼物 / 奖励金余额。返回 { tag, lines, signedNow, asset, status, msg, notify, subtitle }
// 进度以 mobile 为键(旧数据没有 mobile 时退回 token);tag 也用脱敏手机号,通知/汇总/日志都能直接对上人
async function runAccount(acc, index, multi, now, states) {
    const token = acc.token;
    const key = accountKey(acc);
    const tag = acc.mobile ? maskMobile(acc.mobile) : `账号${index + 1}`;
    const st = normalizeState(states[key] || {});
    states[key] = st;
    const saveState = () => { states[key] = st; $.setdata(JSON.stringify(states), STATE_KEY); };
    const lines = [];
    const res = { tag, lines, signedNow: false, asset: "", status: "ok", msg: "", notify: false, subtitle: "" };
    let signedNow = false;

    // 登录失效:服务端回 code 103「登录信息已失效」;同一个 Cookie 只提醒一次
    const authLost = () => {
        res.status = "cookie";
        res.msg = "登录已失效";
        if (!st.warned) {
            st.warned = true;
            saveState();
            res.notify = true;
            res.subtitle = "🚫 Cookie 已失效";
            lines.push(`❌ 登录:已失效\n${RECAPTURE}`);
        } else {
            lines.push("❌ 登录:已失效");
        }
        return res;
    };

    // 1. 每日签到:当天还没签过才请求
    if (!st.signed) {
        const r = await call(token, "common.welfare.sign", { newWelfare: true });
        if (isAuthLost(r)) return authLost();
        const d = (r && r.code === 0 && r.data) || null;
        if (!d) {
            $.log(`[ERROR] 签到失败: ${JSON.stringify(r).slice(0, 300)}`);
            const m = (r ? `签到失败 ${r.msg || `code=${r.code}`}` : "签到请求无响应").slice(0, 40);
            res.status = "fail";
            res.msg = m;
            res.notify = true;
            res.subtitle = "❌ 签到失败";
            lines.push(`❌ 每日签到:${m}`);
            return res;
        }
        st.signed = true;
        st.streak = (String(d.title || "").match(/连签(\d+)天/) || [])[1] || "";
        if (d.doSignThisTime) {
            st.sign = Number(d.bountyCountToday) || 0;
            signedNow = true;
            res.signedNow = true;
            lines.push(`✅ 每日签到:+${st.sign} 奖励金${st.streak ? `(已连签 ${st.streak} 天)` : ""}`);
        } else {
            lines.push("✅ 每日签到:今日已签");
        }
        saveState();
    }

    // 2. 宝箱:到下次可开时间才查,能开就开(只开普通宝箱,不看视频)
    if (now >= st.boxNext && !st.boxDone) {
        const q = await call(token, "common.welfare.query.treasure.box", {});
        if (isAuthLost(q)) return authLost();
        const b = (q && q.code === 0 && q.data) || null;
        if (!b) {
            $.log(`[ERROR] 宝箱查询失败: ${JSON.stringify(q).slice(0, 300)}`);
            lines.push("⚠️ 宝箱:查询失败");
        } else if (!b.show || b.todayOpenCount >= b.maxDailyCount) {
            st.boxDone = true;
            lines.push(`ℹ️ 宝箱:今天已开满 ${b.todayOpenCount} 次`);
        } else if (b.status === "AVAILABLE") {
            const o = await call(token, "common.welfare.open.treasure.box", { boxType: 1 });
            if (isAuthLost(o)) return authLost();
            const od = (o && o.data) || {};
            if (o && o.code === 0 && od.success) {
                st.boxN += 1;
                st.box += Number(od.rewardAmount) || 0;
                st.boxNext = Number(od.nextAvailableTime) || now + 5 * 60 * 1000;
                lines.push(`✅ 宝箱:+${od.rewardAmount} 奖励金(今天第 ${od.todayOpenCount} 次)`);
            } else {
                $.log(`[WARN] 宝箱没开成: ${JSON.stringify(o).slice(0, 300)}`);
                st.boxNext = now + 5 * 60 * 1000;
                lines.push("⚠️ 宝箱:没开成，稍后再试");
            }
        } else {
            st.boxNext = Number(b.nextAvailableTime) || now + 5 * 60 * 1000;
            lines.push(`ℹ️ 宝箱:冷却中，${clock(st.boxNext)} 可开`);
        }
        saveState();
    }

    // 3. 限时礼物:每轮可领一次,领到时返回下一轮开始时间;冷却中只回 code 0、没有 data
    if (now >= st.giftNext) {
        const g = await call(token, "common.welfare.banner.gift", {});
        if (isAuthLost(g)) return authLost();
        if (g && g.code === 0 && g.data && g.data.nextCycleStartTime) {
            st.giftN += 1;
            st.giftNext = Number(g.data.nextCycleStartTime);
            lines.push(`✅ 限时礼物:已领取，下一轮 ${clock(st.giftNext)}`);
        } else if (g && g.code === 0) {
            st.giftNext = now + 5 * 60 * 1000;
            lines.push("ℹ️ 限时礼物:还没到下一轮");
        } else {
            $.log(`[WARN] 限时礼物失败: ${JSON.stringify(g).slice(0, 300)}`);
            st.giftNext = now + 5 * 60 * 1000;
            lines.push("⚠️ 限时礼物:领取失败");
        }
        saveState();
    }

    if (!lines.length) {
        if (!CHECKIN_RUN) {
            $.log(multi ? `[${tag}] [INFO] 宝箱和限时礼物都还没到时间,本次不请求` : "[INFO] 宝箱和限时礼物都还没到时间,本次不请求");
            res.status = "skip";
            res.msg = "";
            return res;
        }
        lines.push(`ℹ️ 宝箱、限时礼物:还没到时间(宝箱 ${st.boxDone ? "今天已开满" : `${clock(st.boxNext)} 可开`})`);
    }

    // 4. 奖励金余额
    const p = await call(token, "user.taurus.pointInfo", { pointType: 1 });
    const pd = (p && p.code === 0 && p.data) || null;
    res.asset = pd ? `奖励金 ${pd.points}(¥${pd.amount})` : "";

    // 当天第一次签到、或手动「立即签到」才弹通知(通知内容会进日志);其余定时运行结果只打进日志
    if (signedNow || CHECKIN_RUN) {
        if (st.boxN || st.giftN) lines.push(`ℹ️ 今天累计:${[st.boxN ? `宝箱 ${st.boxN} 次 +${st.box}` : "", st.giftN ? `限时礼物 ${st.giftN} 次` : ""].filter(Boolean).join(" · ")}`);
        if (res.asset) lines.push(res.asset);
        res.notify = true;
        res.subtitle = signedNow ? "✅ 签到成功" : "✨ 今日已签到";
    }
    res.status = "ok";
    res.msg = summary(st);
    saveState();
    return res;
}

// 摘要:今天拿到了什么
function summary(st) {
    const parts = [];
    if (st.sign) parts.push(`签到 +${st.sign} 奖励金`);
    if (st.boxN) parts.push(`宝箱 ${st.boxN} 次 +${st.box}`);
    if (st.giftN) parts.push(`限时礼物 ${st.giftN} 次`);
    if (!st.sign) parts.unshift("今日已签到");
    if (st.streak) parts.push(`连签 ${st.streak} 天`);
    return parts.join(" · ");
}

function isAuthLost(r) {
    return !!r && String(r.code) === "103";
}

// ─── 工具函数 ────────────────────────────────────────────────────────────────
function call(token, action, extra) {
    const body = JSON.stringify(Object.assign({ from: "h5", systemCode: 61, platform: 4, version: "7.0.95", action, token }, extra));
    const url = `${API}?${action}`;
    return new Promise((resolve) => {
        $.post({ url, headers: Object.assign({ token }, HEADERS), body }, (err, resp, data) => {
            if (err) {
                $.log(`[ERROR] ${action} ${err}`);
                return resolve(null);
            }
            const j = parseJSON(data);
            if (!j) $.log(`[ERROR] ${action} 响应不是 JSON: ${String(data).slice(0, 300)}`);
            resolve(j || { msg: `HTTP ${resp && resp.statusCode} ${String(data).slice(0, 100)}` });
        });
    });
}

// 记录本次运行的内存结果,仅供补签入口返回:ok 正常 / cookie 需重新抓取 / fail 其他失败 / none 未使用
function setResult(s, msg, asset) {
    runResult = { v: 1, t: Date.now(), name: $.name, author: "MaYIHEI", s, msg: String(msg).slice(0, 300) };
    if (asset) runResult.asset = asset;
}

// 北京时间 YYYY-MM-DD
function day(t) {
    return new Date(t + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

// 北京时间 HH:MM
function clock(t) {
    return new Date(t + 8 * 3600 * 1000).toISOString().slice(11, 16);
}

function parseJSON(s) {
    try { return JSON.parse(s); } catch (e) { return null; }
}

function mask(s) {
    if (!s || s.length < 12) return "***";
    return s.slice(0, 6) + "..." + s.slice(-4);
}

// 手机号脱敏:前 3 后 4
function maskMobile(m) {
    m = String(m || "");
    if (!m) return "";
    if (m.length >= 7) return m.slice(0, 3) + "****" + m.slice(-4);
    return m.slice(0, 1) + "***";
}

// 大小写不敏感取请求头
function getHeader(headers, name) {
    const target = String(name).toLowerCase();
    const keys = Object.keys(headers || {});
    for (let i = 0; i < keys.length; i++) {
        if (keys[i].toLowerCase() === target) return String(headers[keys[i]] || "").trim();
    }
    return "";
}

// 从 Cookie 头解析 h5_auth_userInfo_pro(值可能是 URL 编码的 JSON),取出 mobile 与 token
function parseAuthCookie(cookie) {
    const out = { mobile: "", token: "" };
    if (!cookie) return out;
    const m = String(cookie).match(/(?:^|;\s*)h5_auth_userInfo_pro=([^;]*)/);
    if (!m) return out;
    let v = m[1].trim();
    try { v = decodeURIComponent(v); } catch (e) {}
    if (v.charAt(0) === '"' && v.charAt(v.length - 1) === '"') v = v.slice(1, -1);
    const j = parseJSON(v);
    if (j && typeof j === "object") {
        out.mobile = String(j.mobile || "").trim();
        out.token = String(j.token || "").trim();
    }
    return out;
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