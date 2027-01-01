"""Build the SVG catalog from verified source data and original drawings."""
import json
import math
import re
import sys
from pathlib import Path, PurePosixPath
from zipfile import ZipFile
from xml.etree import ElementTree as ET

out, raw = map(Path, sys.argv[1:])
ns = 'http://www.w3.org/2000/svg'
ET.register_namespace('', ns)
ET.register_namespace('xlink', 'http://www.w3.org/1999/xlink')
assets = []
seen = set()
allowed = set('svg g path circle ellipse rect line polygon polyline defs clipPath linearGradient radialGradient stop use'.split())
refs = re.compile(r'url\(#([\w:.-]+)\)')
color = re.compile(r'#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b')
fraction = re.compile(r'-?(?:\d+\.\d{5,}|\.\d{5,})(?![\dEe])')
numeric = set('x y cx cy r rx ry x1 x2 y1 y2 width height transform gradientTransform offset opacity stroke-width'.split())

def put(id, title, group, tags, svg, source):
    if '<!' in svg or '<?' in svg or len(svg.encode()) > 40000:
        return
    root = ET.fromstring(svg)
    if root.tag != '{'+ns+'}svg' or not root.get('viewBox'):
        return
    ids = {}
    for node in root.iter():
        if node.tag.removeprefix('{'+ns+'}') not in allowed:
            return
        key = node.get('id')
        if key:
            if key in ids:
                return
            ids[key] = id + '-' + key
    for node in root.iter():
        for key, value in list(node.attrib.items()):
            name = key.rsplit('}', 1)[-1]
            if name.lower().startswith('on') or name in ('style', 'class'):
                return
            if name == 'href':
                if not value.startswith('#') or value[1:] not in ids:
                    return
                value = '#' + ids[value[1:]]
            if 'url(' in value:
                if any(x not in ids for x in refs.findall(value)) or 'url(' in refs.sub('', value):
                    return
                value = refs.sub(lambda m: 'url(#'+ids[m[1]]+')', value)
            if name == 'id':
                value = ids[value]
            if name in numeric:
                value = fraction.sub(lambda m: f'{float(m[0]):.4f}'.rstrip('0').rstrip('.'), value)
            node.set(key, value)
    fingerprint = re.sub(r'\s+', '', ET.tostring(root, encoding='unicode').replace(id+'-', 'local-'))
    if fingerprint in seen:
        return
    seen.add(fingerprint)
    data = ET.tostring(root, encoding='unicode')
    view = [float(n) for n in re.split(r'[ ,]+', root.get('viewBox'))]
    if len(view) != 4 or min(view[2:]) <= 0 or len(data.encode()) > 40000:
        return
    file = 'graphics/'+id+'.svg'
    (out/file).write_text(data)
    colors = sorted({v.lower() for node in root.iter() for k in ('fill', 'stroke') if color.fullmatch(v := node.get(k, ''))})
    assets.append(dict(id=id, type='graphic', title=title, group=group, tags=tags.split(), file=file,
                       source=source, width=view[2], height=view[3],
                       **({'colors': colors} if 0 < len(colors) <= 4 and not any(t.tag.endswith('Gradient') for t in root.iter()) else {})))

def svg(body):
    return f'<svg xmlns="{ns}" viewBox="0 0 120 120">{body}</svg>'

def own(name, group, tags, body):
    put(re.sub('[^a-z0-9]+', '-', name.lower()).strip('-'), name, group, tags, svg(body), 'hyperflow')

(out/'graphics').mkdir(parents=True, exist_ok=True)
ink, blue, red, sand = '#27334a', '#4375ef', '#ef6e55', '#f3bd71'
for i, shape in enumerate(['Right', 'Up', 'Left', 'Down', 'Diagonal', 'Curved', 'Looping', 'Zigzag']):
    angle = [0,-90,180,90,-35,0,0,0][i]
    path = ['M15 60 Q45 57 101 60']*5 + ['M14 95Q20 25 101 47','M10 86C15 38 51 15 64 40C76 67 29 83 39 57Q51 40 103 49','M12 85L36 46L61 76L103 48']
    y = [60]*5 + [47,49,48]
    for style, width, dash in [('Fine',3,''),('Bold',9,''),('Dashed',5,' stroke-dasharray="9 7"'),('Painted',13,'')]:
        if shape == 'Looping' and style in ('Dashed', 'Painted'):
            continue
        ay = y[i]
        own(f'{style} {shape.lower()} arrow','Arrows and marks','panah sketsa tangan direction',
            f'<g transform="rotate({angle} 60 60)" fill="none" stroke="{ink}" stroke-width="{width}" stroke-linecap="round" stroke-linejoin="round">'
            f'<path d="{path[i]}"{dash}/><path d="M82 {ay-16}L103 {ay}L81 {ay+15}"/></g>')
