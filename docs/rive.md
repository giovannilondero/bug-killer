# Rive in Bug Killer

Valutazione del 16 dicembre 2026 sul codice di base `625cea1`. [Riferimenti tecnici e licenze](rive-fonti.md) · [Misure dirette](rive/diretto.json) · [Misure ibride](rive/risultati.json) · [Replay](../bench/rive/demo.ts)

## Glacier nel gioco completo

[Gioca](http://127.0.0.1:5199/?lang=it) · [Tutti gli sprint](http://127.0.0.1:5199/?lang=it&tutti) · [Gioca con Pixi](http://127.0.0.1:5199/?lang=it&renderer=pixi) · [36 misure](rive/gioco.json)

**A 3.000 bug Glacier aggiunge 0,6 ms di disegno al prototipo.** Il tempo mediano scende del 62% rispetto a Pixi. A 60 insetti Glacier e Pixi impiegano lo stesso tempo. Il prezzo di Glacier si vede all’avvio. Con 60 bug la preparazione impiega circa 2,40 s, inclusi 2,27 s di introduzione Rive, contro 0,13 s per Pixi. Sono misure locali a cache del browser fredda.

| Bug | Prototipo Rive | Glacier | Pixi | P95 Glacier | P95 Pixi | Intervallo p95 Glacier | Intervallo p95 Pixi |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 60 | 1,0 | 1,3 | 1,3 | 2,4 | 2,9 | 17,1 | 17,4 |
| 300 | 1,5 | 1,9 | 2,6 | 3,1 | 3,9 | 11,8 | 17,2 |
| 1.000 | 3,2 | 3,5 | 7,2 | 4,1 | 10,6 | 6,9 | 17,6 |
| 3.000 | 6,8 | 7,4 | 19,7 | 8,1 | 23,0 | 13,0 | 34,3 |

Tutti i tempi sono in millisecondi. Le prime tre colonne dopo il numero di bug riportano le mediane di `draw`. Per ciascuna statistica si prende la mediana delle tre prove con ordine ruotato, 60 fotogrammi di riscaldamento e 90 misurati. Apple M1, Chromium 159, WebGL2 su Metal, 1280 × 720, DPR 2. Il [banco](../bench/bench.ts) anima gli stessi bug, 40 colpi e GLC-37 in una scena sintetica derivata da Endless. Il prototipo semplifica HUD ed effetti. Il tempo di disegno esclude la simulazione e parte del lavoro asincrono della GPU. La frequenza osservata è variata fra 60 e 160 Hz durante la serie. A 3.000 bug Glacier ha registrato zero intervalli sopra 25 ms su 270, Pixi 95. Questi risultati non prevedono la fluidità su un telefono o con tutti i boss simultanei.

### Movimento in partita

Le misure sopra precedono la correzione del movimento. Il banco sposta direttamente le entità a ogni fotogramma, quindi non intercetta i fotogrammi fra due aggiornamenti della simulazione a 60 Hz. In solitaria ora si interpolano le posizioni fra gli ultimi due stati usando la frazione di tempo residua del ciclo di gioco. La posizione disegnata può restare indietro di un passo (16,7 ms). Mira, danni, comparsa e rimozione delle entità seguono lo stato più recente. In multiplayer rimangono il buffer di rete e la previsione locale.

La telecamera tiene conto dello spostamento del bersaglio durante ogni intervallo. Un primo disegno dei gruppi Rive prima del menu anticipa il costo iniziale del caricamento in GPU. Il [test di movimento](../bench/rive/check-motion.ts) pilota il ciclo reale di gioco con tempi controllati a 60, 90, 120 e 144 Hz. Verifica velocità e direzione dopo i cambi di input. I tempi controllati verificano le posizioni, non la frequenza effettiva del display.

### Colori dei livelli

Le [undici palette](../src/host/palette.ts) definiscono la tinta del pavimento, il colore della giacca e la rotazione della tonalità della copertina nel menu. In Rive il [modello Palette](../bench/rive/glacier/palette.rml) alimenta sia la tavola DeckLight sia le sfumature del pilota in [Player](../bench/rive/glacier/crew.rml). Il gioco [aggiorna i colori](../src/host/rive/palette.ts) al cambio di livello. La tavola DeckLight applica la tinta sopra il pavimento e prima degli attori. Le frecce e le luci di allineamento riprendono la giacca. Glacier conserva il suo pavimento originale. In multiplayer gli anelli e i nomi mantengono i colori della squadra.

### Componenti e verifiche

- Il [menu](../src/main.ts) usa HTML e [CSS](../src/glacier.css), con copertina illustrata, ritratti, campagna, Endless e bonus. Le regole, i salvataggi e il protocollo multiplayer restano quelli del progetto.
- [Rive WebGL2](../src/host/glacier.ts) gestisce fondo, piloti, insetti, ticket, colpi base, gocce e GLC-37. Il mondo e il [primo piano Canvas 2D](../src/host/render.ts) condividono la telecamera. Il secondo disegna [HUD](../src/host/glacier-hud.ts), [altri sette boss](../src/host/glacier-boss.ts), [pareti e potenziamenti](../src/host/glacier-props.ts), indicatori ed effetti. Pixi si carica solo se richiesto o se Glacier non si avvia e WebGL è disponibile. Senza WebGL si passa a Canvas 2D.
- La partita prepara 226 codici del backlog in una texture da 1024 × 1488, circa 5,8 MiB per copia RGBA8. Il banco usa i codici dello scenario. Il test di confronto copre 3.000 maschere di testo. I ticket fuori atlante usano i singoli glifi.
- [La verifica automatica](../bench/rive/check-game.ts) avvia gli otto sprint, Endless e i due bonus. Controlla lingue, blocchi iniziali, selezione hardcore, pausa, lobby e partita a due in Cubicles, touch emulato e 17 scene salvate con tutti i boss. La verifica riguarda avvio e rendering. Non completa ogni livello e non misura dispositivi mobili fisici.

Con `pnpm dev` in esecuzione sulla porta 5199 e Chromium di Playwright installato, eseguire i comandi seguenti. Per un’altra porta impostare `BENCH_URL` con il percorso completo terminante in `/bench/`. Per usare un altro Chromium impostare `CHROMIUM_PATH`.

```sh
node bench/rive/check-tickets.ts
node bench/rive/check-motion.ts
node bench/rive/check-game.ts /tmp/bug-qa
node bench/rive/run.ts /tmp/bug-bench 150 3 game
```

Le sezioni successive documentano gli esperimenti precedenti, dal più recente. Ciascuna serie ha una propria sessione di misura.

## Un’istanza per ticket in Rive

[Gioca a Glacier con i ticket raggruppati](http://127.0.0.1:5199/bench/rive/play.html?tickets&waves&lang=it) · [Confronta il testo con lo zoom su GLC-11](http://127.0.0.1:5199/bench/rive/?tickets&lang=it) · [Dati delle 36 prove](rive/tickets.json)

**Con 3.000 bug la mediana del disegno scende da 15,0 a 7,8 ms (−48%).** Il controllo senza testo impiega 6,4 ms. Per differenza, il costo marginale stimato delle etichette scende da 8,6 a 1,4 ms (−84%). La stima include la diversa dimensione della texture e il lavoro di preparazione dei comandi. L’avvio netto costa circa 131 ms in più con 3.000 codici. A 60 insetti il risparmio è di soli 0,4 ms e varia tra ripetizioni. La prima ondata di Glacier ha appena quattro bug. La demo permette di confrontare le due modalità. Il gioco completo usa i ticket raggruppati.

All’avvio [il caricatore](../src/host/rive/tickets.ts) crea una sola immagine dai pixel dei caratteri originali. Nel gioco usa il backlog del livello, nel banco i codici dello scenario. Ogni codice distinto occupa una cella di 128 × 16 pixel. La preparazione usa un canvas fuori schermo che viene svuotato dopo la codifica PNG. Il runtime WebGL2 di Rive riceve l’immagine con un caricatore personalizzato e disegna la scena su un solo canvas. La CLI ha firmato lo [script Luau](../bench/rive/instanced/sprites.luau) aggiornato. Il file esportato è già nel progetto.

Il ticket conserva posizione, larghezza e ordine rispetto agli altri elementi del gioco. Cambia il campionamento dei bordi del testo. Il buffer invia un record di 10 byte con centro, indice e lunghezza. Con 3.000 bug le istanze nel gruppo principale scendono da 33.350 a 11.000, con 223.500 byte in meno per fotogramma. Non cambia il numero di chiamate di disegno di quel gruppo. I codici assenti all’avvio, più lunghi di 10 caratteri o oltre la capacità di 6.144 voci continuano a usare i singoli glifi dell’alfabeto originale.

**Costo in memoria.** L’immagine con 3.000 codici passa da 1024 × 1024 a 2048 × 4032, da 4 a 31,5 MiB calcolati per una copia RGBA8 senza mipmap. Questa stima esclude i buffer temporanei, eventuali copie aggiuntive e il resto della scena. Con i nove ticket del backlog di Glacier l’immagine misura 1024 × 1056, pari a 4,125 MiB per copia.

### Confronto delle tre modalità

Apple M1, Chromium 159, WebGL2 su Metal, 1280 × 720, DPR 2. Ogni combinazione ha tre prove in ordine ruotato da 150 fotogrammi, con 60 di riscaldamento e 90 misurati. Le celle mostrano le mediane delle statistiche delle tre prove in millisecondi. L’avvio netto sottrae l’introduzione Rive da ciascuna prova. Le prime tre colonne numeriche misurano la durata mediana del disegno. La variante senza testo serve come controllo e rimuove solo le etichette degli insetti. Il cronometro esclude la simulazione e parte del lavoro asincrono della GPU.

| Bug | Caratteri | Ticket | Senza testo | P95 caratteri | P95 ticket | Intervallo p95 ticket | Avvio netto caratteri | Avvio netto ticket |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 60 | 2,3 | 1,9 | 1,9 | 2,7 | 2,4 | 17,4 | 119,8 | 142,8 |
| 300 | 3,5 | 3,0 | 2,8 | 4,5 | 3,4 | 17,6 | 118,4 | 152,1 |
| 1.000 | 6,4 | 4,2 | 3,7 | 6,7 | 4,9 | 17,4 | 120,2 | 180,1 |
| 3.000 | 15,0 | 7,8 | 6,4 | 15,4 | 8,3 | 17,4 | 121,3 | 252,4 |

Il [controllo delle etichette](../bench/rive/check-tickets.ts) ha confrontato 3.000 codici distinti di 7–9 caratteri disegnati dal runtime Rive. A scala 1,6 ogni glifo occupa 12 × 14 pixel. Per ciascun codice il controllo confronta la presenza di inchiostro in una griglia di 60 × 7 punti con il disegno per carattere, con soglia alfa 127. Nessun codice vuoto o punto discordante. Questo verifica la forma delle lettere a quella scala. Lo zoom del replay permette di valutare il filtraggio durante il movimento.

Con il server Vite attivo sulla porta 5199 e Chromium configurato come sotto, i comandi seguenti ripetono il controllo visivo automatico e le misure.

```sh
node bench/rive/check-tickets.ts
node bench/rive/run.ts /tmp/glacier-tickets 150 3 tickets
```

## Glacier con instancing GPU in Rive

[Gioca dalle ondate](http://127.0.0.1:5199/bench/rive/play.html?instanced&waves&lang=it) · [Vai al boss](http://127.0.0.1:5199/bench/rive/play.html?instanced&lang=it) · [Confronta le due versioni Rive](http://127.0.0.1:5199/bench/rive/?instanced&lang=it). I link assumono il server di sviluppo sulla porta 5199. Per provare il gioco sono già inclusi tutti i file firmati. Il replay usa sei secondi della prima ondata con seed 3. Lo zoom segue GLC-11 in entrambe le immagini.

**Come funziona.** Nella nuova variante un solo canvas Rive WebGL2 disegna la scena. La simulazione resta in TypeScript. Giocatore, boss con macchina a stati, scudo e HUD principale restano vettoriali. [Lo script di preparazione](../bench/rive/bake-cli.ts) usa le tavole originali per creare un pavimento WebP a 2700 × 1800 e un atlante PNG a 1024 × 1024. Il file [swarm.riv](../bench/rive/swarm.riv) pesava 873.427 byte in questa serie di prove e pesa 874.032 byte dopo l’aggiunta del supporto ai ticket raggruppati.

Il [renderer](../src/host/rive/batch.ts) raccoglie insetti, anelli, gocce, barre e singoli caratteri dei ticket. Tre gruppi separati servono per colpi, particelle e minimappa, così i livelli rimangono nel giusto ordine. Ogni gruppo attivo riceve una stringa tramite data binding. Lo [script Luau firmato](../bench/rive/instanced/sprites.luau) aggiorna un buffer di istanze e chiama `drawImageMeshInstanced`. Il renderer confronta il numero di elementi dichiarati dallo script con quello inviato. In una verifica distinta dal benchmark, intercettando `drawElementsInstanced` su WebGL2 con 3.000 bug, ho osservato una chiamata da 33.350 istanze per il gruppo principale e una da 3.000 per i punti della minimappa. Le altre parti della scena richiedono ulteriori chiamate.

**Compromessi visivi.** Il ciclo Scuttle di mezzo secondo è campionato in 12 pose, con movimento della posizione a ogni fotogramma. Il [formato dei comandi](../src/host/rive/commands.ts) occupa 10 byte per elemento e arrotonda posizione a 0,25 unità, dimensione a 1/32 e rotazione a 3,75°. Ingrandendo si vede il filtro dell'atlante sui caratteri piccoli e sulle zampe. I ticket conservano il codice completo. L'atlante copre le lettere maiuscole ASCII, le cifre, il trattino, il punto e la barra.

### Misure sullo stesso M1

[24 prove Rive](rive/instancing.json) e [12 prove Pixi](rive/pixi-scale.json) con Chromium 159, ANGLE Metal, finestra 1280 × 720, DPR 2. Tre ripetizioni per riga, 120 fotogrammi ciascuna di cui 60 di riscaldamento. Ogni valore è la mediana delle tre statistiche, salvo l'ultima colonna che somma i conteggi. Le due versioni Rive alternano l'ordine. Pixi gira in una serie separata con gli stessi parametri e la grafica del gioco, inclusi effetti e indicatori aggiuntivi. Il rapporto fra le versioni Rive misura tutte le modifiche insieme, compresa la cache del pavimento.

| Bug | Renderer | Draw ms | Draw p95 ms | FPS | Intervallo p95 ms | Avvio ms | Oltre 25 ms su 180 |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 60 | Rive vettoriale | 5,1 | 5,7 | 60,0 | 17,6 | 2393,8 | 0 |
| 60 | Rive con istanze | 1,7 | 2,5 | 60,0 | 17,5 | 2385,9 | 0 |
| 60 | Pixi del gioco | 1,6 | 2,3 | 60,0 | 17,6 | 34,6 | 0 |
| 300 | Rive vettoriale | 21,7 | 26,5 | 44,4 | 33,9 | 2369,9 | 70 |
| 300 | Rive con istanze | 3,2 | 3,8 | 60,0 | 17,6 | 2380,0 | 0 |
| 300 | Pixi del gioco | 3,1 | 4,0 | 60,0 | 17,6 | 33,8 | 0 |
| 1.000 | Rive vettoriale | 72,5 | 82,9 | 13,4 | 84,3 | 2361,5 | 180 |
| 1.000 | Rive con istanze | 6,4 | 6,7 | 60,1 | 17,6 | 2389,7 | 0 |
| 1.000 | Pixi del gioco | 6,7 | 8,6 | 60,0 | 17,6 | 34,6 | 0 |
| 3.000 | Rive vettoriale | 245,2 | 269,8 | 4,1 | 267,5 | 2360,3 | 180 |
| 3.000 | Rive con istanze | 15,6 | 16,0 | 60,0 | 17,6 | 2390,1 | 0 |
| 3.000 | Pixi del gioco | 20,1 | 27,4 | 41,9 | 34,2 | 33,2 | 75 |

Rispetto a Glacier interamente vettoriale, la velocità di disegno aumenta di 3,0×, 6,8×, 11,3× e 15,7×. Per arrivare a 100× a 3.000 insetti il disegno dovrebbe richiedere 2,45 ms. A 15,6 ms la finestra residua sui 16,67 ms di un fotogramma a 60 Hz è circa 1 ms. La prova con i codici raggruppati è riportata nella sezione iniziale. Con 3.000 insetti i singoli caratteri occupano 25.350 delle 33.350 istanze del gruppo principale.

Il banco muove i bug su orbite ripetibili con 40 colpi, particelle e un boss. Il cronometro del disegno esclude la simulazione e parte del lavoro asincrono della GPU. L'intervallo fra callback risente anche del display a circa 60 Hz. Il test di carico è sintetico e misura solo il desktop. Il tempo di avvio di Rive include circa 2,25 s di introduzione. Il valore p95 di ogni prova deriva da soli 60 campioni.

### Riprodurre il test

Avviare `pnpm dev --port 5199` e usare Chromium compatibile con Playwright. Se necessario, impostare `CHROMIUM_PATH` e `BENCH_URL` con l'URL completo di `/bench/`. Ogni comando produce anche immagini dei due scenari, boss e 24 insetti, su desktop e in emulazione touch.

```sh
node bench/rive/run.ts /tmp/glacier-instances 120 3 instanced
node bench/rive/run.ts /tmp/glacier-pixi 120 3 pixi-scale
```

Per rigenerare il file dopo un cambio alle tavole di Glacier, ricreare prima le immagini con il server attivo. L'esportazione richiede il login alla CLI Rive e usa il servizio Rive per compilare e firmare lo script. Il file risultante resta locale.

```sh
node bench/rive/bake-cli.ts
cd bench/rive/instanced
rive . --verify
rive inspect . --summary
rive . --publish=local --output-dir=..
```

## Glacier con la CLI ufficiale

[Gioca dalle ondate](http://127.0.0.1:5199/bench/rive/play.html?cli&waves&lang=it) · [Vai al boss](http://127.0.0.1:5199/bench/rive/play.html?cli&lang=it) · [Confronta con Pixi](http://127.0.0.1:5199/bench/rive/?cli&lang=it). Invio o clic per iniziare, WASD o frecce per muoversi, mouse per mirare e sparare, spazio per lo scatto, P per la pausa, R per ricominciare. Su touch trascinare il dito per muoversi e sparare con la mira automatica. Nel replay, **Ingrandisci boss** ritaglia entrambe le immagini intorno al medesimo punto della simulazione.

![GLC-37 in pausa. A sinistra Pixi, a destra Glacier con il nuovo progetto Rive](rive/glacier.png)

La [CLI ufficiale](https://rive.app/agents) 1.15.0 ha compilato un [progetto RML](../bench/rive/glacier/rive.yaml) di 23 tavole. I sei sorgenti coprono [boss e pinze](../bench/rive/glacier/boss.rml), [giocatore, insetto e goccia](../bench/rive/glacier/crew.rml), [pavimento](../bench/rive/glacier/floor.rml), [HUD](../bench/rive/glacier/hud.rml) e [indicatori di priorità](../bench/rive/glacier/priority.rml) e [palette](../bench/rive/glacier/palette.rml). Il disegno è originale e scritto direttamente in RML, senza generazione a pagamento. L'editor può aprire [glacier.rev](../bench/rive/glacier.rev). Il [renderer](../bench/rive/direct.ts) carica [glacier.riv](../bench/rive/glacier.riv) da 61.545 byte e riusa l'[alfabeto vettoriale](../bench/rive/labels.riv) del primo esperimento. La scena è disegnata in Rive WebGL2 su un canvas. Il confronto affiancato carica Pixi per il lato sinistro.

- **Boss.** La macchina a stati Coolant anima il corpo e le due pinze. [L'adattatore](../src/host/rive/coolant.ts) collega l'ingresso Timeout allo stato della simulazione. La clessidra inizia a ruotare 400 ms prima della transizione. In pausa, gli occhi si chiudono e la corona del nucleo cambia da ambra a verde. Il lampo bianco indica il danno. Lo scudo iniziale ha un bordo animato. Le gocce passano dietro il boss per mantenere visibile il nucleo.
- **Arena e personaggi.** Il pavimento usa un anello di calibrazione, ghiaccio sul bordo e circuiti. La tuta arancione identifica il giocatore. La priorità dei bug è nel colore dell'anello intorno al corpo. Le zampe seguono la timeline Scuttle. Il pannello centrale indica i bug da chiudere, poi vita e fase del boss. I codici dei ticket restano visibili nel test della folla.
- **Perimetro.** La variante con ondate prende il backlog di Glacier e la simulazione originale, in solitaria con seed 3. La demo rinvia missioni, chiamate e interruzioni, semplifica gli effetti e gli indicatori, non replica tutti i potenziamenti, i comandi e gli stati grafici del gioco principale. Non include salvataggi, audio o multiplayer. Il duello salta il backlog. Entrambi sono prototipi nel banco di prova. Al momento di quella prova il gioco principale usava ancora Pixi.

### Prestazioni del nuovo disegno

[18 prove](rive/cli.json) sullo stesso M1 e Chromium del banco descritto sotto. L'ordine ruota fra tre ripetizioni per 60 e 300 bug. Ogni sessione misura 180 fotogrammi dopo 60 di riscaldamento. Le statistiche sono mediane per riga. L'intervallo tra fotogrammi è sensibile al refresh del display, che nel terzo giro si è assestato intorno a 16,7 ms anche per le modalità leggere. Per questo il tempo di disegno e il numero di intervalli lunghi sono più informativi dei soli fps.

| Bug | Variante | Draw mediano ms | Draw p95 ms | Intervallo p95 ms | Intervalli oltre 25 ms su 540 | Avvio totale ms |
| ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 60 | Pixi originale | 1,3 | 1,8 | 12,6 | 0 | 38,1 |
| 60 | Rive iniziale con ID | 2,4 | 3,4 | 7,1 | 0 | 123,8 |
| 60 | Glacier CLI | 5,2 | 5,7 | 12,8 | 0 | 2.359,3 |
| 300 | Pixi originale | 2,7 | 3,7 | 13,1 | 0 | 37,5 |
| 300 | Rive iniziale con ID | 9,1 | 10,7 | 17,4 | 2 | 107,8 |
| 300 | Glacier CLI | 22,4 | 24,3 | 31,3 | 176 | 2.367,5 |

Il piano del workspace include la schermata iniziale Rive. Il tempo passato ad attendere l'avvio di Hover è registrato in `introMs` e incluso in `setupMs`. Nel test con 300 bug le mediane dell'introduzione e dell'avvio residuo sono 2.236,9 e 112,7 ms. La mediana delle differenze è calcolata per singola prova. Il costo del disegno cresce con la ricchezza della scena e il numero di attori. Le tre varianti usano gli stessi movimenti e carichi, ma grafica ed effetti diversi. I risultati non isolano la CLI come causa della differenza. Le immagini touch sono emulazioni, le prestazioni riguardano il desktop.

Ho provato anche [12 misure con pose condivise](rive/cli-shared.json) su uno schermo che in questa serie scandiva i fotogrammi a 60 Hz. La variante `direct-cli-shared` ripartisce i bug fra 12 pose vettoriali della stessa tavola, senza creare sprite. A 60 bug il p95 del disegno scende da 5,5 a 5,2 ms. A 300 il tempo mediano di disegno scende da 22,0 a 19,9 ms, ma il p95 sale da 25,1 a 42,8 ms e quello degli intervalli da 34,0 a 49,4 ms. Gli intervalli oltre 25 ms scendono da 206 a 168 su 540. Gli fps mediani sono 43,7 e 43,9. Per le folle la variante con instancing descritta sopra dà risultati migliori delle sole pose condivise.

I benchmark misurano il costo grafico di uno stress test, non il numero di insetti che compaiono contemporaneamente nello sprint Glacier. La qualità artistica e la leggibilità andrebbero valutate con giocatori reali, separatamente dalla frequenza dei fotogrammi.

### Rigenerare e verificare

I due file esportati sono inclusi. Per giocare bastano le dipendenze del progetto e `pnpm dev`. Per modificare la grafica servono la CLI e i sorgenti RML. [Comandi ufficiali](https://rive.app/docs/cli/reference/commands). Il controllo locale e le anteprime funzionano senza login. Il comando di esportazione richiede l'accesso a Rive. Il progetto è assegnato al workspace scelto per Bug Killer. Il progetto vettoriale originale di Glacier non contiene script. Il progetto separato con instancing richiede la firma dello script Luau. L'esportazione locale scrive su disco senza pubblicare una pagina o inviare un documento all'editor.

```sh
cd bench/rive/glacier
rive . --verify
rive inspect . --summary
rive . --artboard=Dispenser --advance=22 --screenshot=/tmp/dispenser.png
rive . --publish=local --output-dir=.. --rev=../glacier.rev
cd ../../..
node bench/rive/run.ts /tmp/glacier-cli 240 3 cli
node bench/rive/run.ts /tmp/glacier-shared 240 3 shared
```

## Pixi con sprite esportati da Rive

[Replay sincronizzato](http://127.0.0.1:5199/bench/rive/?lang=it&sheet) · [Duello con gli sprite](http://127.0.0.1:5199/bench/rive/play.html?lang=it&sheet) · [Gioco con il solo boss](http://127.0.0.1:5199/?lang=it&renderer=sheet-boss) · [Gioco con boss e bug comuni](http://127.0.0.1:5199/?lang=it&renderer=sheet)

![GLC-37 durante il timeout. Pixi originale a sinistra e sprite con clessidra a destra](rive/sprite.png)

Il cambiamento più utile è la clessidra. È verticale durante il flusso e orizzontale durante la pausa, rispetto al corpo del boss. Comincia a ruotare 400 ms prima della transizione. Il [codice di Pixi](../src/host/sheet.ts) orienta questo secondo sprite usando la stessa funzione della versione Rive dal vivo. La rotazione rimane continua fra le pose delle zampe e segue il tempo della partita anche se il boss rallenta. La grafica originale ha un alone più evidente e occhi rossi. Nella variante estesa i bug comuni perdono anche antenne e macchie. Preferisco il solo boss finché non verifichiamo la leggibilità dei piccoli su telefono.

L'[esportatore locale](../bench/rive/export.ts) usa il runtime Canvas di Rive in Chromium una volta, durante la preparazione degli asset. Legge Timeout e MiniFlash dai file del prototipo. Campiona le zampe a 24 pose al secondo, conservando solo cinque pose per corpo perché il movimento si inverte ogni sesto di secondo. Estrae la clessidra e la nasconde nelle pose del corpo. L'esportatore è specifico per queste tavole e per la loro geometria. Cambiando asset vanno ricontrollati ritaglio, centro e durata.

Il [PNG](../src/host/bugs.png) da 960 × 640 pesa 61.557 byte su disco, circa 2,34 MiB di pixel RGBA prima di eventuali copie. Anche la prova solo boss carica lo stesso PNG. Il modulo dinamico di produzione pesa circa 0,61 kB gzip. Il gioco normale evita entrambi i download. Il banco verifica l'assenza di richieste per Rive, WASM e file RIV nelle modalità sprite e fallisce se l'atlante manca. Nella partita vera il fallimento del caricamento lascia attiva la grafica originale. Il test di avvio del primo sprint ha verificato anche questo caso bloccando la richiesta del PNG.

### Misure con sprite

[50 prove](rive/sprite.json) con lo stesso hardware e metodo descritti sotto, cinque ripetizioni per riga in ordine ruotato. Ogni riga riporta la mediana delle cinque statistiche, con 180 fotogrammi utili per ripetizione. Le varianti con Rive nel browser sono state rieseguite insieme alle altre. In queste due varianti la timeline segue l'età del boss. Il carico sintetico mantiene costante il timer del boss e disattiva il flash del boss. Il replay e il duello servono a verificare le transizioni.

| Bug | Variante | Draw mediano ms | Draw p95 ms | Intervallo p95 ms | fps | Avvio ms |
| ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 60 | Pixi originale | 1,2 | 1,5 | 7,1 | 152,3 | 34,1 |
| 60 | Sprite solo boss | 1,3 | 1,6 | 12,5 | 150,0 | 40,8 |
| 60 | Sprite boss e comuni | 1,3 | 1,6 | 6,9 | 154,0 | 39,0 |
| 60 | Boss con cache Rive all'avvio | 1,3 | 1,6 | 7,0 | 153,2 | 99,4 |
| 60 | Boss con Rive Canvas dal vivo | 1,7 | 2,0 | 12,5 | 144,0 | 72,6 |
| 300 | Pixi originale | 2,5 | 3,1 | 12,6 | 130,3 | 33,1 |
| 300 | Sprite solo boss | 2,6 | 3,2 | 12,6 | 129,1 | 40,4 |
| 300 | Sprite boss e comuni | 2,6 | 3,0 | 12,6 | 136,5 | 40,1 |
| 300 | Boss con cache Rive all'avvio | 2,8 | 3,3 | 12,6 | 130,3 | 102,0 |
| 300 | Boss con Rive Canvas dal vivo | 3,0 | 3,6 | 12,6 | 128,0 | 74,1 |

Nel gruppo da 300 il p95 del disegno varia fra 3,1 e 3,9 ms per Pixi originale, fra 3,0 e 4,2 ms per il solo boss e fra 3,0 e 3,3 ms per l'estensione ai comuni. Le differenze di 0,1 ms fra le mediane rientrano nella variabilità osservata. L'avvio locale del solo boss costa 7,3 ms in più della base e 33,7 ms in meno di Rive dal vivo. A 60 bug l'intervallo p95 passa da 7,1 a 12,5 ms con il solo boss. Il display scandisce i fotogrammi a multipli di circa 6,25 ms. Una sola delle 900 osservazioni del solo boss a 60 bug supera 25 ms. Nessuna supera 25 ms a 300 bug.

Nella modalità estesa usano gli sprite 42 bug su 60 e 211 su 300, oltre al dispenser. I ticket con armatura, riaperti, resuscitati, Story, Epic e Subtask conservano la grafica Pixi. Gelo, veleno e fuoco si sovrappongono alle nuove pose con gli stessi disegni di Pixi. Per confrontare i comuni a schermo si può aprire il fotogramma 72 con 24 bug in [Pixi](http://127.0.0.1:5199/bench/?timeout&renderer=pixi&bugs=24&frames=72) e [con sprite](http://127.0.0.1:5199/bench/?timeout&renderer=sheet&bugs=24&frames=72). Il banco salva questi fotogrammi sia su desktop sia con viewport touch.

## Altre prove con il runtime Rive

- [Gioca il duello](http://127.0.0.1:5199/bench/rive/play.html) con la grafica interamente in Rive. Invio o clic per iniziare, WASD o frecce per muoversi, mouse premuto per sparare, spazio per lo scatto, P per la pausa, R per ricominciare. Su touch si trascina per muoversi con mira e fuoco automatici. [Versione Canvas 2D](http://127.0.0.1:5199/bench/rive/play.html?canvas).
- [Confronta Pixi con Rive diretto](http://127.0.0.1:5199/bench/rive/?lang=it) oppure [isola il solo boss](http://127.0.0.1:5199/bench/rive/?lang=it&hybrid). Nel confronto Pixi rimane nel pannello di sinistra. Il duello indipendente e le prove dirette non lo importano.
- La versione base del [duello](../bench/rive/play.ts) è un prototipo di Glacier con il backlog già svuotato. Usa veramente la simulazione del gioco, con missioni, chiamate e suggerimenti di Tobia rinviati. Sono fuori da questa prova menu, salvataggi, altri livelli, armi speciali, audio e multiplayer. Il gioco pubblicato resta invariato.

## Quanto si può spostare in Rive

Il [renderer diretto](../bench/rive/direct.ts) disegna su un solo canvas sfondo, attori, indicatori, particelle, minimappa, schermate di avvio, pausa e fine partita. Anche i testi sono forme Rive. I tre file [arena](../bench/rive/arena.riv), [attori](../bench/rive/actors.riv) e [alfabeto](../bench/rive/labels.riv) sono generati localmente senza script incorporati. TypeScript aggiorna le pose e posiziona le istanze nel ciclo della pagina con le [API di basso livello](https://rive.app/docs/runtimes/web/low-level-api-usage).

Spostare anche la logica è un progetto più ampio. I [Node Script di Rive](https://rive.app/docs/scripting/protocols/node-scripts) consentono di aggiornare lo stato a ogni passo e gestire il disegno. Un gioco autonomo in Rive richiederebbe di riscrivere le regole e di verificare la parità con il server autorevole, la riproducibilità a seed fisso, i salvataggi e i test. Per Bug Killer manterrei la simulazione condivisa. Il duello dimostra che si può eliminare Pixi senza perdere questa condivisione. Per distribuire asset con script occorre considerare la [firma alla pubblicazione](https://rive.app/agents).

## Cosa cambia per chi gioca

![Stesso fotogramma del replay di Glacier con il boss attuale e quello sperimentale](rive/confronto.png)

Il [replay](../bench/rive/index.html) fa partire Glacier con il backlog vuoto. Un autopilota affronta GLC-37. I due pannelli leggono la stessa sequenza di 413 istantanee della simulazione a 60 Hz. Il cursore permette di fermarsi sullo stesso fotogramma. Il contatore HTML è comune ai pannelli. Il replay esclude gli effetti transitori emessi separatamente dalla simulazione, la chat e i controlli touch.

| Momento | Oggi | Prototipo o proposta |
| --- | --- | --- |
| GLC-37 | Il boss usa il corpo di un bug grande. Le gocce indicano il flusso e restano in volo anche durante il timeout. | **Nel replay** ha un guscio meccanico. La clessidra è verticale durante il flusso e orizzontale durante il timeout. Ruota negli ultimi 400 ms di ciascuna fase. |
| Folla | Colore, ali, simboli e aure distinguono priorità, tipo e stato. | **Prova di carico** con lo stesso corpo per tutti. A dimensioni ridotte la clessidra si perde e le varianti non riproducono tutti i simboli. In gioco terrei le sagome semplici, con segni distinti anche senza colore. |
| MONO-4096 e MSVC-1024 | Testi, colori e segnaposto identificano le metà e il riavvio. | **Proposta** per MONO, due metà che si separano al cambio di fase. Per MSVC, un contorno che si ricompone al punto di riavvio con il tempo residuo. Mantenere visibili i nomi dei thread. |
| Missioni e chat | Testo HTML localizzato, avatar e pannelli sopra l'arena. | **Proposta** per l'avatar del cliente, una breve reazione a missione completata o scaduta. Conservare il testo DOM, il layout compatto e una posa statica con movimento ridotto. |

Nel replay il cambio di fase deriva da `volley` e `timer` delle [regole del dispenser](../src/sim/bosses.ts). La [simulazione](../src/sim/systems/boss.ts) controlla anche il rallentamento. Le zampe seguono la timeline del file e il codice orienta un nodo Rive. Il prototipo non include una macchina a stati né ha misurato se gli utenti riconoscono la fase più rapidamente. Su un telefono la clessidra è piccola e le gocce possono coprirla. Per un test di usabilità chiederei di individuare la prossima pausa senza guardare il timer, su desktop e touch, e registrerei errori e ritardo di risposta.

## Rive diretto, senza Pixi

Fra le varianti Rive dirette del primo esperimento, con 300 bug userei **WebGL2 con corpi semplici e codici ticket**. In questo test il p95 del disegno è 9,3 ms, contro i 5,7 ms dei corpi semplici senza codici. Le scritte costano 3,6 ms in più al p95 con questo alfabeto disegnato un carattere alla volta. Un'altra soluzione da verificare è usare i testi nativi di Rive con un font limitato ai glifi necessari. Per ridurre le sovrapposizioni proverei anche a mostrare il codice solo sul bersaglio, sugli obiettivi e sui ticket appena riaperti.

| Bug | Rive diretto | Draw mediano ms | Draw p95 ms | Intervallo p95 ms | fps | Avvio ms |
| ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 60 | WebGL2 · semplici | 1,5 | 1,9 | 6,9 | 160,0 | 94,0 |
| 60 | WebGL2 · con ID | 2,5 | 3,0 | 7,0 | 160,0 | 94,1 |
| 60 | WebGL2 · dettagli | 3,0 | 3,7 | 7,0 | 160,0 | 93,2 |
| 60 | 2D · dettagli | 8,9 | 9,8 | 13,0 | 100,0 | 70,1 |
| 300 | WebGL2 · semplici | 4,6 | 5,7 | 7,0 | 160,0 | 92,3 |
| 300 | WebGL2 · con ID | 8,6 | 9,3 | 12,7 | 111,6 | 91,3 |
| 300 | WebGL2 · dettagli | 11,3 | 12,8 | 12,7 | 85,4 | 92,7 |
| 300 | 2D · dettagli | 37,5 | 43,1 | 50,0 | 23,8 | 65,5 |

- Le varianti semplici mantengono il boss dettagliato e fanno muovere le zampe dei bug. La seconda aggiunge tutti gli ID. Le due varianti dettagliate usano il corpo del boss per ogni bug e omettono gli ID dei bug comuni. La variante 2D è Rive Canvas 2D sul canvas finale.
- [24 prove dirette](rive/diretto.json) su 4 varianti × 2 carichi × 3 ripetizioni, con lo stesso hardware, risoluzione e protocollo dei test sotto. Il runner controlla anche che nessuna risorsa caricata abbia Pixi nel nome. L'avvio comprende la lettura delle tre risorse locali e la creazione delle tavole statiche. Le istanze degli attori vengono allocate al primo utilizzo durante il riscaldamento.
- I confronti più solidi sono **fra le varianti dello stesso renderer**. Il banco sintetico usa lo stesso numero di entità e le stesse traiettorie nelle due serie. Cambiano grafica, minimappa, testi, indicatori di stato, dettagli del pavimento, effetti e modalità di caricamento. La prova diretta adotta un HUD specifico per GLC-37, particelle semplificate e una telecamera senza tremolio. Nelle immagini della fixture il secondo personaggio usa la stessa grafica del primo e mancano i nomi e il pickup. Nel duello si gioca da soli. Manca la parità funzionale con Pixi. I dati non isolano il costo della copia tra contesti e non dimostrano che Rive sia più veloce di Pixi. La prova giocabile aggiusta la telecamera fra giocatore e boss per mantenerli entrambi in vista.
- Le prestazioni a 60 fps richiedono 16,7 ms **totali** a fotogramma. Nel caso WebGL2 dettagliato un p95 del solo disegno di 12,8 ms lascia poco margine per la partita. Canvas 2D dettagliato supera 25 ms in tutti i 540 intervalli con 300 bug.

## Esperimento iniziale con Pixi e Rive

A 300 bug, un boss Rive Canvas 2D aggiunge **0,5 ms** al p95 di disegno. Con WebGL2 la differenza è **0,4 ms**. Sceglierei Canvas 2D per questo asset semplice, perché in queste prove richiede meno tempo all’avvio e non apre un secondo contesto WebGL. Per effetti vettoriali avanzati rivaluterei [WebGL2](https://rive.app/docs/runtimes/web/canvas-vs-webgl).

Con lo stesso asset ridisegnato 301 volte per fotogramma, WebGL2 scende a **58,9 fps** con p95 dell’intervallo di **24,9 ms**. Canvas 2D raggiunge **23,4 fps** e tutti i 540 intervalli misurati superano 25 ms. A 60 bug entrambe le versioni superano 60 fps. Il margine cambia con la densità della scena.

Per il solo boss a 320 px la cache riduce il p95 da 3,9 a 3,3 ms. Il prezzo è un insieme fisso di pose. La prova successiva con sprite separati consente di reagire al cambio di fase anche senza ridisegnare il corpo. Per la folla la cache resta vicina alla base Pixi. Queste considerazioni riguardano il percorso ibrido.

| Bug | Variante | Draw mediano ms | Draw p95 ms | Intervallo p95 ms | fps | Avvio ms |
| ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 60 | Pixi attuale | 1,2 | 1,6 | 12,5 | 141,2 | 40,9 |
| 60 | Boss · Canvas 2D | 1,7 | 2,2 | 12,6 | 136,5 | 79,5 |
| 60 | Boss · WebGL2 | 1,7 | 2,2 | 12,5 | 133,9 | 105,7 |
| 60 | Boss · 24 pose | 1,3 | 1,7 | 12,5 | 143,3 | 109,7 |
| 60 | Tutti · 24 pose | 1,3 | 1,7 | 12,5 | 143,9 | 113,5 |
| 60 | Tutti · WebGL2 | 4,4 | 5,1 | 13,1 | 110,7 | 120,3 |
| 60 | Tutti · Canvas 2D | 9,8 | 11,4 | 13,2 | 96,6 | 94,3 |
| 300 | Pixi attuale | 2,6 | 3,4 | 12,7 | 121,5 | 40,2 |
| 300 | Boss · Canvas 2D | 3,1 | 3,9 | 12,8 | 122,0 | 90,7 |
| 300 | Boss · WebGL2 | 3,0 | 3,8 | 12,7 | 118,0 | 110,4 |
| 300 | Boss · 24 pose | 2,6 | 3,3 | 12,6 | 125,1 | 110,4 |
| 300 | Tutti · 24 pose | 2,6 | 3,3 | 12,6 | 128,5 | 108,7 |
| 300 | Tutti · WebGL2 | 16,2 | 21,9 | 24,9 | 58,9 | 143,9 |
| 300 | Tutti · Canvas 2D | 41,4 | 47,7 | 50,1 | 23,4 | 143,1 |

### Metodo comune e dettagli delle prove ibride

- [Scena](../bench/bench.ts) sintetica e ripetibile, derivata da Endless. Oltre ai 60 o 300 bug ci sono un GLC-37, 40 colpi e un effetto di chiusura ogni sei fotogrammi. Il boss è fermo e animato, senza flash da colpo. L'arena, la telecamera, le etichette, gli effetti e la minimappa rimangono in Pixi nelle sette varianti di questa tabella. Nelle modalità estese cambia il corpo di **tutti** i bug e del boss.
- [Runner](../bench/rive/run.ts) su Apple M1, ANGLE Metal, Chromium 159.0.8154.6 in finestra, 1280 × 720, DPR 2, Vite locale, senza rallentamento. 7 varianti × 2 carichi × 3 ripetizioni in ordine ruotato. Ogni prova usa un nuovo contesto browser e 240 fotogrammi, di cui 60 di riscaldamento. La tabella riporta la mediana delle tre statistiche di ciascun tipo, compresi i p95. Non è un p95 calcolato su tutti i campioni aggregati.
- `draw` misura il tempo sincrono tra ingresso e uscita dalla funzione di disegno. Include il lavoro Rive per fotogramma e la chiamata Pixi, esclude la simulazione, il timer HTML del replay e parte del lavoro GPU asincrono. L'intervallo tra callback `requestAnimationFrame` risente anche di display, GPU e sistema operativo. Gli fps sono 1000 diviso l'intervallo medio per prova. Differenze piccole vicino al limite dello schermo non dimostrano un vantaggio.
- Avvio misura l'inizializzazione del renderer dopo il caricamento della scena, prima del primo disegno Pixi. Include import dinamico, lettura locale di WASM e asset e preparazione delle pose quando applicabile. Esclude il caricamento iniziale della pagina e il primo upload Pixi. Non equivale all'avvio da rete mobile.
- Il [codice di integrazione](../bench/rive/atlas.ts) decodifica un file, usa una superficie ausiliaria e una texture Pixi. Per il solo boss usa 320 × 320 px. Nella variante estesa usa celle da 128 × 128 px. Con 301 attori indipendenti la superficie è 2304 × 2176 px, circa 19,1 MiB RGBA per aggiornamento prima di eventuali ottimizzazioni del browser. Il boss è meno nitido a 128 px. La prova con 24 pose condivise da 320 px isola il compromesso tra reattività e costo a pari risoluzione del boss.
- Le varianti con cache generano le 24 pose con Rive Canvas 2D all'avvio, poi Pixi sceglie la posa per età. La nuova serie con sprite misura separatamente l’esportazione offline. Una sola sequenza precalcolata non può reagire liberamente ai dati del gioco.
- Le sette varianti della seconda tabella valutano Pixi e la composizione Rive → canvas → texture Pixi. Restano da misurare un renderer con worker, il gioco completo in multiplayer, consumi, memoria residente, Safari e telefoni fisici. Il profilo touch del runner verifica solo immagini a 844 × 390 con DPR 3, limitato a 2 dai due renderer.

## Se servisse Rive in tempo reale

1. **Mantenere la simulazione come unica fonte di stato.** La [View](../src/sim/simulation.ts) esiste già. Il [server](../src/server/rooms.ts) invia uno stato ogni due passi e il [client](../src/host/net.ts) interpola per ID. Collegare un'istanza grafica a ciascun boss attivo. Posizione, collisioni, tempi, punteggi e drop rimangono in Ritmo. Riapplicare lo stato corrente dopo una riconnessione, senza riprodurre gli eventi passati.
2. **Realizzare un solo boss definitivo.** Usare [View Model e Data Binding](https://rive.app/docs/runtimes/web/data-binding) per fase, frazione di vita, scudo, danno e stati. Pilotare le animazioni con il ciclo di disegno esistente e aggiornare solo le proprietà cambiate. Conservare un percorso statico per chi riduce il movimento. L'[asset sperimentale](../bench/rive/timeout.riv) è una fixture vettoriale originale generata con [uno script locale](../bench/rive/timeout.mjs) dal formato letto dal [runtime C++](https://github.com/rive-app/rive-runtime/tree/fd92e66463450d45bc924dd215b9b0df0023ad4b/include/rive). Per asset di produzione userei l'editor o [RML e CLI](https://rive.app/agents) con i sorgenti versionati.
3. **Caricare su richiesta.** Il solo modulo JS avanzato più il WASM principale di Rive 2.60.0 pesa circa 1,07 MB gzip per Canvas 2D o 1,22 MB per WebGL2, misurati sui file npm con gzip di Node. Sono alternative. L'asset pesa circa 3 kB. Precaricare durante lo sprint. Se il caricamento fallisce mantenere il disegno Pixi corrente e il [fallback Canvas del gioco](../src/host/renderer.ts). Le dipendenze aggiunte per questo studio sono di sviluppo.
4. **Estendere solo dopo una prova su hardware reale.** Misurare su Safari iOS e Chrome Android durante una partita lunga e una con quattro giocatori. Verificare che il p95 degli intervalli resti vicino ai 16,7 ms su display a 60 Hz e che non aumentino visibilmente gli intervalli oltre 25 ms. Includere il caricamento a cache vuota e i cambi di sprint. Se il costo è eccessivo, provare sagome più semplici, ridurre il DPR e valutare pose prerenderizzate per il corpo con un indicatore di fase separato.

## Riproduzione

Dalla radice del progetto, con le dipendenze installate, eseguire `pnpm dev` e aprire [il confronto interattivo](http://127.0.0.1:5199/bench/rive/?lang=it). Per ripetere i test serve un Chromium compatibile con Playwright e una sessione grafica. Impostare `CHROMIUM_PATH` se l'eseguibile è esterno alla versione prevista da Playwright e `BENCH_URL` se la pagina del banco usa un'altra porta, ad esempio `http://127.0.0.1:5217/bench/`.

```sh
node bench/rive/export.ts
node bench/rive/run.ts /tmp/bug-killer-sprite 240 5 sheets
node bench/rive/run.ts /tmp/bug-killer-diretto 240 3 direct
node bench/rive/run.ts /tmp/bug-killer-rive 240 3
```

Ogni cartella contiene `results.json` e i PNG di confronto, 14 per gli sprite, 8 per il percorso diretto e 18 per quello ibrido. Con zero ripetizioni si ottengono solo le immagini. I file `.riv` sono inclusi. Per rigenerarli eseguire `node bench/rive/timeout.mjs`, `node bench/rive/arena.mjs` e `node bench/rive/labels.mjs`.
