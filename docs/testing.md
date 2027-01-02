<!-- Dit document staat in de repository. Er komt geen geheim in, geen echt gegeven en geen naam van een ander project. -->
# Testing

Agent board test je op deze computer met de demo: een verzonnen winkel, zonder GitHub en zonder echte projecten.

## Start
Start de demo in de map van de repository, op een eigen poort:

```bash
PORT=4391 AGENT_BOARD_DEMO_STILL=1 node server.mjs --demo
```

In PowerShell:

```powershell
$env:PORT=4391; $env:AGENT_BOARD_DEMO_STILL=1; node server.mjs --demo
```

Open http://127.0.0.1:4391. `AGENT_BOARD_DEMO_STILL=1` zorgt dat er niet vanzelf een kaart verschuift. Is de poort bezet, kies dan een andere, nooit 4317 of 4318.

Stoppen doe je bij zijn eigen proces: Ctrl+C in de terminal waarin hij draait, of `kill` met het proces-id dat je bij het starten kreeg. Nooit met `pkill` of `killall`, en niet op naam of poort: dan stop je ook het bord van de gebruiker.

## Screens
Op 1280 en op 390 breed.

- http://127.0.0.1:4391/ (Overview)
- http://127.0.0.1:4391/#/demo/home, en van daaruit elke tab

## Tests
- Unit tests: `npm test`. Ze hebben alleen Node nodig.
- Een test krijgt zijn poort van de computer en start zijn server met `startServer` uit `test/free-port.mjs`, nooit op een zelf gekozen nummer.
- End-to-end tests: eerst `npm ci`, daarna `npm run e2e`. Deze tests hebben de pakketten uit `package-lock.json` nodig en Google Chrome zoals het op deze computer staat, en starten zelf een demo op een vrije poort (of op `AGENT_BOARD_E2E_PORT`), dus twee runs kunnen tegelijk. Zie de README.
- Een browsertest neemt `test` uit `e2e/test.mjs`, niet uit Playwright. Die sluit na de test de eigen antwoorden van de test (`page.route`) af, zodat een vraag die nog openstond geen test laat falen.

Full run: `npm test` en `npm run e2e` op GitHub, bij elke pull request en elke push naar `main`. Dat is de keuze van de gebruiker voor dit project; een groene controle op precies die commit telt. `npm run untested` draai je hier, met de hand.

Before every push: `node --test --test-name-pattern="^no test " --test-name-pattern="^every test through the screens " --test-name-pattern="^a test file run by itself " --test-name-pattern="^every test file " test/temp-dir.test.mjs test/free-port.test.mjs test/no-github.test.mjs test/e2e-setup.test.mjs test/own-record.test.mjs`

Die controles lezen alle testbestanden: ruim in een test een tijdelijke map alleen op met `removeTempDir`, en start `team.mjs watch` alleen met `runWatch` of `spawnWatch` uit `test/ports.mjs`.

- Een test komt nooit bij de echte `gh`, alleen bij een stand-in.
- Stopt de server van een test meteen, dan was zijn poort meestal bezet: draai dat bestand nog een keer apart.

## Een browsertest die soms faalt
Zo'n test gaat meestal uit van iets dat niet overal hetzelfde is: hoe breed de letters zijn (op GitHub breder dan op een Mac, dus een pagina scrolt daar waar die hier past), hoe snel de computer is (een vaste wachttijd, of één keer kijken in plaats van wachten tot het er staat), of waar de muis ligt. De browser meldt ook een muis die stil ligt, als de pagina eronder scrolt of opnieuw getekend wordt.

Faalt er een, zoek dan de oorzaak en zeg of de fout in de test of in de pagina zit. Zit die in de pagina, dan komt er een test die haar elke keer laat zien, bijvoorbeeld met een lager venster of een vertraagde processor. Laat een gefaalde test niet vanzelf nog eens lopen, en maak niet alleen de wachttijd langer.

## Try it yourself
Dit is voor de gebruiker zelf; de tester volgt `## Start`. Op deze computer, met dezelfde demo als bij `## Start`. De gegevens zijn verzonnen.

- where: this computer
- start: `npm run demo`
- address: http://127.0.0.1:4318

## Never
- 127.0.0.1:4317: het echte bord van de gebruiker, met echte projecten.
- `npm start`: dat start het echte bord.
- `npm run demo`: die gebruikt poort 4318, die van de gebruiker kan zijn.
