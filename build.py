#!/usr/bin/env python3
"""src/ を組み立てて、GAS 用の1枚とデモ用の1枚を書き出す。

    python3 build.py          生成する
    python3 build.py --check  生成物が src と一致するか調べる（ずれたら終了コード1）

書き出すもの
    dist/auto/         学校の宿題チェックが GitHub から読む物（server.js＝src/server/ を1つにした物、Index.html＝画面）。
                       Apps Script に貼るのは gas/ の2つだけで、ここの物は貼らない（gas/Loader.gs）
    dist/demo.html     ブラウザで開くだけで動くデモ。src/server/ の Domain.gs と Api.gs を
                       そのまま差し込み、シートの代わりに localStorage を使う

**直すのは src/ のほう。** 生成物を直しても次のビルドで消える。

書き方
    /* @include js/app.js */       ファイルを差し込む（src/ からの相対）
    <!-- @demo-only -->            デモ版でだけ、モックの script を差し込む
    <?!= boot ?>                   本番では hwOpen_ が値を入れる。デモ版は DEMO_BOOT に置き換える
"""
import sys, pathlib, re

ROOT = pathlib.Path(__file__).resolve().parent
SRC = ROOT / "src"
OUT_PAGE = ROOT / "dist" / "auto" / "Index.html"
OUT_SERVER = ROOT / "dist" / "auto" / "server.js"
SERVER = ["Domain.gs", "Gate.gs", "Platform.gs", "Api.gs"]
OUT_DEMO = ROOT / "dist" / "demo.html"

INCLUDE = re.compile(r'^([ \t]*)/\* @include ([\w./\-]+) \*/[ \t]*$', re.M)
DEMO_SCRIPTS = ["server/Api.gs", "js/mock-platform.js", "js/demo-seed.js", "js/mock-run.js",
                "js/selfcheck.js"]
# ?view= は本番（doGet の ?view=teacher）と同じ形に揃えている。
# ?role= はデモ固有の検証用パラメータ（本番では役はサーバがアカウントから決める）。ハッシュの #helper/#teacher
# は後方互換で残す（URL パラメータが優先）。
DEMO_BOOT = ('(function(){var q = new URLSearchParams(location.search), h = location.hash;'
             'return {view: q.get("view") || (/teacher/.test(h) ? "teacher" : "helper"),'
             '        role: q.get("role") || (/helper/.test(h) ? "helper" : "staff")};})()')
BANNER = ("<!-- このファイルは src/ から build.py が作る。\n"
          "     直すのは src/ のほう。ここを直しても次のビルドで消える。 -->\n")


def expand(text, base, depth=0):
    if depth > 5:
        raise SystemExit("@include が深すぎる")

    def sub(m):
        path = (base / m.group(2)).resolve()
        if not path.exists():
            raise SystemExit("見つからない: " + m.group(2))
        body = path.read_text(encoding="utf-8").rstrip("\n")
        return expand(body, path.parent, depth + 1)
    return INCLUDE.sub(sub, text)


COMMENT = re.compile(r'^[ \t]*/\*(?:(?!\*/).)*\*/[ \t]*\n|[ \t]+/\*(?:(?!\*/).)*\*/[ \t]*$', re.M | re.S)


def slim(text):
    """配る物から、行の頭か行の終わりにあるコメントを除く。サーバ側は呼ばれるたびに全部を読み直すので、小さいほど早い。
    行の途中のコメントは残す（文字列の中の /* と見分けなくて済む）"""
    return COMMENT.sub("", text)


def build(demo):
    html = (SRC / "index.html").read_text(encoding="utf-8")
    if demo:
        scripts = "\n".join("<script>\n/* @include %s */\n</script>" % s for s in DEMO_SCRIPTS)
        html = html.replace("<!-- @demo-only -->", scripts)
        html = html.replace("<?!= boot ?>", DEMO_BOOT)
    else:
        html = html.replace("<!-- @demo-only -->\n", "")
    html = expand(html, SRC)
    if "@include" in html:
        raise SystemExit("置き換え残りがある")
    head, rest = html.split("\n", 1)
    return head + "\n" + BANNER + (rest if demo else slim(rest))


def server():
    head = "/* このファイルは src/server/ から build.py が作る。直すのは src/server/ のほう */\n"
    return head + slim("\n".join((SRC / "server" / n).read_text(encoding="utf-8") for n in SERVER))


def main():
    check = "--check" in sys.argv
    outs = {OUT_SERVER: server(), OUT_PAGE: build(False), OUT_DEMO: build(True)}
    bad = []
    for path, text in outs.items():
        if check:
            if not path.exists() or path.read_text(encoding="utf-8") != text:
                bad.append(str(path.relative_to(ROOT)))
        else:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text, encoding="utf-8")
            print("書き出した:", path.relative_to(ROOT))
    if bad:
        print("生成物が src と合っていない:", ", ".join(bad), "→ python3 build.py を回す")
        sys.exit(1)
    if check:
        print("生成物は src と一致している")


if __name__ == "__main__":
    main()
