/* ============================================================================
 * modules/nav.js —— 导航栏 / 首屏欢迎语 / 随便逛逛 / 分享按钮
 * ----------------------------------------------------------------------------
 * 本文件由 source/js/fomal.js 拆出（2026-10-03 屎山重构）。
 * 【重要】这里故意不套 IIFE：主题 pug 模板里有大量内联 onclick="xxx()"，
 *        以及别的脚本会直接调全局函数，所以本文件里的声明必须留在全局作用域。
 * ----------------------------------------------------------------------------
 * 包含的模块（括号内为拆分前在 fomal.js 里的行号）：
 *   · 导航栏显示标题（37-66）—— 滚动到正文后，顶栏中间淡入文章标题（原来只有站点名）
 *   · 欢迎信息（70-165）—— 首屏打字机欢迎语，按当前时间/节日换不同问候语；window.onload 触发
 *   · 随便逛逛（504-525）—— 右下角"随便逛逛"按钮，随机跳一篇文章
 *   · 分享按钮（1237-1267）—— 文章页分享：复制链接 / 调起系统分享面板
 * ----------------------------------------------------------------------------
 * 和「顶栏 + 首屏 + 分享」有关的交互都在这。
 * 加载方式：_config.fomalhaut.yml 的 inject.bottom 列表里以 <script defer> 引用。
 * ----------------------------------------------------------------------------
 * 【本文件目录】共 8 个顶层声明（行号可能随后续编辑漂移，找不到就 Ctrl+F 搜函数名）
 *     37  tonav()
 *     55  scrollToTop()
 *     81  getDistance(e1, n1, e2, n2)
 *     98  showWelcomeLoading()
 *    107  showWelcome()
 *    168  randomPost()
 *    191  share_()
 *    215  share()
 * ========================================================================== */

/* ------------------------------ 导航栏显示标题 ------------------------------ */
/* 原 fomal.js 37-66 行，原样搬运，未改逻辑 */
/* 导航栏显示标题 start */

document.addEventListener('pjax:complete', tonav);
document.addEventListener('DOMContentLoaded', tonav);
//响应pjax
function tonav() {
  // Replace only this module's listener; keep other scroll handlers intact.
  var $window = $(window);
  $window.off('scroll.fomalNavTitle');
  var nameContainer = document.getElementById("name-container");
  var menusItems = document.getElementsByClassName("menus_items")[1];
  var pageName = document.getElementById("page-name");
  if (!nameContainer || !menusItems || !pageName) return;

  nameContainer.setAttribute("style", "display:none");
  var position = $window.scrollTop();
  $window.on('scroll.fomalNavTitle', function () {
    var scroll = $window.scrollTop();
    if (scroll > position) {
      nameContainer.setAttribute("style", "");
      menusItems.setAttribute("style", "display:none!important");
    } else {
      menusItems.setAttribute("style", "");
      nameContainer.setAttribute("style", "display:none");
    }
    position = scroll;
  });
  //修复没有弄右键菜单的童鞋无法回顶部的问题
  pageName.innerText = document.title.split(" | Demo")[0];
}

function scrollToTop() {
  document.getElementsByClassName("menus_items")[1].setAttribute("style", "");
  document.getElementById("name-container").setAttribute("style", "display:none");
  btf.scrollToDest(0, 500);
}

/* 导航栏显示标题 end */

/* ------------------------------ 欢迎信息 ------------------------------ */
let welcomeLocationRequested = false;
let welcomeGeoRequest;
let welcomeGeo;
let welcomeTimezones = {};

async function fetchWelcomeJson(url) {
  const response = await fetch(url, {
    credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(4000),
  });
  if (!response.ok) throw new Error('Welcome location unavailable');
  return response.json();
}

