/* ============================================================
   窝趣（v5-landscape，承 v4 全部功能；原名"梦里折屋 · 横屏放大版"，2026-09-07 更名）
   手机横屏玩：顶条 + 整屏画布 + 底栏家具单行横滑，页面不滚。
   画布支持 双指捏合缩放 + 双指拖动平移（另有 ＋/－/回中 按钮）。
   房间几何与存档格式沿用 v4：视角锁120°、墙高0.45、地板 12×12
   → 同一设备换 v5 直接续用旧房；SAVEKEY/SVKEY 不变。
   小人可拖；点家具条可加家具；点住可换位；选中后"收回"
   经典脚本 var + 函数，Chrome 61 / WebView 61 基线
   ============================================================ */
(function () {
  "use strict";

  var NCELL = 12;                // 地板每边格数
  var NAVY = "#2f3a68";
  var LINE = "#46507f";
  var PICK = "#e06a86";          // 选中高亮

  var state = { angle: 120, wallH: 0.45, seam: false, flip: false };

  // 右墙窗户在墙上的范围（q=沿墙脚比例、t=沿墙高比例）
  // 大窗：上下左右只留一条窄框，窗几乎占满整面右墙
  var WIN = { q0: 0.05, q1: 0.95, t0: 0.08, t1: 0.92 };

  /* ---- 左墙换墙纸：长按左墙弹选色小窗。这些是预设浅色（第一项即现在的默认） ----
     换墙纸只改左墙 fill（右墙带窗不动）。要加/减颜色直接改这张表即可。 */
  var WPAPER = [
    { c: "#f7d8cf", n: "奶油粉" },   // 默认 = 左墙现在颜色
    { c: "#f6cdd4", n: "樱花粉" },
    { c: "#f4ddbc", n: "奶黄" },
    { c: "#efe0c4", n: "燕麦米" },
    { c: "#e4d7ee", n: "香芋紫" },
    { c: "#d5e8cd", n: "薄荷绿" },
    { c: "#c9e4dc", n: "湖水青" },
    { c: "#d3e6f2", n: "晴空蓝" },
    { c: "#e9e2d6", n: "亚麻灰" },
    { c: "#f3d1bb", n: "落日橘" }
  ];
  var wallL = WPAPER[0].c;           // 当前左墙墙纸色（render 读它，换墙纸只改这）
  var lpTimer = 0, lpStart = null;   // 长按计时（弹换色小窗用）
  var floorArmed = false;            // 空地长按待确认（没确认成"长按"前不清选择）

  /* ---- 地板换色：在房间空地上长按弹同款小窗。第一项即现在的默认色 ----
     默认调浅（纯浅色地板 + 格线，不用透明度叠图）；想贴主题地板在小窗里另选。 */
  var FLOORP = [
    { c: "#fdf9ef", n: "浅奶油" },   // 默认 = 现在地板颜色（更浅的一档）
    { c: "#eee2c2", n: "燕麦米" },
    { c: "#f1e3bd", n: "米黄" },
    { c: "#f2dfc2", n: "暖杏" },
    { c: "#e9e2cf", n: "暖灰" },
    { c: "#dbe7d2", n: "浅豆绿" },
    { c: "#d3e3ec", n: "雾蓝" },
    { c: "#eadfde", n: "藕粉" },
    { c: "#e4e0d4", n: "浅岩" },
    { c: "#e9d6bf", n: "浅咖" }
  ];
  var floorC = FLOORP[0].c;          // 当前地板颜色（render 读它，铺地板只改这）

  /* ---- 主题贴图：墙和地板各自独立可选，但出自同一套、名字一样 ----
     目录约定 assets/room/room/<d>/{floor,wall_left,wall_right}.png。
     墙纸经"长按左墙"选 → 只换左/右两面墙；地板经"长按空地"选（同名）
     → 只换地板那张。点任一纯色只退自己那一面。要多主题往 THEMES 里加一行即可。 */
  var THEMES = [
    { d: "blueberry_cloud", n: "☁️ 蓝莓云朵" },
    { d: "lavender_dream", n: "💜 薰衣草甜梦" },
    { d: "matcha_forest", n: "🍵 抹茶森林" },
    { d: "peach_candy", n: "🍑 蜜桃软糖" },
    { d: "strawberry_cream", n: "🍓 草莓奶油" },
    { d: "tulip_garden", n: "🌷 郁金香花园" }
  ];
  var THEMEDIR = "assets/room/room/";
  var THEME = THEMES.length ? THEMES[0] : null;   // 当前"墙"主题（只改墙），null=墙走纯色
  var floorTheme = null;                          // 当前"地板"主题（只改地板；默认不贴图→浅色地板）
  var themeSurfs = ["floor", "wall_left", "wall_right"];
  // 贴图缓存按"套"(dir)存：墙、地板可同时用不同的套。换主题后旧套仍在缓存里，
  // 只是 render 只读当前 dir，所以迟到/错位的 onload 不会串到别套上。
  var themeImg = {}, themeOn = {}, themeFile = {};   // dir -> { floor, wall_left, wall_right }；Img / true / 实际文件名
  var logoImg = null, logoOk = false;                // 顶栏/分享卡那枚「窝趣」logo（assets/logo.jpg）
  function imgReady(d, sf) { return !!(d && themeOn[d] && themeOn[d][sf]); }
  function imgOf(d, sf) { return (themeImg[d] && themeImg[d][sf]) || null; }
  // 主题图真实文件名：有的主题只有 *_compressed.png（载图时记进 themeFile），默认非压缩名
  function themeFileOf(d, sf) {
    var f = themeFile[d + "/" + sf];
    return THEMEDIR + d + "/" + (f || sf + ".png");
  }
  function preloadLogo() {
    if (logoImg) return;
    logoImg = new Image();
    logoImg.onload = function () { logoOk = true; if (svgHost) render(); };
    logoImg.src = "assets/logo.jpg";
  }
  var FLOOR_GRID_OP = 0.22;  // 地板贴了图时格线重一点保证看得见；纯色地板格线仍用原 0.13

  /* ============================================================
     内部参数表（校准记录 · 数值由你逐件给，改这里即可）
     ------------------------------------------------------------
     同一套公式带不动每张图（每件图留白/画幅比例不同），所以每件
     PNG 家具单独记显示参数 → 同一种家具永远长一个样。
     数值你直接给，别再做页面微调条。

     s    = 显示倍率（相对占地公式整体缩放；1 = 基准）
     rise = 图标相对占地中心往下挪的像素（"落地"微调，负=往上）
     dx   = 图标相对占地中心左右的偏移（px，负=左、正=右；默认 0）
     fh   = 图主体高 ÷ 整图高（只存档参考，不改渲染）
     rot  = 整张图绕自身中心转的角度（deg，正=顺时针；修图画斜用，可选默认0）
     sh   = 图"顶"相对"底"的左右斜切（旧基准px，正=顶往右；仿站进斜角房间用，可选默认0）

     【重要·别手动换算】rise/dx 是"旧基准(8×8格、墙0.8)下的像素"，render()
     里已按当前每格大小自动等比缩放，让改墙高/加密格数后家具落地位置不变。
     你给的数就按旧基准写，改完直接刷，不用自己乘系数。
     ============================================================ */
  var SCAL = {
    bed:   { s: 1, rise: 67, fh: 0.579 },   // 床 2×2 占地与 +62 已锁定，勿动
    books: { s: 1.2, rise: 20, fh: 0.9 },   // 旧书架（已校准）
    teddy: { s: 0.4, rise: 20, fh: 0.944, dx: 3 },   // 旧玩偶（已校准）
    plant: { s: 0.55, rise: 27, fh: 0.927, dx: 7 },   // 旧绿植（已校准）
    chair: { s: 0.45, rise: 14, fh: 0.94, dx: 2 },    // 旧椅子（已校准）

    /* ---- 新画集（大图1/2 抠图）· 起始值：先给一版能看，等用户逐件给数 ----
       dx 每件都有（默认 0，负=往左、正=往右），直接改这里的 dx 即可 */
    bed2:   { s: 0.7,  rise: 28, dx: 5 },   // 你手改过 s/rise（0.7/35），已保留
    sofa:   { s: 0.6, rise: 22, dx: -5,sh: 15, rot: -5},
    sofa2:  { s: 0.4, rise: 10, dx: 0 },
    sofa3:  { s: 0.4, rise: 10, dx: 0 },
    coffee: { s: 0.55,  rise: 25, dx: -2 },
    desk:   { s: 0.55, rise: 25, dx: -5, sh: 10 },
    swivel: { s: 0.4,  rise: 10, dx: 0 },
    chair2: { s: 0.4, rise:10, dx: 0 },
    tvCab:  { s: 0.67,  rise: 35, dx: -13 , rot: -15, sh: 25},
    cab1:   { s: 0.6,  rise: 22, dx: -10, rot: -15, sh: 20 },
    cab2:   { s: 0.5, rise: 10, dx: 0 },
    cab3:   { s: 0.45, rise: 10, dx: 0, rot: 10 },
    cab4:   { s: 0.4,  rise: 10, dx: 0 },
    ward:   { s: 0.9,  rise:15 , dx: 10, sh: -27, rot: 15 },
    cupb:   { s: 0.55, rise: 20, dx: -5, rot: -10, sh: 10 },
    fridge: { s: 0.6, rise: 12, dx: 0 },
    lamp1:  { s: 0.5, rise: 5, dx: 0 },
    lamp2:  { s: 0.45, rise: 5, dx: 0 },
    lamp3:  { s: 0.35, rise: 5, dx: 0 },
    plant2: { s: 0.5,  rise: 5, dx: 0 },
    book:   { s: 0.3,  rise: 10, dx: 0 },
    mirror: { s: 0.6, rise: 10, dx: 0 },    // 落地穿衣镜 1×1（起始值，等你给数）

    /* ---- 大图3（你命名好的 23 件）· 起始值：先给一版能看，等你逐件给数 ----
       键名对应拷进 assets/items/<key>.png 的图；s/rise 按旧基准写、dx 可改 */
    books2: { s: 0.4, rise: 10, dx: 0 },   // 书架3（撞名另起）
    trash:  { s: 0.3,  rise: 8,  dx: 0 },   // 垃圾桶
    dish:   { s: 0.45, rise: 8,  dx: 0 },   // 培养皿
    ptoy1:  { s: 0.5, rise: 8,  dx: 0 },   // 宠物玩具1
    ptoy2:  { s: 0.5, rise: 8,  dx: 0 },   // 宠物玩具2
    pbed:   { s: 0.5, rise: 10, dx: 0 },   // 宠物窝
    pbed2:  { s: 0.5, rise: 8,  dx: 0 },   // 宠物窝2
    slipper:{ s: 0.2, rise: 10,  dx: 0 },   // 拖鞋
    orn:    { s: 0.4,  rise: 8,  dx: 0 },   // 摆件
    cab5:   { s: 0.45,  rise: 10, dx: 0 },   // 橱柜5
    sink:   { s: 0.5,  rise: 12, dx: 0 },   // 洗手
    ink:    { s: 0.4,  rise: 6,  dx: 0 },   // 砚台
    shower: { s: 0.3,  rise: 8,  dx: 0 },   // 花洒
    lug:    { s: 0.6,  rise: 8,  dx: 0 },   // 行李箱
    stand:  { s: 0.8,  rise: 10,  dx: 5 },   // 衣帽架
    bag:    { s: 0.4,  rise: 8,  dx: 0 },   // 袋子
    box:    { s: 0.65,  rise: 15,  dx: 0, rot: 13, sh: -13 },   // 集装盒
    umb1:   { s: 0.4,  rise: 4,  dx: 0 },   // 雨伞1
    umb2:   { s: 0.4,  rise: 6,  dx: 0 },   // 雨伞2
    rack:   { s: 0.5, rise: 15,  dx: 5, rot: 13, sh:-13 },   // 鞋架
    scent1: { s: 0.5,  rise: 4,  dx: 0 },   // 香薰1
    scent2: { s: 0.5,  rise: 6,  dx: 0 },   // 香薰2
    tank:   { s: 0.4, rise: 10, dx: 0 },   // 鱼缸

    /* ---- 大图4（你命名好的 15 件）· 起始值：先给一版能看，等你逐件给数 ----
       键名对应拷进 assets/items/<key>.png 的图；s/rise 按旧基准写、dx 可改 */
    fridge2:{ s: 0.7,  rise: 17, dx: -7, rot: -10, sh: 13 },   // 冰箱2
    fridge3:{ s: 0.6,  rise: 23, dx: -3, rot: -10, sh: 13 },   // 冰箱3
    bathr:  { s: 0.8,  rise: 12, dx: 0 },   // 浴室
    basin:  { s: 0.5,  rise: 12, dx: 0 },   // 洗手盆
    toilet: { s: 0.55, rise: 14, dx: 0 },   // 马桶
    table1: { s: 0.55, rise: 25, dx: 0 },   // 餐桌1
    table2: { s: 0.55, rise: 25, dx: 0 },   // 餐桌2
    cdesk1: { s: 0.6, rise: 15, dx: 8, rot: 10, sh: -13 },   // 电脑桌1
    cdesk2: { s: 0.8, rise: 15, dx: 8, rot: 10, sh: -13 },   // 电脑桌2
    cupb2:  { s: 0.6, rise: 15, dx: 5, rot: 10, sh: -13 },   // 碗柜2
    cupb3:  { s: 0.6, rise: 15, dx: 5, rot: 10, sh:-13 },   // 碗柜3
    shelf3: { s: 0.5, rise: 15, dx: 0 },   // 储物架
    hamper: { s: 0.3,  rise: 10,  dx: 0 },   // 脏衣篓
    washer: { s: 0.5,  rise: 12, dx: 0 },   // 洗衣机
    shelf4: { s: 0.65, rise: 15, dx: 0 },   // 储物架2
    /* ---- 地毯（rug1/rug2.png）：地上平铺的画，平贴地板、不占高 → rise 0。
       渲染不进"立件"流程（画成贴地、永远压在任意家具/小人下面）。
       这里的 s = 乘在"占地宽度"上的图形缩放：>1 放大、<1 缩小，
       直接改 s 就能调地毯大小（rise/dx 对它无意义）。---- */
    rug1:   { s: 0.6, rise: 0, dx: 0 },
    rug2:   { s: 0.6, rise: 0, dx: 0 }
  };
  var RISE_BASE = 62; // 未列入 SCAL 的 PNG 家具，落地偏移默认取这个（与床一致）
  function effS(k) {
    return (SCAL[k] && SCAL[k].s != null) ? SCAL[k].s : 1;
  }
  function effRise(k) {
    return (SCAL[k] && SCAL[k].rise != null) ? SCAL[k].rise : RISE_BASE;
  }
  function effDX(k) {
    return (SCAL[k] && SCAL[k].dx != null) ? SCAL[k].dx : 0;
  }
  function effROT(k) {
    return (SCAL[k] && SCAL[k].rot != null) ? SCAL[k].rot : 0;
  }
  function effSH(k) {
    return (SCAL[k] && SCAL[k].sh != null) ? SCAL[k].sh : 0;
  }

  /* ------------------------------------------------------------
     [停用存档] 原"微调条"交互：页面上用小−/大＋/低▼/高▲逐件边看
     边调、再把数值烧进代码。按用户最终决定不走这套——改为上方
     SCAL 内部参数表、由用户直接给数值。以下整段注释留作备忘，
     真要恢复时取消注释并按需接回 state.sc/off 与 szbar 按钮即可。
     ------------------------------------------------------------ */

  var app = document.getElementById("app");
  var svgHost, stageEl, readoutEl, selWhoEl, selDelBtn, selMirBtn;
  var headHomeEl, headSelEl, headZoneEl;
  var lastGeoText = "";
  var flashTimer = 0;

  /* 家具库（立式家具类）：占地 w×h 格（w 沿左墙方向、h 沿右墙方向）
     每个 kind 都有 assets/items/<k>.png，无 emoji 占位。
     旧图（床/书架/玩偶/绿植/椅子）与新画集共存。 */
  var CAT = [
    { k: "bed",    name: "床",     w: 2, h: 2, c: "#f4c6cf" },   // ★锁定
    { k: "bed2",   name: "床2",    w: 1, h: 2, c: "#f6c9d4" },
    { k: "sofa",   name: "沙发",   w: 2, h: 1, c: "#f7ddb0" },
    { k: "sofa2",  name: "沙发2",  w: 1, h: 1, c: "#f9e3bf" },
    { k: "sofa3",  name: "沙发3",  w: 1, h: 1, c: "#fbe8c9" },
    { k: "coffee", name: "茶几",   w: 2, h: 1, c: "#e9dab8" },
    { k: "desk",   name: "书桌",   w: 2, h: 1, c: "#e3cf9f" },
    { k: "swivel", name: "旋转椅", w: 1, h: 1, c: "#d9d4e8" },
    { k: "chair",  name: "椅子",   w: 1, h: 1, c: "#eed2bd" },
    { k: "chair2", name: "椅子2",  w: 1, h: 1, c: "#f0ddca" },
    { k: "tvCab",  name: "电视柜", w: 3, h: 1, c: "#cdd7ef" },
    { k: "cab1",   name: "橱柜",   w: 2, h: 1, c: "#cfe0d6" },
    { k: "cab2",   name: "橱柜2",  w: 1, h: 1, c: "#d6e6ce" },
    { k: "cab3",   name: "橱柜3",  w: 1, h: 1, c: "#d8dcec" },
    { k: "cab4",   name: "橱柜4",  w: 1, h: 1, c: "#dfd3c4" },
    { k: "ward",   name: "衣柜",   w: 1, h: 2, c: "#d7cfe8" },
    { k: "mirror", name: "镜子",   w: 1, h: 1, c: "#d5e1ef" },  // 落地穿衣镜（走地面家具）
    { k: "cupb",   name: "碗柜",   w: 2, h: 1, c: "#ecd9cf" },
    { k: "fridge", name: "冰箱",   w: 1, h: 1, c: "#dbe7f2" },
    { k: "books",  name: "书架",   w: 1, h: 2, c: "#cfc4e6" },
    { k: "lamp1",  name: "台灯",   w: 1, h: 1, c: "#ffe3a6" },
    { k: "lamp2",  name: "台灯2",  w: 1, h: 1, c: "#ffecc0" },
    { k: "lamp3",  name: "台灯3",  w: 1, h: 1, c: "#f7ddb0" },
    { k: "plant",  name: "绿植",   w: 1, h: 1, c: "#cfe6c6" },
    { k: "plant2", name: "绿植2",  w: 1, h: 1, c: "#bfe2b4" },
    { k: "teddy",  name: "玩偶",   w: 1, h: 1, c: "#f0c19e" },
    { k: "book",   name: "书",     w: 1, h: 1, c: "#eed9a8" },

    /* ---- 大图3 抠图（你命名好的 23 件）· 占地/显示名先给一版，你目测后改 ----
       键名 = assets/items/<key>.png（由 cut/中文名 拷入）；显示名若有撞名我改了 */
    { k: "books2", name: "书架3",  w: 1, h: 1, c: "#d0c7e2" },  // 你命名"书架"，和现有 books(书架) 撞名 → 另起"书架3"，可改
    { k: "trash",  name: "垃圾桶", w: 1, h: 1, c: "#cfd2d6" },
    { k: "dish",   name: "培养皿", w: 1, h: 1, c: "#c9e2e0" },
    { k: "ptoy1",  name: "宠物玩具1", w: 1, h: 1, c: "#f5ddb4" },
    { k: "ptoy2",  name: "宠物玩具2", w: 1, h: 1, c: "#f0cec6" },
    { k: "pbed",   name: "宠物窝", w: 1, h: 1, c: "#ebd8c4" },
    { k: "pbed2",  name: "宠物窝2", w: 1, h: 1, c: "#f3d8e0" },
    { k: "slipper",name: "拖鞋",   w: 1, h: 1, c: "#f4cdbe" },
    { k: "orn",    name: "摆件",   w: 1, h: 1, c: "#efe6c4" },
    { k: "cab5",   name: "橱柜5",  w: 1, h: 1, c: "#d5dfee" },
    { k: "sink",   name: "洗手",   w: 1, h: 1, c: "#cde6f1" },
    { k: "ink",    name: "砚台",   w: 1, h: 1, c: "#ccd0de" },
    { k: "shower", name: "花洒",   w: 1, h: 1, c: "#cfe4f0" },
    { k: "lug",    name: "行李箱", w: 1, h: 1, c: "#d9d3e6" },
    { k: "stand",  name: "衣帽架", w: 1, h: 1, c: "#e6d6c6" },
    { k: "bag",    name: "袋子",   w: 1, h: 1, c: "#e7d0d2" },
    { k: "box",    name: "集装盒", w: 1, h: 2, c: "#d7e8d4" },
    { k: "umb1",   name: "雨伞1",  w: 1, h: 1, c: "#cfe0f2" },
    { k: "umb2",   name: "雨伞2",  w: 1, h: 1, c: "#e0d5ee" },
    { k: "rack",   name: "鞋架",   w: 1, h: 2, c: "#ded1b8" },
    { k: "scent1", name: "香薰1",  w: 1, h: 1, c: "#f6e2c2" },
    { k: "scent2", name: "香薰2",  w: 1, h: 1, c: "#f0d8e0" },
    { k: "tank",   name: "鱼缸",   w: 1, h: 1, c: "#bfe0ec" },

    /* ---- 大图4 抠图（你命名好的 15 件）· 占地/显示名先给一版，你目测后改 ----
       键名 = assets/items/<key>.png（已由 cut/中文名 拷入）；占地 w×h 是我先估的，错了我按你给的真实占地改 */
    { k: "fridge2", name: "冰箱2",  w: 2, h: 1, c: "#d3e4f2" },
    { k: "fridge3", name: "冰箱3",  w: 2, h: 1, c: "#cfe0f0" },
    { k: "bathr",   name: "浴室",   w: 1, h: 1, c: "#cfe4ef" },
    { k: "basin",   name: "洗手盆", w: 1, h: 1, c: "#cde6f1" },
    { k: "toilet",  name: "马桶",   w: 1, h: 1, c: "#e2e9ef" },
    { k: "table1",  name: "餐桌1",  w: 2, h: 2, c: "#edd9b0" },
    { k: "table2",  name: "餐桌2",  w: 2, h: 2, c: "#f0dab4" },
    { k: "cdesk1",  name: "电脑桌1", w: 1, h: 2, c: "#e6cf9f" },
    { k: "cdesk2",  name: "电脑桌2", w: 1, h: 2, c: "#ecd5a6" },
    { k: "cupb2",   name: "碗柜2",  w: 1, h: 2, c: "#efdccb" },
    { k: "cupb3",   name: "碗柜3",  w: 1, h: 2, c: "#efd9c6" },
    { k: "shelf3",  name: "储物架", w: 1, h: 1, c: "#d8cbb6" },
    { k: "hamper",  name: "脏衣篓", w: 1, h: 1, c: "#f0d3c4" },
    { k: "washer",  name: "洗衣机", w: 1, h: 1, c: "#dbe7f2" },
    { k: "shelf4",  name: "储物架2", w: 1, h: 1, c: "#e0d2bf" },

    /* ---- 地毯：地上的平铺装饰。 rug:true = 画成贴地的毯子（不是立着的家具），
       可以摆在任意家具/小人下方；占地只跟"别的毯子"互斥，不和家具抢格。---- */
    { k: "rug1",   name: "地毯",   w: 2, h: 2, c: "#ecd9bd", rug: true },
    { k: "rug2",   name: "地毯2",  w: 2, h: 2, c: "#e4d6cf", rug: true }
  ];

  // 用户要求：家具列表按"名字"排，别再按上传/收录顺序 → 同种类的家具聚在一起
  // （床/床2、沙发/2/3、地毯/地毯2…）。存盘只存键名、不存顺序，所以随便排。
  CAT.sort(function (a, b) {
    var an = a.name, bn = b.name;
    return an < bn ? -1 : an > bn ? 1 : 0;
  });

  function catFind(k) {
    for (var i = 0; i < CAT.length; i++) if (CAT[i].k === k) return CAT[i];
    return null;
  }
  function catOf(k) {
    return catFind(k) || CAT[0];
  }
  function isRug(it) {
    var c = catFind(it && it.k);
    return !!(c && c.rug);
  }

  var items = [];               // 已摆放家具
  var nextU = 1;
  var charObj = { i: 10, j: 10 }; // 小人占一格（12×12 里停在前区空位）
  var drag = null;              // {type:'i'/'c',...}，多件整批时 type:'z'
  var sel = null;               // {type:'i',u} | {type:'c'} | {type:'z',u}
  var showGrid = true;          // 地板 12×12 格线显隐（分区条「格线」chip 切；视图开关不进存档）

  /* ---- 分区（区域边界 + 分区条可多区点亮浅色）----
     一个分区 = 一组地板格子 + 一条可区分色边界 + 一块可开关的浅色填充。
     边界线常驻（细色边把房间分开，和原来一样）；浅色填充平时不铺，要不要亮某一区
     由家具列表顶部"分区条"控制：点某区 chip = 点亮/熄灭它，可多个区同时亮；
     行尾 ★ = 一键全亮 / 再点全熄。点亮状态 z.col 随场景存档。
     格线、家具都画在填充/边界上面。分区之间不重叠：往当前区加格时会从别的区"抢"过来。
     分区模式：点顶栏"分区"进入。拖过空白 = 划一片加进当前区；重拖已涂的当前区 = 抹掉
     （按"矩形里当前区的格是否大半"判涂/抹）；单击 = 加/减一格。
     顶栏分区表横滑点 tab 切当前区，右侧删除/完成。删区只删色块，家具保留。 */
  var ZONES = [];               // 分区实例 {u,name,c,cells:[{i,j}...],col:0/1}（col=当前是否点亮它自己的浅色）
  var zNextU = 1;
  var zoneMode = false;         // true = 正在画分区（编辑模式）
  var zCurU = 0;                // 分区模式下当前分区 u（0=还没有）
  var zD = null;                // 画分区按下状态 {si,sj,i,j}（拖动实时更新 i,j）
  var ZONE_A = 0.2;             // 分区色块不透明度=20%（用户调浅：透明度加到 80%，更透）
  var ZONE_COLS = [
    "#e06a86", "#8a7fd8", "#53a878", "#d9a24a", "#5d93c9",
    "#d76a97", "#8fae47", "#cc8350", "#55a5a6", "#62b6d4", "#e0a3c8"
  ];

  var ITEMDIR = "assets/items/";
  var iconImg = {};             // k -> 已载入的 Image
  var iconReady = {};           // k -> 是否加载成功

  function el(id) { return document.getElementById(id); }

  /* ---------------- 初始摆放：没有任何档 & 样板间为空时的兜底（defaultScene 里那 7 件）
     真正的"人 人 第一次打开看到的样板间"由 FIRST_HOME 决定，别往这里撒示例件。 ---------------- */

  /* ---------------- 场景存档（IndexedDB 优先 → localStorage 兜底 → 纯内存） ----
     "场景" = 家具布局 + 小人 + 分区色块 + 墙/地板（墙纸套或纯色）一套完整搭配。
     first_home：内置样板间，每个人第一次打开小工具都看到它；
     之后各自的操作随时存成自己的档，下次打开 = 上次退出的样子。
     小红书小工具的三方 WebView 里 localStorage 常被禁用/整段清空，同款记账本靠
     IndexedDB 落盘，所以这里以 IndexedDB 为主。任一后端失败逐级降级、绝不崩。 */
  var SAVEKEY = "dreamhouse_oblique_layout_v1";
  var DBNAME = "dreamhouse_oblique_db", DSTORE = "layout";
  var idbAvailable = (typeof indexedDB !== "undefined");
  var idbDb = null, idbOpening = false, idbWait = [];
  var lsOK = false, memD = null;
  try { localStorage.setItem("__dh", "1"); localStorage.removeItem("__dh"); lsOK = true; } catch (e) { lsOK = false; }

  // 内置样板间 first_home = 用户从页面"长按左上折章"导出的整屏场景（家具+小人+分区+墙/地板）。
  // 别改它——人人第一次打开都长这样；之后各自操作存各自的档，下次开 = 自己上次退出的样子。
  var FIRST_HOME =
  '{"v":2,"ch":{"i":6,"j":9},"L":[{"k":"rug1","i":2,"j":2,"w":2,"h":2,"m":0},{"k":"bed","i":2,"j":0,"w":2,"h":2,"m":0},{"k":"ward","i":0,"j":0,"w":1,"h":2,"m":0},{"k":"lamp1","i":1,"j":0,"w":1,"h":1,"m":0},{"k":"cab2","i":4,"j":0,"w":1,"h":1,"m":1},{"k":"mirror","i":0,"j":2,"w":1,"h":1,"m":0},{"k":"slipper","i":4,"j":3,"w":1,"h":1,"m":0},{"k":"tvCab","i":2,"j":10,"w":3,"h":1,"m":0},{"k":"sofa","i":3,"j":5,"w":2,"h":1,"m":0},{"k":"sofa2","i":2,"j":5,"w":1,"h":1,"m":0},{"k":"coffee","i":3,"j":6,"w":2,"h":1,"m":0},{"k":"tank","i":1,"j":9,"w":1,"h":1,"m":1},{"k":"trash","i":1,"j":3,"w":1,"h":1,"m":0},{"k":"trash","i":2,"j":6,"w":1,"h":1,"m":0},{"k":"rug2","i":5,"j":5,"w":2,"h":2,"m":0},{"k":"chair","i":5,"j":7,"w":1,"h":1,"m":1},{"k":"cupb3","i":8,"j":8,"w":1,"h":2,"m":0},{"k":"cupb2","i":8,"j":10,"w":1,"h":2,"m":0},{"k":"fridge2","i":10,"j":8,"w":2,"h":1,"m":0},{"k":"fridge3","i":1,"j":6,"w":2,"h":1,"m":1},{"k":"trash","i":11,"j":11,"w":1,"h":1,"m":0},{"k":"trash","i":10,"j":11,"w":1,"h":1,"m":0},{"k":"table1","i":9,"j":4,"w":2,"h":2,"m":0},{"k":"bathr","i":6,"j":0,"w":1,"h":1,"m":0},{"k":"basin","i":6,"j":2,"w":1,"h":1,"m":0},{"k":"cdesk1","i":10,"j":0,"w":1,"h":2,"m":1},{"k":"shelf3","i":11,"j":0,"w":1,"h":1,"m":1},{"k":"rug2","i":9,"j":1,"w":2,"h":2,"m":0},{"k":"bathr","i":7,"j":0,"w":1,"h":1,"m":0},{"k":"washer","i":0,"j":11,"w":1,"h":1,"m":0},{"k":"swivel","i":8,"j":2,"w":1,"h":1,"m":0},{"k":"plant2","i":0,"j":8,"w":1,"h":1,"m":0},{"k":"plant","i":0,"j":6,"w":1,"h":1,"m":0},{"k":"shower","i":0,"j":10,"w":1,"h":1,"m":0},{"k":"hamper","i":1,"j":11,"w":1,"h":1,"m":0}],"zones":[{"name":"客厅","c":"#e06a86","cells":[[6,5],[1,5],[1,6],[1,7],[1,8],[1,9],[1,10],[2,5],[2,6],[2,7],[2,8],[2,9],[2,10],[2,11],[3,5],[3,6],[3,7],[3,8],[3,9],[3,10],[3,11],[4,5],[4,6],[4,7],[4,8],[4,9],[4,10],[4,11],[5,5],[5,6],[5,7],[5,8],[5,9],[5,10],[5,11],[6,6],[6,7],[6,8],[6,9],[6,10],[6,11],[1,11]]},{"name":"卧室","c":"#8a7fd8","cells":[[0,0],[0,1],[0,2],[0,3],[1,0],[1,1],[1,2],[1,3],[2,0],[2,1],[2,2],[2,3],[3,0],[3,1],[3,2],[3,3],[4,0],[4,1],[4,2],[4,3]]},{"name":"餐厅","c":"#53a878","cells":[[8,4],[8,5],[9,4],[9,5],[9,6],[10,4],[10,5],[10,6],[11,4],[11,5],[11,6]]},{"name":"书房","c":"#d9a24a","cells":[[8,0],[8,1],[8,2],[9,0],[9,1],[9,2],[10,0],[10,1],[10,2],[11,0],[11,1],[11,2]]},{"name":"阳台","c":"#5d93c9","cells":[[0,4],[0,5],[0,6],[0,7],[0,8],[0,9],[0,10],[0,11]]},{"name":"厨房","c":"#d76a97","cells":[[8,8],[8,9],[8,10],[8,11],[9,8],[9,9],[9,10],[9,11],[10,8],[10,9],[10,10],[10,11],[11,8],[11,9],[11,10],[11,11]]},{"name":"儿童房","c":"#8fae47","cells":[]},{"name":"储物间","c":"#cc8350","cells":[]},{"name":"电竞房","c":"#55a5a6","cells":[]},{"name":"卫浴间","c":"#62b6d4","cells":[[6,0],[7,0],[6,1],[6,2],[7,1],[7,2]]},{"name":"衣帽间","c":"#e0a3c8","cells":[]}],"wall":{"t":"c","c":"#f7d8cf"},"floor":{"t":"c","c":"#fdf9ef"}}';
  function themeByDir(dir) {
    for (var i = 0; i < THEMES.length; i++) if (THEMES[i].d === dir) return THEMES[i];
    return null;
  }
  // 一整套空分区（对应"一打开就有客厅/卧室…"那批固定区）
  function blankZones() {
    var zs = [];
    for (var q = 0; q < ZCOUNT; q++) {
      var nm = q < ZNAME_POOL.length ? ZNAME_POOL[q] : "分区" + (q - ZNAME_POOL.length + 1);
      zs.push({ name: nm, c: ZONE_COLS[q % ZONE_COLS.length], cells: [] });
    }
    return zs;
  }
  // 没有任何档 & 样板间还是空时的兜底默认场景
  function defaultScene() {
    var L = [];
    function add(k, i, j) { var c = catOf(k); L.push({ k: k, i: i, j: j, w: c.w, h: c.h, m: 0 }); }
    add("teddy", 0, 0); add("bed", 0, 3); add("sofa", 0, 7);
    add("books", 2, 0); add("plant", 4, 5); add("chair", 9, 9); add("mirror", 0, 1);
    return { v: 2, ch: { i: 10, j: 10 }, L: L, zones: blankZones(),
      wall: { t: "c", c: wallL }, floor: { t: "c", c: floorC } };
  }

  /* ---- 把运行态装成场景快照 ---- */
  function sceneObj() {
    var out = { v: 2, ch: { i: charObj.i, j: charObj.j }, L: [], zones: [], wall: null, floor: null };
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      out.L.push({ k: it.k, i: it.i, j: it.j, w: it.w, h: it.h, m: it.m ? 1 : 0 });
    }
    for (var zi = 0; zi < ZONES.length; zi++) {
      var z = ZONES[zi], cs = [];
      for (var k = 0; k < z.cells.length; k++) cs.push([z.cells[k].i, z.cells[k].j]);
      var zj = { name: z.name, c: z.c, cells: cs };
      if (z.col) zj.col = 1;                 // 点亮着的分区记下开关；熄灭的不记（旧档兼容）
      out.zones.push(zj);
    }
    out.wall = THEME ? { t: "d", d: THEME.d } : { t: "c", c: wallL };
    out.floor = floorTheme ? { t: "d", d: floorTheme.d } : { t: "c", c: floorC };
    if (winPhoto) out.win = { img: winPhoto };   // 窗外照片（缩过的小图 dataURL）
    return out;
  }
  function sceneJson() { return JSON.stringify(sceneObj()); }
  /* 把快照对象装进运行态（items/ZONES/小人/墙/地板）。返回是否装上。
     旧档（v1 只存过家具+小人）升级：缺分区 → 空分区；缺墙/地板 → 默认那套。 */
  function applyScene(o) {
    if (!o || typeof o !== "object") return false;
    var L = o.L || [], zones = Array.isArray(o.zones) ? o.zones : blankZones();
    var got = [];
    for (var i = 0; i < L.length; i++) {
      var d = L[i], c = catFind(d.k);
      // 目录里已删掉的件（如书架2）、或越界的旧数据：跳过那一件，别崩、也别留透明空位
      if (!c || d.i < 0 || d.j < 0 || d.i + d.w > NCELL || d.j + d.h > NCELL) continue;
      got.push({ u: nextU++, k: d.k, i: d.i, j: d.j, w: d.w, h: d.h, m: d.m ? true : false });
    }
    items.length = 0;
    for (var g = 0; g < got.length; g++) items.push(got[g]);
    charObj.i = 10; charObj.j = 10;
    if (o.ch && o.ch.i >= 0 && o.ch.i < NCELL && o.ch.j >= 0 && o.ch.j < NCELL) {
      charObj.i = o.ch.i; charObj.j = o.ch.j;
    }
    ZONES = [];
    for (var q = 0; q < zones.length; q++) {
      var zz = zones[q], cs = [];
      if (zz && zz.cells) {
        for (var k = 0; k < zz.cells.length; k++) {
          var cl = zz.cells[k];
          var ii = (cl && cl.length) ? cl[0] : (cl ? cl.i : -1);
          var jj = (cl && cl.length) ? cl[1] : (cl ? cl.j : -1);
          if (ii < 0 || jj < 0 || ii >= NCELL || jj >= NCELL) continue;
          cs.push({ i: ii, j: jj });
        }
      }
      ZONES.push({ u: zNextU++, name: (zz && zz.name) || "分区" + (q + 1),
        c: (zz && zz.c) || ZONE_COLS[q % ZONE_COLS.length], cells: cs,
        col: !!(zz && zz.col) });
    }
    // 名字池后来新增的区（如「电竞房」）给旧档补成空区，老玩家也能点名它（新档 blankZones 已自带）
    for (var pz = 0; pz < ZNAME_POOL.length; pz++) {
      var pname = ZNAME_POOL[pz], pExists = false;
      for (var qa = 0; qa < ZONES.length; qa++) if (ZONES[qa].name === pname) { pExists = true; break; }
      if (!pExists) ZONES.push({ u: zNextU++, name: pname,
        c: ZONE_COLS[pz % ZONE_COLS.length], cells: [], col: false });
    }
    zCurU = ZONES.length ? ZONES[0].u : 0;
    var w = o.wall || { t: "c", c: wallL };
    var f = o.floor || { t: "c", c: floorC };
    if (w.t === "d") {
      var tw = themeByDir(w.d);
      if (tw) { THEME = tw; ensureTheme(tw.d); }
      else { THEME = null; wallL = w.c || wallL; }
    } else { THEME = null; wallL = w.c || wallL; }
    if (f.t === "d") {
      var tf = themeByDir(f.d);
      if (tf) { floorTheme = tf; ensureTheme(tf.d); }
      else { floorTheme = null; floorC = f.c || floorC; }
    } else { floorTheme = null; floorC = f.c || floorC; }
    // 窗外照片：旧档没有 win 字段就不动（保持默认天空）
    winPhoto = null; winOn = false; winImg = null;
    if (o.win && typeof o.win.img === "string" && o.win.img.indexOf("data:") === 0) {
      winPhoto = o.win.img;
      loadWinImg();
    }
    return true;
  }
  function ensureActiveThemes() {
    if (THEME) ensureTheme(THEME.d);
    if (floorTheme) ensureTheme(floorTheme.d);
  }

  // IndexedDB：同一进程只开一次库；开成功前发起的读写都排队等它
  function openIDB(done) {
    if (idbDb) { done(idbDb); return; }
    if (idbOpening) { idbWait.push(done); return; }
    if (!idbAvailable) { done(null); return; }
    idbOpening = true;
    var r;
    try { r = indexedDB.open(DBNAME, 1); }
    catch (e) { idbAvailable = false; idbOpening = false; done(null); return; }
    r.onupgradeneeded = function (ev) {
      var db = ev.target.result;
      if (!db.objectStoreNames.contains(DSTORE)) db.createObjectStore(DSTORE);
    };
    r.onsuccess = function () {
      idbDb = r.result; idbOpening = false;
      var w = idbWait; idbWait = [];
      for (var i = 0; i < w.length; i++) w[i](idbDb);
      done(idbDb);
    };
    r.onerror = function () {
      idbAvailable = false; idbOpening = false;
      var w = idbWait; idbWait = [];
      for (var i = 0; i < w.length; i++) w[i](null);
      done(null);
    };
    r.onblocked = function () {};
  }
  var txList = [];
  function idbWrite(json) {
    try {
      var tx = idbDb.transaction(DSTORE, "readwrite");
      var st = tx.objectStore(DSTORE);
      st.put(json, SAVEKEY);
      txList.push(tx);   // 持引用等事务落地，防止被回收中止
      tx.oncomplete = tx.onerror = function () {
        var k = txList.indexOf(tx); if (k >= 0) txList.splice(k, 1);
      };
    } catch (e) {}
  }
  function idbRead(cb) {
    try {
      var tx = idbDb.transaction(DSTORE, "readonly");
      var req = tx.objectStore(DSTORE).get(SAVEKEY);
      req.onsuccess = function () { cb(req.result || null); };
      req.onerror = function () { cb(null); };
    } catch (e) { cb(null); }
  }
  function putElsewhere(json) {
    if (lsOK) { try { localStorage.setItem(SAVEKEY, json); return; } catch (e) { lsOK = false; } }
    memD = json;   // 连 localStorage 都没有：纯内存兜底（本次会话内有效）
  }
  // 每次操作落定存一份（拖家具/新加/收回/镜像/画区/换墙纸地板都调）；写是异步的，不阻塞交互
  function saveLayout() {
    var json;
    try { json = sceneJson(); } catch (e) { return; }
    openIDB(function (db) {
      if (db) idbWrite(json);   // 小红书容器主渠道
      else putElsewhere(json);  // IDB 开不起来 → 退 localStorage/内存
    });
  }
  function peekLS() {
    if (!lsOK) return null;
    try { return localStorage.getItem(SAVEKEY); } catch (e) { lsOK = false; return null; }
  }
  // 打开瞬间：先同步读本地快档，没有就上"样板间"(first_home 或默认)，立刻画出来
  function loadOrSeed() {
    var o = null, raw = peekLS();
    if (raw) { try { o = JSON.parse(raw); } catch (e) { o = null; } }
    if (!o || !applyScene(o)) {
      if (FIRST_HOME) { try { o = JSON.parse(FIRST_HOME); } catch (e) { o = null; } }
      if (!o || !applyScene(o)) applyScene(defaultScene());
    }
  }
  // 再从 IndexedDB 异步补真档：读到就覆盖并重绘（容器里布局的真正来源）
  function loadIDB() {
    if (!idbAvailable) return;
    openIDB(function (db) {
      if (!db) return;
      idbRead(function (raw) {
        if (!raw) return;
        try {
          if (applyScene(JSON.parse(raw))) {
            ensureActiveThemes();
            render();
            buildZoneChips();
            updateSel();
          }
        } catch (e) {}
      });
    });
  }
  // 导出当前整套搭配的 JSON 文本（给设计者复制回贴 → 填成 FIRST_HOME）
  function exportSceneText() {
    try { return sceneJson(); } catch (e) { return ""; }
  }

  /* ---------------- 占位判定 ---------------- */
  /* 镜像 = 把"图画 + 它脚下这块占地"整体绕过自己中心的竖直轴翻一次。
     斜投影下左右镜像等于地面两轴互换，所以非正方块镜像后占地会真换向
     （w×h ↔ h×w）。菱形格上"就地镜像"的角本会落在半格（骑在格线上），
     effAt 把它就近取到最近的整格安放，保证镜像完家具一定站在整格里；
     正方块(w=h)占地对称，不换向不移格。 */
  function effAt(i, j, w, h, m) {
    if (!m || w === h) return { i: i, j: j, w: w, h: h };
    var iT = i + (w - h) / 2, jT = j + (h - w) / 2;
    var w2 = h, h2 = w;
    var rs = [Math.floor(iT), Math.ceil(iT)], cs = [Math.floor(jT), Math.ceil(jT)];
    var cI = i + w / 2, cJ = j + h / 2;
    var bI = null, bJ = null, bD = 1e9;
    for (var a = 0; a < 2; a++) {
      for (var b = 0; b < 2; b++) {
        var ii = rs[a], jj = cs[b];
        if (ii < 0 || jj < 0 || ii + w2 > NCELL || jj + h2 > NCELL) continue;
        var dd = Math.abs(ii + w2 / 2 - cI) + Math.abs(jj + h2 / 2 - cJ);
        if (dd < bD - 1e-6) { bD = dd; bI = ii; bJ = jj; }
      }
    }
    if (bI === null) { // 无界内候选（极少）：夹回界内
      bI = Math.max(0, Math.min(NCELL - w2, Math.round(iT)));
      bJ = Math.max(0, Math.min(NCELL - h2, Math.round(jT)));
    }
    return { i: bI, j: bJ, w: w2, h: h2 };
  }
  // 画画用的排序深度 = 图画中心所在格 (effAt 实际占地中心) 的 i+j 和。
  // 镜像会把非正方件的占地挪到就近整格、中心跟着动，排序必须用它自己的
  // 真实中心来排，否则镜像后"后面的物件盖到前面的物件"。
  function picDepth(it, x, y) {
    var e = effAt(x, y, it.w, it.h, it.m);
    return (e.i + e.w / 2) + (e.j + e.h / 2);
  }
  function inB(x, y, w, h) { return x >= 0 && y >= 0 && x + w <= NCELL && y + h <= NCELL; }
  function ov(it, x, y, w, h) {
    var e = effAt(it.i, it.j, it.w, it.h, it.m);
    return !(x >= e.i + e.w || x + w <= e.i || y >= e.j + e.h || y + h <= e.j);
  }
  /* 占地互斥查询。onlyRugs=true 表示"在摆/移的是地毯"：地毯只跟别的毯子抢格，
     可以压在家具、小人下面；否则(摆家具/小人)只跟家具抢格，压到毯子没事。
     判"是不是毯子"按正在判断的这件 it 自己来，与放的人无关。 */
  function occupiedByItem(x, y, w, h, ignoreU, onlyRugs) {
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (it.u === ignoreU) continue;
      if (ov(it, x, y, w, h)) {
        var rug = isRug(it);
        if (onlyRugs ? rug : !rug) return true;
      }
    }
    return false;
  }
  function charInside(x, y, w, h) {
    return x <= charObj.i && charObj.i < x + w && y <= charObj.j && charObj.j < y + h;
  }
  function placeFree(x, y, w, h, ignoreU, allowChar, placingRug) {
    if (!inB(x, y, w, h)) return false;
    if (placingRug) return !occupiedByItem(x, y, w, h, ignoreU, true);
    if (occupiedByItem(x, y, w, h, ignoreU, false)) return false;
    if (!allowChar && charInside(x, y, w, h)) return false;
    return true;
  }
  function findFree(w, h, placingRug) {
    for (var y = 0; y + h <= NCELL; y++) {
      for (var x = 0; x + w <= NCELL; x++) {
        if (placeFree(x, y, w, h, -1, false, placingRug)) return { i: x, j: y };
      }
    }
    return null;
  }
  // 点某一格选家具：盖在上面的立件优先；压不到立件时才轮到下面的地毯（可穿选）。
  function itemAtCell(i, j) {
    var rug = null;
    for (var n = 0; n < items.length; n++) {
      var it = items[n];
      var e = effAt(it.i, it.j, it.w, it.h, it.m);
      if (i >= e.i && i < e.i + e.w && j >= e.j && j < e.j + e.h) {
        if (isRug(it)) { if (!rug) rug = it; }
        else return it;
      }
    }
    return rug;
  }

  /* ---------------- 分区：基础数据操作 ---------------- */
  function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  function hexRGB(c) {
    var r = parseInt(c.substr(1, 2), 16);
    var gg = parseInt(c.substr(3, 2), 16);
    var b = parseInt(c.substr(5, 2), 16);
    return r + "," + gg + "," + b;
  }
  function zGet(u) {
    for (var i = 0; i < ZONES.length; i++) if (ZONES[i].u === u) return ZONES[i];
    return null;
  }
  function zHas(z, i, j) {
    for (var k = 0; k < z.cells.length; k++) if (z.cells[k].i === i && z.cells[k].j === j) return true;
    return false;
  }
  // 把 (i,j) 从"别的区"里清掉（保证区与区不重叠），再加进 z
  function zAddCell(z, i, j) {
    for (var a = 0; a < ZONES.length; a++) {
      if (ZONES[a] === z) continue;
      for (var b = ZONES[a].cells.length - 1; b >= 0; b--) {
        if (ZONES[a].cells[b].i === i && ZONES[a].cells[b].j === j) ZONES[a].cells.splice(b, 1);
      }
    }
    if (!zHas(z, i, j)) z.cells.push({ i: i, j: j });
  }
  function zRmCell(z, i, j) {
    for (var b = z.cells.length - 1; b >= 0; b--) {
      if (z.cells[b].i === i && z.cells[b].j === j) { z.cells.splice(b, 1); return; }
    }
  }
  function zFillRect(z, i0, j0, i1, j1) {
    for (var i = i0; i <= i1; i++) for (var j = j0; j <= j1; j++) zAddCell(z, i, j);
  }
  var ZNAME_POOL = ["客厅", "卧室", "餐厅", "书房", "阳台", "厨房", "儿童房", "储物间", "电竞房", "卫浴间", "衣帽间"];
  var ZCOUNT = ZNAME_POOL.length;   // 固定分区个数（超出名字池就往下用"分区1、分区2…"兜底）
  /* 固定分区不再单独预生成：分区随场景一起恢复；场景里没带分区时才用 blankZones()
     兜底造一批空区（见场景存档段），进画区模式顶部可横滑、逐个上色。 */
  function zCurrent() { return zCurU ? zGet(zCurU) : null; }

  /* ---- 分区：画到 svg 上的（边界 + 浅色开关）。
       zoneEdgeSvg = 每个有格子的分区都描它自己的细色边（常驻，房间一眼分开）；
       zoneFillSvg = 浅色只在 z.col 点亮时铺（ZONE_A 透明度），没点亮就只有边界。
       zOn()：分区模式里给正在画的那个区(zCurU)铺色且深一档，方便边画边看；
       平时哪个区亮 = z.col，由下面"分区条"chip / ★ 来开关。 */
  function zOn(z) {
    if (zoneMode) return z.u === zCurU;
    return !!z.col;
  }
  function zoneFillSvg() {
    var s = "";
    for (var zi = 0; zi < ZONES.length; zi++) {
      var z = ZONES[zi], cells = z.cells;
      if (!cells.length) continue;                 // 空区没东西可画
      if (!z.col && !zOn(z)) continue;             // 平时不铺浅色：只画点亮/正在操作的分区
      var a = zOn(z) ? Math.min(1, ZONE_A + 0.18) : ZONE_A;
      var fill = "rgba(" + hexRGB(z.c) + "," + a + ")";
      for (var k = 0; k < cells.length; k++) {
        var i = cells[k].i, j = cells[k].j;
        s += '<polygon points="' + matPts(i, j, 1, 1) + '" fill="' + fill + '" stroke="none"/>';
      }
    }
    return s;
  }
  // 区描边：只在"相邻格不属于同区"的一侧画线；贴地板外沿不画（外框线已画）
  function zoneEdgeSvg() {
    var s = "";
    for (var zi = 0; zi < ZONES.length; zi++) {
      var z = ZONES[zi], cells = z.cells;
      if (!cells.length) continue;      // 边界常驻：有格子的区都描它自己的色边
      var st = "rgba(" + hexRGB(z.c) + ",0.9)";
      var d = "";
      for (var k = 0; k < cells.length; k++) {
        var i = cells[k].i, j = cells[k].j;
        if (i + 1 < NCELL && !zHas(z, i + 1, j)) d += ptSeg(i + 1, j, i + 1, j + 1);
        if (i - 1 >= 0 && !zHas(z, i - 1, j)) d += ptSeg(i, j, i, j + 1);
        if (j + 1 < NCELL && !zHas(z, i, j + 1)) d += ptSeg(i, j + 1, i + 1, j + 1);
        if (j - 1 >= 0 && !zHas(z, i, j - 1)) d += ptSeg(i, j, i + 1, j);
      }
      if (d) s += '<path d="' + d + '" fill="none" stroke="' + st + '" stroke-width="1.3" stroke-linejoin="round"/>';
    }
    return s;
  }
  function ptSeg(i1, j1, i2, j2) {
    return "M" + pStr(cellCorner(i1, j1)) + "L" + pStr(cellCorner(i2, j2));
  }
  // 分区模式下拖画/单击的实时预览（半透明高亮当前候选格）
  function zoneBoxSvg() {
    if (!zD) return "";
    var z = zCurrent();
    if (!z) return "";
    var col = "rgba(" + hexRGB(z.c) + ",0.6)";
    var i0 = Math.min(zD.si, zD.i), i1 = Math.max(zD.si, zD.i);
    var j0 = Math.min(zD.sj, zD.j), j1 = Math.max(zD.sj, zD.j);
    var s = "", d = "";
    for (var i = i0; i <= i1; i++) {
      for (var j = j0; j <= j1; j++) {
        s += '<polygon points="' + matPts(i, j, 1, 1) + '" fill="' + col + '" stroke="none"/>';
        if (i + 1 <= i1) d += ptSeg(i + 1, j, i + 1, j + 1);
        if (j + 1 <= j1) d += ptSeg(i, j + 1, i + 1, j + 1);
      }
    }
    if (j0 === j1 && i0 === i1) { // 单击单个格也描一圈
      d = ptSeg(i0, j0, i0, j0 + 1) + ptSeg(i0, j0, i0 + 1, j0) +
          ptSeg(i0 + 1, j0, i0 + 1, j0 + 1) + ptSeg(i0, j0 + 1, i0 + 1, j0 + 1);
    }
    return s + '<path d="' + d + '" fill="none" stroke="rgba(' + hexRGB(z.c) + ',1)" stroke-width="1.6" stroke-dasharray="3,3" stroke-linejoin="round"/>';
  }
  /* （整批搬已随"砍掉区操作"删除：点亮/熄灭改由分区条 chip/★ 控制，见 buildZoneChips） */

  /* ---------------- 换色小窗（左墙/地板共用；长按弹出） ----------------
     静态只有骨架：标题/说明/色块区每次弹窗按需填（墙用墙色板、地板用
     地板色板），点"取消"关窗。色块在 showPalette 里现造现绑。 */
  function wpHtml() {
    return '<div class="wpwrap" id="wpwrap" style="display:none">' +
        '<div class="wpcard">' +
          '<div class="wptitle" id="wpTitle">换个颜色</div>' +
          '<div class="wpsub" id="wpSub"></div>' +
          '<div class="wpswat" id="wpSwats"></div>' +
          '<button type="button" class="wpclose" id="wpClose">取消</button>' +
        '</div>' +
      '</div>' +
      exHtml();
  }
  /* ---- 导出当前整套场景（长按左上角"折"章弹出）：把 家具+分区+墙纸地板 那段
         JSON 拷出来 → 设计者回贴给我 → 我把它做成公共样板间 first_home。
         （普通用户不会碰它；FIRST_HOME 定了以后这套导出入口留着也无害。） ---- */
  function exHtml() {
    return '<div class="wpwrap" id="exwrap" style="display:none">' +
        '<div class="wpcard">' +
          '<div class="wptitle">导出 · first_home 样板间</div>' +
          '<div class="wpsub">这整段文字 = 你现在这屏的家具 + 分区 + 墙纸/地板搭配。点［复制］全选拷走，发给屋主设计师，即可把这套做成"人人第一次打开都看到"的公共样板间。</div>' +
          '<textarea class="exta" id="exTa" readonly></textarea>' +
          '<div class="exrow">' +
            '<button type="button" class="wpclose" id="exCopy">复制</button>' +
            '<button type="button" class="wpclose" id="exClose">关闭</button>' +
          '</div>' +
        '</div>' +
      '</div>';
  }
  function openExport() {
    var ta = el("exTa");
    if (ta) {
      ta.value = exportSceneText();
      try { ta.focus(); ta.select(); } catch (e) {}   // 自动全选 → 点复制就拿整段
    }
    var wr = el("exwrap");
    if (wr) wr.style.display = "flex";
  }
  function closeExport() {
    var wr = el("exwrap");
    if (wr) wr.style.display = "none";
  }
  function copyExport() {
    var ta = el("exTa");
    if (!ta) return;
    var ok = false;
    try {
      ta.focus(); ta.select();
      if (ta.setSelectionRange) ta.setSelectionRange(0, ta.value.length);
      ok = document.execCommand("copy");
    } catch (e) { ok = false; }
    flash(ok ? "已复制整段场景：把它发我，我就做成 first_home" : "没自动复制上：全选后手动复制这段文字即可");
  }

  /* ---------------- 命名档：长按左上「折」章 ----------------
     把当前整房（家具摆放 + 分区 + 墙纸 + 地板 + 窗外照片）存成带名字的档，
     想换回时从列表一键整套切过去。档单独存在一个 key（SVKEY）下，和每次
     自动存的 SAVEKEY 主档互不干扰；原先长按「折」的"复制整房 JSON"收进
     这个弹层作次级按钮（导出窗 z 更高，点它时盖在上面）。 */
  var SVKEY = "dreamhouse_oblique_saves_v1";
  var savedSlots = [];        // [{name, json}] 新存的放最前
  var svMem = null;           // IDB/localStorage 都不可用时的纯内存兜底
  function slotsJSON() { try { return JSON.stringify(savedSlots); } catch (e) { return null; } }
  function writeSavedSlots() {
    var json = slotsJSON();
    if (json == null) return;
    openIDB(function (db) {
      if (db) {
        try {
          var tx = db.transaction(DSTORE, "readwrite");
          tx.objectStore(DSTORE).put(json, SVKEY);
          txList.push(tx);   // 持引用等事务落地
          tx.oncomplete = tx.onerror = function () {
            var k = txList.indexOf(tx); if (k >= 0) txList.splice(k, 1);
          };
        } catch (e) {}
        return;
      }
      if (lsOK) { try { localStorage.setItem(SVKEY, json); return; } catch (e) { lsOK = false; } }
      svMem = json;   // 连 localStorage 都没有：纯内存兜底
    });
  }
  function slotsFromRaw(raw) {
    if (raw) {
      try {
        var arr = JSON.parse(raw);
        if (arr && Object.prototype.toString.call(arr) === "[object Array]") savedSlots = arr;
      } catch (e) {}
    }
  }
  function readSavedSlots(cb) {
    openIDB(function (db) {
      if (db) {
        try {
          var tx = db.transaction(DSTORE, "readonly");
          var req = tx.objectStore(DSTORE).get(SVKEY);
          req.onsuccess = function () {
            if (req.result) slotsFromRaw(req.result);
            else {   // 库开着但还没存过命名档 → 兜底找 localStorage/内存（老会话用 LS 渠道时）
              var r2 = null;
              if (lsOK) { try { r2 = localStorage.getItem(SVKEY); } catch (e) { r2 = null; } }
              if (r2 == null) r2 = svMem;
              slotsFromRaw(r2);
            }
            if (cb) cb();
          };
          req.onerror = function () { if (cb) cb(); };
        } catch (e) { if (cb) cb(); }
        return;
      }
      var raw = null;
      if (lsOK) { try { raw = localStorage.getItem(SVKEY); } catch (e) { raw = null; } }
      if (raw == null) raw = svMem;
      slotsFromRaw(raw);
      if (cb) cb();
    });
  }
  function svHtml() {
    return '<div class="wpwrap" id="svwrap" style="display:none">' +
        '<div class="wpcard">' +
          '<div class="wptitle">💾 存命名档</div>' +
          '<div class="wpsub">家具摆放、墙纸、地板、窗外景色全一起记住。存好后想换回哪间，点［换上］整套切过去。</div>' +
          '<div class="svrow">' +
            '<input type="text" id="svName" class="svname" maxlength="12" autocomplete="off" placeholder="给这间房起个名字"/>' +
            '<button type="button" class="wpclose svgo" id="svSave">存为新档</button>' +
          '</div>' +
          '<div class="revlbl">已有命名档</div>' +
          '<div class="svlist" id="svList"></div>' +
          '<div class="exrow">' +
            '<button type="button" class="wpclose" id="svJson">复制整房 JSON</button>' +
            '<button type="button" class="wpclose" id="svClose">关闭</button>' +
          '</div>' +
        '</div>' +
      '</div>';
  }
  function openNamed() {
    readSavedSlots(renderSlots);
    var wr = el("svwrap");
    if (wr) wr.style.display = "flex";
    var inp = el("svName");
    if (inp) {
      inp.value = "";
      setTimeout(function () { try { inp.focus(); } catch (e) {} }, 60);
    }
  }
  function closeNamed() {
    var wr = el("svwrap");
    if (wr) wr.style.display = "none";
  }
  function renderSlots() {
    var ls = el("svList");
    if (!ls) return;
    if (!savedSlots.length) {
      ls.innerHTML = '<div class="svempty">还没有存过的房。给这间起个名字，点［存为新档］。</div>';
      return;
    }
    var h = "";
    for (var i = 0; i < savedSlots.length; i++) {
      var s = savedSlots[i] || {};
      var nm = (typeof s.name === "string" && s.name) ? s.name : ("档" + (i + 1));
      h += '<div class="svitem">' +
        '<span class="svnm">' + esc(nm) + '</span>' +
        '<button type="button" class="wpclose svl" data-load="' + i + '">换上</button>' +
        '<button type="button" class="wpclose svl svd" data-del="' + i + '">删</button>' +
        '</div>';
    }
    ls.innerHTML = h;
  }
  function saveSlot() {
    var inp = el("svName");
    if (!inp) return;
    var nm = (inp.value || "").replace(/^\s+|\s+$/g, "");
    if (!nm) { flash("先给这间房起个名字再存吧"); return; }
    for (var i = 0; i < savedSlots.length; i++) {
      if (savedSlots[i].name === nm) { savedSlots.splice(i, 1); break; }   // 同名 = 覆盖旧的
    }
    savedSlots.unshift({ name: nm, json: exportSceneText() });
    if (savedSlots.length > 30) savedSlots.length = 30;
    writeSavedSlots();
    if (inp) inp.value = "";
    renderSlots();
    flash("已存下「" + nm + "」这间房");
  }
  function loadSlot(i) {
    var s = savedSlots[i];
    if (!s) return;
    var o = null;
    try { o = JSON.parse(s.json); } catch (e) { o = null; }
    if (!o || !applyScene(o)) { flash("这档读不出来，可能存的时候坏了"); return; }
    ensureActiveThemes();
    render();
    buildZoneChips();
    updateSel();
    saveLayout();      // 换过去的房覆写当前主档（下次打开还是它）
    closeNamed();
    flash("已换上「" + (s.name || ("档" + (i + 1))) + "」");
  }
  function deleteSlot(i) {
    savedSlots.splice(i, 1);
    writeSavedSlots();
    renderSlots();
  }

  /* ---------------- UI ---------------- */
  function buildUI() {
    var palHtml = "";
    for (var i = 0; i < CAT.length; i++) {
      palHtml += '<button type="button" class="pal" data-k="' + CAT[i].k + '">' +
        '<img src="' + ITEMDIR + CAT[i].k + '.png" alt="' + CAT[i].name + '"/>' +
        '<span>' + CAT[i].name + '</span>' +
        '<small>' + CAT[i].w + '×' + CAT[i].h + '格' +
        (interBadge(CAT[i].k) ? ' · ' + interBadge(CAT[i].k) : '') + '</small></button>';
    }
    app.innerHTML =
      '<div class="topbar">' +
        '<div class="home" id="headHome">' +
          '<div class="seal" id="sealLogo"><img class="sealpic" src="assets/logo.jpg" alt="窝趣"/></div>' +
          '<div class="titles"><h1>窝趣</h1>' +
          '<div class="sub">折出理想小窝 · 双指可放大</div></div>' +
          '<button type="button" class="act" id="revBtn">测评</button>' +
          '<button type="button" class="act" id="zoneBtn">分区</button>' +
        '</div>' +
        '<div class="headsel" id="headSel" style="display:none">' +
          '<span class="who" id="selWho"></span>' +
          '<button type="button" class="act" id="selMir">镜像</button>' +
          '<button type="button" class="act" id="selDone">完成</button>' +
          '<button type="button" class="act primary" id="selDel">收回</button>' +
        '</div>' +
        '<div class="headzone" id="headZone" style="display:none">' +
          '<div class="zstrip" id="zStrip"></div>' +
          '<button type="button" class="act" id="zDrop">删除</button>' +
          '<button type="button" class="act" id="zClear">清空</button>' +
          '<button type="button" class="act primary" id="zDone">完成</button>' +
        '</div>' +
      '</div>' +
      '<div class="stage" id="stageHost">' +
        '<svg class="svghost" id="svg"></svg>' +
        '<div class="zooms" id="zoomUI">' +
          '<button type="button" class="zbtn" id="zIn" aria-label="放大">＋</button>' +
          '<button type="button" class="zbtn" id="zOut" aria-label="缩小">－</button>' +
          '<button type="button" class="zbtn zhome" id="zHome" aria-label="回中整房">⤢</button>' +
          '<button type="button" class="zbtn" id="zPanL" aria-label="往左看">←</button>' +
          '<button type="button" class="zbtn" id="zPanR" aria-label="往右看">→</button>' +
        '</div>' +
        '<div class="note" id="readout"></div>' +
      '</div>' +
      '<div class="bottom">' +
        '<div class="zone-row" id="zrow" style="display:none"></div>' +
        '<div class="palbar-lbl">' +
          '<button type="button" class="palbtn" id="palToggle">家具目录 ▲</button>' +
          '<button type="button" class="clrall" id="clrAll">清空全部家具</button></div>' +
        '<div class="palleterow" id="palRow">' + palHtml + '</div>' +
      '</div>' +
      wpHtml() + winMenuHtml() + revHtml() + svHtml();

    svgHost = el("svg");
    stageEl = el("stageHost");
    readoutEl = el("readout");
    headHomeEl = el("headHome");
    headSelEl = el("headSel");
    headZoneEl = el("headZone");
    selWhoEl = el("selWho");
    selDelBtn = el("selDel");
    selMirBtn = el("selMir");
  }

  /* ---------------- 几何（与上次同款，指针可反算） ---------------- */
  var g = { alpha: 0, cos: 1, sin: 0, mul: 1, scale: 100, cx: 0, cy: 0 };

  /* ---- 视图（横屏可放大版）：只作用 g.scale/g.cx/g.cy，画面与点选/拖放自动同步 ----
     缩放 = view.z（1 = 整房含墙全览）；平移 = view.x/view.y（画板中心的像素偏移）。
     render 每次按 view 重算 g；指针反算读同一个 g，所以缩放/平移后落格依旧准。 */
  var view = { z: 1, x: 0, y: 0 };
  var ZMIN = 0.7, ZMAX = 6;      // 缩放下限(略缩出全览)/上限(放大到格数看得清)
  var stageW = 0, stageH = 0, fitBase = 1;   // render 里实测画布 + z=1 基准 scale
  function local(xf, yf) {
    var alpha = g.alpha;
    return { x: (yf - xf) * g.cos, y: (xf + yf) * g.sin };
  }
  function cellCorner(i, j) { return local(i / NCELL, j / NCELL); }
  function cellCenter(i, j) { return local((i + 0.5) / NCELL, (j + 0.5) / NCELL); }
  // 一块 w×h 家具的几何中心（按参数轴，避免偶数宽差半格）
  function midPt(i, j, w, h) { return local((i + w / 2) / NCELL, (j + h / 2) / NCELL); }
  function pStr(p) {
    return Math.round((g.cx + p.x * g.scale) * 10) / 10 + "," +
           Math.round((g.cy + g.mul * p.y * g.scale) * 10) / 10;
  }
  function pXY(p) {
    return { x: g.cx + p.x * g.scale, y: g.cy + g.mul * p.y * g.scale };
  }
  function matPts(i, j, w, h) {
    var a = [];
    a.push(cellCorner(i, j));
    a.push(cellCorner(i + w, j));
    a.push(cellCorner(i + w, j + h));
    a.push(cellCorner(i, j + h));
    var s = "";
    for (var n = 0; n < a.length; n++) {
      s += (n ? " " : "") + pStr(a[n]);
    }
    return s;
  }
  /* （镜像占地已由 effAt 就近落整格处理，不再画镜像占地辅助线） */

  /* ---------------- 图标预载（失败则退回空底） ----------------
     所有家具都有对应抠图且登记在 SCAL；加载成功后才会覆上 image。 */
  function preloadIcons() {
    for (var i = 0; i < CAT.length; i++) {
      var k = CAT[i].k;
      if (!SCAL[k]) continue;
      (function (k2) {
        var im = new Image();
        im.onload = function () { iconImg[k2] = im; iconReady[k2] = true; if (svgHost) render(); };
        im.onerror = function () { iconReady[k2] = false; };
        im.src = ITEMDIR + k2 + ".png";
      })(k);
    }
  }

  /* ---------------- 主题贴图预载 ----------------
     把某套（dir）的三张图都提前载好，地板和墙共用这份缓存：加载完哪张，哪面
     要用就立刻能贴。换主题/迟到旧图由 onload 里按 dir 校验丢弃。 */
  function ensureTheme(dir) {
    if (!dir) return;
    if (!themeImg[dir]) themeImg[dir] = {};
    if (!themeOn[dir]) themeOn[dir] = {};
    for (var i = 0; i < themeSurfs.length; i++) {
      (function (sf) {
        if (themeImg[dir][sf]) return;      // 这一张已在载 / 已载好，别重复起载
        var im = new Image();
        themeImg[dir][sf] = im;             // 先占位防重复
        var cands = [sf + ".png", sf + "_compressed.png"];
        var ni = 0;
        im.onload = function () {
          themeOn[dir][sf] = true;
          themeFile[dir + "/" + sf] = cands[ni];   // 记真实文件：部分主题只有 *_compressed.png
          if (svgHost) render();
        };
        im.onerror = function () {
          ni++;
          if (ni < cands.length) { im.src = THEMEDIR + dir + "/" + cands[ni]; }
          else { delete themeImg[dir][sf]; }        // 两档都无 → 回纯色，换主题时可再试
        };
        im.src = THEMEDIR + dir + "/" + cands[0];
      })(themeSurfs[i]);
    }
  }

  /* ---------------- 顶栏两态：未选中=标题slogan；选中=物品+完成/收回 ---------------- */
  function updateSel() {
    // 第三态：正在画分区 → 顶栏直接换成"分区编辑条"
    if (zoneMode) {
      headHomeEl.style.display = "none";
      headSelEl.style.display = "none";
      headZoneEl.style.display = "flex";
      return;
    }
    headZoneEl.style.display = "none";
    var has = !!sel;
    // 分区不再有"选中区"（点亮交给分区条 chip）；兜底清掉历史遗留的 z 型选择
    if (has && sel.type === "z") { sel = null; has = false; }
    headHomeEl.style.display = has ? "none" : "flex";
    headSelEl.style.display = has ? "flex" : "none";
    if (!has) return;
    if (sel.type === "c") {
      selWhoEl.textContent = "小人 · 占 1×1 格";
      selDelBtn.style.display = "none";
      selMirBtn.style.display = "none";
      return;
    }
    var it = null;
    for (var i = 0; i < items.length; i++) if (items[i].u === sel.u) it = items[i];
    if (!it) {
      sel = null;
      headHomeEl.style.display = "flex";
      headSelEl.style.display = "none";
      return;
    }
    var c = catOf(it.k);
    var e = effAt(it.i, it.j, it.w, it.h, it.m);
    var who = c.name + " · 占 " + e.w + "×" + e.h + " 格" + (it.m ? "（镜像）" : "");
    if (clickOnly) who += "｜再点空地 = 搬到那格";
    selWhoEl.textContent = who;
    selDelBtn.style.display = "";
    selDelBtn.textContent = "收回";
    selMirBtn.style.display = "";
    if (it.m) selMirBtn.classList.add("on"); else selMirBtn.classList.remove("on");
  }

  /* ---------------- 渲染 ---------------- */
  function render() {
    // 画布 = 横屏 flex 里 .stage 实测尺寸（宽高都直接量，不再用 W×0.85 猜高）
    var W = stageEl ? stageEl.clientWidth : 0;
    var H = stageEl ? stageEl.clientHeight : 0;
    if (!W || !H) { W = svgHost.clientWidth || app.clientWidth || 500; H = Math.round(W * 0.85); }
    svgHost.setAttribute("width", W);
    svgHost.setAttribute("height", H);

    g.alpha = (state.angle - 90) * Math.PI / 180;
    g.cos = Math.cos(g.alpha);
    g.sin = Math.sin(g.alpha);
    g.mul = state.flip ? -1 : 1;
    var h = state.wallH;        // 墙高：取景按实画高度预留
    var pad = 10;

    // ---- 取景 = 地板 + 当前墙高 → 基准 fitBase(z=1 = 整房含墙全览)，再乘视图 ----
    // 视图变换只作用 g.scale/g.cx/g.cy：缩放/平移后，指针反算(evtCell/墙/窗)自动同步
    var floorH = 2 * g.sin;     // 地板竖跨 A→C（角度定死时 = 1.0）
    stageW = W; stageH = H;
    fitBase = Math.min((W - pad * 2) / (2 * g.cos),
                       (H - pad * 2) / (floorH + h));
    g.scale = fitBase * view.z;
    g.cx = W / 2 + view.x;
    g.cy = H / 2 - g.mul * ((floorH - h) / 2) * g.scale + view.y;

    // SCAL 里 rise/dx 是"旧几何(8×8格 / 墙0.8)下的像素"，按当前每格边长
    // 的比值换算一次，让家具落地偏移随网格一起缩放，相对位置不乱。
    var oldScale = Math.min((W - pad * 2) / (2 * g.cos),
                            (H - pad * 2) / (floorH + 0.8));
    var pxPerCell = g.scale / NCELL;      // 当前每格像素
    var pxPerCellOld = oldScale / 8;      // 旧几何每格像素
    var riseDX = pxPerCell / pxPerCellOld;
    function pxRise(k) { return effRise(k) * riseDX; }
    function pxDX(k) { return effDX(k) * riseDX; }

    function S(x, y) { return pStr({ x: x, y: y }); }
    function ptLine(x1, y1, x2, y2) {
      return "M" + S(x1, y1) + " L" + S(x2, y2);
    }
    var A = { x: 0, y: 0 };
    var D = { x: -g.cos, y: g.sin };
    var B = { x: g.cos, y: g.sin };
    var C = { x: 0, y: 2 * g.sin };
    var Ap = { x: 0, y: -h };
    var Dp = { x: -g.cos, y: g.sin - h };
    var Bp = { x: g.cos, y: g.sin - h };
    function poly(pts) {
      var a = [];
      for (var i = 0; i < pts.length; i++) a.push(S(pts[i].x, pts[i].y));
      return a.join(" ");
    }

    var svg = "";

    function r4(z) { return Math.round(z * 10000) / 10000; }
    // 铺满整面：正方形图按墙/地板的斜平行四边形整拉（比例随斜度变，op 控不透明度）
    function texImg(sf, dir, o, u, v, op) {
      var im = imgOf(dir, sf) || {};
      var wpx = im.naturalWidth || 1024, hpx = im.naturalHeight || 1024;
      var pO = pXY(o), pU = pXY(u), pV = pXY(v);
      var a = (pU.x - pO.x) / wpx, b = (pU.y - pO.y) / wpx;
      var c = (pV.x - pO.x) / hpx, d = (pV.y - pO.y) / hpx;
      return '<image href="' + themeFileOf(dir, sf) + '" x="0" y="0" width="' + wpx +
        '" height="' + hpx + '" transform="matrix(' + r4(a) + ',' + r4(b) + ',' + r4(c) + ',' + r4(d) +
        ',' + r4(pO.x) + ',' + r4(pO.y) + ')" preserveAspectRatio="none" opacity="' + (op == null ? 1 : op) + '"/>';
    }
    // 整图贴、不动比例：按图自己的宽高比放大到盖住墙面四边形，多出来的裁切掉
    // （preserveAspectRatio 的 xMidYMid slice = 自带的"延伸到盖满再裁"；不拉扯画里的小人/主体）
    function coverTex(sf, dir, pts, cid) {
      var b = { x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9 };
      for (var k2 = 0; k2 < pts.length; k2++) {
        var q2 = pXY(pts[k2]);
        if (q2.x < b.x0) b.x0 = q2.x; if (q2.x > b.x1) b.x1 = q2.x;
        if (q2.y < b.y0) b.y0 = q2.y; if (q2.y > b.y1) b.y1 = q2.y;
      }
      return '<clipPath id="' + cid + '"><polygon points="' + poly(pts) + '"/></clipPath>' +
        '<image clip-path="url(#' + cid + ')" x="' + r4(b.x0) + '" y="' + r4(b.y0) +
        '" width="' + r4(b.x1 - b.x0) + '" height="' + r4(b.y1 - b.y0) +
        '" preserveAspectRatio="xMidYMid slice" href="' + themeFileOf(dir, sf) + '"/>';
    }
    function wp(q, t) { return { x: q * g.cos, y: q * g.sin - t * h }; }

    // 当前墙/地板各用各的 dir；贴图就位才画（图还没载好就先用底下的纯色顶着）
    var wallDir = THEME ? THEME.d : null;
    var floorDir = floorTheme ? floorTheme.d : null;
    var wallLok = imgReady(wallDir, "wall_left"), wallRok = imgReady(wallDir, "wall_right");
    var floorImgOn = imgReady(floorDir, "floor");
    // 地板：默认一块浅色（floorC）+ 格线；只在选了"地板贴图"时才把那张图整张盖上（不透明）
    // （图平铺在 12×12 地板：图(0,0)落在折角 A，x 沿 A→D=左墙脚、y 沿 A→B=右墙脚）
    svg += '<polygon points="' + poly([A, D, C, B]) + '" fill="' + floorC + '" stroke="none"/>';
    if (floorImgOn) svg += texImg("floor", floorDir, A, D, B, 1);
    // 分区半透明色块（盖在地板主题色上、格线与家具之下；透明度 ZONE_A，不遮主题色）
    svg += zoneFillSvg();
    // 左墙：主体整图不动比例——用 cover+裁切（不把整张图拉扯进斜墙面）
    svg += '<polygon points="' + poly([A, D, Dp, Ap]) + '" fill="' + wallL + '" stroke="none"/>';
    if (wallLok) svg += coverTex("wall_left", wallDir, [A, D, Dp, Ap], "wlp");
    // 右墙：铺满整面（当作完整墙纸内容），窗户单独画在它上面
    svg += '<polygon points="' + poly([A, B, Bp, Ap]) + '" fill="#dbe7f6" stroke="none"/>';
    if (wallRok) svg += texImg("wall_right", wallDir, Ap, Bp, A, 1);

    // 贴了整套图时，墙上的细格线不再画（图本身是完整墙纸）；
    // 右墙窗和地板格线任何时候都要画（格子必须有）。
    if (!THEME) {
      // 墙上格线：竖线接住每列地板格往上、横线把墙高均分（像墙纸绕到墙上）
      var wallRows = Math.max(1, Math.round(NCELL * h));
      for (var wi = 0; wi < 2; wi++) {
        var sgn = (wi === 0) ? g.cos : -g.cos;   // 右墙沿 A→B(+x)、左墙沿 A→D(-x)
        for (var v = 1; v < NCELL; v++) {
          var vt = v / NCELL;
          svg += '<path d="' + ptLine(vt * sgn, vt * g.sin, vt * sgn, vt * g.sin - h) + '" stroke="' + NAVY + '" stroke-width="1" opacity="0.13" fill="none"/>';
        }
        for (var mr = 1; mr < wallRows; mr++) {
          var fy = mr / wallRows;
          svg += '<path d="' + ptLine(0, -fy * h, sgn, g.sin - fy * h) + '" stroke="' + NAVY + '" stroke-width="1" opacity="0.13" fill="none"/>';
        }
      }
    }
    {
      // 右墙窗户（范围取 WIN）——不管贴没贴图都盖在右墙上，保证窗看得见。
      // 有窗外自定义照片时整窗贴一张（盖满再裁，保持图不变形），没照片就画天空两扇（不再画小太阳）。
      var qA = WIN.q0, qB = WIN.q1, tA = WIN.t0, tB = WIN.t1, mid = 0.5;
      var winOnNow = winOn && winImg && winPhoto;
      if (winOnNow) {
        var qW = [wp(qA, tA), wp(qB, tA), wp(qB, tB), wp(qA, tB)];
        var bbm = { x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9 };
        for (var qk = 0; qk < qW.length; qk++) {
          var qq = pXY(qW[qk]);
          if (qq.x < bbm.x0) bbm.x0 = qq.x;
          if (qq.x > bbm.x1) bbm.x1 = qq.x;
          if (qq.y < bbm.y0) bbm.y0 = qq.y;
          if (qq.y > bbm.y1) bbm.y1 = qq.y;
        }
        svg += '<clipPath id="winPh"><polygon points="' + poly(qW) + '"/></clipPath>';
        svg += '<image clip-path="url(#winPh)" x="' + r4(bbm.x0) + '" y="' + r4(bbm.y0) +
          '" width="' + r4(bbm.x1 - bbm.x0) + '" height="' + r4(bbm.y1 - bbm.y0) +
          '" preserveAspectRatio="xMidYMid slice" href="' + winPhoto + '"/>';
      } else {
        svg += '<polygon points="' + poly([wp(qA, tA), wp(mid, tA), wp(mid, tB), wp(qA, tB)]) + '" fill="#cfe7f6" stroke="none"/>';
        svg += '<polygon points="' + poly([wp(mid, tA), wp(qB, tA), wp(qB, tB), wp(mid, tB)]) + '" fill="#d3eaf8" stroke="none"/>';
      }
      svg += '<path d="' + ptLine(qA * g.cos, qA * g.sin - tA * h, qA * g.cos, qA * g.sin - tB * h) + '" stroke="' + LINE + '" stroke-width="1.6" fill="none"/>';
      svg += '<path d="' + ptLine(qB * g.cos, qB * g.sin - tA * h, qB * g.cos, qB * g.sin - tB * h) + '" stroke="' + LINE + '" stroke-width="1.6" fill="none"/>';
      svg += '<path d="' + ptLine(qA * g.cos, qA * g.sin - tA * h, qB * g.cos, qB * g.sin - tA * h) + '" stroke="' + LINE + '" stroke-width="1.6" fill="none"/>';
      svg += '<path d="' + ptLine(qA * g.cos, qA * g.sin - tB * h, qB * g.cos, qB * g.sin - tB * h) + '" stroke="' + LINE + '" stroke-width="1.6" fill="none"/>';
      svg += '<path d="' + ptLine(mid * g.cos, mid * g.sin - tA * h, mid * g.cos, mid * g.sin - tB * h) + '" stroke="' + LINE + '" stroke-width="1.4" fill="none"/>';
      // 默认窗景：天空两扇即可，不再画那个小太阳——它原画在墙脚右端附近，像个来历不明的黄点。
    }
    if (showGrid) {
      // 地板格线（菱形格）：地板贴了图时颜色稍重，保证 12×12 格子看得清
      // showGrid=false（分区条「格线」chip 关掉）时整组不画
      var gridOp = floorImgOn ? FLOOR_GRID_OP : 0.13;
      for (var i = 1; i < NCELL; i++) {
        var t = i / NCELL;
        var e1 = local(t, 0), e2 = local(t, 1), e3 = local(0, t), e4 = local(1, t);
        svg += '<path d="' + ptLine(e1.x, e1.y, e2.x, e2.y) + '" stroke="' + NAVY + '" stroke-width="1" opacity="' + gridOp + '" fill="none"/>';
        svg += '<path d="' + ptLine(e3.x, e3.y, e4.x, e4.y) + '" stroke="' + NAVY + '" stroke-width="1" opacity="' + gridOp + '" fill="none"/>';
      }
    }

    // 分区描边（画在格线上、家具下），分区模式里的拖画/单击预览
    svg += zoneEdgeSvg();
    svg += zoneBoxSvg();

    // ---- 地毯 + 立件家具 + 小人 ----
    // 排序深度 = 每件"图画中心实际占地(effAt)中心"的 i+j 和，靠前(小)的先画、靠后(近)的后画；
    // 镜像把占地挪到就近整格时中心会动，用真实中心排才不会"后面的盖住前面的"。
    var cellPx = g.scale / NCELL;
    var pics = [];
    var rugFlat = [];   // 没在动、也没选中的地毯：先平铺在地板层，永远压在所有立件下面
    function itemPos(it) {
      var isDrag = drag && drag.type === "i" && drag.u === it.u;
      var cx, cy, bad;
      if (isDrag) { cx = drag.x; cy = drag.y; bad = !drag.ok; }
      else { cx = it.i; cy = it.j; bad = false; }
      return { cx: cx, cy: cy, bad: bad, isDrag: isDrag };
    }
    function pushItemPic(it) {
      var q = itemPos(it);
      pics.push({ key: picDepth(it, q.cx, q.cy) + (q.isDrag ? 1000 : 0), kind: "i", it: it, x: q.cx, y: q.cy, bad: q.bad, dragging: q.isDrag });
    }
    function rugActive(it) {
      return !!(sel && sel.type === "i" && sel.u === it.u) ||      // 选中/拖动的毯子回正常深度，方便看清调位
        !!(drag && drag.type === "i" && drag.u === it.u);
    }
    for (var n = 0; n < items.length; n++) {
      var it = items[n];
      if (!isRug(it)) { pushItemPic(it); continue; }
      var q = itemPos(it);
      if (rugActive(it)) pics.push({ key: picDepth(it, q.cx, q.cy) + (q.isDrag ? 1000 : 0), kind: "i", it: it, x: q.cx, y: q.cy, bad: q.bad, dragging: q.isDrag });
      else rugFlat.push({ it: it, x: q.cx, y: q.cy });
    }
    // 把整块毯子平放到地板平面上：原图本身就是"已经带透视的平铺菱形"，所以
    // 不二次变形——把图放大到它脚下占地菱形的横向跨度（乘 SCAL 的 s 调大/调小）、
    // 中心对齐即平躺在地板上。
    // （地毯永远画在家具下面；rise/dx 对此类无效，因为它不立起来。）
    function rugDecal(it, x, y) {
      if (!iconReady[it.k] || !iconImg[it.k]) return "";
      var e = effAt(x, y, it.w, it.h, it.m);
      var im = iconImg[it.k];
      var nw = im.naturalWidth || 345, nh = im.naturalHeight || 223;
      var dW = effS(it.k) * (e.w + e.h) * g.cos * cellPx;  // SCAL s 直接乘在宽度上
      var dH = dW * nh / nw;                    // 原图比例，不拉扯
      var pr = pXY(midPt(e.i, e.j, e.w, e.h));
      var x0 = pr.x - dW / 2, y0 = pr.y - dH / 2;
      return '<image href="' + ITEMDIR + it.k + '.png" x="' + r4(x0) + '" y="' + r4(y0) +
        '" width="' + r4(dW) + '" height="' + r4(dH) + '"/>';
    }
    for (var rf = 0; rf < rugFlat.length; rf++) svg += rugDecal(rugFlat[rf].it, rugFlat[rf].x, rugFlat[rf].y);
    var cDrag = drag && drag.type === "c";
    var cki = cDrag ? drag.x : charObj.i, ckj = cDrag ? drag.y : charObj.j;
    pics.push({ key: charDepthKey(cki, ckj) + (cDrag ? 1000 : 0), kind: "c" });

    pics.sort(function (a, b) { return a.key - b.key; });
    for (var p = 0; p < pics.length; p++) drawPic(pics[p]);

    function drawPic(pic) {
      if (pic.kind === "c") {
        var cxi = cDrag ? drag.x : charObj.i;
        var cyj = cDrag ? drag.y : charObj.j;
        var cok = !cDrag || drag.ok;
        var cc = cellCenter(cxi, cyj);
        var pr = pXY(cc);
        var r = cellPx * 0.58;
        // 站到某件可互动家具上：整张脸抬高一点（像坐/躺在那上面），影子仍留地面才有高度差
        var onFurn = cok && standItemAt(cxi, cyj);
        var liftUp = onFurn ? Math.round(cellPx * 0.20) : 0;
        var cyHead = pr.y - liftUp;
        // 头顶/脚下小气泡：小人说了句台词（拖放动作 / 点击碎碎念），到时自动消失
        if (charTalk && Date.now() < charTalk.until) {
          var bw2 = Math.max(46, Math.min(W - 10, charTalk.txt.length * 13 + 22));
          var bx2 = Math.max(5, Math.min(W - 5 - bw2, pr.x - bw2 / 2));
          var bh2 = 22;
          var above = (cyHead - r - 10 - bh2) >= 4;
          var by2 = above ? cyHead - r - 10 - bh2 : cyHead + r + 10;
          var tipY = above ? by2 + bh2 + 8 : by2 - 8;
          var tbY = above ? by2 + bh2 - 1 : by2 + 1;
          svg += '<polygon points="' + (pr.x - 6) + ',' + tbY + ' ' + (pr.x + 6) + ',' + tbY + ' ' +
            pr.x + ',' + tipY + '" fill="#fffdf6" stroke="' + LINE + '" stroke-width="1"/>';
          svg += '<rect x="' + bx2 + '" y="' + by2 + '" width="' + bw2 + '" height="' + bh2 +
            '" rx="10" fill="#fffdf6" stroke="' + LINE + '" stroke-width="1"/>';
          // 气泡里命中的家具词染成对应颜色，一眼看出这句是站哪件家具说的
          svg += '<text x="' + (bx2 + bw2 / 2) + '" y="' + (by2 + 15) +
            '" text-anchor="middle" font-size="11" fill="#7c4a3c">' + kwSvg(charTalk.txt) + '</text>';
        }
        // 脚下影子（一小菱形）
        var sh = matInset(cxi, cyj, 0.34);
        svg += '<polygon points="' + sh + '" fill="rgba(96,80,56,0.18)" stroke="none"/>';
        var selc = sel && sel.type === "c";
        svg += '<circle cx="' + pr.x + '" cy="' + cyHead + '" r="' + r + '" fill="#ffdcbe" ' +
          'stroke="' + (cok ? (selc ? PICK : "#eeb192") : "#d65454") + '" stroke-width="' + (selc || !cok ? 2.6 : 1.6) + '"/>';
        // 表情脸：头圆上盖一个真表情字符，随互动/场景切换（默认 🙂）
        var fs2 = Math.max(10, Math.round(r * 1.5));
        svg += '<text x="' + pr.x + '" y="' + Math.round(cyHead + fs2 * 0.40) +
          '" text-anchor="middle" font-size="' + fs2 + '">' + charFace + '</text>';
        return;
      }
      var it = pic.it, x = pic.x, y = pic.y;
      var c = catOf(it.k);
      var isSel = sel && sel.type === "i" && sel.u === it.u && !(pic.bad);
      // 占地 = 镜像后的整格 e（w×h↔h×w 真换向，effAt 就近落整格），图画
      // 中心 pr 也用 e 的中心 → 图与其脚下占地始终贴在一起。
      var e = effAt(x, y, it.w, it.h, it.m);
      var cc = midPt(e.i, e.j, e.w, e.h);
      var pr = pXY(cc);
      if (isSel) {
        // 选中：铺这件家具的占地色块（看清占哪几格）+ 高亮描边
        svg += '<polygon points="' + matPts(e.i, e.j, e.w, e.h) + '" fill="' + c.c + '" ' +
          'stroke="' + PICK + '" stroke-width="2.6" stroke-linejoin="round"/>';
      } else if (pic.bad) {
        // 拖到不能落的位置：红块红框警示（不影响站位本身落格）
        svg += '<polygon points="' + matPts(e.i, e.j, e.w, e.h) + '" fill="' + c.c + '" ' +
          'stroke="#d65454" stroke-width="2.6" stroke-linejoin="round"/>';
      } // else 未选中：脚下什么都不画，图直接立在地板上（无彩块/无影/无描边）
      // 选中且未拖动时：把"镜像前占的那几格"用虚线 ghost 描一圈（虚实对照），
      // 说明这件是从哪块翻过来的；拖动时不再画以免跟手。
      if (it.m && it.w !== it.h && isSel && !pic.dragging) {
        svg += '<polygon points="' + matPts(x, y, it.w, it.h) + '" fill="none" ' +
          'stroke="#8a6a48" stroke-width="1.2" stroke-dasharray="3,3" opacity="0.6"/>';
      }
      if (isRug(it)) { svg += rugDecal(it, x, y); return; }   // 地毯不立起来，平贴到占地格上
      if (iconReady[it.k] && iconImg[it.k]) {
        // 有自定义 PNG：竖立摆在该家具占地中心，宽度按它占的格数放大
        var im = iconImg[it.k];
        var nw = im.naturalWidth || 200, nh = im.naturalHeight || 200;
        var L = cellPx * (Math.max(it.w + 2, it.h) + 0.70) * effS(it.k);
        var dW, dH;
        if (nw >= nh) { dW = L; dH = L * nh / nw; }
        else { dH = L; dW = L * nw / nh; }
        // 显示位姿：rot(整张绕中心转deg) + sh(顶/底斜切仿斜角)；镜像
        // 放在最后，把整张图绕过占地中心 pr.x 的竖直轴翻一次 → 图与其
        // 脚下占地保持相对不动、一起翻转。四种变换合一成单个 affine matrix。
        var x0 = pr.x - dW / 2 + pxDX(it.k);
        var y0 = pr.y - dH + pxRise(it.k);
        var rotD = effROT(it.k);
        var shPx = effSH(it.k) * riseDX;
        function mapL(lx, ly) {
          var x = lx, y = ly;
          if (rotD) { // 绕图中心旋转
            var ra = rotD * Math.PI / 180, rc = Math.cos(ra), rs = Math.sin(ra);
            var ox = x - dW / 2, oy = y - dH / 2;
            x = dW / 2 + ox * rc - oy * rs;
            y = dH / 2 + ox * rs + oy * rc;
          }
          if (shPx) { x += shPx * (1 - y / dH); } // 顶平移 shPx、底不动
          return { x: x0 + x, y: y0 + y };
        }
        var pA = mapL(0, 0), pB = mapL(dW, 0), pC = mapL(0, dH);
        if (it.m) { // 镜像：绕占地中心竖直轴翻
          pA.x = 2 * pr.x - pA.x;
          pB.x = 2 * pr.x - pB.x;
          pC.x = 2 * pr.x - pC.x;
        }
        var msa = (pB.x - pA.x) / dW, msb = (pB.y - pA.y) / dW;
        var msc = (pC.x - pA.x) / dH, msd = (pC.y - pA.y) / dH;
        function r4(v) { return Math.round(v * 10000) / 10000; }
        var mtr = 'matrix(' + r4(msa) + ',' + r4(msb) + ',' + r4(msc) + ',' + r4(msd) + ',' + r4(pA.x) + ',' + r4(pA.y) + ')';
        svg += '<image href="' + ITEMDIR + it.k + '.png" x="0" y="0" width="' + dW + '" height="' + dH +
          '" transform="' + mtr + '" preserveAspectRatio="xMidYMid meet" opacity="' + (pic.bad ? '0.55' : '1') + '"/>';
      }
      // 图片未就绪/缺失时只显示占地色块（不画 emoji）
    }

    // ---- 轮廓 ----
    svg += '<path d="' + ptLine(D.x, D.y, Dp.x, Dp.y) + '" stroke="' + LINE + '" stroke-width="1.6" fill="none"/>';
    svg += '<path d="' + ptLine(Ap.x, Ap.y, Dp.x, Dp.y) + '" stroke="' + LINE + '" stroke-width="1.6" fill="none"/>';
    svg += '<path d="' + ptLine(Ap.x, Ap.y, Bp.x, Bp.y) + '" stroke="' + LINE + '" stroke-width="1.6" fill="none"/>';
    svg += '<path d="' + ptLine(B.x, B.y, Bp.x, Bp.y) + '" stroke="' + LINE + '" stroke-width="1.6" fill="none"/>';
    svg += '<path d="' + ptLine(D.x, D.y, C.x, C.y) + '" stroke="' + LINE + '" stroke-width="1.6" fill="none"/>';
    svg += '<path d="' + ptLine(C.x, C.y, B.x, B.y) + '" stroke="' + LINE + '" stroke-width="1.6" fill="none"/>';

    svgHost.innerHTML = svg;

    // ---- 读数 ----
    lastGeoText = 
      '  家具 <b>' + items.length + '</b>件';
    if (zoneMode) {
      var zcur = zCurrent();
      lastGeoText = zcur
        ? '正在给分区「<b>' + esc(zcur.name) + '</b>」上色 · 已有 <b>' + ZONES.length +
          '</b> 个区，当前区 <b>' + zcur.cells.length + '</b> 格。<br/>拖过空白 = 涂一片，重拖已涂 = 抹掉；单击 = 加/减一格。'
        : '还没有分区。点顶栏"＋区"新建一个，再拖动给地板划出范围。';
    }
    if (!flashTimer) readoutEl.innerHTML = lastGeoText;
    // 分区色块条跟随（有分区才显示；分区模式下隐藏）
    buildZoneChips();
  }

  /* 画一个缩小的内菱形（影子用） */
  function matInset(i, j, inset) {
    var a = [];
    a.push(local((i + 0.5 - inset) / NCELL, (j + 0.5 - inset) / NCELL));
    a.push(local((i + 0.5 + inset) / NCELL, (j + 0.5 - inset) / NCELL));
    a.push(local((i + 0.5 + inset) / NCELL, (j + 0.5 + inset) / NCELL));
    a.push(local((i + 0.5 - inset) / NCELL, (j + 0.5 + inset) / NCELL));
    var s = "";
    for (var n = 0; n < a.length; n++) s += (n ? " " : "") + pStr(a[n]);
    return s;
  }

  function flash(msg) {
    readoutEl.innerHTML = msg;
    if (flashTimer) clearTimeout(flashTimer);
    flashTimer = setTimeout(function () { flashTimer = 0; readoutEl.innerHTML = lastGeoText; }, 1600);
  }

  /* ---------------- 指针：反算格子 ---------------- */
  function evtCell(ev) {
    var rect = svgHost.getBoundingClientRect();
    var px = ev.clientX - rect.left;
    var py = ev.clientY - rect.top;
    var Xc = (px - g.cx) / g.scale;
    var Yc = (py - g.cy) / (g.scale * g.mul);
    var a1 = Xc / g.cos;
    var b1 = Yc / g.sin;
    var xf = (b1 - a1) / 2;
    var yf = (a1 + b1) / 2;
    if (xf < 0 || xf >= 1 || yf < 0 || yf >= 1) return null;
    return { i: Math.min(NCELL - 1, Math.floor(xf * NCELL)), j: Math.min(NCELL - 1, Math.floor(yf * NCELL)) };
  }

  function dragW() {
    if (drag.type === "c") return 1;
    for (var i = 0; i < items.length; i++) if (items[i].u === drag.u) return items[i].w;
    return 1;
  }
  function dragH() {
    if (drag.type === "c") return 1;
    for (var i = 0; i < items.length; i++) if (items[i].u === drag.u) return items[i].h;
    return 1;
  }

  /* ---------------- 换墙纸：长按左墙 ---------------- */
  // 指针是否点在左墙墙面内（q 沿墙脚 0..1、t 沿墙高 0..1；仅左墙 Xc≤0）
  function leftWallHit(ev) {
    var rect = svgHost.getBoundingClientRect();
    var Xc = ((ev.clientX - rect.left) - g.cx) / g.scale;
    var Yc = ((ev.clientY - rect.top) - g.cy) / (g.scale * g.mul);
    if (Xc >= 0) return false;              // 左墙在画面竖轴左边
    var q = -Xc / g.cos;                    // 沿墙脚比例（A→D 方向）
    if (q < 0 || q > 1) return false;
    var t = (q * g.sin - Yc) / state.wallH; // 沿墙高比例
    return t >= -0.02 && t <= 1.02;         // 稍微放宽，贴墙角也能触发
  }
  function clearLongPress() {
    if (lpTimer) { clearTimeout(lpTimer); lpTimer = 0; }
    lpStart = null;
  }
  function closePalette() {
    var wr = el("wpwrap");
    if (wr) wr.style.display = "none";
  }
  /* 弹小窗：pal 里的每一项要么是纯色 {c,n}、要么是整套贴图 {t:true,d,n}。
     curKey() 返回"当前值"（c:<色> / t:<主题d>）用来给当前项加高亮；
     apply(it) 收到点中的那一整项。色块每次现造现绑，左墙/地板共用同一个弹窗。 */
  function itemKey(it) { return it.t ? "t:" + it.d : "c:" + it.c; }
  function showPalette(title, sub, pal, curKey, apply) {
    el("wpTitle").textContent = title;
    el("wpSub").textContent = sub;
    var box = el("wpSwats"), s = "";
    for (var i = 0; i < pal.length; i++) {
      var it = pal[i];
      s += '<button type="button" class="sw' + (itemKey(it) === curKey() ? " on" : "") + '" id="ws' + i + '">' +
        (it.t
          ? '<i class="swth"><img alt=""/></i>'
          : '<i style="background:' + it.c + '"></i>') +
        '<span>' + esc(it.n) + '</span></button>';
    }
    box.innerHTML = s;
    for (var b = 0; b < pal.length; b++) {
      (function (idx) {
        var btn = el("ws" + idx);
        if (!btn) return;
        btn.addEventListener("click", function () { apply(pal[idx]); });
        var it2 = pal[idx];
        if (it2.t) {
          // 缩略图：多数主题只有 *_compressed.png，而 themeFile 里没记到前会先试原名（404）。
          // 挂上 onerror：原名失败立刻换 _compressed 并写进 themeFile（与贴墙/贴地共用同一张名字表），
          // 再失败就藏起图标（纯色项照常可用）。缩略图与房间贴图因此共用同一份"真实文件名"认知。
          var im = btn.querySelector("img");
          if (im) {
            var d2 = it2.d, sf2 = it2.sf || "wall_left";
            im.onerror = function () {
              if (themeFile[d2 + "/" + sf2]) { im.style.visibility = "hidden"; return; }
              themeFile[d2 + "/" + sf2] = sf2 + "_compressed.png";
              im.src = themeFileOf(d2, sf2);
            };
            im.src = themeFileOf(d2, sf2);
          }
        }
      })(b);
    }
    var wr = el("wpwrap");
    if (wr) wr.style.display = "flex";
  }
  function applyWallTheme(it) { THEME = it; ensureTheme(it.d); closePalette(); render(); saveLayout(); }    // 只换两面墙
  function applyFloorTheme(it) { floorTheme = it; ensureTheme(it.d); closePalette(); render(); saveLayout(); } // 只换地板
  function applyWallColor(c) { THEME = null; wallL = c; closePalette(); render(); saveLayout(); }
  function applyFloorColor(c) { floorTheme = null; floorC = c; closePalette(); render(); saveLayout(); }
  // THEMES → 小窗项：墙和地板都出现同名的那一套（各自决定贴不贴）；
  // sf 决定缩略图用哪张（墙小窗用 wall_left、地板小窗用 floor）
  function themePal(sf) {
    var a = [];
    for (var i = 0; i < THEMES.length; i++) a.push({ t: true, d: THEMES[i].d, n: THEMES[i].n, sf: sf || "wall_left" });
    return a;
  }
  function openLeftPalette() {
    clearLongPress();
    var pal = themePal();
    for (var j = 0; j < WPAPER.length; j++) pal.push(WPAPER[j]);
    showPalette(
      "墙纸 · 只改两面墙",
      "上排 = 整套主题墙纸（左/右墙一起换，地板不动）；下排纯色只改左墙。",
      pal,
      function () { return THEME ? "t:" + THEME.d : "c:" + wallL; },
      function (it) { if (it.t) applyWallTheme(it); else applyWallColor(it.c); });
  }
  function openFloorPalette() {
    floorArmed = false;
    clearLongPress();
    var pal = themePal("floor");
    for (var j = 0; j < FLOORP.length; j++) pal.push(FLOORP[j]);
    showPalette(
      "地板 · 与墙各自独立",
      "上排 = 同一套主题的地板贴图（想和墙配一套就点同名那格）；下排纯色铺一块浅色地板。",
      pal,
      function () { return floorTheme ? "t:" + floorTheme.d : "c:" + floorC; },
      function (it) { if (it.t) applyFloorTheme(it); else applyFloorColor(it.c); });
  }

  /* ---------------- 分区模式（进/出 + 顶栏可横滑分区表 + 画区手势） ----------------
     进入画区后顶栏左边变成一张可横滑的分区表：每区一个 tab（色点在前、名字在后），
     点哪个就是当前要画的区（也只有它在地板上铺色）。分区个数固定，不再有"＋区/改名"。 */
  function buildZoneStrip() {
    var strip = el("zStrip");
    if (!strip) return;
    var s = "";
    for (var q = 0; q < ZONES.length; q++) {
      var z = ZONES[q];
      s += '<button type="button" class="ztab' + (z.u === zCurU ? " on" : "") +
        '" data-u="' + z.u + '"><i style="background:' + z.c + '"></i>' +
        '<span>' + esc(z.name) + '</span></button>';
    }
    strip.innerHTML = s;
  }
  function paintZoneHead() { buildZoneStrip(); }
  function enterZoneMode() {
    if (zoneMode) return;
    sel = null; drag = null; zD = null;
    if (zCurU && !zGet(zCurU)) zCurU = ZONES.length ? ZONES[0].u : 0;
    if (!zCurU && ZONES.length) zCurU = ZONES[0].u;
    zoneMode = true;
    paintZoneHead();
    updateSel();
    render();
  }
  function exitZoneMode() {
    if (!zoneMode) return;
    var done = zCurrent();            // 退出前记住刚画的分区
    zoneMode = false; zD = null;
    // 刚画完的这区若有格子，退出后自动点亮它：铺浅色、分区条里该 chip 亮着
    if (done && done.cells.length) done.col = true;
    paintZoneHead();
    updateSel();
    buildZoneChips();
    render();
    saveLayout();   // 点亮开关随场景一起存
    flash("分区已存好：点下面分区条点亮/熄灭某区的浅色，可多区同亮；行尾 ★ 一键全亮/全熄（边界常驻）");
  }
  function zDown(ev) {
    if (leftWallHit(ev)) return;      // 画分区只认地板格
    var cell = evtCell(ev);
    if (!cell) return;
    if (!zCurrent()) { flash("顶栏的分区都删光了：刷一下页面会重新生成固定分区"); return; }
    zD = { si: cell.i, sj: cell.j, i: cell.i, j: cell.j };
    render();
    try { svgHost.setPointerCapture(ev.pointerId); } catch (err) {}
  }
  function zMove(ev) {
    if (!zD) return;
    var cell = evtCell(ev);
    if (!cell) return;
    if (cell.i !== zD.i || cell.j !== zD.j) { zD.i = cell.i; zD.j = cell.j; render(); }
  }
  function zUp(ev) {
    if (!zD) return;
    var z = zCurrent();
    var s0 = zD.si, t0 = zD.sj, s1 = zD.i, t1 = zD.j;
    zD = null;
    if (!z) return;
    var i0 = Math.min(s0, s1), i1 = Math.max(s0, s1), j0 = Math.min(t0, t1), j1 = Math.max(t0, t1);
    if (i0 === i1 && j0 === j1) {
      // 单击：该格若在当前区里 → 去掉，否则加进来
      if (zHas(z, i0, j0)) zRmCell(z, i0, j0); else zAddCell(z, i0, j0);
    } else {
      // 拖动 = 大号单击：数一数矩形里已有几格属当前区，大半已涂 → 整块擦除，
      // 否则照旧整块填充。于是"拖过空白 = 涂一片、重拖已涂的当前区 = 取消/抹掉"，
      // 从已涂边缘往外扩新区也不误伤（那块多半空白 → 仍按填充，重复覆盖没事）。
      var w2 = i1 - i0 + 1, h2 = j1 - j0 + 1;
      var area = w2 * h2;
      var have = 0;
      for (var ei = i0; ei <= i1; ei++) for (var ej = j0; ej <= j1; ej++) {
        if (zHas(z, ei, ej)) have++;
      }
      if (have * 2 > area) {
        for (var ek = i0; ek <= i1; ek++) for (var el = j0; el <= j1; el++) {
          if (zHas(z, ek, el)) zRmCell(z, ek, el);   // 只抹当前区的格，别的区不受影响
        }
      } else {
        zFillRect(z, i0, j0, i1, j1);                // 跨到别的区会先清出去再加进当前区
      }
    }
    render();
    saveLayout();   // 画好一道分区笔划也存（连同整个场景）
  }

  function onDown(ev) {
    if (drag) return;
    if (zoneMode) { zDown(ev); return; }
    // 左墙长按 → 换墙纸小窗（优先于地板的点选逻辑；左墙不落家具）
    if (leftWallHit(ev)) {
      clearLongPress();
      lpStart = { x: ev.clientX, y: ev.clientY };
      lpTimer = setTimeout(openLeftPalette, 520);
      try { svgHost.setPointerCapture(ev.pointerId); } catch (err) {}
      return;
    }
    // 右墙窗户长按 → 弹"窗外照片"菜单（上传/清除；窗不落家具）
    if (winHit(ev)) {
      clearLongPress();
      lpStart = { x: ev.clientX, y: ev.clientY };
      lpTimer = setTimeout(openWinMenu, 520);
      try { svgHost.setPointerCapture(ev.pointerId); } catch (err) {}
      return;
    }
    // 墙是不落家具的区域：点在墙上（不在 12×12 地板内）→ evtCell 返回 null，
    // 直接不做任何选择/清除操作（回 v4 可点选家具版语义）。
    var cell = evtCell(ev);
    if (!cell) return;
    // 小人优先可拖（哪怕落在选中的区里）
    if (cell.i === charObj.i && cell.j === charObj.j) {
      sel = { type: "c" };
      updateSel();
      drag = { type: "c", x: cell.i, y: cell.j, i0: cell.i, j0: cell.j, ok: true, moved: false, px: ev.clientX, py: ev.clientY };
      render();
      try { svgHost.setPointerCapture(ev.pointerId); } catch (err) {}
      return;
    }
    // 点家具 → 选中并单件拖
    var it = itemAtCell(cell.i, cell.j);
    if (it) {
      sel = { type: "i", u: it.u };
      updateSel();
      drag = { type: "i", u: it.u, x: cell.i, y: cell.j, i0: cell.i, j0: cell.j, ok: true, moved: false, px: ev.clientX, py: ev.clientY };
      render();
      try { svgHost.setPointerCapture(ev.pointerId); } catch (err) {}
      return;
    }
    // 空地：短按 = 照旧清选择；长按 = 弹"地板换色"小窗（亮区改由分区条 chip 控制）。
    // 先把"清选择"留到确认是普通点再做（同左墙）。单指不拿去平移画面（看别处用双指拖 / 回中钮）。
    clearLongPress();
    floorArmed = true;
    lpStart = { x: ev.clientX, y: ev.clientY };
    lpTimer = setTimeout(openFloorPalette, 520);
    try { svgHost.setPointerCapture(ev.pointerId); } catch (err) {}
  }
  function onMove(ev) {
    if (zoneMode) { zMove(ev); return; }
    // 手指/笔挪动超过一点 → 不算长按。空地长按被划走 = 普通点空地：清选择（同旧版）。
    if (lpStart &&
        Math.abs(ev.clientX - lpStart.x) + Math.abs(ev.clientY - lpStart.y) > 12) {
      if (floorArmed) { floorArmed = false; sel = null; updateSel(); render(); }
      clearLongPress();
    }
    if (!drag) return;
    var dx = ev.clientX - drag.px, dy = ev.clientY - drag.py;
    if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
    var cell = evtCell(ev);
    var w = dragW(), h = dragH();
    if (cell) {
      drag.x = cell.i; drag.y = cell.j;
      if (drag.type === "c") drag.ok = charRestFree(cell.i, cell.j);
      else {
        var dm = false, dRug = false;
        for (var q = 0; q < items.length; q++) {
          if (items[q].u === drag.u) { dm = items[q].m; dRug = isRug(items[q]); }
        }
        var e2 = effAt(cell.i, cell.j, w, h, dm);
        drag.ok = placeFree(e2.i, e2.j, e2.w, e2.h, drag.u, false, dRug);
      }
    } else {
      drag.ok = false;
    }
    render();
  }
  function onUp(ev) {
    if (zoneMode) { zUp(ev); return; }
    // 没按满半秒就松开：短按左墙什么都不做（只清计时）；
    // 短按空地则照旧清选择（onDown 已留到这一步）。
    if (floorArmed) { floorArmed = false; sel = null; updateSel(); render(); }
    if (lpStart) clearLongPress();
    if (!drag) return;
    if (drag.moved && drag.ok) {
      if (drag.type === "c") { charObj.i = drag.x; charObj.j = drag.y; charInteract(); }
      else {
        for (var i = 0; i < items.length; i++) if (items[i].u === drag.u) { items[i].i = drag.x; items[i].j = drag.y; }
      }
      saveLayout();   // 摆完落定 → 存一份
    } else if (drag.type === "c" && !drag.moved) {
      charChat();     // 点住小人没拖动 = 点它 → 弹一句碎碎念
    }
    drag = null;
    render();
  }

  /* ---------------- 按钮 ---------------- */
  /* ---- 分区条（家具列表顶部）：区灯 ----
     只列"已经上过色"(cells 非空)的分区；每区一个 chip = 一盏区灯：
     点它 = 点亮/熄灭该区浅色（z.col），多个区可同时亮。行尾 ★ 灯：
     还有区没亮时点 = 全亮；已全亮再点 = 全熄。chip .on = 该区亮着；
     ★ 的 .on = 所有已上色区全亮。全空固定分区不占位；没画任何区则整行隐藏。 */
  function paintedZones() {
    var a = [];
    for (var q = 0; q < ZONES.length; q++) if (ZONES[q].cells.length) a.push(ZONES[q]);
    return a;
  }
  function zoneLightRefresh() { buildZoneChips(); render(); saveLayout(); }
  function toggleAllZones() {
    var p = paintedZones();
    if (!p.length) return;
    var allOn = true;
    for (var q = 0; q < p.length; q++) if (!p[q].col) { allOn = false; break; }
    for (var r = 0; r < p.length; r++) p[r].col = !allOn;   // 已全亮→全熄；否则→全亮
    zoneLightRefresh();
  }
  // 分区条行尾「格线」chip：开关地板 12×12 格线（纯视图开关，不进存档）
  function toggleGrid() {
    showGrid = !showGrid;
    buildZoneChips();
    render();
  }
  function buildZoneChips() {
    var row = el("zrow");
    if (!row) return;
    if (zoneMode) { row.style.display = "none"; row.innerHTML = ""; return; }
    var p = paintedZones();
    if (!p.length) { row.style.display = "none"; row.innerHTML = ""; return; }
    var s = "";
    for (var k = 0; k < p.length; k++) {
      var z = p[k];
      s += '<button type="button" class="zchip' + (z.col ? " on" : "") +
        '" data-u="' + z.u + '"><b style="background:' + z.c + '"></b>' +
        '<span>' + esc(z.name) + '</span><small>' + z.cells.length + '格</small></button>';
    }
    var allOn = true;
    for (var k2 = 0; k2 < p.length; k2++) if (!p[k2].col) { allOn = false; break; }
    s += '<button type="button" class="zchip star' + (allOn ? " on" : "") +
      '" data-star="1"><b class="st">★</b><small>' + (allOn ? "全熄" : "全亮") + '</small></button>';
    s += '<button type="button" class="zchip grd' + (showGrid ? " on" : "") +
      '" data-grd="1"><span>格线</span><small>' + (showGrid ? "开" : "关") + '</small></button>';
    row.innerHTML = '<span class="zlab">分区</span>' + s;
    row.style.display = "flex";
  }

  /* ============================================================
     新一批玩法：窗外照片 · 分区合规软提示 · 测评分享 · 小人剧场
     （纯规则、无 AI。数据表/台词/阈值先给一版可调的初值，你目测后
      我可直接改字改数；不改这些数值不影响别的逻辑。）
     ============================================================ */

  /* ---- 家具族：每件家具归到"语义族"，合规 needs / 搭配多样性 /
            氛围计数 / 小人判定都查这份表。要新增家具时补进对应族即可。---- */
  var FAM = {
    BED:  ["bed", "bed2"],
    SOFA: ["sofa", "sofa2", "sofa3"],
    SEAT: ["chair", "chair2", "swivel"],
    TABLE: ["coffee", "table1", "table2"],
    DESK: ["desk", "cdesk1", "cdesk2"],           // 书桌 + 电脑桌
    CAB:  ["cab1", "cab2", "cab3", "cab4", "cab5", "cupb", "cupb2", "cupb3",
           "books", "books2", "shelf3", "shelf4", "rack", "box"],
    WARD: ["ward"],
    COOK: ["fridge", "fridge2", "fridge3", "cupb", "cupb2", "cupb3",
           "cab1", "cab2", "cab3", "cab4", "cab5", "sink", "washer"],
    BATH: ["toilet", "basin", "bathr", "shower", "sink"],
    LAMP: ["lamp1", "lamp2", "lamp3"],
    PLANT: ["plant", "plant2"],
    RUG:  ["rug1", "rug2"],
    TV:   ["tvCab"],
    DECOR: ["teddy", "book", "orn", "ink", "dish", "scent1", "scent2",
            "bag", "lug", "umb1", "umb2", "stand", "trash", "mirror",
            "slipper", "tank", "ptoy1", "ptoy2", "pbed", "pbed2"]
  };
  /* ---- 文案池：台词/碎碎念同一场景多句轮换（想改字改句直接动数组）。
        charMood / charChat 从对应池随机抽；称号走确定性判定树 titleLeaf()→TITLE_NAME，
        吐槽走按称号分池的 TXT.roastBy（同称号随机、跨称号不重样）。
        池里的 ◎ 是占位符，输出前会换成区名。---- */
  var TXT = {
    /* 小人动作台词（拖到对应场景） */
    winOn: [
      "窗外这景，我能看一整天☁️",
      "对着窗外这张照片发呆，值了",
      "我家窗户是幅会变的画～",
      "窗外这张照片，够我看半天",
      "把喜欢的地方贴进窗里啦",
      "夕阳配窗景，真想坐一下午",
      "窗外装着我最想去的地方",
      "这么美的窗景，该拖把椅子来坐",
      "窗外是远方，窗内是家，刚刚好",
      "忍不住又站到窗前看了一会儿"
    ],
    winOff: [
      "望望窗外，发会儿呆也不错～",
      "窗外空空，正好想点小心事",
      "站窗边看看天，什么都不想",
      "窗外还是默认的天空呢",
      "对着窗外放空三分钟",
      "窗边风凉，思绪乱飞",
      "要是窗外有片海就更好了",
      "发呆也得挑个窗边的好位置",
      "看窗外……哦，还在默认天空",
      "窗框里框着今天的天空"
    ],
    bed: [
      "往床上一瘫，今天到此为止🛏",
      "床在召唤我，先躺为敬",
      "这床软硬刚好，正好眯一会儿",
      "回到床上的那一刻，才算到家",
      "床：你终于舍得来见我了",
      "躺上这张床，明天的事明天说",
      "钻回床里，世界安静下来",
      "有张自己的床，实在太幸福",
      "床上一滚，烦恼都掉光了",
      "今天也要在床上好好充电"
    ],
    sofa: [
      "摊进沙发里刷会儿手机🛋",
      "沙发一陷，谁都不爱",
      "这沙发角度，刚好瘫得舒服",
      "在沙发上追剧，一下午就没了",
      "沙发旁还差一杯奶茶",
      "整个人陷进沙发的怀抱",
      "沙发上的我：请勿打扰",
      "窝在沙发里，世界与我无关",
      "沙发试过了，可以再瘫十分钟",
      "从沙发上起来需要很大的勇气"
    ],
    deskGame: [
      "开一局游戏，输了再来🎮",
      "电竞椅就位，今晚冲分",
      "键鼠摆好，进入战斗状态",
      "显示器亮起的瞬间最有安全感",
      "这套桌搭，打游戏手都稳了",
      "又要开始了，今天必上分",
      "电脑一开，谁还不是个高手",
      "桌面理这么顺，就为开黑",
      "游戏宅的快乐，你们不懂",
      "上分是实力，输了是缘分"
    ],
    deskStudy: [
      "坐到桌前，想写点什么📖",
      "翻书之前，先擦擦桌面",
      "书桌配台灯，氛围刚刚好",
      "这一刻想安静读几页",
      "在书桌前假装很有文化",
      "把桌面收拾干净才好开工",
      "写作业的架势要先摆好",
      "桌面一角，留给今天的待办",
      "摊开本子，脑子却飘走了",
      "书桌旁该有杯热茶才对"
    ],
    cook: [
      "去厨房折腾点好吃的🍳",
      "锅铲一拿，我就是主厨",
      "冰箱里剩的，够做一顿了",
      "今日份下厨，翻车算我的",
      "油烟味才是最像家的味道",
      "给锅开个火，给胃一点爱",
      "厨房虽小，菜谱不小",
      "又到施展厨艺的时候了",
      "调料瓶摆摆齐，很有架势",
      "煮个面都能煮出仪式感"
    ],
    bath: [
      "泡进热水里，疲惫全化开🛁",
      "浴室一待，烦恼都冲走了",
      "热水哗哗，今天也算善待了自己",
      "泡个热水澡，比什么都解乏",
      "浴室是我的小型治愈所",
      "水汽蒸腾，整个人都放松了",
      "在浴室把今天的灰都洗掉",
      "毛巾备好，享受一下泡澡时光",
      "浴室暖暖的，不想出来",
      "冲个热水澡，重新做人"
    ],
    zoneEmpty: [
      "在「◎」里转了一圈，空空的…",
      "「◎」画好了还空着，等它住进主角",
      "「◎」这么大，先摆点啥好呢",
      "踱到「◎」门口又退回去：没东西可摆",
      "「◎」还缺烟火气，回头给它装满",
      "在「◎」里规划下一件家具的位置",
      "「◎」空空荡荡，但潜力很大",
      "先记住「◎」的样子，等会儿布置它",
      "「◎」：一间等待被填满的小房间",
      "「◎」通风采光都好，就差家具了"
    ],
    zoneWalk: [
      "在「◎」里逛了一圈，还挺满意～",
      "「◎」每件都摆得顺眼，忍不住多待",
      "绕「◎」走一圈，检查摆位",
      "在「◎」落脚歇会儿，感觉不错",
      "「◎」现在是我最爱待的地方",
      "从「◎」望过去，动线刚刚好",
      "「◎」收拾得能见人了，开心",
      "在「◎」里调整了一下摆件",
      "「◎」的每个角落都有小心思",
      "待「◎」里，连发呆都舒服"
    ],
    floor: [
      "站在地板上发了会儿呆…",
      "站在地板中央，思考人生",
      "这儿站哪儿都不是个区，挪挪家具吧",
      "站在空地上，等一个分区",
      "地板上凉凉的，该铺张毯子",
      "站这儿正好能看清全屋",
      "空地视角不错，就是有点孤单",
      "先站一会儿，等会儿挑件家具摆",
      "在地板上踱步，规划下一个区",
      "没分区的日子，先随便站站"
    ],
    /* 小人碎碎念（点它弹的，按整屋性格分池） */
    chatEmpty: [
      "房子空得能听见回声…",
      "这 12×12 的世界，等我来填满",
      "空房子住着住着就不空了",
      "连回声都在问我啥时候装修",
      "第一件家具，从哪件开始呢",
      "地板的木纹都快被我数完了",
      "空着也挺好，正好放得下梦想",
      "安静是暂时的，热闹马上到",
      "家徒四壁，正等着我大显身手",
      "房间：主人你终于来宠我了"
    ],
    chatGame: [
      "今晚又想通宵上分了🎮",
      "桌面擦干净了，就差一把好椅子",
      "键鼠摆好，随时开黑",
      "游戏房是成年人的游乐场",
      "又到检验手速的时候了",
      "这把打完就睡…真的",
      "装备到位，状态在线",
      "连跪三把，先去喝口水冷静",
      "新椅子一坐，操作都顺了",
      "窗外天黑，正好上分"
    ],
    chatBed: [
      "困了，就想回家躺平",
      "沙发再软也不如我的床🛏",
      "回床上躺平，是今天最后的目标",
      "床垫在等我，别让它等太久",
      "今天也完美完成了：活着+躺下",
      "被子一卷，烦恼清零",
      "我的床，我的温柔乡",
      "躺床上刷手机，人间值得",
      "床：检测到主人电量不足",
      "晚安前，再赖五分钟床"
    ],
    chatCozy: [
      "有绿植有灯光，住着真舒服～",
      "这个角落我能窝一下午",
      "小灯一开，氛围感自动拉满",
      "绿植长得好，心情就差不了",
      "软乎乎的摆件是快乐的来源",
      "这灯光，适合放首歌发个呆",
      "植物和我都在认真生活",
      "香薰一点，整个房间都温柔了",
      "每个小摆件都有它的小故事",
      "晚上回到家，灯一开就治愈"
    ],
    chatOther: [
      "今天也在为我的小窝努力",
      "谁说 12×12 不能五脏俱全",
      "装修的尽头是极简…又摆多了",
      "房间和心情，总要收拾好一个",
      "又摆顺了一角，成就感加一",
      "在这小天地里，我是总设计师",
      "把日子过成喜欢的样子，就够了",
      "多琢磨一下，家就更有味道",
      "小房间也有大讲究",
      "慢慢把空房子住成家"
    ],
    /* 测评吐槽：按称号分池——每个称号只配自己的吐槽，不同称号读起来一定不一样 */
    roastBy: {
      zero: [
        "房子还空着——连只猫都不愿意进来住😹",
        "地板擦得锃亮，可惜还没有家具",
        "欢迎参观：我的空气装修房",
        "房间在等你，家具在路上",
        "空房也有优点：搞卫生特别快"
      ],
      minimal: [
        "一两件家具 + 大片留白，极简到邻居以为没人住",
        "东西很少，但每一件都被你安排得明明白白",
        "留白留得这么高级，空调都想给你颁个奖",
        "家徒四壁的尽头是极简，你已经到站了",
        "先摆一件吧，别让地板寂寞"
      ],
      plant: [
        "绿植摆了一片，氧气都被你承包了🌿",
        "植物角是你的主场，别的家具都得让位",
        "再养几盆，你就是植物园园长了",
        "浇水这件事，你已经研究出哲学",
        "房间绿意超标，甲醛见了都绕路"
      ],
      storage: [
        "收纳件数惊人，东西再多也塞得进📦",
        "这收纳功力，搬家师傅都想拜师",
        "看不见的地方才是你的主战场",
        "柜子开到怀疑人生，还是装不满你的存货",
        "整理强迫症的快乐，你全懂了"
      ],
      game: [
        "电脑桌一摆，电竞之魂熊熊燃烧🎮",
        "装备拉满就差把家改成网咖包间",
        "赢多少把不重要，姿势必须专业",
        "电竞椅转起来，今晚就住这了",
        "这配置，邻居都想上门开黑"
      ],
      study: [
        "书架镇场，书比游戏多📚",
        "桌上摊开的是书，屋里没有半点电竞味",
        "点名书房的人，阅读角就是精神主场",
        "这屋子安静得能听见翻书声",
        "书桌都快被你坐出包浆了"
      ],
      cow2: [
        "两台工位齐刷刷摆开，加班都排上号了💼",
        "没点电竞房却摆了双工位，家里长出了办公室",
        "显示器凑成一对，感觉下一秒就要开周会",
        "这台坐完换那台，无缝衔接的加班牛马"
      ],
      office: [
        "电脑桌一摆，今天也是被工作安排的一天💼",
        "说是家，进门先找工位",
        "没电竞房也没书架，屏幕亮起就是上班",
        "从办公室到家，无缝衔接的打工人",
        "这配置明摆着是来办公的，不是来开黑的"
      ],
      pcuse: [
        "电脑是这屋子的生产力，学习办公都指着它💻",
        "往电脑前一坐，效率肉眼可见",
        "书桌配电脑，干正事的排面这就位",
        "别人的电脑是玩具，你这台是趁手的工具"
      ],
      pcfun: [
        "一台电脑就能开整晚，游戏追剧折腾桌面样样在行🎮",
        "屏幕一亮，外面的世界先放一边",
        "房间不大，但装得下你整个快乐星球",
        "说是房间，其实是你的快乐大本营"
      ],
      bed: [
        "躺下去就不想起，被窝是你永远的家😴",
        "一天一半时间在床上，床都记住你的轮廓了",
        "闹钟响第三次，床说你今天也别想走",
        "睡衣即战袍，被窝即主场"
      ],
      bedbook: [
        "枕头边堆着书，睡前翻两页才算收工📚",
        "床头长出一座小图书馆，晚安是翻书声",
        "白天忙着看书，晚上还要抱着书睡"
      ],
      living: [
        "沙发占主位，一坐下去就不想挪窝",
        "客厅的沙发比床还亲，大半天都陷在里面",
        "遥控器在手，沙发就是你的王座",
        "往沙发一躺，不开电视都舒服"
      ],
      livtv: [
        "沙发配电视柜，客厅直接升级成私人影院🎬",
        "观影前先调灯光，家庭影院馆长就是你",
        "电视柜C位出道，就差一桶爆米花"
      ],
      dine: [
        "饭桌撑起全屋气氛，饭点一到自动集齐🍚",
        "这张餐桌见过团圆，也见过最快的泡面",
        "碗筷一摆，家的味道就从这儿开火"
      ],
      dineparty: [
        "椅子一圈码齐，随时能拉人开饭🍜",
        "饭搭子储备充足，圆桌一摆就能组局",
        "人多就加椅子，你是组局气氛组组长"
      ],
      kitchhi: [
        "厨具配齐，掌勺的架势已经端起来了🍳",
        "灶台一带，这屋的烟火气归你管",
        "冰箱塞满案板备好，就差开个美食频道"
      ],
      kitchlo: [
        "厨具不多，泡面自由还是有的🍜",
        "厨房将就，但深夜那碗热汤面从不将就",
        "厨具越少越省事，速食大师主打一个快"
      ],
      bath: [
        "浴缸往那一放，一天的班都在水里泡没了",
        "进了浴室就不想出来，蒸汽里全是放松",
        "淋蓬头一开，外面的事都与我无关"
      ],
      bathspa: [
        "香薰摆件一点，浴室升级成温泉疗愈所",
        "边泡边研究香气，你是浴室的氛围组组长",
        "绿植香薰配浴缸，泡澡泡出仪式感"
      ],
      child: [
        "儿童房布置得像乐园，自己先玩为敬",
        "把房间弄成乐园的人，心里住着小孩",
        "玩具摆得整齐，童心跟秩序感两不耽误"
      ],
      balc: [
        "阳台养绿植，风一吹整个家都透气了🌿",
        "绿植住在阳台，你在屋里远程光合作用",
        "阳台即菜园，窗台上全是收成的盼头"
      ],
      balchi: [
        "阳台绿植成片，你已经是小有名气的天台园丁",
        "花花草草排成行，阳台秒变植物博览角",
        "别人的阳台晾衣服，你的阳台在办绿植展"
      ],
      cloak: [
        "衣柜当主场，出门前先在家走两圈",
        "衣柜码得整整齐齐，衣帽间就是你的秀场后台",
        "挂着的不是衣服，是明天的穿搭灵感"
      ],
      store: [
        "储物间塞得满满当当，每一格都在你掌控里📦",
        "仓库分区做得比超市还细，你是这条街的仓管",
        "东西再多也有地方放，仓管大人的底气"
      ],
      scatter: [
        "没画分区直接摆，地板就是你自由的画布",
        "家具往地上一摊，自成一套无墙美学",
        "不分区也敢摆一屋，摊地艺术家的洒脱"
      ],
      window: [
        "窗外挂上实拍，宅家也能换着看风景🖼",
        "这个窗景收藏夹，比朋友圈还精彩",
        "窗一开就是景，你给房间装上了千里眼"
      ],
      light: [
        "每个分区都亮着，全屋灯光师是你没错",
        "灯一全亮，房间就有了欢迎回家的排面",
        "分区灯全开，你就是这套房的灯光导演"
      ],
      cozy: [
        "地毯靠垫小灯一摆，氛围感直接被拉满",
        "软装件件到位，光看着就觉得很暖",
        "氛围这回事，你已经拿捏到毫米级"
      ],
      toy: [
        "玩偶摆了一排，像在开毛绒见面会",
        "抱枕玩偶不离身，可爱风由你定义",
        "玩具们都有专属C位，你是收藏家本人"
      ],
      master: [
        "小屋不大，但每一寸都写着你的名字～",
        "每个角落都刚刚好，住着真舒坦",
        "说是样板间我都信，直接拍杂志吧",
        "这套审美，朋友来了都得先夸两句",
        "家的样子，被你拿捏得死死的"
      ],
      butler: [
        "细节控福音，摆得真讲究",
        "处处都收拾得服服帖帖，像住了十年",
        "精致到连窗台都不肯将就",
        "这屋子的体面，全靠你在撑",
        "随手一拍都是家居杂志风"
      ],
      crowd: [
        "塞太满啦，给房间留口喘气的余地～",
        "这是仓库还是卧室？松一松吧",
        "东西是不少，可惜都是堵着的",
        "再塞一件，门都要关不上了",
        "满不等于丰满，空一点更清爽"
      ],
      learner: [
        "有点东西了，再摆摆会更好✨",
        "还在路上，已经很不错啦",
        "慢慢搭，家会越来越有味道",
        "渐入佳境，就差临门一脚",
        "小窝初成，未来可期"
      ],
      messy: [
        "乱中有序，也是一种美学流派🎨",
        "这摆法看着随意，其实每件都有脾气",
        "艺术式杂乱，懂的人自然懂",
        "生活气息制造机，正在全速运转",
        "乱是表象，你心里其实有张地图"
      ],
      low: [
        "先搭完再说，分数是虚的，住着开心最重要✨",
        "一切从堆堆乐开始，慢慢来",
        "这局面别慌，好房都是折腾出来的",
        "家不在大，在于你肯不肯继续摆",
        "从零到一，第一件家具已经在路上"
      ]
    }
  };
  /* 称号：每个评价类别只对应一句主称号（确定性），由 titleLeaf() 判定后取名 */
  var TITLE_NAME = {
    zero: "一切从零开始",
    minimal: "极简毛坯选手",
    plant: "绿植园丁",
    storage: "收纳狂魔",
    game: "电竞宅神",
    cow2: "加班赶工牛马",
    study: "书房钉子户",
    office: "深夜赶工牛马",
    pcuse: "用电脑的认真人",
    pcfun: "玩电脑的快乐人",
    // —— 主空间主题绰号（最大装饰分区的主角人格）——
    bed: "被窝钉子户",
    bedbook: "睡前读物控",
    living: "沙发土豆精",
    livtv: "家庭影院馆长",
    dine: "饭桌气氛组组长",
    dineparty: "组局饭搭子",
    kitchhi: "掌勺大厨",
    kitchlo: "深夜速食大师",
    bath: "泡澡躺平专家",
    bathspa: "香薰泡澡研究员",
    child: "童心未泯大玩家",
    balc: "阳台农夫",
    balchi: "天台园丁",
    cloak: "衣橱穿搭博主",
    store: "仓管大人",
    // —— 无主题房的小特判 ——
    scatter: "摊地艺术家",
    window: "窗景收藏家",
    light: "全屋灯光师",
    cozy: "软装氛围营造师",
    toy: "玩偶收藏家",
    // —— 均衡房 / 质感兜底 ——
    master: "松弛感独居大师",
    butler: "精致小屋管家",
    crowd: "见缝插针堆叠师",
    learner: "渐入佳境的布置新手",
    messy: "乱中有序的乐观派",
    low: "元气满满的从零玩家"
  };
  function pickPool(p) { return p[Math.floor(Math.random() * p.length)]; }
  // 把文案池里的 ◎ 换成具体区名（没有 ◎ 的原样返回）
  function fillZone(pool, nm) { return pickPool(pool).split("◎").join(nm); }

  function famOf(k) {
    for (var f in FAM) { if (FAM[f].indexOf(k) >= 0) return f; }
    return "OTHER";
  }
  // 一组标签（可含组合标签 SIT=能坐）→ 具体家具键
  function groupKeys(tag) {
    if (tag === "SIT") return FAM.SOFA.concat(FAM.SEAT);
    return FAM[tag] || [];
  }
  // k 是否属于 tags 里的任一组合
  function inFams(k, tags) {
    for (var i = 0; i < tags.length; i++) {
      if (groupKeys(tags[i]).indexOf(k) >= 0) return true;
    }
    return false;
  }
  // 一组家具里有没有匹配 tags 的（任一件即可）
  function satItems(its, tags) {
    for (var i = 0; i < its.length; i++) { if (inFams(its[i].k, tags)) return true; }
    return false;
  }

  /* ---- 房间模板：按区名关键词匹配"该放什么"。
         need 缺了会给软提示；want 只影响加分、不提"硬要求"。---- */
  var TEMPLATES = [
    { kw: ["客厅", "起居", "休闲"], name: "客厅",
      need: [{ g: ["SIT"], label: "能坐下歇脚的地方（沙发/椅子）" }],
      want: [{ g: ["TABLE"], label: "茶几" }, { g: ["PLANT", "DECOR"], label: "绿植或小摆件" }, { g: ["TV"], label: "电视柜" }] },
    { kw: ["卧室", "睡房", "主卧", "次卧", "寝室"], name: "卧室",
      need: [{ g: ["BED"], label: "一张床" }],
      want: [{ g: ["WARD"], label: "衣柜" }, { g: ["LAMP"], label: "一盏灯" }] },
    { kw: ["餐厅", "饭厅", "餐区"], name: "餐厅",
      need: [{ g: ["TABLE"], label: "餐桌" }],
      want: [{ g: ["SIT"], label: "椅子" }, { g: ["COOK"], label: "橱柜/冰箱" }] },
    { kw: ["书房", "阅读"], name: "书房",
      need: [{ g: ["DESK"], label: "书桌/电脑桌" }, { g: ["SIT"], label: "一把椅子" }],
      want: [{ g: ["CAB"], label: "书架/柜子" }, { g: ["LAMP"], label: "一盏台灯" }] },
    { kw: ["电竞", "游戏", "电玩"], name: "电竞房",
      need: [{ g: ["DESK"], label: "电脑桌" }, { g: ["SIT"], label: "电竞椅/椅子" }],
      want: [{ g: ["LAMP"], label: "氛围灯" }, { g: ["RUG"], label: "地毯" }] },
    { kw: ["厨房", "厨", "料理"], name: "厨房",
      need: [{ g: ["COOK"], label: "橱柜或冰箱" }],
      want: [{ g: ["TABLE"], label: "小饭桌" }] },
    { kw: ["阳台", "露台", "花园"], name: "阳台",
      need: [{ g: ["PLANT"], label: "绿植" }],
      want: [{ g: ["SIT"], label: "小椅子" }, { g: ["TABLE"], label: "小桌" }] },
    { kw: ["儿童", "宝宝", "小孩"], name: "儿童房",
      need: [],
      want: [{ g: ["BED"], label: "小床" }, { g: ["DECOR"], label: "玩偶/玩具" }, { g: ["PLANT"], label: "绿植" }] },
    { kw: ["储物", "储藏", "杂物", "仓库"], name: "储物间",
      need: [], want: [{ g: ["CAB"], label: "柜子/架子" }, { g: ["WARD"], label: "衣柜" }] },
    { kw: ["衣帽", "衣橱", "更衣"], name: "衣帽间",
      need: [{ g: ["WARD"], label: "衣柜" }], want: [{ g: ["CAB"], label: "收纳柜" }] },
    { kw: ["卫", "浴", "洗漱", "洗手间", "卫生间"], name: "卫浴间",
      need: [{ g: ["BATH"], label: "马桶/洗手盆/浴缸" }],
      want: [{ g: ["CAB"], label: "收纳柜" }, { g: ["DECOR"], label: "香薰" }] }
  ];
  function matchTemplate(zn) {
    for (var i = 0; i < TEMPLATES.length; i++) {
      var t = TEMPLATES[i];
      for (var k = 0; k < t.kw.length; k++) {
        if (zn && zn.indexOf(t.kw[k]) >= 0) return t;
      }
    }
    return null;
  }
  // 名字没匹配上关键词但有家具时，按"命中 needs/wants 最多"猜一个主题（只用于打分）
  function guessTemplate(its) {
    var best = null, bs = 0;
    for (var i = 0; i < TEMPLATES.length; i++) {
      var t = TEMPLATES[i], sc = 0;
      for (var n = 0; n < t.need.length; n++) if (satItems(its, t.need[n].g)) sc += 3;
      for (var w = 0; w < t.want.length; w++) if (satItems(its, t.want[w].g)) sc += 1;
      if (sc > bs) { bs = sc; best = t; }
    }
    return best;
  }

  /* ---- 家具 → 所属分区（中心格落进哪个区）。评分/合规/小人共用。---- */
  function zAt(i, j) {
    for (var q = 0; q < ZONES.length; q++) if (zHas(ZONES[q], i, j)) return ZONES[q];
    return null;
  }
  function centerCell(it) {
    var e = effAt(it.i, it.j, it.w, it.h, it.m);
    return { i: e.i + Math.floor(e.w / 2), j: e.j + Math.floor(e.h / 2) };
  }
  function zOfItem(it) {
    var c = centerCell(it);
    return zAt(c.i, c.j);
  }
  function zoneItems(z) {
    var a = [];
    for (var n = 0; n < items.length; n++) if (zOfItem(items[n]) === z) a.push(items[n]);
    return a;
  }
  // 一个已上色分区的合规快照：匹配到的模板 + 还缺什么 needs
  function zoneAudit(z) {
    var t = matchTemplate(z.name);
    var its = zoneItems(z);
    var res = { z: z, t: t, its: its, n: its.length, missing: [], satN: 0, nN: 0, satW: 0, nW: 0 };
    if (t) {
      for (var i = 0; i < t.need.length; i++) {
        res.nN++;
        if (satItems(its, t.need[i].g)) res.satN++;
        else res.missing.push(t.need[i].label);
      }
      for (var j = 0; j < t.want.length; j++) { res.nW++; if (satItems(its, t.want[j].g)) res.satW++; }
    }
    return res;
  }

  /* ---- 测评：全确定性规则打分（输入=当前 items/ZONES/墙纸地板/分区灯/窗外照片）。---- */
  // x 折线插值（表为 [[x,y]..] 递增 x）
  function seg01(x, tb) {
    for (var i = 0; i < tb.length - 1; i++) {
      var x0 = tb[i][0], y0 = tb[i][1], x1 = tb[i + 1][0], y1 = tb[i + 1][1];
      if (x <= x1) return y0 + (y1 - y0) * (x - x0) / ((x1 - x0) || 1);
    }
    return tb[tb.length - 1][1];
  }
  var DIM_N = { use: "空间利用率", zone: "分区合理性", style: "家具搭配", amb: "氛围感" };
  function auditRoom() {
    var n, tN = items.length;
    // —— 覆盖格（地毯压家具也不重复计）——
    var cov = 0, seen = {};
    for (n = 0; n < items.length; n++) {
      var it = items[n];
      var e = effAt(it.i, it.j, it.w, it.h, it.m);
      for (var ii = e.i; ii < e.i + e.w; ii++) {
        for (var jj = e.j; jj < e.j + e.h; jj++) {
          var key = ii + "_" + jj;
          if (!seen[key]) { seen[key] = 1; cov++; }
        }
      }
    }
    var frac = cov / (NCELL * NCELL);
    var vUse = seg01(frac, [[0, 1], [0.04, 1.5], [0.09, 2.4], [0.14, 3.2], [0.2, 4.1],
      [0.28, 4.6], [0.38, 4.5], [0.48, 3.9], [0.58, 3.1], [0.7, 2.3], [0.82, 1.8], [1, 1.3]]);

    // —— 逐区合规（也给报告"逐区建议"用）——
    var za = [], pzN = 0, emptyN = 0, emptyNames = [], outN = 0;
    for (n = 0; n < ZONES.length; n++) {
      var zz = ZONES[n];
      if (!zz.cells.length) continue;
      pzN++;
      var au = zoneAudit(zz);
      za.push(au);
      if (!au.n) { emptyN++; emptyNames.push(zz.name); }
    }
    for (n = 0; n < items.length; n++) if (!zOfItem(items[n])) outN++;
    var outFrac = tN ? outN / tN : 0;

    // —— 分区合理性 ——
    var vZone;
    if (!pzN) vZone = tN ? 1.7 : 1.5;
    else {
      var sum = 0, wsum = 0;
      for (var zi = 0; zi < za.length; zi++) {
        var A = za[zi], s;
        if (!A.n) s = 0.18;
        else if (!A.t) s = 0.64;
        else {
          var nR = A.nN ? A.satN / A.nN : 1;
          var wR = A.nW ? A.satW / A.nW : 1;
          s = 0.3 + 0.7 * (0.72 * nR + 0.28 * wR);
        }
        var w = Math.max(1, A.z.cells.length);
        sum += s * w; wsum += w;
      }
      var vz = Math.max(0, Math.min(1, sum / (wsum || 1) - outFrac * 0.5 - emptyN * 0.07));
      vZone = 1 + 4 * vz;
    }

    // —— 家具搭配：多样性 + 摆设感 - 同款堆叠 ——
    var countK = {}, dk = 0, decoN = 0, rugN = 0, lamps = 0, plants = 0, storage = 0,
        deskN = 0, seatN = 0, toyN = 0, bedAny = false, cookAny = false, vStyle;
    for (n = 0; n < items.length; n++) {
      var k = items[n].k, f = famOf(k);
      if (!countK[k]) { countK[k] = 1; dk++; } else countK[k]++;
      if (f === "DECOR") {
        decoN++;
        if (k === "teddy" || k === "ptoy1" || k === "ptoy2") toyN++;
      }
      else if (f === "RUG") rugN++;
      else if (f === "LAMP") lamps++;
      else if (f === "PLANT") plants++;
      else if (f === "CAB" || f === "WARD") storage++;
      if (f === "DESK") deskN++;
      if (f === "SEAT" || f === "SOFA") seatN++;
      if (f === "BED") bedAny = true;
      if (f === "COOK") cookAny = true;
    }
    var dupSum = 0;
    for (var kk in countK) if (countK[kk] > 1) dupSum += countK[kk] - 1;
    if (!tN) vStyle = 1.2;
    else {
      var cozySh = Math.min(1, (decoN + rugN + lamps + plants) / tN * 2.6);
      var dupPen = Math.min(0.35, dupSum * 0.12);
      var sS = Math.max(0, Math.min(1, 0.62 * Math.min(1, dk / 11) + 0.3 * cozySh - dupPen));
      vStyle = 1 + 4 * sS;
    }

    // —— 氛围感：墙纸/地板 + 灯/绿植/摆设 + 分区灯 + 窗外照片 ——
    var litN = 0;
    for (n = 0; n < ZONES.length; n++) if (ZONES[n].cells.length && ZONES[n].col) litN++;
    var vAmb = 1.1;
    if (THEME) vAmb += 1.0; else if (wallL !== WPAPER[0].c) vAmb += 0.4;
    if (floorTheme) vAmb += 0.5; else if (floorC !== FLOORP[0].c) vAmb += 0.2;
    vAmb += Math.min(0.6, lamps * 0.2);
    vAmb += Math.min(0.8, plants * 0.25);
    vAmb += Math.min(0.6, (decoN + rugN) * 0.06);
    vAmb += Math.min(0.5, litN * 0.16);
    if (winOn) vAmb += 1.7;
    vAmb = Math.max(1, Math.min(5, vAmb));

    // —— 称号 & 吐槽 ——
    // 电竞不再"有电脑桌就算"：要玩家把某个分区点名成「电竞房」且里面真摆了电脑桌才算。
    // 没点名的电脑桌/书桌，按书味分两派：有书桌/书架书、或点名「书房」→ 书房阅读角向；
    // 只剩纯电脑桌办公 → 加班牛马向。判"这屋主打桌子"时跟床/沙发/餐桌/厨卫柜的占地比大小，
    // 客厅里摆台电脑不会误当电竞/工位。
    var cdeskN = 0, regDeskN = 0, bookN = 0, deskArea = 0, homeArea = 0;
    for (n = 0; n < items.length; n++) {
      var itD = items[n], eD = effAt(itD.i, itD.j, itD.w, itD.h, itD.m);
      var fD = famOf(itD.k);
      if (itD.k === "cdesk1" || itD.k === "cdesk2") { cdeskN++; deskArea += eD.w * eD.h; }
      else if (itD.k === "desk") { regDeskN++; deskArea += eD.w * eD.h; }
      else if (itD.k === "book" || itD.k === "books" || itD.k === "books2") {
        bookN++; deskArea += eD.w * eD.h;   // 书/书架也算"阅读占地"
      }
      else if (fD === "BED" || fD === "SOFA" || fD === "TABLE" || fD === "COOK" ||
               fD === "BATH" || fD === "WARD") homeArea += eD.w * eD.h;
    }
    var isGame = false, namedStudy = false;
    for (n = 0; n < za.length; n++) {
      var auD = za[n];
      if (!auD.n || !auD.t) continue;
      if (auD.t.name === "电竞房") {
        for (var gg = 0; gg < auD.its.length; gg++) {
          if (auD.its[gg].k === "cdesk1" || auD.its[gg].k === "cdesk2") { isGame = true; break; }
        }
      }
      // 玩家点名的「书房」区里摆着桌子 → 也算书味证据之一
      if (auD.t.name === "书房" && satItems(auD.its, ["DESK"])) namedStudy = true;
    }
    var bookish = regDeskN > 0 || bookN > 0 || namedStudy;
    var deskMain = deskArea > 0 && deskArea >= homeArea;         // 桌类占地盖过住家件才算主打书桌
    var isStudy = !isGame && deskMain && bookish;                // 有书味 → 书房/阅读角
    var isCow = !isGame && !isStudy && deskMain && cdeskN > 0;   // 纯电脑桌没书味 → 加班牛马
    var avg = (vUse + vZone + vStyle + vAmb) / 4;

    function r05(v) { return Math.round(Math.max(1, Math.min(5, v)) * 2) / 2; }
    var dims = { use: r05(vUse), zone: r05(vZone), style: r05(vStyle), amb: r05(vAmb) };
    var a = {
      tN: tN, frac: frac, dk: dk, pzN: pzN, emptyN: emptyN, emptyNames: emptyNames,
      outFrac: outFrac, decoN: decoN, rugN: rugN, lamps: lamps, plants: plants,
      storage: storage, deskN: deskN, seatN: seatN, bedAny: bedAny, cookAny: cookAny,
      isGame: isGame, isStudy: isStudy, isCow: isCow,
      deskMain: deskMain, bookish: bookish,   // 副徽章用它挑“用/玩电脑”还是“牛马”
      cdeskN: cdeskN, regDeskN: regDeskN, bookN: bookN, namedStudy: namedStudy,
      dupSum: dupSum, litN: litN, toyN: toyN, photo: winOn,
      dims: dims, avg: avg, za: za
    };
    a.leaf = titleLeaf(a);            // 确定性判定：同一种摆法永远只对应一个主称号
    a.title = TITLE_NAME[a.leaf];
    a.stable = layoutSeed();          // 摆法指纹：吐槽按它固定，不每次点开乱跳
    a.roast = roastPick(a.leaf, a.stable);
    a.reason = reasonFor(a, a.leaf);  // 弹层里"为什么是这个主称号"
    a.chips = satisfiedChips(a);      // 其它"也满足"的称号 → 测评弹层副徽章
    return a;
  }
  function starStr(v) {
    v = Math.max(1, Math.min(5, Math.round(v * 2) / 2));
    var nF = Math.floor(v), s = "";
    for (var i = 0; i < nF; i++) s += "⭐";
    if (v - nF >= 0.5) s += "✨";
    return s;
  }
  // 全屋装饰占地最大的"主角"分区。主角要一户独大：占地 ≥ 全区家具占地一半、且 ≥3 格。
  // 客厅卧室"五五开"的均衡房判不出主角 → null，掉到小特判/质感兜底。
  function domZone(a) {
    var zones = a.za, total = 0, best = null, ba = -1;
    for (var i = 0; i < zones.length; i++) {
      var au = zones[i];
      if (!au.n || !au.t) continue;                 // 空区、名字没对上模板的都不当主角
      var area = 0;
      for (var k = 0; k < au.its.length; k++) {
        var it = au.its[k], e = effAt(it.i, it.j, it.w, it.h, it.m);
        area += e.w * e.h;
      }
      if (!area) continue;
      total += area;
      if (area > ba) { ba = area; best = au; }
    }
    if (!best || ba < 3 || ba < total * 0.5) return null;
    return { au: best, pct: total ? Math.round(ba / total * 100) : 100 };
  }
  // 主空间主题绰号：主角分区按它的房间模板给房主一个人格。细分支只数主角自己区内的家具。
  function themeZone(a) {
    var d = domZone(a);
    if (!d) return null;
    var au = d.au, tn = au.t.name, its = au.its, cookN = 0, hasTv = false, hasBk = false;
    var plantN = 0, seatC = 0, decoC = 0, spa = false;
    for (var x = 0; x < its.length; x++) {
      var kk = its[x].k, fz = famOf(kk);
      if (kk === "book" || kk === "books" || kk === "books2") hasBk = true;
      if (kk === "tvCab") hasTv = true;
      if (fz === "COOK") cookN++;
      if (fz === "PLANT") plantN++;
      if (fz === "SEAT" || fz === "SOFA") seatC++;
      if (fz === "DECOR") { decoC++; if (kk === "scent1" || kk === "scent2") spa = true; }
    }
    if (tn === "卧室") return hasBk ? "bedbook" : "bed";
    if (tn === "客厅") return hasTv ? "livtv" : "living";
    if (tn === "餐厅") return seatC >= 2 ? "dineparty" : "dine";
    if (tn === "厨房") return cookN >= 2 ? "kitchhi" : "kitchlo";
    if (tn === "卫浴间") return (spa || plantN >= 1 || decoC >= 2) ? "bathspa" : "bath";
    if (tn === "儿童房") return "child";
    if (tn === "阳台") return plantN >= 2 ? "balchi" : "balc";
    if (tn === "衣帽间") return "cloak";
    if (tn === "储物间") return "store";
    return null;
  }
  // 确定性判定树：从上往下首中即定 → 同一种摆法永远同一个称号
  function titleLeaf(a) {
    if (a.tN === 0) return "zero";
    if (a.isGame) return "game";          // 点名「电竞房」+ 摆电脑桌 = 电竞（玩家点名优先，唯一进主的电脑向）
    // 电脑桌再多也不硬判牛马主称号（cow2/office 只走副徽章）；没点电竞就照常往下走房型/质感
    if (a.frac < 0.05) return "minimal";
    if (a.plants >= 3) return "plant";
    if (a.storage >= 7) return "storage";
    if (a.isStudy) return "study";        // 桌主导 + 书味（书桌/书架书/点名书房）→ 书房阅读角（书向人设，非电脑向）
    var theme = themeZone(a);             // 主空间主题绰号：占大头的那个分区是谁
    if (theme) return theme;
    // —— 没主角（均衡房/没分区）的小特判 ——
    if (!a.pzN && a.tN >= 8) return "scatter";        // 一件分区都没画、家具还不少 → 摊地艺术家
    if (a.photo) return "window";                     // 窗外挂了真照片 → 窗景收藏家
    if (a.pzN >= 2 && a.litN === a.pzN) return "light"; // 画了分区且全点亮 → 全屋灯光师
    if (a.decoN + a.rugN + a.lamps >= 6) return "cozy"; // 软装氛围件成堆 → 软装氛围营造师
    if (a.toyN >= 2) return "toy";                    // 玩偶/宠物玩具 ≥2 → 玩偶收藏家
    // —— 均衡房 / 质感兜底 ——
    if (a.avg >= 4.2) return "master";
    if (a.avg >= 3.5) return "butler";
    if (a.frac > 0.62) return "crowd";   // 只在 master/butler 之后查，塞得满但搭得好不算堆叠师
    if (a.avg >= 2.7) return "learner";
    if (a.avg >= 2.0) return "messy";
    return "low";
  }
  // 吐槽按称号专属池随机抽：称号不变吐槽池不变，跨称号的池不重样
  function pickRoastBy(leaf) {
    var p = TXT.roastBy[leaf];
    return (p && p.length) ? pickPool(p) : "";
  }
  // 弹层那句"为什么"：按命中叶子 + 摆法的确定值拼一句话
  function reasonFor(a, leaf) {
    var pct = Math.round(a.frac * 100);
    // 主角分区（themeZone 命中的前提是 domZone 非空）：理由里带上真实区名和占比
    var dTh = domZone(a), nm = dTh ? dTh.au.z.name : "", npct = dTh ? dTh.pct : 0;
    switch (leaf) {
      case "zero": return "房间还空着，一件家具都还没落地";
      case "minimal": return "只摆了一两件（地板覆盖率约 " + pct + "%），留白当风格";
      case "plant": return "摆了 " + a.plants + " 件绿植，植物角就是你的主场";
      case "storage": return "收纳件数到了 " + a.storage + " 件，收得明明白白";
      case "game": return "点名了间「电竞房」，还摆上了电脑桌，游戏主场实锤";
      case "study":
        if (a.namedStudy) return "点名了「书房」，书桌书架的书卷气盖过工位味";
        if (a.cdeskN > 0) return "有电脑桌但没点名电竞，书架/书撑起的是书房阅读角";
        return "摆的是书桌和书，屋里是安静的书房/阅读角";
      case "cow2": return "电脑桌摆了 " + a.cdeskN + " 台还没点名电竞，工位气质拉满——加班牛马本牛";
      case "office": return "单台纯电脑桌撑起全场：没书架、也没点名电竞——深夜还在赶工";
      case "bed": return "你的「" + nm + "」最像主场（约占全区家具 " + npct + "%），床占了大头，躺平就是日常";
      case "bedbook": return "「" + nm + "」撑主场面，床头还堆着书——睡前读物控实锤";
      case "living": return "「" + nm + "」当主角（约占全区家具 " + npct + "%），沙发是绝对C位";
      case "livtv": return "「" + nm + "」撑起主场面，沙发配电视柜=影院配置";
      case "dine": return "「" + nm + "」当主角，饭桌是全屋的人气中心";
      case "dineparty": return "「" + nm + "」位子管够，圆桌一圈随时能开饭";
      case "kitchhi": return "「" + nm + "」厨具配齐，掌勺大厨的排面端起来了";
      case "kitchlo": return "「" + nm + "」厨具将就，泡面自由也很快乐";
      case "bath": return "「" + nm + "」就是你的泡澡主场（约占全区家具 " + npct + "%）";
      case "bathspa": return "「" + nm + "」香薰摆件都在，泡澡泡出了仪式感";
      case "child": return "「" + nm + "」布置得像乐园，童心未泯就是人设";
      case "balc": return "「" + nm + "」养着绿植，日子过得有生气";
      case "balchi": return "「" + nm + "」绿植成片，阳台被你种成了小花园";
      case "cloak": return "「" + nm + "」当主场，衣柜整理得明明白白";
      case "store": return "「" + nm + "」归置得井井有条，收纳控的快乐";
      case "scatter": return "一件分区都没画，家具铺了一地——自由到极致";
      case "window": return "窗外挂了真照片，一抬眼就是风景";
      case "light": return "画了分区还全部点亮，整屋灯火通明";
      case "cozy": return "软装氛围件攒了 " + (a.decoN + a.rugN + a.lamps) + " 件，暖意拉满";
      case "toy": return "玩偶/宠物玩具收了 " + a.toyN + " 件，可爱浓度超标";
      case "master": return "四项平均 " + a.avg.toFixed(1) + "，又稳又会搭";
      case "butler": return "四项平均 " + a.avg.toFixed(1) + "，细节基本都到位";
      case "crowd": return "地板覆盖到 " + pct + "%，塞得有点满";
      case "learner": return "平均 " + a.avg.toFixed(1) + "，摆法已经在长进";
      case "messy": return "平均 " + a.avg.toFixed(1) + "：乱是乱，但自洽";
      default: return "平均 " + a.avg.toFixed(1) + "，还能再折腾折腾";
    }
  }

  // 摆法指纹：同一种摆法永远同一个数（测评吐槽据此固定，不再每次点开随机换句）
  function layoutSeed() {
    var h = 2166136261;
    function mx(n) { h ^= n | 0; h = Math.imul(h, 16777619); }
    function mxS(s) { for (var i = 0; i < s.length; i++) mx(s.charCodeAt(i)); }
    var q, c;
    for (q = 0; q < items.length; q++) {
      var it = items[q];
      mx(it.u); mx(it.i); mx(it.j); mx(it.w); mx(it.h); mx(it.m ? 1 : 0);
      mxS(it.k);
    }
    for (q = 0; q < ZONES.length; q++) {
      var z = ZONES[q];
      mxS(z.name); mx(z.col ? 1 : 0);
      if (z.cells) { mx(z.cells.length); for (c = 0; c < z.cells.length; c++) { mx(z.cells[c].i); mx(z.cells[c].j); } }
    }
    return h >>> 0;
  }
  // 从某称号的池里按"摆法指纹 + 称号名"固定取一句（确定性吐槽）
  function roastPick(leaf, seed) {
    var p = TXT.roastBy[leaf];
    if (!p || !p.length) return "";
    var s2 = leaf + "|" + seed, h2 = 2166136261;
    for (var i = 0; i < s2.length; i++) { h2 ^= s2.charCodeAt(i); h2 = Math.imul(h2, 16777619); }
    return p[(h2 >>> 0) % p.length];
  }
  // 除主称号外"也满足"的副称号（主角主题 + 各特判；不含零/极简/质感档）→ 测评里做一排小徽章
  function satisfiedChips(a) {
    var cand = [];
    function push(l) {
      if (!l || l === a.leaf) return;
      if (TITLE_NAME[l] === undefined) return;
      for (var i = 0; i < cand.length; i++) if (cand[i].leaf === l) return;
      cand.push({ leaf: l, title: TITLE_NAME[l] });
    }
    push(themeZone(a));
    if (a.isStudy) push("study");
    // 电脑向人设一律只作副称号（点名电竞已当主，书房主也算书向，都不重复塞）
    if (a.cdeskN && a.leaf !== "game" && a.leaf !== "study") {
      if (a.cdeskN >= 2) {                       // 多台：没被点名电竞 → 玩/用电脑的人 + 加班牛马(副)
        push(a.bookish ? "pcuse" : "pcfun");
        push("cow2");
      } else if (a.bookish) {                    // 单台 + 书桌/书架书味 → 用电脑的认真人(副)
        push("pcuse");
      } else if (a.deskMain) {                   // 单台纯桌、桌主导 → 玩电脑的快乐人(副)
        push("pcfun");
      } else {                                   // 单台随手放卧室等（床占地更大）→ 深夜赶工牛马(副)
        push("office");
      }
    }
    if (a.plants >= 3) push("plant");
    if (a.storage >= 7) push("storage");
    if (a.photo) push("window");
    if (a.pzN >= 2 && a.litN === a.pzN) push("light");
    if (a.decoN + a.rugN + a.lamps >= 6) push("cozy");
    if (a.toyN >= 2) push("toy");
    if (!a.pzN && a.tN >= 8) push("scatter");
    if (cand.length > 6) cand.length = 6;
    return cand;
  }

  /* ---- 测评弹层（顶栏"测评"按钮打开）---- */
  function revHtml() {
    return '<div class="wpwrap" id="revwrap" style="display:none">' +
        '<div class="wpcard">' +
          '<div class="wptitle">📊 我的窝趣小屋测评</div>' +
          '<div class="wpsub">一键生成，截图就能发。复制文案 = 称号 + 四维星星 + 吐槽。</div>' +
          '<div class="revscroll" id="revBody"></div>' +
          '<textarea class="exta revshort" id="revTa" readonly></textarea>' +
          '<div class="exrow">' +
            '<button type="button" class="wpclose" id="revCopy">复制文案</button>' +
            '<button type="button" class="wpclose" id="revClose">关闭</button>' +
          '</div>' +
          '<div class="exrow share">' +
            '<button type="button" class="wpclose primary" id="revXhs">📕 发小红书</button>' +
            '<button type="button" class="wpclose" id="revSave">💾 存成图片</button>' +
          '</div>' +
          '<div class="revpre" id="revPre" style="display:none"><img id="revPreImg" alt="分享卡预览"/></div>' +
          '<div class="revstat" id="revStat"></div>' +
        '</div>' +
      '</div>';
  }
  function dimRows(a) {
    var rows = "", order = ["use", "zone", "style", "amb"];
    for (var i = 0; i < order.length; i++) {
      var k = order[i];
      rows += '<div class="revdim"><span>' + DIM_N[k] + '</span>' +
        '<b>' + starStr(a.dims[k]) + '</b></div>';
    }
    return rows;
  }
  function zoneLinesHtml(a) {
    var s = "";
    if (!a.pzN) {
      s += '<div class="revzone">还没给房间划分区：点顶栏「分区」，拖出一个客厅/卧室…</div>';
    } else {
      for (var i = 0; i < a.za.length; i++) {
        var au = a.za[i], zname = au.z.name;
        if (!au.n) { s += '<div class="revzone">「' + zname + '」画好区了，摆点家具进去吧</div>'; continue; }
        if (au.missing.length) {
          s += '<div class="revzone">「' + zname + '」还缺：' + au.missing.join("、") + '</div>';
        } else {
          s += '<div class="revzone ok">「' + zname + '」：' +
            (au.nN ? "基础到位" : "家具齐了") + (au.nW && au.satW < au.nW ? "，再加点点缀更妙" : "") + '</div>';
        }
      }
      if (a.outFrac > 0.4) s += '<div class="revzone">还有几件家具站在区外，挪进分区更像一间房</div>';
    }
    return s;
  }
  function revCaption(a) {
    var L = [];
    L.push("📊 我的「窝趣小屋」测评");
    L.push("空间利用率 " + starStr(a.dims.use));
    L.push("分区合理性 " + starStr(a.dims.zone));
    L.push("家具搭配 " + starStr(a.dims.style));
    L.push("氛围感 " + starStr(a.dims.amb));
    L.push("称号：" + a.title);
    L.push("评语：" + a.reason);
    L.push(a.roast);
    L.push("#窝趣 #折角小屋 #理想小窝");
    return L.join("\n");
  }
  function openReport() {
    var a = auditRoom();
    var body = el("revBody");
    if (body) {
      var chipsHtml = "";
      if (a.chips && a.chips.length) {
        var cH = [];
        for (var ci = 0; ci < a.chips.length; ci++) {
          cH.push('<button type="button" class="revchip" title="点它看这个称号的吐槽">' +
            esc(a.chips[ci].title) + '</button>');
        }
        chipsHtml = '<div class="revlbl">这屋还藏着称号</div><div class="revchips">' + cH.join("") + '</div>';
      }
      body.innerHTML =
        '<div class="revtag">【称号】<b>' + esc(a.title) + '</b></div>' +
        '<div class="revwhy">为什么：' + esc(a.reason) + '</div>' +
        '<div class="revdims">' + dimRows(a) + '</div>' +
        '<div class="revroast" id="revroast">' + esc(a.roast) + '</div>' +
        chipsHtml +
        '<div class="revlbl">逐区小建议</div>' + zoneLinesHtml(a);
      if (a.chips && a.chips.length) {
        var qEls = body.querySelectorAll(".revchip");
        for (var q2 = 0; q2 < qEls.length; q2++) {
          (function (btn, leaf) {
            btn.addEventListener("click", function () {
              var rr = el("revroast");
              if (!rr) return;
              var wasOn = btn.classList.contains("on");
              for (var x2 = 0; x2 < qEls.length; x2++) qEls[x2].classList.remove("on");
              if (wasOn) { rr.innerHTML = esc(a.roast); return; }   // 再点一下 → 回到主称号吐槽
              rr.innerHTML = esc(roastPick(leaf, a.stable));
              btn.classList.add("on");
            });
          })(qEls[q2], a.chips[q2].leaf);
        }
      }
    }
    var ta = el("revTa");
    if (ta) { ta.value = revCaption(a); try { ta.focus(); ta.select(); } catch (e) {} }
    var pre0 = el("revPre"); if (pre0) pre0.style.display = "none";
    var st0 = el("revStat"); if (st0) st0.textContent = "";
    var wr = el("revwrap");
    if (wr) wr.style.display = "flex";
  }
  function closeReport() {
    var wr = el("revwrap");
    if (wr) wr.style.display = "none";
  }
  function copyReport() {
    var ta = el("revTa");
    if (!ta) return;
    var ok = false;
    try {
      ta.focus(); ta.select();
      if (ta.setSelectionRange) ta.setSelectionRange(0, ta.value.length);
      ok = document.execCommand("copy");
    } catch (e) { ok = false; }
    flash(ok ? "测评文案已复制，去小红书粘贴发图吧～" : "没自动复制上：手动全选这段文字复制即可");
  }

  /* ---- 分享卡：把当前小屋合成"房间大图 + 称号信息带"一张图 ----
     JS Bridge 只收 dataURI 图；SVG 当 <img> 画时又不允许再引外部文件
     → 先清掉选中/拖动/分区编辑/气泡重画一帧干净画面 → 抓 svgHost.innerHTML，
       把家具 <image> 资源 fetch 内联成 data URI → 组成自洽 SVG → Image →
       画到 1080 宽 canvas（上房间、下称号带）→ dataURL。
     任一环失败都优雅降级（提示改走预览/长按另存），绝不弹错、不打断。 */
  var shareBusy = false, _assetCache = {}, _assetErr = {};
  var LEAF_EMOJI = {
    zero: "🈳", minimal: "🍃", game: "🎮", plant: "🪴", storage: "🧺",
    study: "📚", window: "🖼️", light: "💡", cozy: "🛋️", toy: "🧸",
    master: "👑", butler: "🎩", crowd: "🗃️", learner: "🌱", messy: "🫠", low: "🫥",
    scatter: "🎪", cow2: "💻", office: "🌙", pcuse: "💻", pcfun: "🕹️"
  };
  function emojiOf(leaf) { return LEAF_EMOJI[leaf] || "🏠"; }
  function xhsApi() { try { return (window.xhs && window.xhs.miniTool) || null; } catch (e) { return null; } }
  function xhsErr(e) {
    try { if (e && e.errMsg) return String(e.errMsg); if (e && e.message) return String(e.message); } catch (x) {}
    return "未知错误";
  }
  function bandFont(px, bold) {
    return (bold ? "700 " : "") + px + "px 'PingFang SC','Microsoft YaHei',sans-serif";
  }
  // 把 assets 路径转 data URI：fetch 主路，iconImg 已载的同一张图兜底（Canvas 读回）
  function loadAssetData(path, done) {
    if (_assetCache[path]) { done(_assetCache[path]); return; }
    if (_assetErr[path]) { done(""); return; }
    var url = path;
    try { url = new URL(path, document.baseURI || location.href).href; } catch (e) {}
    function fallback() {
      var k = ""; try { k = path.split("/").pop().replace(/\.png$/i, ""); } catch (e) {}
      var im = iconImg && iconImg[k];
      if (im && im.complete && im.naturalWidth > 0) {
        try {
          var c = document.createElement("canvas");
          c.width = im.naturalWidth; c.height = im.naturalHeight;
          var g = c.getContext("2d");
          g.drawImage(im, 0, 0);
          _assetCache[path] = c.toDataURL("image/png"); done(_assetCache[path]); return;
        } catch (e2) {}
      }
      _assetErr[path] = true; done("");
    }
    if (!window.fetch) { fallback(); return; }
    fetch(url).then(function (r) {
      if (!r.ok) throw new Error("not ok");
      return r.blob();
    }).then(function (b) {
      var fr = new FileReader();
      fr.onload = function () { _assetCache[path] = String(fr.result); done(_assetCache[path]); };
      fr.onerror = fallback;
      fr.readAsDataURL(b);
    }).catch(fallback);
  }
  function buildCard(a, done) {
    if (!svgHost) { done(null); return; }
    var wasSel = sel, wasDrag = drag, wasZone = zoneMode, wasTalk = charTalk;
    sel = null; drag = null; if (wasZone) zoneMode = false; charTalk = null;
    var inner = "", W = 0, H = 0;
    try { render(); } catch (e) {}
    try {
      inner = svgHost.innerHTML || "";
      W = parseFloat(svgHost.getAttribute("width")) || 0;
      H = parseFloat(svgHost.getAttribute("height")) || 0;
    } catch (e) {}
    sel = wasSel; drag = wasDrag; zoneMode = wasZone; charTalk = wasTalk;
    try { render(); } catch (e) {}
    if (!inner || !W || !H) { done(null); return; }
    function finishCard(body, w, h, cb, map) {
      var out = body;
      if (map) {
        for (var kk in map) {
          var oldHref = 'href="' + kk + '"';
          if (out.indexOf(oldHref) < 0) continue;
          out = out.split(oldHref).join('href="' + map[kk] + '"');
        }
      }
      var U = Math.max(1, Math.min(4, Math.ceil(1100 / w)));   // 逻辑尺寸超采，viewBox 不变 → 内容自动变清
      var svg = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"' +
        ' width="' + (w * U) + '" height="' + (h * U) + '" viewBox="0 0 ' + w + ' ' + h + '">' + out + '</svg>';
      var url = "";
      try {
        var blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
        if (window.URL && URL.createObjectURL) url = URL.createObjectURL(blob);
      } catch (e) {}
      if (!url) url = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
      var im = new Image();
      var isBlob = url.indexOf("blob:") === 0;
      im.onload = function () {
        try { if (isBlob && URL.revokeObjectURL) URL.revokeObjectURL(url); } catch (e) {}
        cb(im);
      };
      im.onerror = function () {
        try { if (isBlob && URL.revokeObjectURL) URL.revokeObjectURL(url); } catch (e) {}
        cb(null);
      };
      im.src = url;
    }
    var needs = [], reImg = /<image\b[^>]*>/g, mt;
    while ((mt = reImg.exec(inner))) {
      var mh = /href="([^"]+)"/.exec(mt[0]);
      var src = mh ? mh[1] : "";
      if (src && src.indexOf("data:") !== 0 && needs.indexOf(src) < 0) needs.push(src);
    }
    if (!needs.length) { finishCard(inner, W, H, done); return; }
    var left = needs.length, repl = {};
    for (var qi = 0; qi < needs.length; qi++) (function (p) {
      loadAssetData(p, function (d) {
        repl[p] = d || "";
        if (--left === 0) finishCard(inner, W, H, done, repl);
      });
    })(needs[qi]);
  }
  function drawBand(cx, a, bandY, CW, BH) {
    // LOGO：称号带左上角那枚「窝趣」圆形章（assets/logo.jpg，用户提供的图）
    function clipLogo(g, x0, y0, r) {
      if (!logoOk || !logoImg || !logoImg.naturalWidth) return;
      g.save();
      g.beginPath(); g.arc(x0, y0, r, 0, Math.PI * 2); g.closePath(); g.clip();
      g.drawImage(logoImg, x0 - r, y0 - r, r * 2, r * 2);
      g.restore();
      g.beginPath(); g.arc(x0, y0, r, 0, Math.PI * 2);
      g.lineWidth = 3; g.strokeStyle = "#f6ecdb"; g.stroke();
    }
    var em = emojiOf(a.leaf);
    var title = a.title || "窝趣小屋";
    cx.fillStyle = "#fffdf6";
    cx.fillRect(0, bandY, CW, BH);
    cx.fillStyle = "#ead9bc";
    cx.fillRect(0, bandY, CW, 1);
    clipLogo(cx, 70, bandY + 66, 44);          // 左上角圆章，避开居中的标题区
    cx.textAlign = "center";
    cx.textBaseline = "alphabetic";
    cx.fillStyle = "#b0967c";
    cx.font = bandFont(28, false);
    cx.fillText("我的窝趣小屋测评", CW / 2, bandY + 38);
    var full = (em ? em + " " : "") + title;
    var fs = 82;
    cx.font = bandFont(fs, true);
    var tw = cx.measureText ? cx.measureText(full).width : full.length * fs;
    if (tw > CW - 140) { fs = Math.max(40, Math.floor((CW - 140) / full.length)); cx.font = bandFont(fs, true); }
    cx.fillStyle = "#5a4036";
    cx.fillText(full, CW / 2, bandY + 126);
    var order = ["use", "zone", "style", "amb"];
    var names = { use: "空间利用率", zone: "分区合理性", style: "家具搭配", amb: "氛围感" };
    var cols = [270, 810];
    var rows = [bandY + 186, bandY + 278];
    for (var i = 0; i < 4; i++) {
      var col = i % 2, row = Math.floor(i / 2);
      cx.fillStyle = "#8a6d4f";
      cx.font = bandFont(25, false);
      cx.fillText(names[order[i]], cols[col], rows[row]);
      cx.font = bandFont(30, false);
      cx.fillText(starStr(a.dims[order[i]]), cols[col], rows[row] + 36);
    }
    cx.fillStyle = "#cbbda0";
    cx.font = bandFont(27, false);
    cx.fillText("窝趣 · 折出理想小窝", CW / 2, bandY + BH - 26);
  }
  function cardToPng(im, a) {
    var CW = 1080, roomH = 1080, BH = 400, CH = roomH + BH;
    var cv = document.createElement("canvas");
    cv.width = CW; cv.height = CH;
    var cx = cv.getContext("2d");
    cx.fillStyle = "#f6ecdb";
    cx.fillRect(0, 0, CW, roomH);
    var iw = im.naturalWidth || 0, ih = im.naturalHeight || 0;
    if (iw && ih) {
      var s = Math.min(CW / iw, roomH / ih);
      var dw = iw * s, dh = ih * s;
      cx.drawImage(im, (CW - dw) / 2, (roomH - dh) / 2, dw, dh);
    }
    drawBand(cx, a, roomH, CW, BH);
    return cv.toDataURL("image/png");
  }
  function showRevPreview(card) {
    var pre = el("revPre"), pim = el("revPreImg");
    if (pre && pim && card) { pim.src = card; pre.style.display = "block"; }
  }
  function shareStatus(t) {
    var st = el("revStat");
    if (st) st.textContent = t || "";
  }
  function shareGo(mode) {
    if (shareBusy) return;
    var a = auditRoom();
    shareStatus("正在合成分享图…");
    shareBusy = true;
    buildCard(a, function (img) {
      shareBusy = false;
      if (!img) { shareStatus(""); flash("分享图生成失败，请刷新重试"); return; }
      var card = null;
      try { card = cardToPng(img, a); } catch (e) { card = null; }
      try { if (window) window.v5cardData = card || ""; } catch (e) {}
      if (!card) { shareStatus(""); flash("分享图生成失败"); return; }
      showRevPreview(card);
      shareStatus("");
      if (mode === "note") postCardNote(card, a);
      else if (mode === "save") saveCardImage(card);
    });
  }
  function postCardNote(card, a) {
    var api = xhsApi();
    if (!api || !api.postNote) { flash("这环境调不起小红书：点「存成图片」存相册，再手动发"); return; }
    var content = revCaption(a);
    if (content.length > 980) content = content.slice(0, 980);
    var done = false;
    function cb(m) { if (done) return; done = true; flash(m); }
    try {
      api.postNote({
        pageType: "photo_publish",
        content: content,
        mediaInfo: { image_resources: [{ url: card }] },
        success: function () { cb("已调起小红书，发图页里带上称号就更好啦～"); },
        fail: function (e) { cb("调起失败：" + xhsErr(e) + "，可点「存成图片」再手动发"); },
        complete: function () {}
      });
    } catch (e) { cb("调起失败，试试「存成图片」再手动发"); }
  }
  function saveCardImage(card) {
    var api = xhsApi();
    if (!api || !api.saveImageToPhotosAlbum) { flash("这环境没法直接存相册：长按上方预览图可另存"); return; }
    var done = false;
    function cb(m) { if (done) return; done = true; flash(m); }
    try {
      api.saveImageToPhotosAlbum({
        filePath: card,
        success: function () { cb("已存到系统相册，去小红书发图吧～"); },
        fail: function (e) { cb("保存失败：" + xhsErr(e)); }
      });
    } catch (e) { cb("保存失败，试试长按预览图另存"); }
  }
  /* ---- 窗外照片（长按窗户弹出菜单；真·相册选图 + 缩图存进场景）---- */
  var winPhoto = null, winImg = null, winOn = false;   // 窗外照片 dataURL / 载入的 Image / 就绪
  function winMenuHtml() {
    return '<div class="wpwrap" id="wmenu" style="display:none">' +
        '<div class="wpcard">' +
          '<div class="wptitle">窗外风景</div>' +
          '<div class="wpsub">给右墙窗户放一张你自己的照片当"窗外"，氛围感测评会加分。</div>' +
          '<button type="button" class="wpclose" id="winPick">📷 从相册选窗外照片</button>' +
          '<button type="button" class="wpclose" id="winClear" style="display:none">清除窗外照片（回到天空）</button>' +
          '<button type="button" class="wpclose" id="winClose">关闭</button>' +
        '</div>' +
      '</div>';
  }
  function openWinMenu() {
    clearLongPress();
    var cl = el("winClear");
    if (cl) cl.style.display = winPhoto ? "" : "none";
    var wr = el("wmenu");
    if (wr) wr.style.display = "flex";
  }
  function closeWinMenu() {
    var wr = el("wmenu");
    if (wr) wr.style.display = "none";
  }
  var winInput = null;
  function chooseWinPhoto() {
    if (!winInput && typeof document !== "undefined") {
      try {
        winInput = document.createElement("input");
        winInput.type = "file";
        winInput.accept = "image/*";
        winInput.style.display = "none";
        winInput.addEventListener("change", onWinFile);
        document.body.appendChild(winInput);
      } catch (e) { winInput = null; }
    }
    if (winInput) { try { winInput.click(); } catch (e) {} }
  }
  function onWinFile() {
    if (!winInput || !winInput.files || !winInput.files[0]) return;
    var f = winInput.files[0];
    var rd = new FileReader();
    rd.onload = function () { shrinkWinPhoto(rd.result); };
    rd.onerror = function () { flash("这张照片读不出来，换一张试试"); };
    rd.readAsDataURL(f);
    if (winInput.value) { try { winInput.value = ""; } catch (e) {} }
  }
  // 尺寸超 780px 宽就压成 JPEG 小图再存（dataURL 会写进场景，越小越省存档空间）
  function shrinkWinPhoto(src) {
    if (typeof Image === "undefined" || typeof document === "undefined") { setWinPhoto(src); return; }
    var im = new Image();
    im.onload = function () {
      var w0 = im.naturalWidth || 0, h0 = im.naturalHeight || 0, max = 780;
      if (!w0 || (w0 <= max && h0 <= max)) { setWinPhoto(src); return; }
      try {
        var sc = Math.min(1, max / w0, max / h0);
        var cw = Math.max(1, Math.round(w0 * sc)), chh = Math.max(1, Math.round(h0 * sc));
        var cv = document.createElement("canvas");
        cv.width = cw; cv.height = chh;
        var cx = cv.getContext("2d");
        cx.drawImage(im, 0, 0, cw, chh);
        setWinPhoto(cv.toDataURL("image/jpeg", 0.82));
      } catch (e) { setWinPhoto(src); }
    };
    im.onerror = function () { setWinPhoto(src); };
    im.src = src;
  }
  function setWinPhoto(src) {
    winPhoto = src; winOn = false; winImg = null;
    loadWinImg();
    closeWinMenu();
    render();
    saveLayout();
    flash("窗外换上新风景啦——测评的「氛围感」会加分");
  }
  function clearWinPhoto() {
    winPhoto = null; winOn = false; winImg = null;
    closeWinMenu();
    render();
    saveLayout();
    flash("窗外回到默认的天空");
  }
  function loadWinImg() {
    winImg = null; winOn = false;
    if (!winPhoto || typeof Image === "undefined") return;
    var im = new Image();
    winImg = im;
    im.onload = function () { winOn = true; if (svgHost) render(); };
    im.onerror = function () { winOn = false; winImg = null; };
    im.src = winPhoto;
  }
  // 指针是否点在"右墙窗户"里（q=沿墙脚、t=沿墙高都在 WIN 范围内）
  function winHit(ev) {
    var rect = svgHost.getBoundingClientRect();
    var Xc = ((ev.clientX - rect.left) - g.cx) / g.scale;
    var Yc = ((ev.clientY - rect.top) - g.cy) / (g.scale * g.mul);
    if (Xc <= 0) return false;                 // 窗户在画面竖轴右侧的墙上
    var q = Xc / g.cos;
    if (q < WIN.q0 || q > WIN.q1) return false;
    var t = (q * g.sin - Yc) / state.wallH;
    return t >= WIN.t0 - 0.03 && t <= WIN.t1 + 0.03;
  }

  /* ---- 小人剧场：拖到床/沙发/窗边等有动作台词；点击（未拖动）弹碎碎念 ---- */
  var charTalk = null, charTalkTimer = 0;
  var charFace = "🙂", charKw = null;   // 小人表情 / 气泡里要上色的家具词
  function say(txt, ms) {
    charTalk = { txt: txt, until: Date.now() + (ms || 2600) };
    if (charTalkTimer) { clearTimeout(charTalkTimer); charTalkTimer = 0; }
    render();
    charTalkTimer = setTimeout(function () {
      charTalkTimer = 0;
      if (charTalk && Date.now() >= charTalk.until) charTalk = null;
      render();
    }, (ms || 2600) + 80);
  }
  // ---- 小人可"站到"的家具（床/电脑桌/浴室件/沙发）：落上去触发专属互动 ----
  // 脚下这格站着的立件（地毯不算；默认同一格只可能有这一件）
  function standItemAt(i, j) {
    for (var n = 0; n < items.length; n++) {
      var it = items[n];
      if (isRug(it)) continue;
      var e = effAt(it.i, it.j, it.w, it.h, it.m);
      if (i >= e.i && i < e.i + e.w && j >= e.j && j < e.j + e.h) return it;
    }
    return null;
  }
  function charRestItem(k) {
    if (k === "cdesk1" || k === "cdesk2") return true;   // 电脑桌
    var f = famOf(k);
    return f === "BED" || f === "SOFA" || f === "BATH";   // 床 / 沙发 / 浴室件
  }
  // 小人拖到 (i,j) 能不能落：脚下只能是没有家具的空地 / 地毯 / 上面那几类可互动家具
  function charRestFree(i, j) {
    if (i < 0 || j < 0 || i >= NCELL || j >= NCELL) return false;
    for (var n = 0; n < items.length; n++) {
      var it = items[n];
      if (isRug(it)) continue;
      var e = effAt(it.i, it.j, it.w, it.h, it.m);
      if (i >= e.i && i < e.i + e.w && j >= e.j && j < e.j + e.h && !charRestItem(it.k)) return false;
    }
    return true;
  }
  // 小人绘制深度：站在某件家具上就画在它后面一点点（永远看得见小人）；
  // 没站家具就按自己所在格算（跟原逻辑一致）。
  function charDepthKey(i, j) {
    var it = standItemAt(i, j);
    if (it) {
      var e = effAt(it.i, it.j, it.w, it.h, it.m);
      return (e.i + e.w / 2) + (e.j + e.h / 2) + 0.35;
    }
    return i + j + 1;
  }
  // 小人刚落定在某件家具上 → 说它的专属互动台词；没站家具就走原来的场景台词
  function charInteract() {
    var it = standItemAt(charObj.i, charObj.j);
    if (!it) return charMood();
    var f = famOf(it.k);
    if (f === "BED") { fx("😴", KW_BED); say(pickPool(TXT.bed)); }
    else if (f === "SOFA") { fx("😌", KW_SOFA); say(pickPool(TXT.sofa)); }
    else if (it.k === "cdesk1" || it.k === "cdesk2") {
      // 只有电脑桌真摆在点名「电竞房」的区里才当电竞；否则一律按书桌/工位对待
      var zd = zOfItem(it), td = (zd && matchTemplate(zd.name));
      if (td && td.name === "电竞房") { fx("😎", KW_DESK); say(pickPool(TXT.deskGame)); }
      else { fx("🙂", KW_DESK); say(pickPool(TXT.deskStudy)); }
    }
    else if (f === "BATH") { fx("😄", KW_BATH); say(pickPool(TXT.bath)); }
    else return charMood();
  }
  // 小人是否正停在窗前（贴着右墙窗户那排）
  function charAtWindow() {
    var lo = Math.max(0, Math.floor(WIN.q0 * NCELL));
    var hi = Math.min(NCELL - 1, Math.ceil(WIN.q1 * NCELL) - 1);
    return charObj.i === 0 && charObj.j >= lo && charObj.j <= hi;
  }
  function charMood() {
    var txt, face = "🙂", kw = null;
    if (charAtWindow()) {
      face = winOn ? "😍" : "🙂";
      txt = pickPool(winOn ? TXT.winOn : TXT.winOff);
    } else {
      var z = zAt(charObj.i, charObj.j);
      if (z) {
        var its = zoneItems(z), t = matchTemplate(z.name);
        if (satItems(its, ["BED"])) { face = "😴"; kw = KW_BED; txt = pickPool(TXT.bed); }
        else if (satItems(its, ["SOFA"])) { face = "😌"; kw = KW_SOFA; txt = pickPool(TXT.sofa); }
        else if (satItems(its, ["DESK"])) {
          face = (t && t.name === "电竞房") ? "😎" : "🙂";
          kw = KW_DESK;
          txt = pickPool((t && t.name === "电竞房") ? TXT.deskGame : TXT.deskStudy);
        }
        else if (satItems(its, ["COOK"])) { face = "😋"; txt = pickPool(TXT.cook); }
        else if (t && (t.name === "厨房" || t.name === "餐厅")) { face = "😋"; txt = pickPool(TXT.cook); }
        else if (!its.length) { face = "😐"; txt = fillZone(TXT.zoneEmpty, z.name); }
        else { face = "🙂"; txt = fillZone(TXT.zoneWalk, z.name); }
      } else {
        face = "😐"; txt = pickPool(TXT.floor);
      }
    }
    fx(face, kw);
    say(txt);
  }
  function charChat() {
    var pool;
    if (!items.length) pool = TXT.chatEmpty;
    else if (satItems(items, ["DESK"]) && satItems(items, ["SEAT", "SOFA"])) pool = TXT.chatGame;
    else if (satItems(items, ["BED"])) pool = TXT.chatBed;
    else if (satItems(items, ["PLANT", "DECOR"])) pool = TXT.chatCozy;
    else pool = TXT.chatOther;
    fx("🙂", null);
    say(pickPool(pool));
  }

  // 表情 + 台词里家具词上色：先设好小人脸 / 该句要染色的家具词，再说台词
  function fx(face, kw) { charFace = face || "🙂"; charKw = kw || null; }
  var KW_BED = { w: ["床"], c: "#d2537a" };          // 床 台词 → 品红
  var KW_SOFA = { w: ["沙发"], c: "#d9772a" };       // 沙发 → 暖橙
  var KW_BATH = { w: ["浴室", "泡澡", "热水", "水汽", "泡泡"], c: "#2f7fb8" };  // 浴室件 → 水蓝
  var KW_DESK = { w: ["电脑", "电竞", "键鼠", "显示器", "屏幕", "开黑", "游戏", "上分", "桌"], c: "#7d5fd0" }; // 电脑桌/书桌 → 紫
  // 气泡文字里把最早命中的那个家具词包成彩色 <tspan>（没设词 / 没命中就整句原样）
  function kwSvg(txt) {
    if (!charKw) return esc(txt);
    var at = -1, w = null, n;
    for (n = 0; n < charKw.w.length; n++) {
      var p = txt.indexOf(charKw.w[n]);
      if (p >= 0 && (at < 0 || p < at)) { at = p; w = charKw.w[n]; }
    }
    if (at < 0) return esc(txt);
    return esc(txt.slice(0, at)) + '<tspan fill="' + charKw.c + '">' + esc(w) + '</tspan>' +
      esc(txt.slice(at + w.length));
  }
  // 底栏家具卡小徽标：只有能跟小人互动的几类件才标（床🛏 沙发🛋 浴室件🛁 电脑桌🎮）
  function interBadge(k) {
    if (k === "cdesk1" || k === "cdesk2") return "🎮";
    var f = famOf(k);
    if (f === "BED") return "🛏";
    if (f === "SOFA") return "🛋";
    if (f === "BATH") return "🛁";
    return "";
  }

  /* ---------------- 视图：捏合缩放 / 双指平移 / ＋－回中 ----------------
     view = { z, x, y } 是唯一状态源；render 每次按它重算 g。
     锚点法：任何一次缩放都取一个"模型点"，保证它始终钉在某个屏幕点上，
     于是缩放心点(两指中点/画板中心)不动、双指整体平移也自然生效。 */
  function viewClamp() {
    var s = fitBase * view.z;
    var Cw = 2 * g.cos * s;                     // 内容(含两面墙)横跨
    var Ch = (2 * g.sin + state.wallH) * s;     // 内容 墙顶~地板底 竖跨
    function lim(c, extent, V) {                // 内容没画板大 → 锁中间；更大 → 中心最多挪到贴边
      if (extent <= V) return 0;
      var e = (extent - V) / 2;
      return Math.max(-e, Math.min(e, c));
    }
    view.x = lim(view.x, Cw, stageW);
    view.y = lim(view.y, Ch, stageH);
  }
  // 把模型点(ax,ay)钉在画板(sx,sy)上并按 z2 缩放（两指捏合/按钮的共用入口）
  function viewAnchor(ax, ay, sx, sy, z2) {
    if (z2 < ZMIN) z2 = ZMIN; else if (z2 > ZMAX) z2 = ZMAX;
    var mC = (2 * g.sin - state.wallH) / 2;     // 内容竖中心(模型坐标)
    var s2 = fitBase * z2;
    view.z = z2;
    view.x = sx - stageW / 2 - ax * s2;
    view.y = sy - stageH / 2 - g.mul * (ay - mC) * s2;
    viewClamp();
    render();
  }
  function zoomBy(f) {
    // 以"当前画板中心底下的模型点"为锚 → 画面正中不变地缩放，不会跳
    if (!stageW || !stageH || !g.scale) return;
    var ax = (stageW / 2 - g.cx) / g.scale;
    var ay = (stageH / 2 - g.cy) / (g.scale * g.mul);
    viewAnchor(ax, ay, stageW / 2, stageH / 2, view.z * f);
  }
  function resetView() {
    view.z = 1; view.x = 0; view.y = 0;
    viewClamp();
    render();
  }
  // 方向键平移（放大后看房间各处）：按下哪个箭头就往哪个方向看。
  // 平移步长按画板尺寸比例定，几键就能横穿整屏；越界由 viewClamp 锁住。
  function panBy(dx, dy) {
    if (!stageW || !stageH) return;
    view.x += dx; view.y += dy;
    viewClamp();
    render();
  }

  // 家具托盘抽屉：平时一行横滑，拉开变 4 列网格、盖掉画布下部一点高
  var drawerOpen = false;
  function toggleDrawer() {
    drawerOpen = !drawerOpen;
    if (app) { if (drawerOpen) app.classList.add("drawer"); else app.classList.remove("drawer"); }
    var pb = el("palToggle");
    if (pb) pb.textContent = drawerOpen ? "收起家具 ▼" : "家具目录 ▲";
    render();
  }

  // 取消正在进行的一切单指手势（等同一次 pointercancel）：
  // 正在拖的家具留在原位不提交、长按计时清零、分区拖画中断。
  function abortSingle() {
    if (zoneMode) { zD = null; render(); return; }
    if (floorArmed) { floorArmed = false; sel = null; updateSel(); }
    clearLongPress();
    drag = null;
    render();
  }

  /* ---- 画布手势核心：单指 = 家具/小人/分区/长按；一次只跟一根手指 ----
     【反复真机教训】小红书内嵌 WebView 会丢 pointerup、偶发换 pointerId：原来自作主张做
     "多指记账 + 第二指切双指捏合"，丢一次 up 就残留"幽灵手指"，从此每根单指都被当成第二根
     指 → 点家具/长按地板全死，只剩误以为的双指缩放（其实就是幽灵指把单指当成捏合在缩放）。
     所以 v5 拍板：**画布内不做双指捏合**（放大/缩小/回中走右上 ＋/−/⤢ 钮——这正是用户认可的
     老手感），手势只剩"单指一路"，并且**容忍丢 up**：
       act = 当前这根手指 {id,t0,ev}；
       - 落指：上一根若>60ms 还没走就当作已结束先收尾（防幽灵残留），然后开新的；
       - 抬起/取消：无论 id 对不对得上都结束当前（多指记账都没了，不怕误判）；
       - 双指已无意义：第二根指落下只会替掉第一根（当作新一次单指），不会坏事。
     这样即便 up 永远不来，下一次落指也能照常开始新手势。 */
  var lastRealT = 0, clickOnly = false;   // lastRealT：最近一次真手势时间（click 兜底判新旧用）
  var act = null;                          // {id,t0,ev}
  function stageDown(ev) {
    lastRealT = Date.now();
    var id = ev.pointerId;
    var now = lastRealT;
    if (act) {
      if (id === act.id) return;                    // 同一根重复 down
      if (now - act.t0 <= 60) return;               // 同一次落指的两族重复事件（pointer+touch）
      actEnd();                                      // 上一根已是旧手势 → 先收尾
    }
    act = { id: id, t0: now, ev: ev };
    onDown(ev);
  }
  function stageMove(ev) {
    lastRealT = Date.now();
    if (act && ev.pointerId === act.id) onMove(ev);
  }
  function stageUp() {
    lastRealT = Date.now();
    actEnd();
  }
  function stageCancel() {
    lastRealT = Date.now();
    if (!act) return;
    act = null;
    abortSingle();
  }
  // 收尾当前手势：正常提交/取消都在 onUp 里做（丢 up 的下一次落指也会先进这来收尾）。
  function actEnd() {
    if (!act) return;
    var a = act; act = null;
    onUp(a.ev);
  }

  /* 纯 click 设备上的完整"点"操作（没有长按/拖动，单击就得代替全部）：
       点左墙 = 换墙纸 · 点窗 = 窗外照片 · 点小人 = 碎碎念
       点家具 = 选中（顶栏出现名字，点空地搬到那格 / 镜像 / 收回）
       点空地 = 没选中家具就弹"地板换色"；选中着家具就把那件搬到这格
       画分区时点格子 = 加入/移出当前区（和真机单击同语义）
     真手势机器从不走到这：lastRealT 在每回 down/move/up 都被刷新，
     浏览器派发 click 时距最后一次真手势还 <450ms，这一路就被拦下。
     只有 WebView 光派 click（真手势一路全没走）才会在 450ms 后进到这。 */
  function clickAct(ev) {
    clickOnly = true;
    if (zoneMode) {
      var zc = evtCell(ev);
      if (!zc) return;
      var z = zCurrent();
      if (!z) { flash("顶栏的分区都删光了：刷一下页面会重新生成固定分区"); return; }
      if (zHas(z, zc.i, zc.j)) zRmCell(z, zc.i, zc.j); else zAddCell(z, zc.i, zc.j);
      render();
      saveLayout();
      return;
    }
    if (leftWallHit(ev)) { openLeftPalette(); return; }
    if (winHit(ev)) { openWinMenu(); return; }
    var cell = evtCell(ev);
    if (!cell) return;
    if (cell.i === charObj.i && cell.j === charObj.j) {
      sel = null; updateSel();
      charChat();
      render();
      return;
    }
    var it = itemAtCell(cell.i, cell.j);
    if (it) {
      sel = { type: "i", u: it.u };
      updateSel(); render();
      return;
    }
    if (sel && sel.type === "i") { moveSelTo(cell.i, cell.j); return; }
    openFloorPalette();
  }
  // 纯 click 下"搬家"：把选中家具搬到 (i,j) 当左上角（镜像件会被 effAt 就近落整格）。
  function moveSelTo(i, j) {
    var it = null;
    for (var n = 0; n < items.length; n++) if (items[n].u === sel.u) { it = items[n]; break; }
    if (!it) { sel = null; updateSel(); return; }
    var e2 = effAt(i, j, it.w, it.h, it.m);
    if (!placeFree(e2.i, e2.j, e2.w, e2.h, it.u, false, isRug(it))) {
      flash("这里放不下，换个别处试试");
      return;
    }
    if (it.i === e2.i && it.j === e2.j) { flash("这就是它现在的位置，点别处才是搬家"); return; }
    it.i = e2.i; it.j = e2.j;
    saveLayout();
    updateSel();
    render();
    flash("搬好啦——点「完成」收手，或再点别处继续搬");
  }

  /* ---- 兜底事件族（喂同一套手势）：pointer 之外的 touch/mouse 都由 bind 末尾统一挂起，
     靠"首个真按下锁定一族"去重，不再需要单独的 bindTouchFallback/bindMouseFallback。 */
  function touchPt(t) { return { pointerId: t.identifier, clientX: t.clientX, clientY: t.clientY }; }

  function bind() {
    // ---- 存命名档：长按左上角"折"章（560ms）→ 弹存档窗；松手/挪动取消 ----
    // pointer 与 touch 都绑、共用同一把 560ms 计时器：哪个族真到就用哪个（不同 WebView 只发
    // 其一很常见），两个都到也只是 clearTimeout 后重开一次，不会连开两次存档窗。
    var sealEl = el("sealLogo");
    if (sealEl) {
      var slT = 0, slx = 0, sly = 0;
      function sealArm(x, y) {
        clearTimeout(slT);
        slx = x; sly = y;
        slT = setTimeout(function () { openNamed(); }, 560);
      }
      function sealMove(x, y) {
        if (slT && (Math.abs(x - slx) > 12 || Math.abs(y - sly) > 12)) {
          clearTimeout(slT); slT = 0;
        }
      }
      function sealCancel() { clearTimeout(slT); slT = 0; }
      sealEl.addEventListener("pointerdown", function (ev) { ev.preventDefault(); sealArm(ev.clientX, ev.clientY); });
      sealEl.addEventListener("pointermove", function (ev) { sealMove(ev.clientX, ev.clientY); });
      sealEl.addEventListener("pointerup", sealCancel);
      sealEl.addEventListener("pointercancel", sealCancel);
      sealEl.addEventListener("touchstart", function (ev) {
        ev.preventDefault();
        var t0 = ev.touches[0]; if (t0) sealArm(t0.clientX, t0.clientY);
      }, false);
      sealEl.addEventListener("touchmove", function (ev) {
        var t0 = ev.touches[0]; if (t0) sealMove(t0.clientX, t0.clientY);
      }, false);
      sealEl.addEventListener("touchend", sealCancel, false);
      sealEl.addEventListener("touchcancel", sealCancel, false);
    }
    var exCopyEl = el("exCopy");
    if (exCopyEl) exCopyEl.addEventListener("click", copyExport);
    var exCloseEl = el("exClose");
    if (exCloseEl) exCloseEl.addEventListener("click", closeExport);
    // ---- 命名档窗（长按「折」章弹出）：存 / 换上 / 删 + 次级"复制整房 JSON" ----
    var svSaveEl = el("svSave");
    if (svSaveEl) svSaveEl.addEventListener("click", saveSlot);
    var svNameEl = el("svName");
    if (svNameEl) svNameEl.addEventListener("keydown", function (ev) {
      if (ev.key === "Enter") { ev.preventDefault(); saveSlot(); }
    });
    var svListEl = el("svList");
    if (svListEl) svListEl.addEventListener("click", function (ev) {
      var t = ev.target;
      while (t && t !== this && !(t.getAttribute && (t.getAttribute("data-load") !== null || t.getAttribute("data-del") !== null))) t = t.parentNode;
      if (!t || t === this) return;
      if (t.getAttribute("data-del") !== null) deleteSlot(parseInt(t.getAttribute("data-del"), 10));
      else loadSlot(parseInt(t.getAttribute("data-load"), 10));
    });
    var svJsonEl = el("svJson");
    if (svJsonEl) svJsonEl.addEventListener("click", function () { openExport(); });   // 导出窗 z 更高，盖在命名档上
    var svCloseEl = el("svClose");
    if (svCloseEl) svCloseEl.addEventListener("click", closeNamed);

    // ---- 测评（顶栏"测评"按钮打开弹层）----
    var revBtnEl = el("revBtn");
    if (revBtnEl) revBtnEl.addEventListener("click", openReport);
    var revCopyEl = el("revCopy");
    if (revCopyEl) revCopyEl.addEventListener("click", copyReport);
    var revCloseEl = el("revClose");
    if (revCloseEl) revCloseEl.addEventListener("click", closeReport);
    var revXhsEl = el("revXhs");
    if (revXhsEl) revXhsEl.addEventListener("click", function () { shareGo("note"); });
    var revSaveEl = el("revSave");
    if (revSaveEl) revSaveEl.addEventListener("click", function () { shareGo("save"); });
    // ---- 窗外照片菜单（长按窗户弹出）----
    var winPickEl = el("winPick");
    if (winPickEl) winPickEl.addEventListener("click", chooseWinPhoto);
    var winClearEl = el("winClear");
    if (winClearEl) winClearEl.addEventListener("click", clearWinPhoto);
    var winCloseEl = el("winClose");
    if (winCloseEl) winCloseEl.addEventListener("click", closeWinMenu);

    var chips = document.querySelectorAll("#palRow .pal");
    for (var i = 0; i < chips.length; i++) {
      chips[i].addEventListener("click", function () {
        if (zoneMode) { flash("先点顶栏［完成］退出分区，再摆家具"); return; }
        var c = catOf(this.getAttribute("data-k"));
        var isRugNow = !!c.rug;
        var spot = findFree(c.w, c.h, isRugNow);   // 毯子找空位时不把家具算阻碍
        if (!spot) { flash("房间没空位放下这件啦～"); return; }
        items.push({ u: nextU++, k: c.k, i: spot.i, j: spot.j, w: c.w, h: c.h });
        saveLayout();   // 新加一件也存
        sel = { type: "i", u: items[items.length - 1].u };
        updateSel();
        render();
      });
    }

    // ---- 分区：进/出 + 顶栏分区表（横滑 tab 选当前区）+ 删除/完成 ----
    var zoneBtnEl = el("zoneBtn");
    if (zoneBtnEl) zoneBtnEl.addEventListener("click", function () { enterZoneMode(); });
    el("zDrop").addEventListener("click", function () {
      var z = zCurrent();
      if (!z) return;
      for (var d = 0; d < ZONES.length; d++) {
        if (ZONES[d].u === z.u) { ZONES.splice(d, 1); break; }
      }
      if (ZONES.length) zCurU = ZONES[0].u; else zCurU = 0;
      paintZoneHead();
      updateSel();
      buildZoneChips();
      render();
      saveLayout();   // 删掉一个分区也存（连同整个场景）
    });
    el("zDone").addEventListener("click", function () { exitZoneMode(); });
    // 分区编辑里的「清空」：把当前选中的分区里的家具全部收回，色块/分区保留
    el("zClear").addEventListener("click", function () {
      var z = zCurrent();
      if (!z) { flash("顶栏没分区可选：先进分区、点一个区名"); return; }
      var n = 0;
      for (var ci = items.length - 1; ci >= 0; ci--) {
        if (zOfItem(items[ci]) === z) { items.splice(ci, 1); n++; }
      }
      if (sel) sel = null;
      saveLayout();   // 清空一区家具也存
      updateSel();
      render();
      flash(n ? "已清空「" + z.name + "」里的 " + n + " 件家具，色块保留" : "「" + z.name + "」里没有家具，不用清");
    });
    // 顶栏分区表：点哪个 tab 就切到哪个区来画（事件委托，tab 每次重建无需重绑）
    var zstripEl = el("zStrip");
    if (zstripEl) zstripEl.addEventListener("click", function (ev) {
      var t = ev.target;
      while (t && t !== this && !(t.getAttribute && t.getAttribute("data-u") !== null)) t = t.parentNode;
      if (!t || t === this) return;
      var u = parseInt(t.getAttribute("data-u"), 10);
      if (u === zCurU) return;
      var zz = zGet(u);
      if (!zz) return;
      zCurU = u;
      paintZoneHead();
      render();
    });
    // 分区条事件委托（chip 每次重建后无需重绑）：点某区 chip = 点亮/熄灭它；
    // 点行尾 ★ = 全亮 / 全熄。
    var zrowEl = el("zrow");
    if (zrowEl) zrowEl.addEventListener("click", function (ev) {
      if (zoneMode) return;
      var t = ev.target;
      while (t && t !== this && !(t.getAttribute && (t.getAttribute("data-u") !== null || t.getAttribute("data-star") !== null || t.getAttribute("data-grd") !== null))) t = t.parentNode;
      if (!t || t === this) return;
      if (t.getAttribute("data-star") !== null) { toggleAllZones(); return; }
      if (t.getAttribute("data-grd") !== null) { toggleGrid(); return; }
      var u = parseInt(t.getAttribute("data-u"), 10);
      var zz = zGet(u);
      if (!zz || !zz.cells.length) return;
      zz.col = !zz.col;      // 这一盏区灯：点亮/熄灭（多个区可同时亮）
      zoneLightRefresh();
    });

    selDelBtn.addEventListener("click", function () {
      if (!sel || sel.type !== "i") return;
      for (var m = 0; m < items.length; m++) {
        if (items[m].u === sel.u) { items.splice(m, 1); break; }
      }
      saveLayout();   // 收回单件也存
      sel = null; drag = null; updateSel(); render();
    });
    el("selDone").addEventListener("click", function () { sel = null; updateSel(); render(); });
    // 「清空全部家具」：整房家具一次性收回，分区色块/墙纸/地板/小人保留
    var clrAllEl = el("clrAll");
    if (clrAllEl) clrAllEl.addEventListener("click", function () {
      if (!items.length) { flash("房间里本来就没有家具"); return; }
      items.length = 0;
      sel = null; drag = null;
      updateSel();
      render();
      saveLayout();   // 清空全房也存
      flash("已清空全部家具：分区色块 / 墙纸 / 地板 / 小人保留");
    });

    // 左右镜像：把 图画+占地 整体绕过自己中心竖直轴翻。占地真换向
    // w×h↔h×w 并就近落整格（effAt），图跟着新格走；新占地没空位就
    // 拒绝并提示，不改动。
    selMirBtn.addEventListener("click", function () {
      if (!sel || sel.type !== "i") return;
      for (var n = 0; n < items.length; n++) {
        if (items[n].u !== sel.u) continue;
        var it = items[n];
        var on = !it.m;
        var chk = on
          ? effAt(it.i, it.j, it.w, it.h, true)
          : { i: it.i, j: it.j, w: it.w, h: it.h };
        if (!placeFree(chk.i, chk.j, chk.w, chk.h, it.u, false, isRug(it))) {
          flash(on ? "镜像后没空位落脚，先挪开旁边的家具～" : "回原位没空位，先挪开旁边的家具～");
          break;
        }
        it.m = on;
        saveLayout();   // 镜像换向也存
        break;
      }
      updateSel();
      render();
    });

    // 换色弹窗：只绑"取消"关窗；色块每次弹窗现造现绑（见 showPalette）
    var wpCloseEl = el("wpClose");
    if (wpCloseEl) wpCloseEl.addEventListener("click", closePalette);

    // ---- 放大/缩小/回中 + 家具目录抽屉 ----
    var zInEl = el("zIn");
    if (zInEl) zInEl.addEventListener("click", function () { zoomBy(1.5); });
    var zOutEl = el("zOut");
    if (zOutEl) zOutEl.addEventListener("click", function () { zoomBy(1 / 1.5); });
    var zHomeEl = el("zHome");
    if (zHomeEl) zHomeEl.addEventListener("click", resetView);
    // 左右微移（放大后左右看房间）——一步走 ~28% 屏宽
    var pStep = function () { return stageW * 0.28; };
    var pLfEl = el("zPanL");
    if (pLfEl) pLfEl.addEventListener("click", function () { panBy(pStep(), 0); });   // 往左看 → 画面往右挪
    var pRtEl = el("zPanR");
    if (pRtEl) pRtEl.addEventListener("click", function () { panBy(-pStep(), 0); });  // 往右看 → 画面往左挪
    var palTogEl = el("palToggle");
    if (palTogEl) palTogEl.addEventListener("click", toggleDrawer);

    // ---- 画布手势入口：单指一路 + 容忍丢 up；家族随便哪个真到就用哪个 ----
    // 单指 = 家具/小人点选拖动、空地长按换地板、左墙长按换墙纸、窗长按传图、分区手画。
    // 画布内**不做双指捏合**（老 WebView 丢 pointerup 会把我们卡死，见上方 act 注释）；
    // 放大/缩小/回中走右上 ＋/−/⤢ 钮。zoomBy 那套 view 缩放照旧保留给按钮用。
    // 到底哪个事件族会真的到，不同 WebView 差很多：有 PE 就挂 pointer（鼠标/普通手机都是它，
    // 老 v4 同路）；没 PE 挂 touch + mouse。stage* 内部按时间窗去重（同一物理手指的 pointer+
    // touch 重复事件、触屏后附带的鼠标都进不了 act），所以不必挑家族、也不会走两遍。
    var hasPE = false;
    try { hasPE = !!window.PointerEvent; } catch (e) {}
    if (hasPE) {
      svgHost.addEventListener("pointerdown", stageDown);
      svgHost.addEventListener("pointermove", stageMove);
      svgHost.addEventListener("pointerup", stageUp);
      svgHost.addEventListener("pointercancel", stageCancel);
    }
    svgHost.addEventListener("touchstart", function (ev) {
      ev.preventDefault();
      var c = ev.changedTouches, i;
      for (i = 0; i < c.length; i++) stageDown(touchPt(c[i]));
    }, false);
    svgHost.addEventListener("touchmove", function (ev) {
      ev.preventDefault();
      var c = ev.changedTouches, i;
      for (i = 0; i < c.length; i++) stageMove(touchPt(c[i]));
    }, false);
    svgHost.addEventListener("touchend", function (ev) {
      ev.preventDefault();
      var c = ev.changedTouches, i;
      for (i = 0; i < c.length; i++) stageUp(touchPt(c[i]));
    }, false);
    svgHost.addEventListener("touchcancel", function (ev) {
      var c = ev.changedTouches, i;
      for (i = 0; i < c.length; i++) stageCancel(touchPt(c[i]));
    }, false);
    if (!hasPE) {
      var mDown = false;
      svgHost.addEventListener("mousedown", function (ev) {
        if (ev.button !== 0) return;
        mDown = true;
        stageDown({ pointerId: "m", clientX: ev.clientX, clientY: ev.clientY });
      }, false);
      document.addEventListener("mousemove", function (ev) {
        if (mDown) stageMove({ pointerId: "m", clientX: ev.clientX, clientY: ev.clientY });
      }, false);
      document.addEventListener("mouseup", function (ev) {
        if (!mDown) return;
        mDown = false;
        stageUp({ pointerId: "m", clientX: ev.clientX, clientY: ev.clientY });
      }, false);
    }

    // 纯 click 兜底：真手势停下来超过 450ms 之后，画布上的每次 click 都当一次"短按"处理
    // （见 clickAct）——覆盖那些根本不发 down 只补 click 的 WebView；若某容器中途改成只发
    // click（真机观察到过"刚开正常、之后只剩 click"），这段也能自己恢复，不会永久锁死。
    // 挂 document 捕获层：点中 svg 内的子图形也照样到；只处理落在画布里的（HTML 按钮天然排除）。
    // 正常手势后紧跟着的浏览器补发 click 距今 <450ms → 忽略，不会双触发。
    document.addEventListener("click", function (ev) {
      if (Date.now() - lastRealT < 450) return;
      if (svgHost !== ev.target && !svgHost.contains(ev.target)) return;
      clickAct(ev);
    }, true);
  }

  function init() {
    // 分区 / 墙纸 / 地板都随"场景"一起恢复：有本地档用档，没有就套 first_home
    // 样板间（first_home 还没填就兜底到 defaultScene 那套核心家具 + 空分区）
    loadOrSeed();
    buildUI();
    bind();
    preloadIcons();
    preloadLogo();          // 顶栏 + 分享卡那枚「窝趣」logo
    ensureActiveThemes();   // 当前墙/地板那两套主题的贴图提前载好（纯色墙则跳过）
    render();
    updateSel();
    buildZoneChips();       // 恢复的分区里有上过色的 → 列表顶部出区色条
    loadIDB();   // 异步补 IndexedDB 真档：读到就覆盖当前画布并重绘
    window.addEventListener("resize", function () { render(); });
  }

  init();
})();