marks = {
    'Check mark': 'M26 63L50 85L96 36', 'Cross mark': 'M36 35L86 85M85 33L35 86',
    'Sparkle': 'M60 16Q63 57 104 60Q63 63 60 104Q56 64 16 60Q56 56 60 16Z',
    'Underline': 'M12 68Q54 53 108 65', 'Double underline': 'M12 62Q58 51 108 60M18 72Q62 61 99 70',
    'Scribble': 'M16 73C54 33 107 40 76 60S18 93 36 77S107 51 101 72',
    'Highlight ring': 'M101 52C88 18 23 25 16 58S72 104 97 77Q114 65 102 45',
    'Brace': 'M87 18Q52 18 54 38T35 60Q55 61 54 81T87 103',
}
for name, d in marks.items():
    for label, c, w in [('Pencil',ink,3),('Marker',blue,7),('Brush',red,11)]:
        own(f'{label} {name.lower()}','Arrows and marks','doodle coretan tanda garis draw hand',
            f'<path d="{d}" fill="none" stroke="{c}" stroke-width="{w}" stroke-linecap="round" stroke-linejoin="round"/>')
for i in range(12):
    sides = 3+i
    points = ' '.join(f'{60+48*math.sin(j*2*math.pi/sides):.1f},{60-48*math.cos(j*2*math.pi/sides):.1f}' for j in range(sides))
    name = ['Triangle','Diamond','Pentagon','Hexagon','Heptagon','Octagon','Nonagon','Decagon'][i] if i < 8 else f'{sides}-sided polygon'
    for style, fill, stroke in [('Solid',blue,'none'),('Outline','none',ink),('Outlined',sand,ink)]:
        own(f'{style} {name.lower()}','Shapes and blobs','bentuk geometri polygon',
            f'<polygon points="{points}" fill="{fill}" stroke="{stroke}" stroke-width="4" stroke-linejoin="round"/>')
for name,d in {
    'Pebble':'M19 44Q43 9 82 24Q111 36 101 72Q95 99 58 101Q11 99 19 44Z',
    'Jelly':'M20 73Q10 33 45 20Q83 2 102 42Q121 91 82 99Q46 107 20 73Z',
    'Splash':'M49 22Q63 46 80 20Q103 13 91 47Q88 61 105 74Q115 91 92 94Q78 89 68 103Q54 115 44 95Q33 82 20 90Q6 90 16 70Q35 49 20 39Q4 21 27 21Q39 22 49 22Z',
    'Cloud':'M26 87Q7 83 10 63Q12 48 29 46Q35 19 61 21Q81 19 91 42Q110 43 111 65Q113 84 91 87Z',
    'Arch':'M25 103V55A35 35 0 0 1 95 55V103Z',
    'Teardrop':'M60 13Q70 42 91 67A35 35 0 1 1 29 67Q50 42 60 13Z',
    'Scalloped seal':'M60 14 72 23 87 21 92 37 106 45 101 60 106 75 92 83 87 99 72 97 60 106 48 97 33 99 28 83 14 75 19 60 14 45 28 37 33 21 48 23Z',
}.items():
    for label, fill, stroke in [('Flat',blue,'none'),('Outlined',sand,ink),('Open','none',ink)]:
        own(f'{label} {name.lower()}','Shapes and blobs','bentuk abstrak organic blob',
            f'<path d="{d}" fill="{fill}" stroke="{stroke}" stroke-width="4" stroke-linejoin="round"/>')
