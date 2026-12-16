"""Build index.html from the files in src/. Run: python3 src/build.py"""
import pathlib
d = pathlib.Path(__file__).parent
css = '\n'.join((d / f).read_text() for f in ['ref.css', 'page.css'])
js = '{\n' + '\n'.join((d / f).read_text() for f in ['data.js', 'app.js']) + '\n}'
assert '</script' not in js.lower()
head = (d / 'head.html').read_text().replace('{{CSS}}', css)
body = (d / 'body.html').read_text().replace('{{JS}}', js)
out = d.parent
(out / 'index.html').write_text(head + body)
print('bytes', len(head + body))
