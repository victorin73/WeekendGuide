# WeekendGuide

Ghid de weekend pentru Cluj-Napoca. Alege obiective, ordonează opririle într-un tur și ascultă poveștile locurilor pe telefon. Aplicația este publică și nu cere cont.

- [Deschide aplicația](https://victorin73.github.io/WeekendGuide/)
- [Working Plan](docs/working-plan.md)
- [Surse și întreținerea ghidului](docs/cluj-sources.md)

## Cum se folosește

1. În **Discover**, caută după nume sau adresă și filtrează după categorie. Fiecare obiectiv are o fotografie, o poveste, durata estimată, informațiile de acces și sursele.
2. În **My Tour**, reordonează manual opririle sau optimizează distanța în linie dreaptă, păstrând prima oprire. Poți distribui ordinea printr-un link.
3. În **Tour Mode**, deschide indicațiile pietonale în Google Maps, ascultă povestea în română și marchează oprirea vizitată.

Preferința de categorie, turul și vizitele sunt salvate în browser. Linkul distribuit conține orașul și ordinea opririlor. Un destinatar care are deja un alt tur poate alege ce tur păstrează.

## Rulare și verificare

Aplicația este statică, fără compilare sau chei API. Rulează local din rădăcina repoului, apoi deschide `http://localhost:8000/`.

```sh
python -m http.server 8000
npm test
```

Testul în browser necesită Python, Playwright și Chromium. Pentru WebKit, adaugă `webkit` la instalare și `--webkit` la comanda de test. Testul verifică inclusiv harta și audio, deci necesită acces la internet.

```sh
python -m pip install playwright
python -m playwright install chromium
python test/browser_smoke.py
python test/browser_smoke.py https://victorin73.github.io/WeekendGuide/
```

GitHub Pages publică din `main`, din rădăcina repoului. Leaflet 1.9.4 este inclus în `vendor/leaflet/` și folosește fundalul OpenStreetMap. Indicațiile pietonale se deschid în Google Maps. Imaginile WebP și fișierele audio MP3 sunt servite împreună cu aplicația.

Pentru încă un oraș, adaugă un catalog cu aceleași câmpuri ca `data/cluj-napoca.json`, apoi setează `file` și `status: "available"` pentru oraș în `data/cities.json`. Actualizează testele de catalog dacă se schimbă setul de orașe active al versiunii.
