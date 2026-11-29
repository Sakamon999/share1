#!/usr/bin/env python3
"""claude.ai のアーティファクト用に、アプリを1枚のHTMLにまとめる。
使い方: python3 build-artifact.py 出力先.html"""
import pathlib, sys

here = pathlib.Path(__file__).parent
read = lambda n: (here / n).read_text(encoding="utf-8")
html = read("index.html")
body = html[html.index("<body>") + 6 : html.index('<script src="wines.js">')]
js = (read("wines.js") + "\n" + read("app.js")).replace("</script", "<\\/script")
out = (
    "<title>金曜のソムリエ</title>\n"
    '<meta name="claude:viewport-fit-sides" content="cover">\n'
    f"<style>\n{read('style.css')}</style>\n{body}<script>\n{js}</script>\n"
)
pathlib.Path(sys.argv[1]).write_text(out, encoding="utf-8")
print(len(out.encode()), "bytes")
