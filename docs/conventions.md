# Zo doen we het hier

<!-- Alleen algemene afspraken. In een openbare repository: geen tekst uit een rapport, geen ander project en geen open zwakke plek. Hoogstens vijftien. Een afspraak die een automatische controle is geworden, gaat eruit. Een afspraak telt pas als de gebruiker de pull request samenvoegt. -->

## This project

- Language: English

## Uit reviews

Wat we van reviews leerden, in één regel per afspraak. De coder en de reviewer lezen dit voor ze beginnen en zeggen in hun verslag dat ze het lazen.

- Breek met opzet één keer wat ertoe doet en kijk of een test faalt: waarvoor het ticket is en elke regel van "Done when", en wat beslist over gegevens, rechten, geheimen, samenvoegen, kosten of wat deze computer verlaat, ook waar het wordt aangeroepen en wat wordt doorgegeven. Wat `npm run untested` al deed, hoeft niet nog eens. Zet in de pull request wat je weghaalde, en wat geen test merkt. (terugblik van 30 december)
- Een nagemaakte GitHub geeft in een test alleen wat de code vroeg. Anders merkt geen test dat een vraag wegvalt. (terugblik van 30 december)
- Wat de gebruiker moet weten, staat zichtbaar op de pagina, op de plek waar die klikte, en niet alleen in de regel voor schermlezers. (terugblik van 29 december)
- Een concept, een melding of een fout hoort bij één project. Wissel je van project, dan zie je hem daar niet. (eerste terugblik)
- Weet het bord iets niet, omdat lezen mislukte of omdat één regel niet te begrijpen is, dan zegt het dat. Het toont dan niet "niets", niet "klopt" en geen getal alsof het zeker is. (terugblik van 29 december)
- Schrijf alleen naar GitHub of een repository met de privé-waarde die GitHub net gaf. Vul die waarde nooit zelf in. (eerste terugblik)
- Woorden van de gebruiker komen nooit letterlijk in de repository: niet in de kaart, een ADR, een commit of de tekst van een pull request. (eerste terugblik)
- Een antwoord dat de gebruiker koos voor het bestand van het eigen, private project, na het zien van de regel, is daar geen uitzondering op: dat is een andere repository.
- Zoek voor je bouwt of het al bestaat: een functie, een stijlregel, een stuk rol. Gebruik het, en kopieer niets zonder het na te lopen. (eerste terugblik)
- Vang alleen de fout die je verwacht, zoals een bestand dat er niet is of GitHub dat niet antwoordt. Elke andere fout laat je zien, met het bestand of de bron erbij. (terugblik op afgerond werk)
- Vraagt een wijziging iets van een project? Dan komt zijn punt in hetzelfde ticket in `src/setup-points.mjs`. De test daarbij ziet het meeste, maar niet een instelling in een heel nieuwe vorm. (een project goed inrichten)
- Verdwijnt er iets uit beeld dat op de gebruiker wacht, door een filter, een kolom of een regel? Dan zegt de pagina hoeveel, en brengt één klik het terug. Voor filters staat dit ook in `docs/design/filters.md`. (terugblik van 29 december)
- Zoek voor je klaar bent in de README, de handleiding, de rollen en de kaart op de woorden die je veranderde, en verbeter wat niet meer klopt. Kijk ook in de startteksten in `src/team.mjs`: die wijzen naar de rol en herhalen die niet. Kijk na een conflict of er geen zin is weggevallen. (terugblik van 29 december)
