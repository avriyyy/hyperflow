"""Read selected CC0 arcade effects without extracting archive paths."""
import json
import re
import sys
from collections import Counter
from pathlib import Path, PurePosixPath
from zipfile import ZipFile

raw = Path(sys.argv[1])
sets = {
    'Interactions': ('interaction', 'interaksi action'),
    'Coins': ('coin pickup', 'money koin ambil'),
    'Negative Sounds': ('failure', 'error gagal salah'),
    'Positive Sounds': ('success', 'confirm berhasil sukses'),
    'Buttons': ('button press', 'button tombol klik'),
    'Menu Sounds': ('menu selection', 'menu pilihan'),
    'Pause Sounds': ('pause', 'pause jeda'),
    'Jumping and Landing': ('jump or landing', 'jump lompat mendarat'),
    'Falling Sounds': ('fall', 'fall jatuh'),
    'Footsteps': ('footstep', 'footstep langkah kaki'),
    'Portals and Transitions': ('portal', 'transition portal transisi'),
}
parts = []
counts = Counter()
with ZipFile(raw/'retro.zip') as z:
    for entry in sorted(z.infolist(), key=lambda p: p.filename):
        member = PurePosixPath(entry.filename)
        if member.is_absolute() or '..' in member.parts or '\\' in entry.filename or len(member.parts) != 4:
            continue
        category = member.parent.name
        stem = re.fullmatch(r'sfx_(?:sounds_|movement_)?([a-z_]+?)(\d+)(?:_?([a-z]+))?\.wav', member.name, re.I)
        if not stem or category not in sets or entry.file_size > 2_000_000:
            continue
        kind, _, ending = stem.groups()
        name, tags = sets[category]
        names = {
            'coin_single': 'coin pickup', 'coin_double': 'double coin', 'coin_cluster': 'coin shower',
            'damage': 'damage alert', 'error': 'error', 'negative': 'failure',
            'menu_move': 'menu move', 'menu_select': 'menu selection',
            'jump': 'landing' if ending == 'landing' else 'jump',
            'pause': 'unpause' if ending == 'out' else 'pause',
            'footstepsloop': 'fast footsteps' if ending == 'fast' else 'slow footsteps',
        }
        name = names.get(kind, name)
        counts[name] += 1
        file = f'retro-{len(parts)}.wav'
        wav = z.read(entry)
        if wav[:4] != b'RIFF' or wav[8:12] != b'WAVE':
            continue
        (raw/file).write_bytes(wav)
        parts.append(dict(file=file, title=f'Retro {name} {counts[name]}', tags='arcade game 8-bit permainan '+tags))
(raw/'retro.json').write_text(json.dumps(parts))
