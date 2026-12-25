import json
import os

chars = json.load(open("src/data/characters.json", encoding="utf-8"))
for c in chars:
    m_cnt = sum(len(s["methods"]) for s in c["skills"])
    h_cnt = sum(len(s["hits"]) for s in c["skills"])
    hd = "OK" if c["headIcon"] else "NO"
    bs = "OK" if c["bustIcon"] else "NO"
    il = "OK" if c["illustration"] else "NO"
    print(f"{c['id']} {c['name']:16s} {c['rarity']}* {c['elementName']:9s} {c['identityName']:9s} skills={len(c['skills'])} moves={m_cnt:2d} hits={h_cnt:2d} head={hd} bust={bs} illus={il}")

enemies = json.load(open("src/data/enemies.json", encoding="utf-8"))
print(f"\nEnemies: {len(enemies)} | Bosses={sum(1 for e in enemies if e['tier']=='Boss')} | Elites={sum(1 for e in enemies if e['tier']=='Elite')} | Normal={sum(1 for e in enemies if e['tier']=='Normal')}")
for e in enemies[:10]:
    print(f"  [{e['tier']:5s}] {e['id']:6d} {e['name']:42s} UnstunDR={e['unstunDr']*100:.0f}% FireRES={e['resistances']['Fire']*100:.0f}% IceRES={e['resistances']['Ice']*100:.0f}% icon={'OK' if e['icon'] else 'NO'}")

motives = json.load(open("src/data/motives.json", encoding="utf-8"))
print(f"\nMotives: {len(motives)} | 5*={sum(1 for m in motives if m['rarity']==5)} 4*={sum(1 for m in motives if m['rarity']==4)} 3*={sum(1 for m in motives if m['rarity']==3)}")
for m in motives[:5]:
    print(f"  {m['id']} {m['rarity']}* {m['identityName']:9s} {m['name']:32s} ATK={m['rawATK']} Sub={m['subStatType']}:{m['subStatValue']} R1stats={m['refines'][0]['parsedStats']}")

epis = json.load(open("src/data/epiphanies.json", encoding="utf-8"))
print(f"\nEpiphanies: {len(epis)}")
for ep in epis[:5]:
    print(f"  {ep['id']} Lv{ep['level']} {ep['rarity']}* {ep['name']:32s} Main={ep['mainStat']} Parsed={ep['parsedStats']}")

total_sz = sum(os.path.getsize(os.path.join(r, f)) for r, _, fs in os.walk("public/assets") for f in fs)
print(f"\nTotal public/assets size: {total_sz / (1024*1024):.2f} MB")
