"""Build the English frontend from the canonical UI and reviewed translation catalog."""
import json,re
from pathlib import Path
ROOT=Path(__file__).parent
translations=json.loads((ROOT/'translations.en.json').read_text(encoding='utf-8'))
pattern=re.compile('|'.join(re.escape(s) for s in sorted(translations,key=len,reverse=True)))
def translate(source):
    result=pattern.sub(lambda m:translations[m.group()],source)
    remaining=re.findall(r'[\u4e00-\u9fff]+',result)
    if remaining:raise ValueError('Missing UI translations: '+str(set(remaining)))
    return result
html=translate((ROOT/'static/index.html').read_text(encoding='utf-8'))
html=html.replace('lang="zh-CN"','lang="en"').replace('/app.js','/app.en.js')
html=html.replace('data-language="en" href="/en"','data-language="zh" href="/"').replace('>English</a>','>简体中文</a>')
html=html.replace('lang="en" aria-label="Switch to English"','lang="zh-CN" aria-label="Switch to Simplified Chinese"')
(ROOT/'static/index.en.html').write_text(html,encoding='utf-8')
js=translate((ROOT/'static/app.js').read_text(encoding='utf-8')).replace("'zh-CN'","'en-GB'")
js=js.replace("const r=await fetch(path,", "const localizedPath=/[?&]lang=/.test(path)?path:path+(path.includes('?')?'&':'?')+'lang=en';\n const r=await fetch(localizedPath,")
js=js.replace("new URLSearchParams({car:String(state.car),...extra})", "new URLSearchParams({lang:'en',car:String(state.car),...extra})")
js=js.replace("new URLSearchParams({car:state.car,kind:","new URLSearchParams({lang:'en',car:state.car,kind:")
js=js.replace("throw new Error(data.error||'Unable to load data')", "throw new Error(r.status===429?'Too many attempts. Please wait a minute.':data.error||'Unable to load data')")
js=js.replace(' records/',' / page').replace(' / ${Math.max(1,Math.ceil(records.total/records.size))} ',' of ${Math.max(1,Math.ceil(records.total/records.size))} ')
js=js.replace('View TeslaMate  software versions and update history.','Software versions and update history observed by TeslaMate.')
js=js.replace('View TeslaMate  geofences and charging rates.','View geofences and charging rates configured in TeslaMate.')
js=js.replace('In TeslaMate  after adding home, work or other locations.','Add home, work or other locations in TeslaMate to see them here.')
(ROOT/'static/app.en.js').write_text(js,encoding='utf-8')
print('Built English HTML and JavaScript from translation catalog.')