function normalizeWelcomeGeo(data) {
  const ip = typeof data?.ip === 'string' ? data.ip.trim() : '';
  if (!/^[\da-f:.]{1,45}$/i.test(ip)) return null;
  if (ip.includes(':')) {
    try { new URL(`http://[${ip}]/`); } catch { return null; }
  } else if (!/^(\d{1,3}\.){3}\d{1,3}$/.test(ip) || ip.split('.').some(part => Number(part) > 255)) {
    return null;
  }
  const code = typeof data.country_code === 'string' ? data.country_code.toUpperCase() : '';
  const countryCode = /^[A-Z]{2}$/.test(code) && code !== 'XX' && code !== 'ZZ' ? code : '';
  const place = [data.region, data.city, data.district]
    .filter(value => typeof value === 'string' && value.trim())
    .map(value => value.trim().slice(0, 80));
  return { ip, countryCode, place: [...new Set(place)] };
}

async function getWelcomeGeo(endpoint, localPreview) {
  if (endpoint) return normalizeWelcomeGeo(await fetchWelcomeJson(endpoint));
  if (!localPreview) return null;

  try {
    const result = await fetchWelcomeJson('https://api.vore.top/api/IPdata');
    const geo = result?.code === 200 && normalizeWelcomeGeo({
      ip: result.ipinfo?.text,
      country_code: result.detail?.country_code,
      region: result.detail?.state,
      city: result.detail?.city,
      district: result.detail?.district,
    });
    if (geo?.countryCode) return geo;
  } catch { /* Use the next provider for the local preview. */ }
  return normalizeWelcomeGeo(await fetchWelcomeJson('https://get.geojs.io/v1/ip/geo.json'));
}