for name,d in {
    'Speech bubble':'M22 25H98Q108 25 108 35V75Q108 85 98 85H58L33 104L35 85H22Q12 85 12 75V35Q12 25 22 25Z',
    'Round speech bubble':'M60 18C119 18 125 84 69 89L39 105L43 89C-3 82 1 18 60 18Z',
    'Shout bubble':'M18 43L8 26L33 27L40 10L60 25L79 9L85 29L109 24L103 42L116 58L102 70L108 90L85 86L78 106L62 92L35 106L38 87L14 90L20 71L5 57Z',
    'Thought bubble':'M20 73Q3 52 27 44Q22 23 47 22Q62 8 78 25Q99 21 98 43Q121 57 101 76Q91 99 66 87Q46 101 31 85Z M32 100a5 5 0 1 0 0 .1Z M22 109a3 3 0 1 0 0 .1Z',
}.items():
    for label, fill in [('White','#ffffff'),('Warm',sand),('Blue','#dbe5ff'),('Open','none')]:
        own(f'{label} {name.lower()}','Bubbles','dialog speech talk balon percakapan komik',
            f'<path d="{d}" fill="{fill}" stroke="{ink}" stroke-width="4" stroke-linejoin="round"/>')
for name,w,h,r in [('Phone',51,102,9),('Tablet',74,94,7),('Browser',106,78,6),('Landscape screen',108,67,4),('Photo frame',83,96,2),('Window',94,94,11)]:
    x,y=(120-w)/2,(120-h)/2
    for label, fill in [('Paper','#fff2dc'),('Ink',ink),('Blue',blue),('Terracotta',red)]:
        extra = f'<path d="M{x} {y+14}h{w}" fill="none" stroke="{ink}" stroke-width="3"/>' if name in ('Browser','Window') else ''
        own(f'{label} {name.lower()}','Frames','bingkai layar perangkat device mockup',
            f'<rect x="{x:g}" y="{y:g}" width="{w}" height="{h}" rx="{r}" fill="{fill}" stroke="{ink}" stroke-width="1.6"/>'
            f'<rect x="{x+5:g}" y="{y+(18 if extra else 6):g}" width="{w-10}" height="{h-(24 if extra else 14)}" rx="{max(1,r-3)}" fill="#ffffff"/>{extra}')
for name,d in {
    'Scallop':'M0 65Q15 44 30 65T60 65T90 65T120 65', 'Waves':'M0 60Q30 35 60 60T120 60',
    'Steps':'M0 71H20V51H40V71H60V51H80V71H100V51H120', 'Zigzag':'M0 72L15 48L30 72L45 48L60 72L75 48L90 72L105 48L120 72',
    'Rule':'M0 60H120', 'Double rule':'M0 55H120M0 65H120',
}.items():
    for label,c,dash in [('Solid',ink,''),('Colored',blue,''),('Dotted',red,' stroke-dasharray="1 7"')]:
        own(f'{label} {name.lower()} divider','Dividers','pemisah garis border separator',
            f'<path d="{d}" fill="none" stroke="{c}" stroke-width="4"{dash} stroke-linecap="round"/>')
for name, d in {
    'Dots':'M15 15h1m29 0h1m29 0h1m29 0h1M15 45h1m29 0h1m29 0h1m29 0h1M15 75h1m29 0h1m29 0h1m29 0h1M15 105h1m29 0h1m29 0h1m29 0h1',
    'Grid':'M0 0H120M0 30H120M0 60H120M0 90H120M0 120H120M0 0V120M30 0V120M60 0V120M90 0V120M120 0V120',
    'Stripes':'M-120 120L0 0M-90 120L30 0M-60 120L60 0M-30 120L90 0M0 120L120 0M30 120L150 0M60 120L180 0M90 120L210 0M120 120L240 0',
    'Wave repeat':'M0 15q15-18 30 0t30 0t30 0t30 0M0 45q15-18 30 0t30 0t30 0t30 0M0 75q15-18 30 0t30 0t30 0t30 0M0 105q15-18 30 0t30 0t30 0t30 0',
    'Diamonds':'M0 20L20 0L40 20L20 40ZM40 20L60 0L80 20L60 40ZM80 20L100 0L120 20L100 40ZM0 60L20 40L40 60L20 80ZM40 60L60 40L80 60L60 80ZM80 60L100 40L120 60L100 80ZM0 100L20 80L40 100L20 120ZM40 100L60 80L80 100L60 120ZM80 100L100 80L120 100L100 120Z',
}.items():
    for label, fg, bg in [('Ink',ink,'#f7f0e4'),('Blue',blue,'#e4ecff'),('Clay','#b74a31','#ffe5ce'),('Green','#176747','#e3f4df'),('Violet','#7152a7','#f0e6ff')]:
        own(f'{label} {name.lower()} pattern','Patterns','pola ubin seamless tile background latar',
            f'<rect width="120" height="120" fill="{bg}"/><path d="{d}" fill="none" stroke="{fg}" stroke-width="{5 if name=="Dots" else 2}" stroke-linecap="round"/>')
