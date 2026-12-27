# -*- coding: utf-8 -*-
"""tools/button-clearance.py 的回归单测（指挥官 2026-12-27 要求：把误判情况做成单测）。

不依赖真实截图：用 PIL 现造合成图，逐条钉死判据行为。跑法：
    python tools/test-button-clearance.py        （需要 Pillow）
全部通过退出 0；任一失败退出 1 并打印原因。

覆盖的用例：
  T1 正常一对同宽按钮           → ✓，余量按几何算对
  T2 搜索框行冒充按钮行（反例） → **不得**把搜索框当按钮；须找到真正的按钮行
  T3 两枚按钮宽度不同（超容差） → 不成为一对 ⇒ 报"未找到行对"而不是给出错数
  T4 只有上边框没有下边框       → 报"未找到行对"（矩形不闭合）
  T5 面板近白阈值（底色 254）   → 仍能定位面板右界（==255 会在该批图上失败）
"""
import sys
from PIL import Image, ImageDraw

sys.path.insert(0, __file__.rsplit("/", 1)[0] if "/" in __file__ else ".")
import importlib.util
_spec = importlib.util.spec_from_file_location(
    "button_clearance", __file__.replace("test-button-clearance.py", "button-clearance.py"))
bc = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(bc)

BORDER = (220, 220, 220)   # 按钮描边灰度（真机约 200~235）
MASK = (102, 102, 102)     # 遮罩灰底
BG = (254, 254, 254)       # 面板底色（注意不是 255——T5 要验的就是这个）


# 合成图的按钮一律画在 y≈190：工具的默认探测点＝图高一半（H=400 ⇒ 200），
# 按钮须落在其 ±(12+31) 的搜索窗内才会被自动定位到。
def _canvas(w, h, panel_right):
    im = Image.new("RGB", (w, h), MASK)
    d = ImageDraw.Draw(im)
    d.rectangle([0, 0, panel_right, h - 1], fill=BG)   # 面板白区 0..panel_right
    return im, d


def _button(d, x0, y0, w, h):
    d.rectangle([x0, y0, x0 + w - 1, y0 + h - 1], outline=BORDER, fill=BG)


class Args:
    band = None
    row_band = None
    x_from = None
    min_clear = 8


def _run(im, args=None):
    import tempfile, os
    fd, path = tempfile.mkstemp(suffix=".png")
    os.close(fd)
    im.save(path)
    try:
        return bc.analyse(path, args or Args())
    finally:
        os.remove(path)


RESULTS = []


def case(name, fn):
    try:
        fn()
        RESULTS.append((name, True, ""))
    except AssertionError as e:
        RESULTS.append((name, False, str(e)))
    except Exception as e:                       # noqa: BLE001
        RESULTS.append((name, False, "%s: %s" % (type(e).__name__, e)))


# ---- T1 正常一对同宽按钮 ----
def t1():
    im, d = _canvas(1200, 400, 1100)
    _button(d, 800, 190, 79, 31)      # 编辑
    _button(d, 890, 190, 79, 31)      # 删除（右端 968）
    r = _run(im)
    assert r["ok"], "应达标：%s" % r
    assert r["rightmost_button_right_x"] == 968, r
    assert r["clearance"] == 1100 - 968, r


