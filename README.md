# Space Intrigues

Ein Social-Deduction-Spiel im Browser: Eine Crew hält die Station Meridian am Laufen, während Saboteure unter ihnen ihr Unwesen treiben. Allein gegen Bots oder online mit Freunden, auf Deutsch oder Englisch, auf PC, Tablet und Handy.

**Herunterladen:** Unter [Releases](https://github.com/Onlineraider/Airlock-Alibi/releases/latest) liegen nach jedem Stand auf `main`:
- `airlock-alibi.apk`: die Android-App,
- `airlock-alibi-web.zip`: die fertige Website. Entpacken und den Inhalt auf deinen Webspace laden.

Das Spiel gibt es auch auf [itch.io](https://onlineraider.itch.io/amongus). Dateinamen, Server-Adresse und das Repository heißen weiterhin `airlock-alibi`, damit Updates, gespeicherte Einstellungen und Links weiter funktionieren.

Als Mehrspieler-Server ist `airlock-alibi.airlock-alibi.workers.dev` voreingestellt.

**Du hast schon eine ältere Version veröffentlicht?** Dann **Server, Website und App zusammen** erneuern. Mit den Spezialrollen hat sich das Netzwerkprotokoll geändert: Spiel und Server verschiedener Stände verbinden sich nicht mehr richtig.
1. Im Projektordner `npm install` und `npm run deploy:server`.
2. Die neuen Website-Dateien auf den Webspace laden.
3. Die neue APK installieren.

Seit es den Updater gibt, holen sich Webseite und App neue Spielversionen selbst, siehe [Updates](#updates). Server und Webspace erneuerst weiterhin du.

## Spielmodi

Bis zu **15 Figuren** in 15 Farben spielen in einer Runde, mit bis zu 3 Saboteuren.

**Klassisch:** Die Crew erledigt Aufgaben oder wirft die Saboteure in Sitzungen raus. Die Saboteure schalten aus, sabotieren und lügen. Auf Wunsch mischen Spezialrollen mit.

**Versteckspiel:** Alle wissen von Anfang an, wer der Sucher ist. Es gibt keine Sitzungen und keine Sabotage.
- Die Verstecker bekommen 10 Sekunden Vorsprung. In dieser Zeit sieht der Sucher nichts und kann nicht laufen.
- Die Verstecker gewinnen, wenn beim Ablauf der Uhr noch jemand lebt. Jede erledigte Aufgabe verkürzt die Uhr.
- Verstecker können sich in Lüftungsschächten verbergen (begrenzt oft und nur kurz).
- Eine **Gefahrenanzeige** unter der Uhr zeigt in fünf Stufen, wie nah der Sucher ist. Dazu setzt eine Verfolgungsmusik mit E-Gitarren ein, die mit jeder Stufe lauter und dichter wird; ein Herzschlag und ein roter Rand kommen dazu. Die Anzeige samt Musik kann der Host abschalten.
- In der Schlussjagd (voreingestellt die letzten 30 Sekunden) wird der Sucher schneller und sieht regelmäßig kurz, wo die Verstecker sind. Die Musik zieht an.
- Wähle den Modus im Einzelspieler oder als Host in der Lobby. Der Sucher hat es in kleinen Runden leichter: In Bot-Partien auf „Normal“ gewannen die Verstecker zu fünft etwa jede zweite Runde, zu zwölft etwa neun von zehn. Ist dir der Sucher zu harmlos, erhöhe sein Tempo oder wähle „Schwer“.

## Rollen im Versteckspiel

Auch das Versteckspiel hat eigene Rollen. Voreingestellt ist die Mischung **Gemischt**; unter **Rollen** lässt sie sich abschalten, auf **Alles auf einmal** stellen oder unter **Alle Regeln → Rollen** einzeln einstellen. Höchstens jeder zweite Verstecker bekommt eine Rolle. Der Sucher bekommt eine der Sucher-Rollen, und die Verstecker erfahren zu Beginn, welche es ist.

| Verstecker | Fähigkeit |
|---|---|
| Frachtkiste | wird zur Kiste; Bewegen beendet es, ebenso ein Sucher, der dagegenläuft |
| Illusionist | schickt ein Doppel los; wer es fängt, ist kurz benommen |
| Blitzer | blendet einmal den Sucher in der Nähe |
| Bauchredner | der Sucher hört etwas weit weg |
| Neun Leben | der erste Fang vor der Schlussjagd rutscht ab |
| Poltergeist | bremst als Geist zweimal den Sucher |
| Uhrmacher | Aufgaben verkürzen die Zeit doppelt |

| Sucher | Fähigkeit |
|---|---|
| Fallensteller | legt bis zu vier Fallen; wer hineintritt, hängt fest |
| Spürnase | sieht kurz die frischen Fußspuren |
| Echolot | findet alle, die sich bewegen; vorher gibt es eine Warnung |
| Schatten | ist kurz unsichtbar und lautlos, muss zum Fangen auftauchen |

## Spezialrollen im klassischen Modus

Diese Rollen gibt es im klassischen Modus. Ohne Einstellung spielt man wie gewohnt nur Crew gegen Saboteure. Wer die Runde erstellt, wählt unter **Rollen** eine fertige Mischung (**Ausgewogen**, **Drama**, **Alles auf einmal**) oder stellt unter **Alle Regeln → Rollen** jede Rolle einzeln ein: wie oft sie vorkommen darf und mit welcher Wahrscheinlichkeit. Deine Rolle und was sie kann, steht im Spiel oben links. Rollen mit eigenem Knopf benutzen ihn mit der Taste **G**.

| Crew | Fähigkeit |
|---|---|
| Mechaniker | darf kurz durch die Schächte |
| Sanitäter | schützt einmal eine Person vor einem Angriff |
| Sheriff | darf zappen; trifft er die Crew, ist er selbst raus |
| Ermittler | bekommt beim Melden Hinweise auf den Täter |
| Peiler | markiert jemanden und sieht eine Weile, wo er ist |
| Forscher | prüft von überall, wer noch lebt |
| Sirene | löst beim Ausscheiden Alarm aus |
| Bürgermeister | Stimme zählt doppelt |
| Hellseher | erfährt zweimal, ob jemand Böses will |
| Schutzengel | schützt als Geist Lebende |
| Petze | erfährt nach allen Aufgaben die Saboteure |
| Lampenträger | sieht weiter, auch bei Stromausfall |
| Sprinter | kurzer Sprint |
| Köder | wer ihn ausschaltet, meldet sofort |

| Saboteure | Fähigkeit |
|---|---|
| Doppelgänger | nimmt Aussehen und Namen anderer an |
| Phantom | wird unsichtbar |
| Blutsauger | das Opfer fällt erst später um |
| Putzkraft | lässt Leichen verschwinden |
| Tarner | alle sehen kurz gleich aus |
| Sprengmeister | legt eine Ladung mit Zeitzünder |
| Knebler | jemand darf in der nächsten Sitzung nicht reden |
| Kopfgeldjäger | kurze Abklingzeit nach dem richtigen Ziel, lange nach dem falschen |

| Für sich allein | So gewinnt man |
|---|---|
| Narr | sich rauswerfen lassen |
| Henker | das eigene Ziel zum Rauswurf bringen |
| Überlebenskünstler | am Ende noch leben |
| Einzeltäter | unter den letzten zwei sein |

Dazu kann es ein **Liebespaar** geben: Stirbt einer, stirbt auch der andere; unter den letzten drei gewinnen sie zu zweit. Alle Rollen und Werte stehen in `shared/roles.ts`. Die Bots kennen die Rollen und setzen ihre Fähigkeiten ein. Vorbild für die Art der Rollen sind Among Us und dessen Mods; Namen, Texte und Grafiken hier sind eigene.

## Regeln für den Host

**Alle Regeln** (beim Einzelspieler-Einrichten und in der Lobby) hat Reiter für Allgemeines, Rollen, Saboteure, Aufgaben und Sitzungen, beim Versteckspiel für Allgemeines, Versteckspiel, Rollen und Aufgaben.

- **Vorlagen:** Standard, Gemütlich, Hardcore, Chaos, Große Runde (15)
- **Allgemein:** Lobbygröße 4 bis 15, Lauftempo, Sichtweiten, Zeitlimit
- **Saboteure:** Anzahl, Abklingzeit, Reichweite, Schächte und Sabotage an oder aus
- **Aufgaben:** Zahl der gemeinsamen, langen und kurzen Aufgaben, wann der Aufgabenbalken sichtbar ist, sichtbare Aufgaben
- **Sitzungen:** Diskussions- und Abstimmzeit, Notfallsitzungen und deren Wartezeit, Rolle beim Rauswurf zeigen, anonyme Stimmen
- **Versteckspiel:** Rundenlänge, Vorsprung, Schlussjagd, Tempo des Suchers, Wartezeit nach dem Fangen, Ortungssignale, Gefahrenanzeige, Schacht-Verstecke

Gäste sehen die wichtigsten Regeln in der Lobby.

## Deine Figur

Über „Deine Figur“ (Startbildschirm, Einzelspieler oder Lobby) wählst du Anzugfarbe, Muster, Kleidung, Kopfbedeckung und Extras; „Zufall“ würfelt ein Outfit. Andere Mitspieler sehen es, Bots tragen zufällige Sachen. Alle Teile sind selbst gezeichnet (`client/render/outfits.ts`). Neue Teile gehören ans Ende der Listen in `shared/looks.ts`, sonst verschieben sich gespeicherte Outfits.

## 2D-Modus und 3D-Modus

Wer die Runde erstellt, legt unter **Ansicht** fest, wie gespielt wird: im Einzelspieler beim Einrichten, online und im WLAN als Host in der Lobby. „Sofort spielen“ nimmt deine letzte Wahl aus dem Einzelspieler.

| | 2D, Rundumsicht (Voreinstellung) | 3D, Lichtkegel |
|---|---|---|
| Jede Runde beginnt | von oben | in der Ich-Perspektive |
| Sichtfeld der Lebenden | rundum | nur ein Kegel in Blickrichtung (rund 100°), dazu wer direkt neben dir steht |
| Radar in der Ich-Perspektive | alle Figuren in Sichtweite, auch hinter dir | nur, was in deinem Kegel liegt |

Die Ansicht wechseln darf in beiden Modi jeder für sich, mit dem **Augen-Knopf** oben rechts, der Taste **C** oder im Spielmenü. Am Sichtfeld ändert das nichts: Im 3D-Modus siehst du auch von oben nur deinen Lichtkegel. Das prüft der Server, er schickt dir nur Figuren, die in deinem Kegel stehen. Geister sehen rundum, ebenso wer in einem Lüftungsschacht sitzt. Die Bots spielen nach denselben Regeln, schauen sich beim Laufen um und drehen sich an der Konsole zu ihrer Arbeit.

| | Umsehen in der Ich-Perspektive | Lichtkegel von oben lenken (3D-Modus) |
|---|---|---|
| Handy/Tablet | rechts wischen | Laufrichtung, oder rechts den Daumen aufsetzen und ziehen |
| PC | Maus (ins Bild klicken, **Esc** gibt den Zeiger frei), Pfeil links/rechts | Maus, ohne Mausbewegung die Laufrichtung |

In Bot-Partien gewinnt die Crew im 3D-Modus zu zehnt und zu zwölft deutlich öfter als im 2D-Modus (rund 10 bis 20 Prozentpunkte). Wie es sich unter Menschen verhält, ist nicht erprobt.

Die 3D-Grafik läuft mit [three.js](https://threejs.org) (WebGL 2): Schatten, Lampen und räumlich gebaute Figuren und Einrichtung (`client/render/three/`). Sie wird erst gestartet, wenn man sie benutzt. Ohne WebGL bleibt es bei der Ansicht von oben.

## Android-App

Die App enthält das komplette Spiel. Einzelspieler und WLAN-Spiel gehen ohne Internet, online spielt sie auf demselben Server wie die Website. Ab Android 7.

**Installieren:** `airlock-alibi.apk` auf dem Handy herunterladen und antippen. Android fragt einmal, ob Apps aus dieser Quelle installiert werden dürfen.

**Im WLAN spielen:**
1. In der App **Mehrspieler → WLAN → Lobby starten**.
2. **Einladen** zeigt einen QR-Code und eine Adresse wie `192.168.0.12:8765`.
3. Andere im selben WLAN (oder im Hotspot deines Handys) scannen den Code oder öffnen die Adresse im Browser. Dafür brauchen sie keine App, iPhone und PC gehen auch.
4. Wer die App hat, gibt die Adresse unter **Mehrspieler → WLAN** ein und tippt **Verbinden**.

Das Handy des Hosts ist dabei der Server. **Die App muss im Vordergrund bleiben**, sonst hält Android das Spiel an. Verlässt der Host die Lobby, endet sie für alle. Manche Gäste-WLANs verbieten Verbindungen zwischen Geräten, dann hilft der Hotspot. Die Verbindung im WLAN ist unverschlüsselt.

**Einladungen aus der App zur Website:** Trag deine Adresse in `public/config.js` bei `site` ein. Sonst verschickt **Einladen** bei Online-Lobbys nur den Raumcode.

## Updates

Auf dem Startbildschirm steht unten die **Versionsnummer**. Ein Tipp darauf sucht nach Updates.

**Webseite.** Sie vergleicht sich beim Start mit der `version.json` auf ihrem Webspace. Liegt dort eine neuere Version, lädt sie sich selbst neu oder zeigt den Knopf **Auf 1.1.N aktualisieren**. Alte Dateien aus dem Zwischenspeicher des Browsers werden dabei umgangen. Neue Versionen auf den Webspace bringen kann die Webseite nicht selbst: Dafür lädst du weiterhin die Dateien hoch. Ist GitHub schon weiter als dein Webspace, sagt sie dir das beim Tipp auf die Versionsnummer.

**Android-App.** Sie fragt bei GitHub nach dem neuesten Release. Beim Tipp auf den Knopf lädt sie `airlock-alibi-web.zip` und startet damit neu, **ohne eine neue APK zu installieren**. Startet die neue Version nicht richtig, nimmt die App beim nächsten Öffnen wieder die mitgelieferte. Nur wenn sich am Android-Teil selbst etwas Nötiges geändert hat, erscheint **Neue App herunterladen**.

Die App führt dabei Code aus den Releases dieses Repositorys aus, geladen über HTTPS, ohne eigene Signaturprüfung. Wer Releases veröffentlichen darf, bestimmt also, was in der App läuft. Wer das Projekt unter eigenem Namen veröffentlicht, muss die GitHub-Adressen in `client/update.ts` und `Updater.java` ändern.

## Bauen mit GitHub Actions

`.github/workflows/build.yml` läuft bei jedem Push auf `main`: Tests, Website, APK und am Ende ein neues Release. Bei Pull Requests wird nur getestet und gebaut. Unter **Actions → Build → Run workflow** lässt er sich auch von Hand starten.

**Einmal einrichten: fester Signaturschlüssel.** Ohne ihn bekommt jede APK eine neue Wegwerf-Signatur, und du müsstest die alte App deinstallieren, wann immer du eine neue APK installierst (Einstellungen und Name gehen dabei verloren). Spielupdates brauchen keine neue APK, siehe [Updates](#updates). Schlüssel erzeugen, falls du noch keinen hast:

```bash
keytool -genkeypair -keystore airlock.keystore -alias airlock -keyalg RSA -keysize 2048 -validity 10000
base64 -w0 airlock.keystore   # macOS: base64 -i airlock.keystore
```

Dann im Repository unter **Settings → Secrets and variables → Actions → New repository secret**:

| Name | Inhalt |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | die Ausgabe von `base64` |
| `ANDROID_KEYSTORE_PASSWORD` | das Passwort des Schlüssels |

Der Schlüssel gehört **nicht** ins Repository. Bewahre Datei und Passwort gut auf.

**Selbst bauen:** Mit JDK 17, Android-SDK (`ANDROID_HOME` gesetzt) und Gradle 8.14: `npm run build:apk`. Oder den Ordner `android/` in Android Studio öffnen, nachdem `npm run build` gelaufen ist.

## 1. Verwendete Technik

| Teil | Technik |
|---|---|
| Spiel | TypeScript, HTML5 Canvas 2D, three.js (WebGL) für die Ich-Perspektive, DOM für die Menüs |
| Ton | WebAudio; alles wird live erzeugt: 17 Musikstücke, eine Klangkulisse je Raum und für die Flure, Effekte |
| Bauen | esbuild |
| Mehrspieler | Cloudflare Worker mit einem Durable Object pro Lobby, WebSockets |
| Android-App | WebView mit dem Spiel, dazu ein kleiner eigener Server in Java für das WLAN, ohne fremde Bibliotheken |
| Bots | eigene Logik ohne externe KI-Dienste |

## 2. Warum diese Wahl

- **Kein Spiel-Framework:** 2D-Grafik, Sichtfeld-Schatten und Berührungssteuerung gehen direkt mit Canvas, das lädt schnell (wenige hundert KB). Nur die Ich-Perspektive nutzt die Grafikbibliothek three.js; sie ist eine eigene Datei von rund 650 KB.
- **Ein gemeinsamer Spielkern:** `shared/` enthält Regeln und Bot-KI. Im Einzelspieler läuft er im Browser, im Mehrspieler unverändert auf dem Server. Bots verhalten sich deshalb in beiden Modi gleich.
- **Durable Objects:** Sie brauchen keinen eigenen Server, halten den Spielstand im Arbeitsspeicher und sind im Free-Tarif nutzbar.
- **Statisches Frontend:** `dist/` besteht nur aus Dateien und läuft auf jedem Webspace, auch ohne PHP oder Datenbank.

Die Spieldateien enthalten keine fremden Grafiken oder Sounds. Fremde Bestandteile sind three.js (MIT), qrcode-generator (MIT) und die Schriften Oxanium und Atkinson Hyperlegible (SIL Open Font License); alles liegt lokal bei, die Lizenztexte stehen in `dist/licenses.txt`.

## 3. Auf Lima-City (oder anderen Webspace) hochladen

1. Im Lima-City-Konto einen Webspace anlegen und einen FTP-Zugang erstellen.
2. Für die Domain bzw. Subdomain **HTTPS** aktivieren (Let's Encrypt, kostenlos).
3. Mit einem FTP-Programm (z. B. FileZilla) den **Inhalt** von `dist/` in das Webverzeichnis kopieren. `index.html` muss direkt dort liegen, der Ordner `fonts/` daneben. Ein Unterordner wie `/spiel/` geht auch.
4. Die Adresse im Browser öffnen.

Nach einer neuen Version einfach alle Dateien erneut hochladen; einige Dateinamen ändern sich mit jedem Stand (z. B. `fps-….js`), die alten kannst du löschen. Nach dem ersten Besuch funktioniert der Einzelspieler auch ohne Internet (nur über HTTPS).

## 4. Mehrspieler-Server einrichten

Du brauchst einmalig:
- ein kostenloses [Cloudflare-Konto](https://dash.cloudflare.com/sign-up),
- [Node.js](https://nodejs.org) ab Version 22.19 auf deinem Rechner.

Im Projektordner:

```bash
npm install
npx wrangler login
```

## 5. Auf Cloudflare veröffentlichen

```bash
npm run deploy:server
```

Beim ersten Mal fragt Cloudflare eventuell nach einer `workers.dev`-Subdomain. Am Ende steht die Adresse da, etwa:

```
https://airlock-alibi.deinname.workers.dev
```

Öffnest du sie im Browser, erscheint „Space Intrigues multiplayer server is running.“

In `config.js` steht bereits deine Adresse, **ohne** `https://`:

```js
window.AIRLOCK_CONFIG = {
  server: 'airlock-alibi.airlock-alibi.workers.dev',
  site: '',
};
```

Spieler müssen deshalb nichts eintragen. Ändert sich die Adresse, passt du `config.js` auf dem Webspace an (bzw. `public/config.js` und baust neu). Unter **Einstellungen → Erweitert** kann man im eigenen Browser auch eine andere eintragen.

## 6. Variablen

Es gibt nur eine, in `wrangler.toml`:

| Variable | Bedeutung |
|---|---|
| `ALLOWED_ORIGINS` | Webseiten, die sich verbinden dürfen, durch Komma getrennt, z. B. `"https://meinname.lima-city.de"`. Leer = alle. Soll die Android-App online mitspielen, gehört `http://127.0.0.1:8765` dazu. |

Empfehlung: nach dem Testen deine Adresse eintragen und neu veröffentlichen, damit fremde Seiten dein Kontingent nicht nutzen. Das ist kein vollständiger Schutz, denn Programme außerhalb eines Browsers können diese Angabe fälschen. Passwörter oder API-Schlüssel braucht das Spiel nicht.

## 7. Spiel starten

Webadresse öffnen und **Sofort spielen** wählen. Zum lokalen Ausprobieren:

```bash
npm run build        # erzeugt dist/
npm run dev:web      # http://localhost:8080
npm run dev:server   # zweites Terminal: Mehrspieler auf localhost:8787
```

Beim lokalen Testen trägst du unter **Einstellungen → Erweitert** `localhost:8787` ein, sonst verbindet sich das Spiel mit dem echten Server.

## 8. Lobby erstellen und beitreten

**Öffentlich (für alle sichtbar):**
1. **Mehrspieler** öffnen. Name und Farbe änderst du oben rechts.
2. **Lobby erstellen → Öffentlich.** Sie erscheint bei allen in der Liste „Öffentliche Lobbys“.
3. Andere treten in der Liste bei oder drücken **Schnell beitreten**. Das nimmt eine offene Lobby, bevorzugt in deiner Sprache, und erstellt sonst eine neue.

**Privat (nur mit Code oder Link):**
1. **Lobby erstellen → Privat.** Du siehst einen Raumcode aus 5 Buchstaben.
2. **Einladen** oben in der Lobby kopiert einen Link. Freunde öffnen ihn oder geben den Code ein.

Der Host stellt die Regeln und die Lobbygröße (bis 15) ein und startet, sobald mindestens 4 Plätze belegt sind. Er kann eine Lobby jederzeit zwischen privat und öffentlich umschalten.

**Umgang mit Fremden:** Der Chat ist nicht moderiert.
- Im Meeting kannst du einzelne Mitspieler mit 🔊 stummschalten (nur für dich).
- Der Host kann Spieler mit ✕ aus der Lobby entfernen. In öffentlichen Lobbys bleibt deren IP-Adresse für diese Lobby gesperrt. Sie wird nur im Arbeitsspeicher gehalten.
- In der Liste stehen Name und Farbe des Hosts, Sprache, Spielerzahl, Zustand und Raumcode. Die Liste zeigt höchstens 40 Lobbys.

Verhalten bei Problemen:
- **Seite neu geladen oder kurz offline:** Du kommst auf deinen Platz zurück (im selben Tab).
- **Länger weg:** Nach 6 Sekunden übernimmt ein Bot deine Figur, bis du wiederkommst (abschaltbar, dann wird der Spieler nach 45 Sekunden entfernt).
- **Host geht:** Ein anderer Mensch wird Host.
- **Niemand mehr verbunden:** Die Partie endet nach 90 Sekunden.
- Einer laufenden Partie kann niemand neu beitreten.

## 9. Bots einstellen

- **Einzelspieler:** Anzahl (3 bis 14), Schwierigkeit, Zahl der Saboteure und deine Wunschrolle.
- **Mehrspieler:** Der Host nutzt **+ Bot** oder **Mit Bots füllen** und entfernt Bots mit ✕. Menschen und Bots sind in der Liste gekennzeichnet. Ist die Lobby voll, ersetzt ein beitretender Mensch einen Bot.
- Höchstzahl an Saboteuren: 1 bis 5 Teilnehmer, 2 ab 6, 3 ab 9.

Die Bots laufen absichtlich nicht perfekt: Sie weichen von der Ideallinie ab, zögern kurz, reagieren als Verfolger verzögert und flüchten nicht immer auf dem besten Weg. Auf „Leicht“ ist das deutlich zu merken, auf „Schwer“ kaum.

Jeder Bot hat eine Persönlichkeit (z. B. ruhig, logisch, nervös, manipulativ), merkt sich, was er gesehen hat, führt Verdachtswerte und spricht in Sitzungen. Er versteht Chatnachrichten auf Deutsch und Englisch über Stichwörter: wen du beschuldigst, wo du warst, was du gesehen haben willst. Es ist kein Sprachmodell, freie oder ironische Sätze versteht er oft nicht.

## 10. Steuerung am PC

| Taste | Aktion |
|---|---|
| WASD / Pfeiltasten | Laufen |
| E / Leertaste | Benutzen (Aufgabe, Reparatur, Notfallknopf) |
| Q | Ausschalten (Saboteur) bzw. Fangen (Sucher) |
| R | Leiche melden |
| V | Lüftungsschacht (Saboteur) bzw. Verstecken (Versteckspiel) |
| F | Sabotage (Saboteur) |
| G | Fähigkeit deiner Rolle |
| Tab / M | Karte |
| C | Ansicht wechseln (von oben / Ich-Perspektive) |
| Maus | Lichtkegel lenken (3D-Modus) |
| Escape | Menü (Lautstärke für Musik, Effekte und Raumklänge, Vollbild) |

Alle Musikstücke und Raumklänge kannst du im Titelbild unter **Jukebox** anhören.

Im Schacht wählst du das Ziel über die Knöpfe unten. Wer ausgeschaltet wurde, spielt als Geist weiter und kann im Einzelspieler vorspulen.

## 11. Steuerung auf Handy und Tablet

- Am besten im **Querformat**. Im Hochformat erscheint ein Hinweis, den man übergehen kann.
- Auf der linken Hälfte ziehen zum Laufen. In der Ich-Perspektive rechts wischen zum Umsehen; im 3D-Modus von oben rechts ziehen, um den Lichtkegel zu lenken.
- Rechts die Knöpfe für Benutzen, Melden, Ausschalten, Schacht, Sabotage und die Fähigkeit deiner Rolle.
- Alle Minispiele funktionieren mit dem Finger.

## 12. Grenzen und externe Abhängigkeiten

**Extern nötig:** ein Webspace, und nur für den Online-Mehrspieler ein Cloudflare-Konto. Das WLAN-Spiel der App braucht beides nicht.

**Kostenloser Cloudflare-Tarif** (Stand 22.12.2026, [Preisübersicht](https://developers.cloudflare.com/durable-objects/platform/pricing/), bitte selbst prüfen):

- 100.000 Anfragen pro Tag. Eingehende WebSocket-Nachrichten zählen 20:1, ausgehende nicht.
- 13.000 GB-Sekunden Laufzeit pro Tag, das sind rund 28 Stunden aktive Lobby-Zeit.
- Ist ein Limit erreicht, schlägt der Mehrspieler bis 00:00 UTC fehl.

Grob geschätzt (nicht auf Cloudflare gemessen) reicht das bei 9 Menschen, die viel laufen, für etwa **6 Stunden Spielzeit pro Tag**, bei 4 Menschen für etwa 14 Stunden, bei 14 Menschen nur noch für etwa 4 Stunden. Für eine private Runde ist das reichlich, für eine öffentliche Seite nicht.

**Die öffentliche Liste kostet auch Kontingent:** Wer den Mehrspieler-Bildschirm offen hat, fragt alle 6 Sekunden nach (rund 100 Anfragen in 10 Minuten; danach und bei verstecktem Tab hört die Abfrage auf). Jede öffentliche Lobby meldet sich zusätzlich alle 30 Sekunden. Bei vielen Besuchern ist das Tageslimit entsprechend früher erreicht.

**Datenverbrauch:** Im lokalen Test rund 25 bis 30 KB pro Sekunde und Spieler, also grob 90 bis 110 MB pro Stunde; in vollen Lobbys kann es mehr sein. Im Mobilfunk beachten.

**Weitere Grenzen:**
- Eine Karte (Meridian Station). Mit 15 Figuren wird es darin eng.
- Die Balance der Rollen ist nur mit Bots geprüft, nicht mit Menschen. Manche Kombinationen begünstigen eine Seite; zu zehnt mit 2 Saboteuren gewinnt die Crew in Bot-Partien auch ohne Rollen meistens.
- Bots werfen ohne Hinweise niemanden raus, viele Sitzungen enden deshalb ohne Ergebnis. In Bot-Partien traf nur etwa jeder zweite Rauswurf wirklich einen Saboteur.
- Der Server prüft Bewegung, Reichweiten, Abklingzeiten und Sichtbarkeit. Er schickt nur Positionen, die du sehen darfst. Ob ein Minispiel wirklich gelöst wurde, meldet der Browser; der Server prüft nur Ort und Mindestablauf. Unter Freunden reicht das, gegen entschlossene Schummler nicht.
- Keine Konten, kein Sprachchat, keine Chat-Filter, keine Meldefunktion. Eine wirklich öffentliche Seite bräuchte das eher als eine Runde unter Freunden.
- Raumcodes sind kein Passwort: Wer den Code kennt, kann beitreten.
- Die IP-Sperre lässt sich mit einem anderen Netz umgehen.
- Wird der Worker neu veröffentlicht oder von Cloudflare neu gestartet, gehen laufende Partien verloren.

**Was getestet wurde:** automatische Bot-Partien ohne Grafik (beide Modi, mit und ohne Rollen, bis 15 Figuren), Einzelprüfungen der Rollen, alle Minispiele per simulierter Eingabe, öffentliche Lobby-Liste, Pegel aller Musikstücke und Raumklänge (gerechnet, nicht angehört), Chromium in Desktop-, Handy- und Tabletgröße, Mehrspieler mit simulierten Spielern gegen den lokalen Cloudflare-Emulator (`wrangler dev`). Das WLAN-Spiel läuft als Test mit dem Java-Server der App auf einem PC und Chromium an Stelle der App.

Die Ich-Perspektive wurde in Chromium mit Software-Grafik geprüft, also ohne Aussage darüber, wie flüssig sie auf deinem Handy läuft. Der erste Start der 3D-Ansicht kann ein paar Sekunden dauern. Ruckelt sie, hilft **Einstellungen → Grafik → Niedrig**.

**Nicht getestet:** die APK auf einem echten Android-Gerät oder Emulator, das Spielen über deinen echten Cloudflare-Server, eine Veröffentlichung auf Lima-City, Firefox, Safari, echte Handys und das Spiel mit echten Menschen. Spielbalance und Klang solltest du selbst beurteilen.

## Projektaufbau

```
client/    Oberfläche, Grafik, Ton, Minispiele
shared/    Spielregeln, Rollen, Karte, Wegfindung, Bot-KI, Netzwerkprotokoll
worker/    Mehrspieler-Server
public/    HTML, config.js, Icon, Manifest, Service Worker
android/   Android-App (Gradle-Projekt) und WLAN-Server
dist/      fertige Dateien zum Hochladen
tests/     Simulation, Rollen-, Minispiel-, Mehrspieler- und WLAN-Tests
tools/     Build- und Testskripte
```

Tests: `npm run typecheck`, `npm test` (Bot-Partien), `npm run test:minigames`, `npm run test:audio`, `npm run test:multiplayer` (mit laufendem `dev:server`), `npm run test:lan` (braucht ein JDK), `npm run test:ui` (prüft alle Menüs in Handy- und Desktopgröße auf verdeckte oder unsichtbare Knöpfe).