function showWelcome() {
  const box = document.getElementById('welcome-info');
  if (!box) return;

  const now = new Date();
  const hour = now.getHours();
  let greeting = '夜深了';
  if (hour >= 18) greeting = '晚上好';
  else if (hour >= 13) greeting = '下午好';
  else if (hour >= 11) greeting = '中午好';
  else if (hour >= 5) greeting = '上午好';
  const clock = `${String(hour).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const privatePage = /^\/personal\/(?:bb|love)(?:\/|$)/i.test(location.pathname)
    || document.querySelector('#hexo-blog-encrypt, #hbeData');
  const endpoint = box.dataset.locationOrigin === location.origin ? box.dataset.locationEndpoint?.trim() : '';
  const localPreview = box.dataset.locationPreview === 'true'
    && ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname);
  const useNewLocation = !privatePage && (endpoint || localPreview);
  if (useNewLocation && !welcomeGeoRequest) {
    welcomeGeoRequest = Promise.all([
      getWelcomeGeo(endpoint, localPreview).catch(() => null),
      fetchWelcomeJson('/js/data/welcome-timezones.json').catch(() => ({})),
    ]).then(([geo, zones]) => {
      welcomeGeo = geo;
      welcomeTimezones = zones;
      showWelcome();
    });
  }

  const address = window.ipLoacation?.result?.ad_info;
  const oldRegion = address?.nation === '中国'
    ? [address.province, address.city, address.district].filter(Boolean).join(' ')
    : address?.nation;
  const highlight = (text, className = '') => {
    const span = document.createElement('span');
    span.className = className;
    span.textContent = text;
    return span;
  };
  const welcome = box.querySelector('.welcome-copy') || box;
  if (useNewLocation && welcomeGeo) {
    const { ip, countryCode, place } = welcomeGeo;
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const timezoneCountries = welcomeTimezones?.[timezone?.toLowerCase()];
    const suspect = countryCode && Array.isArray(timezoneCountries) && !timezoneCountries.includes(countryCode);
    const countryName = countryCode && (typeof Intl.DisplayNames === 'function'
      ? new Intl.DisplayNames(['zh-CN'], { type: 'region' }).of(countryCode)
      : countryCode);
    const fullRegion = [...new Set([countryName, ...place].filter(Boolean))].join(' ');
    const region = suspect ? (countryCode === 'CN' ? '中国大陆' : '海外') : fullRegion || '远方';
    welcome.replaceChildren('来自 ', highlight(region));
    if (suspect) {
      const badge = document.createElement('i');
      badge.className = 'welcome-proxy';
      badge.textContent = '疑似代理出口';
      badge.title = `出口归属地：${fullRegion}，浏览器时区：${timezone}`;
      welcome.append(badge);
    }
    welcome.append(' 的访客，', highlight(greeting), '，现在是 ', highlight(clock), '，IP地址：', highlight(ip, 'welcome-ip'));
    return;
  }

  welcome.replaceChildren(highlight(greeting), '，现在是 ', highlight(clock), '。');
  if (!privatePage && !useNewLocation && oldRegion) welcome.prepend('欢迎来自 ', highlight(oldRegion), ' 的小伙伴！');
  else welcome.prepend('欢迎来访！');

  const key = box.dataset.locationKey?.trim();
  if (privatePage || useNewLocation || !key || welcomeLocationRequested || !window.jQuery) return;
  welcomeLocationRequested = true;
  window.jQuery.ajax({
    url: 'https://apis.map.qq.com/ws/location/v1/ip',
    data: { key, output: 'jsonp' },
    dataType: 'jsonp',
    timeout: 5000,
    success: function (response) {
      if (response?.status !== 0 || !response.result?.location) return;
      window.ipLoacation = response;
      showWelcome();
    }
  });
}
document.addEventListener('pjax:complete', showWelcome);
setInterval(showWelcome, 60000);
showWelcome();

/* ------------------------------ 随便逛逛 ------------------------------ */
/* 原 fomal.js 504-525 行，原样搬运，未改逻辑 */
/* 随便逛逛 start */
// 随便逛逛
// sitemap 里的 <loc> 是绝对地址（域名由 _config.yml 的 url 决定），
// 直接跳转会导致本地预览 / 镜像域名下跳到生产站，所以统一转成同源相对路径。
function randomPost() {
  fetch('/baidusitemap.xml').then(res => res.text()).then(str => (new window.DOMParser()).parseFromString(str, "text/xml")).then(data => {
    const ls = [...data.querySelectorAll('url loc')].map(el => {
      try {
        const u = new URL(el.textContent.trim(), location.origin);
        return u.pathname + u.search + u.hash;
      } catch (e) { return null }
    }).filter(Boolean);
    if (!ls.length) return;
    // 发现有时会和当前页面重复，加一个判断
    let url = ls[Math.floor(Math.random() * ls.length)];
    for (let i = 0; i < 20 && url === decodeURI(location.pathname); i++) {
      url = ls[Math.floor(Math.random() * ls.length)];
    }
    location.href = url;
  })
}
/* 随便逛逛 end */

/* ------------------------------ 分享按钮 ------------------------------ */
/* 原 fomal.js 1237-1267 行，原样搬运，未改逻辑 */
/* 分享按钮 start */
// 分享本页
function share_() {
  let url = window.location.origin + window.location.pathname
  try {
    // 截取标题
    var title = document.title;
    var subTitle = title.endsWith("| Demo") ? title.substring(0, title.length - 7) : title;
    navigator.clipboard.writeText('Demo的站内分享\n标题：' + subTitle + '\n链接：' + url + '\n欢迎来访！🍭🍭🍭');
    fomalNotify({
          title: "成功复制分享信息🎉",
          message: "您现在可以通过粘贴直接跟小伙伴分享了！",
          position: 'top-left',
          offset: 50,
          showClose: true,
          type: "success",
          duration: 5000
        })
  } catch (err) {
    console.error('复制失败！', err);
  }
  // new ClipboardJS(".share", { text: function () { return '标题：' + document.title + '\n链接：' + url } });
  // btf.snackbarShow("本页链接已复制到剪切板，快去分享吧~")
}

// 防抖
function share() {
  debounce(share_, 300);
}

/* 分享按钮 end */