for i, (name, d) in enumerate({
    'Coast':'M0 88Q25 60 55 80T120 63V120H0Z','Dunes':'M0 68Q37 41 71 65T120 71V120H0Z',
    'Hills':'M0 83Q23 42 53 72Q92 24 120 50V120H0Z','Ridges':'M0 92L32 42L52 62L80 30L120 83V120H0Z',
    'Corner arcs':'M0 0H30Q30 67 120 90V120H0Z','Layered paper':'M0 91Q19 50 52 52T120 22V120H0Z',
}.items()):
    for label, a,b,c in [('Morning','#f7dcb2','#d77654','#ab5245'),('Midnight','#182849','#3a4c78','#7694ba'),('Meadow','#e0efbe','#6e9c72','#42745f'),('Lavender','#f2e9fb','#af9ace','#7465a0')]:
        own(f'{label} {name.lower()} background','Backgrounds','latar belakang abstract landscape pemandangan',
            f'<rect width="120" height="120" fill="{a}"/><circle cx="{80+i*4%24}" cy="28" r="13" fill="{c}"/>'
            f'<path d="{d}" fill="{b}"/><path d="M0 109Q32 80 68 100T120 85V120H0Z" fill="{c}"/>')
for name,d in {
    'Bars':'M23 92V60H41V92ZM51 92V43H69V92ZM79 92V27H97V92Z',
    'Area':'M23 84L43 58L59 68L83 33L98 41V92H23Z',
    'Ring':'M60 22A38 38 0 1 0 98 60H81A21 21 0 1 1 60 39Z',
    'Trend':'M18 81L44 62L67 69L95 33L103 40L70 82L46 75L24 92Z',
}.items():
    for label,c in [('Blue',blue),('Clay',red),('Ink',ink),('Gold','#b47323')]:
        own(f'{label} {name.lower()} chart','Charts','grafik diagram data decoration',
            f'<rect x="10" y="10" width="100" height="100" rx="12" fill="#f2f2f0"/><path d="{d}" fill="{c}"/>')
for name,d in {
    'Folder':'M15 37H56L66 48H108V91H15Z','Message':'M15 28H105V83H62L39 99V83H15Z',
    'Calendar':'M20 26H100V97H20Z','App window':'M14 29H106V93H14Z',
    'Inbox':'M33 37H87L106 72V95H14V72Z','File':'M28 18H73L95 41V103H28Z',
}.items():
    for label,c in [('Blue',blue),('Clay',red),('Gold',sand),('Slate','#7886a8')]:
        own(f'{label} {name.lower()} tile','App objects','aplikasi benda ikon file folder window',
            f'<path d="{d}" transform="translate(2 5)" fill="{ink}"/><path d="{d}" fill="{c}"/>'
            f'<path d="M38 65H82M38 75H71" stroke="#ffffff" stroke-width="4" stroke-linecap="round"/>')
for name, hair in {
    'Short hair':'M37 53Q31 32 48 27Q66 18 81 37L83 53Q69 37 55 41Z',
    'Curly hair':'M34 57Q22 45 35 37Q32 23 49 24Q60 12 70 24Q88 20 89 37Q99 47 85 58L77 44L44 46Z',
    'Bob':'M31 76V49A29 29 0 0 1 89 49V76H76V50Q64 44 57 35Q50 46 44 50V76Z',
    'Bun':'M37 54Q30 36 48 27Q46 12 58 12T71 25Q88 32 83 55L73 42L47 44Z',
}.items():
    for label, skin, shirt in [('Peach','#f2b78c',blue),('Tan','#ba8059','#467665'),('Warm','#925839','#ed9b73'),('Deep','#633b30','#ab8dde')]:
        own(f'{label} avatar with {name.lower()}','Avatars','orang wajah profil person portrait user',
            f'<circle cx="60" cy="60" r="55" fill="#e8e0d4"/><path d="M21 99Q27 74 60 74T99 99A55 55 0 0 1 21 99Z" fill="{shirt}"/>'
            f'<ellipse cx="60" cy="55" rx="24" ry="26" fill="{skin}"/><path d="{hair}" fill="{ink}"/>'
            f'<path d="M51 56h1m16 0h1m-14 11q5 5 10 0" fill="none" stroke="{ink}" stroke-width="2.5" stroke-linecap="round"/>')

