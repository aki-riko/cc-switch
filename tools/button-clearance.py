# -*- coding: utf-8 -*-
"""按钮完整性/余量判据工具（数据会话 → rust-host 复用，2026-12-26）。

用途：从截图判定「一行的末列按钮是否完整、距面板右缘多少余量」。

判据（终版，经 v1216/v1217/v1218 三轮实测确立）：
  · 目标对象＝某个按钮的**矩形闭合性**——取该按钮**上边框横段**与**下边框横段**的
    公共 x 区间，其右端即该按钮右缘。不用"有没有暗像素越过面板边"（遮罩灰底
    ≈(102,102,102) 会被低阈值误收），也不用"竖描边计数"（相邻按钮的边易被
    当成同一按钮的两条边；行卡内边界的浅线灰度 223/224 也易冒充按钮描边 ~200）。
  · 「一排同规格按钮」的前提：同行各横段**彼此等宽**（真机上由同一控件类生成，
    实测「编辑」「删除」都是 79px）。这条在**收候选行阶段**就筛，不是配对阶段——
    晚一步就会漏进"A 控件的上边 ＋ B 控件的下边"这种跨行凑对（单测 T3 钉住它）。
    历史教训：先试过「成对且交叠 ≥60%」的过滤，**修不好**——搜索框那两段与按钮行
    两段确有部分交叠，比例判据会放行假阳（v1219 billing-edit-1280 实测余量 5px 假红）。
  · 参照物＝面板内容右界：**按钮所在那几行**上近白像素的最右 x。两个已踩过的坑：
    ①必须在按钮行上取，不能用按钮上方的标题区行（实测差 6px：1221 vs 1227）；
    ②阈值取 >248 而非 ==255——不同出图批次的面板底色在 254/255 间浮动，
      v1216 那批全是 254，写死 ==255 会在旧图上误报"未找到右界"。

用法：
  python tools/button-clearance.py <png...> [--band Y] [--row-band Y0 Y1]
                                   [--x-from X] [--min-clear N] [--json]
  · --band       探测点 y（单值）。不给则取 --row-band 中点、再不给则取图高一半。
  · --row-band   要扫描的 y 区间。**给了就以它为准扫全区间**（早期版本固定从
                 band−12 起扫、会截掉区间上半段，已修）。
  · --x-from     只在 x ≥ 此值的区域找按钮（默认取图宽 60%）。⚠ 默认值会切掉靠左
                 的控件：若要验"搜索框行 vs 按钮行"这类形态须显式放宽（见单测 T2）。
  · --min-clear  判定阈值（px），默认 8。
输出每图一行文本；--json 时改为 JSON 数组（另含 band_auto_located 标明行对是自动
定位还是你指定的）。退出码：全部达标 0，否则 1。

⚠ **只喂含操作列的图**（pricing／billing-edit 两形态）。不含按钮行的图
（tab0/tab1/tab2/base）会返回"未找到…行对"＋退出码 1 ——那是预期行为不是失败，
整目录喂进去会被这些红刷屏。

已知差异（与 rust-host 的独立复核法相比）：本工具的面板右界取"按钮所在行的近白
最右 x"（单点取样）；他那一套是"逐行纯白最右 x 取**众数**"，更能抗单行异常。
两法不一致时建议以众数法为准再回查本工具（详见 docs/MANUAL_TEST_PLAN.md §20）。

回归自测：python tools/test-button-clearance.py（六条合成图单测，需 Pillow）。
"""
import argparse
import json
import sys

try:
    from PIL import Image
except ImportError:  # pragma: no cover
    sys.stderr.write("需要 Pillow：pip install pillow\n")
    raise


BORDER_GRAY = (200, 250)   # 按钮描边的灰度区间（实测约 200~235）
MIN_SEG_W = 25             # 一段横线的最小宽度，小于它视为噪点
GAP_MERGE = 2              # 相邻像素合并容差
ROW_H = 31                 # 按钮高度量级（实测 79×31 的控件）
MIN_BTN_H = 20             # 上下边框最小行距（按钮高 31，留容差）
MAX_BTN_H = 62             # 最大行距（两倍按钮高）；超出即视为跨了别的控件行
PAIR_WIDTH_TOL = 2         # 🔴 同一对按钮的**宽度差上限**（px）。用户与 rust-host 各自
                           #    独立提出这条判据：同排按钮由同一控件类生成、宽度必然相等
                           #    （实测「编辑」「删除」都是 79），而搜索框那一行的两段是
                           #    [915,1134](220) 与 [1147,1222](76)，宽差 144 ⇒ 必被排除。
                           #    比"交叠比例"更硬：比例判据对部分重合无能为力（实测放行了假阳）。


