# Bygger i18n.js ud fra tools/i18n_src.py. Kør fra projektmappen: python3 tools/build_i18n.py
import json, os, re, sys
sys.path.insert(0, os.path.dirname(__file__))
from i18n_src import T

NUM = re.compile(r'[-−+]?\d[\d.,:/]*')

def keyify(s):
    """Erstat tal med {0}, {1} … ligesom appen gør, når den slår op."""
    i = [-1]
    def sub(_):
        i[0] += 1
        return '{%d}' % i[0]
    return NUM.sub(sub, s)

def fill(s, da):
    """Sæt de samme pladsholdere i oversættelsen, i samme rækkefølge som i den danske tekst."""
    n = len(NUM.findall(da))
    if n == 0:
        return s
    out = keyify(s)
    if len(NUM.findall(s)) != n:
        print('ADVARSEL: tal passer ikke:', da, '|', s)
    return out

en, ja = {}, {}
for da, e, j in T:
    k = keyify(da).strip()
    en[k] = fill(e, da).strip() if not e.startswith(' ') else fill(e, da)
    ja[k] = fill(j, da)

root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
with open(os.path.join(root, 'i18n.js'), 'w', encoding='utf-8') as f:
    f.write('// Oversættelser til Kortscanner – lavet af tools/build_i18n.py ud fra tools/i18n_src.py. Ret i i18n_src.py, ikke her.\n')
    f.write('// Nøglen er den danske tekst; {0}, {1} … er tal, som appen sætter ind igen.\n')
    f.write('window.I18N = ' + json.dumps({'en': en, 'ja': ja}, ensure_ascii=False, indent=0) + ';\n')
print('ord:', len(en))
