from playwright.sync_api import sync_playwright
from pathlib import Path
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=__import__('os').getenv('CHROMIUM','/tmp/chromium'),args=['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
 t=b.new_page()
 t.on('pageerror',lambda e:print(e))
 t.goto(Path('Adaptive-Slicer.html').absolute().as_uri())
 t.wait_for_function("document.querySelector('#name').textContent==='benchy.3mf'")
 t.wait_for_selector('#save:enabled',timeout=30000)
 t.select_option('#examples',label='Ponte e aba')
 t.click('#run')
 t.wait_for_selector('#save:enabled')
 assert 'Camada 61 / 80' in t.inner_text('#layer')
 t.click('#jump')
 t.wait_for_timeout(250)
 t.screenshot(path='/tmp/layer.png')
 t.click('#solo')
 t.eval_on_selector('#supportPanel','el=>el.open=true')
 t.eval_on_selector('#panel','el=>el.open=true')
 for style in ['1','2','3','0']:
  t.select_option('select[name=style]',style)
  t.click('#run')
  t.wait_for_selector('#save:enabled',timeout=6000)
  if style!='0':
   t.click('#only')
   t.click('#only')
  t.check('#confirm')
  if style=='0':
   t.click('#export')
   assert 'bloqueada' in t.inner_text('#report')
  else:
   with t.expect_download(timeout=3500) as d:t.click('#export')
   code=d.value.path().read_text()
   assert all(';TYPE:'+tag in code for tag in ['BRIDGE','SUPPORT','OVERHANG'])
   print('Exportado',style,len(code))
 t.select_option('select[name=style]','1')
 for name in ['Flange','Cubo 20 mm','Cone invertido']:
  t.select_option('#examples',label=name)
  t.click('#run',timeout=4000)
  t.wait_for_function("document.querySelector('#run').innerText.includes('Fatiar')",timeout=10000)
  print(name,t.inner_text('#status'),t.inner_text('#stats'))
  if t.is_enabled('#save'):
   t.click('#solo')
   with t.expect_download() as d:t.click('#save')
   assert all(l.startswith(';') for l in d.value.path().read_text().splitlines())
   t.eval_on_selector('#panel','el=>el.open=true')
   assert not t.is_checked('#confirm')
   t.check('#confirm')
   if name=='Cone invertido':
    t.click('#export')
    assert 'bloqueada' in t.inner_text('#report')
   else:
    with t.expect_download(timeout=4000) as d:t.click('#export')
    code=d.value.path().read_text()
    assert 'M109 S200' in code and code.endswith('M104 S0\nM140 S0\nM107\n;END\n')
    assert code.count('G1 E-1 F1200')==code.count('G1 E1 F1200')>0
 t.set_input_files("#file", "cubo.stl")
 t.wait_for_function("document.querySelector('#name').innerText==='cubo.stl'")
 t.click('#run')
 t.wait_for_selector('#save:enabled')
 assert '100 camadas' in t.inner_text('#stats')
 b.close()