def _hsegments(im, y, x0, x1):
    """y 行上 x0..x1 内所有『按钮描边灰度』连续段 [(a,b), …]（仅长度 ≥ MIN_SEG_W）。"""
    lo, hi = BORDER_GRAY
    xs = [x for x in range(x0, min(x1, im.size[0]))
          if lo < im.getpixel((x, y))[0] < hi]   # 按红通道判灰度
    segs = []
    for x in xs:
        if segs and x - segs[-1][1] <= GAP_MERGE:
            segs[-1][1] = x
        else:
            segs.append([x, x])
    return [tuple(s) for s in segs if s[1] - s[0] >= MIN_SEG_W]


def _panel_right_edge(im, y, x_from):
    """该行近白像素的最右 x —— 作为『面板内容右界』。

    ⚠ 不要求恰为 (255,255,255)：不同出图批次的面板底色在 254/255 之间浮动
    （v1216 那批全是 254），用 ==255 会在旧图上误报"未找到右界"。下界取 248，
    与遮罩灰底 ≈(102,102,102) 之间有足够间隔。
    """
    for x in range(im.size[0] - 1, x_from, -1):
        r, g, b = im.getpixel((x, y))
        if r > 248 and g > 248 and b > 248:
            return x
    return None


def _span(seg):
    return seg[1] - seg[0] + 1


def _overlaps(a, b):
    """两个 x 区间是否交叠。"""
    return not (a[1] < b[0] or a[0] > b[1])


def _uniform_pair(segs, tol=None):
    """一行里的若干横段是否构成"一排同规格按钮"（彼此宽度一致）。

    🔴 这条是 2026-12-27 修假阳的关键，且**不能推迟到配对阶段再做**：若先收下所有
    「≥2 段」的行、再去两两配对，那么"上边框取自 A 控件行、下边框取自 B 控件行"的
    跨行组合仍会漏进来——实测把 79px 与 200px 两枚不同宽按钮凑成一对、给出错数。
    在收行时就要求同行各段等宽，这类组合根本进不了候选集。
    真机上「编辑」「删除」由同一控件类生成 ⇒ 必然等宽（实测都是 79）。
    """
    tol = PAIR_WIDTH_TOL if tol is None else tol
    if len(segs) < 2:
        return False
    widths = [_span(s) for s in segs]
    ref = widths[0]
    return all(abs(w - ref) <= tol for w in widths)


def _same_pair(a, b, tol=0.6):
    """两组横段是否属于**同一对按钮**（rust-host 2026-12-27 报的假阳即败在这里）。

    只比"行数够不够"会把别的控件也算进来：定价面板 billing-edit 形态下，搜索框那一行
    （实测 y=392）同样有两条长横段，默认扫到它就量出余量 5px 的假红。真按钮对的判据是
    **两组的 x 区间逐段重合**——同一个按钮的上边框与下边框 x 范围必然一致，而搜索框与
    下方按钮行的 x 范围不同（实测 [915,1134]/[1147,1222] vs [1051,1126]/[1143,1218]）。
    tol＝允许的最小逐段交叠比例（按较窄一段的宽度计）。
    """
    if len(a) != len(b) or not a:
        return False
    # 🔴 先看"是不是一对同宽按钮"：宽度差超过 PAIR_WIDTH_TOL 即否决，不再往下算交叠。
    # 这一步单独提前，是因为它对"搜索框 vs 按钮行"最有效（见常量处注释）。
    if any(abs(_span(x) - _span(y)) > PAIR_WIDTH_TOL for x, y in zip(a, b)):
        return False
    for (a0, a1), (b0, b1) in zip(a, b):
        lo = max(a0, b0)
        hi = min(a1, b1)
        overlap = 0 if hi < lo else hi - lo + 1
        narrow = min(a1 - a0 + 1, b1 - b0 + 1)
        if narrow <= 0 or overlap / narrow < tol:
            return False
    return True


