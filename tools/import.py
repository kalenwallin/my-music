"""Convert Musicolet M3U exports and the All time CSV to a one-time phone import."""
import csv, json, pathlib, sys
root = pathlib.Path(sys.argv[1])
counts = {}
with open(sys.argv[2],encoding='utf-8-sig') as f:
    for row in csv.DictReader(f):
        p = row['FILE_PATH']
        counts[p] = counts.get(p,0)+int(row['PLAY_COUNT'])
lists = {}
for f in sorted(root.glob('*.m3u')):
    rows=f.read_text(encoding='utf-8-sig').splitlines()
    lists[f.stem]=[r for i,r in enumerate(rows) if i and rows[i-1].startswith('#EXTINF:')]
    assert len(lists[f.stem])==sum(r.startswith('#EXTINF:') for r in rows)
print(len(counts),sum(counts.values()),len(lists),sum(map(len,lists.values())))
pathlib.Path(sys.argv[3]).write_text(json.dumps(dict(lists=lists,counts=counts),ensure_ascii=False))