# ---- T2 搜索框行冒充按钮行（指挥官与 rust-host 各报一次的假阳）----
def t2():
    im, d = _canvas(1200, 400, 1100)
    # 上方一行"搜索框＋新增定价"：两段宽度悬殊（220 vs 76），模拟真机 [915,1134]/[1147,1222]
    d.rectangle([300, 60, 519, 89], outline=BORDER, fill=BG)      # 搜索框 220 宽
    d.rectangle([560, 60, 635, 89], outline=BORDER, fill=BG)      # 新增定价 76 宽
    # 下方才是真正的一对小按钮（同宽 79）
    _button(d, 800, 190, 79, 31)
    _button(d, 890, 190, 79, 31)
    a = Args()
    # 默认 x_from＝图宽 60%＝720，会把合成图的搜索框（x≤635）整段切掉 ⇒ 反例失效。
    # 显式给 --x-from 让它进视野，才能验"搜索框与按钮行同处一个搜索窗"这个真场景。
    a.x_from = 250
    # ⚠ band 只能**向下**扩窗（上界固定为 band−12），故探测点必须落在搜索框那一行
    # 或其上方，窗口才可能同时罩住两行。取 60（搜索框上边框）⇒ 窗口 [48, 137] 含
    # y=60/89；按钮行 y=190/220 落在窗外——这恰好就是本用例要验的形态：搜索框先被
    # 扫到却因"两段不等宽"被排除，工具须继续往下找到真正的按钮行。若窗口够不到
    # 按钮行，工具会如实报"未找到行对"而不是报错数（见下方断言）。
    a.band = 60
    r = _run(im, a)
    # 关键断言：**不得**把搜索框当成按钮对（历史假阳正是如此，量出余量 5px 的假红）。
    # 此处窗口够不到按钮行 ⇒ 正确行为是如实报"未找到行对"，而不是给出错误数字。
    assert not r.get("ok"), "不应达标（窗口内只有搜索框）：%s" % r
    assert "未找到" in r.get("reason", ""), "应报未找到行对：%s" % r
    # 再把窗口放宽到同时含两行 ⇒ 必须选中按钮行而非搜索框行。
    b = Args()
    b.x_from = 250
    b.row_band = (50, 230)
    r2 = _run(im, b)
    assert r2.get("ok"), "放宽行带后应达标：%s" % r2
    assert r2["rightmost_button_right_x"] == 968, \
        "被搜索框带偏了（期望 968，实得 %s）" % r2.get("rightmost_button_right_x")
    assert r2["buttons_top_band_y"] >= 180, \
        "行带应落在按钮那一行，实得 y=%s" % r2["buttons_top_band_y"]


# ---- T3 两枚按钮宽度不同且超容差 ⇒ 不成对 ----
def t3():
    im, d = _canvas(1200, 400, 1100)
    _button(d, 800, 190, 79, 31)
    _button(d, 890, 190, 200, 31)     # 宽差 121 > PAIR_WIDTH_TOL(2)
    r = _run(im)
    assert not r.get("ok"), "不应判达标：%s" % r
    assert "未找到" in r.get("reason", ""), "应报未找到行对：%s" % r


# ---- T4 只有上边框、无下边框 ⇒ 矩形不闭合 ----
def t4():
    im = Image.new("RGB", (1200, 400), MASK)
    d = ImageDraw.Draw(im)
    d.rectangle([0, 0, 1100, 399], fill=BG)
    d.line([800, 190, 878, 190], fill=BORDER)   # 只有上边
    d.line([890, 190, 968, 190], fill=BORDER)
    r = _run(im)
    assert not r.get("ok"), "单边不应判达标：%s" % r


# ---- T5 面板底色 254（非 255）仍能定位右界 ----
def t5():
    assert BG == (254, 254, 254)
    im, d = _canvas(1200, 400, 1000)
    _button(d, 800, 190, 79, 31)
    _button(d, 890, 190, 79, 31)
    r = _run(im)
    assert r.get("panel_content_right_x") == 1000, \
        "近白阈值须容得下底色 254，实得 %s" % r.get("panel_content_right_x")


# ---- T6 修前形态（删除按钮被裁、两枚宽度差超容差）⇒ 应如实报"未找到行对"，
#      而不是给出一个看似达标的数。这条钉住"过滤器没把真问题滤掉"。
def t6():
    im = Image.new("RGB", (1200, 400), MASK)
    d = ImageDraw.Draw(im)
    d.rectangle([0, 0, 1100, 399], fill=BG)
    # v1216 修前的真实比例：编辑 79 宽、删除只剩左半（横段 [1197,1227]＝31 宽）
    d.rectangle([700, 190, 778, 220], outline=BORDER, fill=BG)   # 编辑 79
    d.line([800, 190, 830, 190], fill=BORDER)                    # 删除只剩上边左段 31
    d.line([800, 220, 830, 220], fill=BORDER)                    # 与其下边
    d.line([800, 190, 800, 220], fill=BORDER)                    # 删除左边（无右边）
    a = Args()
    a.row_band = (180, 230)
    r = _run(im, a)
    assert not r.get("ok"), "不应判达标：%s" % r
    assert "未找到" in r.get("reason", ""), "应报未找到行对：%s" % r


for name, fn in [("T1 正常同宽按钮对", t1), ("T2 搜索框行反例", t2),
                 ("T3 宽度不等不成对", t3), ("T4 缺下边框", t4),
                 ("T5 底色254仍可定位", t5), ("T6 修前被裁形态", t6)]:
    case(name, fn)

bad = 0
for name, ok, msg in RESULTS:
    print(("PASS  " if ok else "FAIL  ") + name + ("" if ok else "  ← " + msg))
    bad += 0 if ok else 1
print("\n%d/%d 通过" % (len(RESULTS) - bad, len(RESULTS)))
sys.exit(1 if bad else 0)