def _locate_button_rows(im, row_y, row_h, x0, x1, row_band_given=None):
    """找一组「上下边框 x 区间一致」的行对，返回 (top_y, bot_y, top_segs, bot_segs)。

    ⚠ 不能只看"该行有 ≥2 条横段"：那会把搜索框之类的邻近控件当成按钮行。改为要求
    候选行之间的横段**成对重合**（见 _same_pair），否则继续往下找。
    """
    # ⚠ 搜索窗要覆盖到**真正的数据行**：默认 row_y±(12+row_h) 只到 +43，而 billing-edit
    #   形态的首个数据行在 +34、其下边框在 +65 ⇒ 窗口太窄时会漏掉配对（实测过）。
    #   故上界放宽到 row_h*2.5。
    span_hi = int(row_h * 2.5)
    # 🔴 给了 --row-band 就**以它为准**扫整个区间：原先固定从 row_y−12 起，于是
    # "传了宽行带却只扫到中间一小段"——单测 T2 正是这样失败的（传 (50,230) 实扫
    # [63,230] 尚可，但传窄带时会漏掉用户明确圈定的上半段）。
    if row_band_given:
        lo_y = max(0, row_band_given[0])
        hi_y = min(im.size[1] - 1, row_band_given[1])
    else:
        lo_y = max(0, row_y - 12)
        hi_y = min(im.size[1] - 1, row_y + span_hi)
    rows = {}
    for y in range(lo_y, hi_y + 1):
        segs = _hsegments(im, y, x0, x1)
        if len(segs) >= 2 and _uniform_pair(segs):
            rows[y] = segs
    ys = sorted(rows)
    for i, top in enumerate(ys):
        for bot in ys[i + 1:]:
            if not (MIN_BTN_H <= bot - top <= MAX_BTN_H):
                # 行距须落在按钮高度的合理区间：实测按钮高 31px；搜索框那一行到其下方
                # 按钮行的距离是 34px（y=392→426），刚好溜过旧的下限 8 ⇒ 假阳。上限取
                # 两倍按钮高，避免跨多行误配。
                continue
            # 🔴 排除「把邻近控件的两条边凑成一对」：上边框来自 A 控件、下边框来自 B 控件时，
            # 两者的 x 区间虽可能部分重合，但**左右两端之一必然明显外扩**（实测 billing-edit
            # 的搜索框 [915,1134]/[1147,1222] 比按钮行 [1051,1126]/[1143,1218] 左端多出
            # 136px、右端多出 4px）。真正的同一按钮上下边，两端都应当落在对方区间内。
            if not all(_overlaps(a, b) and _overlaps(b, a) for a, b in zip(rows[top], rows[bot])):
                continue
            # 两端外扩量不得超过窄段的 40%（留一点抗锯齿容差）
            if any(abs(_span(a) - _span(b)) > 0.4 * min(_span(a), _span(b))
                   for a, b in zip(rows[top], rows[bot])):
                continue
            if _same_pair(rows[top], rows[bot]):
                return top, bot, rows[top], rows[bot]
    return None, None, None, None


def analyse(path, args):
    im = Image.open(path).convert("RGB")
    x_from = args.x_from if args.x_from is not None else int(im.size[0] * 0.6)
    row_y = args.band if args.band is not None else None
    rb = args.row_band
    if row_y is None:
        probe = (rb[0] + rb[1]) // 2 if rb else im.size[1] // 2
        row_y = probe
    top, bot, tops, bots = _locate_button_rows(im, row_y, ROW_H, x_from, im.size[0], rb)
    if top is None or bot is None:
        return {"file": path, "ok": False,
                "reason": "未找到上下边框 x 区间一致的按钮行对（请用 --row-band 指定行带）"}

    closed = list(tops)   # 已由 _same_pair 保证与下边框逐段重合 ⇒ 即闭合矩形
    if not closed:
        return {"file": path, "ok": False, "reason": "上下边框无交叠段（按钮可能被裁断）"}

    rightmost = max(s[1] for s in closed)
    # 面板右界要在**按钮所在的那几行**上找（不是按钮上方的标题区）：同一列在不同
    # y 上的白色延伸不同，取错行会把界算窄（实测 v1216 用 top+9 得 1221、真实 1227）。
    panel_right = _panel_right_edge(im, min(bot - 2, im.size[1] - 1), x_from)
    if panel_right is None:
        return {"file": path, "ok": False, "reason": "未找到面板纯白右界"}
    clear = panel_right - rightmost
    return {
        "file": path,
        "ok": clear >= args.min_clear,
        "clearance": clear,
        "min_clear": args.min_clear,
        "buttons_top_band_y": top,
        "buttons_bottom_band_y": bot,
        "band_auto_located": args.band is None,
        "button_x_ranges": [list(s) for s in closed],
        "rightmost_button_right_x": rightmost,
        "panel_content_right_x": panel_right,
    }


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("png", nargs="+")
    ap.add_argument("--band", type=int, default=None)
    ap.add_argument("--row-band", type=int, nargs=2, default=None, metavar=("Y0", "Y1"))
    ap.add_argument("--x-from", type=int, default=None)
    ap.add_argument("--min-clear", type=int, default=8)
    ap.add_argument("--json", action="store_true")
    args = ap.parse_args(argv)

    results = [analyse(p, args) for p in args.png]
    if args.json:
        print(json.dumps(results, ensure_ascii=False, indent=2))
    else:
        for r in results:
            name = r["file"].replace("\\", "/").split("/")[-1]
            if not r.get("ok"):
                print("%-44s ✗ %s" % (name, r.get("reason", "余量不足")))
                continue
            print("%-44s ✓ 按钮 %s｜最右 x=%d｜面板右界=%d｜余量=%dpx（阈值 %d）"
                  % (name,
                     " ".join("[%d..%d]" % tuple(b) for b in r["button_x_ranges"]),
                     r["rightmost_button_right_x"],
                     r["panel_content_right_x"],
                     r["clearance"], r["min_clear"]))
    return 0 if all(r["ok"] for r in results) else 1


if __name__ == "__main__":
    sys.exit(main())