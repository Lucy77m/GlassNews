#!/usr/bin/env python3
"""Build Chinese-labeled contact sheets without scoring official reference images."""
from argparse import ArgumentParser
import json
import hashlib
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageOps

args = ArgumentParser(description=__doc__)
args.add_argument('--candidate', type=Path, required=True, help='Linux screenshot report directory')
args.add_argument('--tag-linux', type=Path, help='Optional report directory from the tag rebuilt on Linux')
args.add_argument('--public-assets', type=Path, required=True, help='Original v0.1.0 docs/assets directory')
args.add_argument('--out', type=Path, required=True)
args.add_argument('--font-family-path', type=Path, default=Path('/usr/share/fonts/opentype/noto'))
options = args.parse_args()
target = options.out
target.mkdir(parents=True, exist_ok=True)
reg = options.font_family_path / 'NotoSansCJK-Regular.ttc'
bold = options.font_family_path / 'NotoSansCJK-Bold.ttc'

def font(size, strong=False):
    # TTC face 2 is the Simplified Chinese face.
    return ImageFont.truetype(str(bold if strong else reg), size, index=2)

def staged(directory, name):
    info = json.loads((directory/'report.json').read_text())
    state = info['screens'].get(name)
    if not state:
        return None
    name = Path(state['file'])
    if name.name != str(name):
        raise ValueError('Invalid screenshot filename')
    path = directory / name
    if hashlib.sha256(path.read_bytes()).hexdigest() != state['sha256']:
        raise ValueError('Screenshot SHA-256 mismatch: ' + str(path))
    with Image.open(path) as image:
        if list(image.size) != state['viewport']:
            raise ValueError('Screenshot dimension mismatch: ' + str(path))
        return image.convert('RGB')

def reference(name):
    with Image.open(options.public_assets / f'screenshot-{name}.png') as screenshot:
        if screenshot.size != (1440, 900):
            raise ValueError('Expected official 1440x900 v0.1.0 screenshot')
        return screenshot.convert('RGB')

states = [('realtime', '实时热点'), ('channels', '平台与频道'), ('reader', '单源正文'),
          ('github', 'GitHub 开源'), ('swarm', '趋势推演')]
candidate = json.loads((options.candidate / 'report.json').read_text(encoding='utf-8'))
if candidate['viewport'] != [1440, 900] or candidate['runtime']['platform'] != 'linux':
    raise ValueError('The public reference layout requires a Linux 1440x900 report')
visuals = [(title, reference(name), staged(options.candidate, name)) for name, title in states]

def compose(filename, title, sub, columns, rows):
    w, padding, imageh, gap, top = 1464, 14, 448, 50, 118
    imgw = 714
    sheet = Image.new('RGB', (w, top + len(rows)*(imageh+gap)+18), '#eef2f6')
    draw = ImageDraw.Draw(sheet)
    draw.text((padding,10),title,fill='#142332',font=font(30,True))
    draw.text((padding,53),sub,fill='#42576a',font=font(19))
    for j,label in enumerate(columns):
        draw.text((padding+j*(imgw+8),84),label,fill='#1a517c',font=font(20,True))
    for i,(label, a, b) in enumerate(rows):
        y=top+i*(imageh+gap)
        for j,screenshot in enumerate([a,b]):
            x=padding+j*(imgw+8)
            draw.text((x,y+1),label,fill='#233746',font=font(18,True))
            draw.rounded_rectangle((x,y+29,x+imgw,y+imageh+29),radius=3,fill='#fff',outline='#aabbc9')
            if screenshot is None:
                draw.text((x+30,y+75),'本轮没有通过的对应截图',fill='#5f6b77',font=font(22))
            else:
                fitted=ImageOps.contain(screenshot,(imgw-2,imageh-2))
                sheet.paste(fitted,(x+1+(imgw-2-fitted.width)//2,y+30))
    sheet.save(target/filename,optimize=True)

compose('GlassNews-Windows-v010-Linux-R3.png','GlassNews｜Windows 与 Linux 的实窗对照',
        '两边都是 1440×900，内容与会话不同。Linux 使用隔离样本；这不是 Windows 本轮复测或像素评分。',
        ['Windows v0.1.0 官方实窗','Linux R3 本轮实窗'], visuals)
tagged = options.tag_linux
if tagged is not None:
    base = json.loads((tagged / 'report.json').read_text(encoding='utf-8'))
    controls = ('viewport', 'fixtureSha256', 'harnessSha256', 'zoom')
    if base['runtime']['platform'] != 'linux' or any(base.get(k) != candidate.get(k) for k in controls):
        raise ValueError('The tagged Linux pair requires matching fixture, harness, size, and zoom')
    names = states + [('favorites','关注与收藏'), ('search','全站搜索'), ('settings','设置'), ('capture','导入素材')]
    # Keep only directly paired images. An unmatched row stays in the full evidence ledger.
    rows = [(label,a,b) for name,label in names if
            (a:=staged(tagged,name)) is not None and (b:=staged(options.candidate,name)) is not None]
    if rows:
        compose('GlassNews-同测试素材对照.png','GlassNews｜同一组测试素材对照',
                '两边都运行在 Debian；左边为 Windows v0.1.0 标签源码重建，不是原生 Windows 安装包。',
                ['v0.1.0 标签源码（Linux 重建）','Linux R3 安装版'],rows)
