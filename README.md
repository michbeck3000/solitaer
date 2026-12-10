# Hoefis Solitär ♠ ♥ ♦ ♣

Klondike-Solitär als installierbare Web-App (PWA). Große,
kontrastreiche Karten, deutsche Oberfläche, keine Werbung, kein Tracking und
komplett offline spielbar.

## Funktionen

- Klondike mit einer Karte pro Zug
- Bedienung per Tippen **und** Ziehen
- Doppeltipp legt Karten automatisch ab, wenn das Ziel eindeutig ist (nur bei eingeschalteten Zugtipps)
- Zugtipps (goldene Zielmarkierungen) im Menü an- und ausschaltbar
- Unbegrenzt rückgängig
- Spielstand wird automatisch gespeichert und beim nächsten Start fortgesetzt
- „Fertig spielen“-Knopf am Ende
- Hinweis, wenn keine Lösung mehr möglich ist
- Statistik (Spiele, Siege, Siegquote, Bestzeit, Serien)
- Kurze Spielanleitung in der App
- Installierbar über Chrome oder Safari, läuft danach offline

## Entwicklung

```bash
npm install
npm run dev        # lokaler Entwicklungsserver
npm test           # Logik-Tests
npm run build      # Produktionsbuild in dist/
npm run preview    # Produktionsbuild lokal ansehen
npm run icons      # App-Icons neu erzeugen
```

Der Produktionsbuild verwendet den Basispfad `/solitaer/`, passend zum
GitHub-Pages-Projekt `michbeck3000/solitaer`.

## Veröffentlichung (GitHub Pages)

1. Repository `solitaer` unter `michbeck3000` anlegen (öffentlich, falls kein
   GitHub-Profil mit Pages für private Repos vorhanden ist).
2. In **Settings → Pages → Build and deployment** als Quelle
   **GitHub Actions** wählen.
3. Auf `main` pushen. Der Workflow
   [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) testet,
   baut und veröffentlicht die App.

Adresse danach: <https://michbeck3000.github.io/solitaer/>

## Auf Android installieren

1. Die Adresse in **Chrome** auf dem Android-Handy öffnen.
2. Auf das Drei-Punkte-Menü tippen und **„App installieren“** bzw.
   **„Zum Startbildschirm hinzufügen“** wählen.
3. Bestätigen. Das Icon „Solitär“ erscheint auf dem Startbildschirm.

## Auf iOS installieren

1. Die Adresse in **Safari** öffnen.
2. "Teilen" öffnen **„zum Home-Bildschirm“** wählen.
3. Hinzufügen. Das Icon „Solitär“ erscheint auf dem Startbildschirm.

Danach startet die App im Vollbild und funktioniert ohne Internet. Updates
werden beim nächsten Start automatisch geladen.

## Datenschutz

Alle Spielstände und Statistiken bleiben ausschließlich lokal auf dem Gerät
(`localStorage`). Es werden keine Daten übertragen und keine Dienste
eingebunden.