translations = dict(dog='anjing',cat='kucing',bird='burung',flower='bunga',tree='pohon',sun='matahari',moon='bulan',star='bintang',heart='hati',house='rumah',car='mobil',train='kereta',airplane='pesawat',boat='kapal',book='buku',pencil='pensil',phone='telepon',camera='kamera',fish='ikan',apple='apel',water='air',fire='api',music='musik',face='wajah',smile='senyum',hand='tangan',foot='kaki',woman='perempuan',man='pria',person='orang',ball='bola',rain='hujan',cloud='awan',mountain='gunung',flag='bendera',gift='hadiah',clock='jam',computer='komputer',coffee='kopi',bread='roti',rice='nasi',egg='telur',key='kunci',lock='gembok',light='cahaya',money='uang',red='merah',blue='biru',green='hijau',yellow='kuning',white='putih',black='hitam',orange='jingga',purple='ungu')
emoji = json.loads((raw/'emoji.json').read_text())
groups = {'Activities':('Activities','olahraga kegiatan hobi'), 'Animals & Nature':('Animals and nature','hewan alam tanaman'), 'Food & Drink':('Food and drink','makanan minuman'), 'Objects':('Objects','benda peralatan'), 'People & Body':('People','orang manusia tubuh'), 'Smileys & Emotion':('Expressions','emoji ekspresi perasaan'), 'Symbols':('Symbols','simbol tanda'), 'Travel & Places':('Travel and places','perjalanan tempat kendaraan')}
for category, (group, tags) in groups.items():
    variants = re.compile(r'-(?:medium-light|medium-dark|medium|light|dark)(?=-|$)')
    for key in emoji['categories'][category]:
        base = variants.sub('', key)
        if key != base and base in emoji['icons']:
            if not key.endswith(('-light', '-medium', '-dark')) or len(variants.findall(key)) > 1:
                continue
            if not re.match(r'^(artist|astronaut|baby|child|cook|doctor|farmer|firefighter|hand|mechanic|office|person|scientist|student|teacher|woman|man)(?:-|$)', base):
                continue
        if key == 'registered' or any(x in key for x in ('crossed-flags','ideograph','blood-type','japanese-service-charge','trade-mark')):
            continue
        item = emoji['icons'][key]
        width,height = (item.get(k,emoji[k]) for k in ('width','height'))
        title = key.replace('-', ' ')
        extra = ' '.join(translations.get(w, '') for w in key.split('-'))
        put('emoji-'+key, title.capitalize(), group, tags+' emoji '+extra,
            f'<svg xmlns="{ns}" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 {width} {height}">{item["body"]}</svg>', 'fluent-emoji')

with ZipFile(raw/'flags.zip') as z:
    root = 'flag-icons-7.5.0'
    # Read only known members into memory. Never extract the archive.
    countries = json.loads(z.read(root+'/country.json'))
    for item in countries:
        code = item['code']
        if not re.fullmatch('[a-z]{2}', code) or code in {'eu','un','xx'}:
            continue
        member = PurePosixPath(root, 'flags', '4x3', code+'.svg')
        info = z.getinfo(str(member))
        if info.file_size > 40000:
            continue
        graphic = z.read(info).decode().strip()
        graphic = re.sub(r'^<\?xml[^>]+\?>\s*', '', graphic)
        name = item['name']
        put('flag-'+code, name+' flag', 'Flags', 'flag country nation bendera negara '+code, graphic, 'flag-icons')
    (out/'flag-icons.license').write_bytes(z.read(root+'/LICENSE'))
(out/'fluent-emoji.license').write_bytes((raw/'emoji-license').read_bytes())
(out/'graphics.json').write_text(json.dumps(assets, ensure_ascii=False, separators=(',', ':')))
print(len(assets), 'graphics')
