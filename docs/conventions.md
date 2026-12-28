# Zo doen we het hier

<!-- Alleen algemene afspraken. In een openbare repository: geen tekst uit een rapport, geen ander project en geen open zwakke plek. Hoogstens vijftien. Een afspraak die een automatische controle is geworden, gaat eruit. Een afspraak telt pas als de gebruiker de pull request samenvoegt. -->

Wat we van reviews leerden, in één regel per afspraak. De coder en de reviewer lezen dit voor ze beginnen en zeggen in hun verslag dat ze het lazen.

- Breek de code één keer met opzet en kijk of je test dan faalt. (eerste terugblik)
- Haal elke plek waar je nieuwe code wordt aangeroepen (de server, de pagina, een opdracht) één keer weg en kijk of een test faalt. Zet in de pull request wat je weghaalde. (terugblik op afgerond werk)
- Wat de gebruiker moet weten, staat zichtbaar op de pagina, en niet alleen in de regel voor schermlezers. (eerste terugblik)
- Een concept, een melding of een fout hoort bij één project. Wissel je van project, dan zie je hem daar niet. (eerste terugblik)
- Weet het bord iets niet, omdat lezen mislukte, dan zegt het dat. Het toont dan niet "niets" en ook niet "klopt". (eerste terugblik)
- Schrijf alleen naar GitHub of een repository met de privé-waarde die GitHub net gaf. Vul die waarde nooit zelf in. (eerste terugblik)
- Woorden van de gebruiker komen nooit letterlijk in de repository: niet in de kaart, een ADR, een commit of de tekst van een pull request. (eerste terugblik)
- Zoek voor je bouwt of het al bestaat: een functie, een stijlregel, een stuk rol. Gebruik het, en kopieer niets zonder het na te lopen. (eerste terugblik)
- Vang alleen de fout die je verwacht, zoals een bestand dat er niet is of GitHub dat niet antwoordt. Elke andere fout laat je zien, met het bestand of de bron erbij. (terugblik op afgerond werk)
- Vraagt een wijziging iets van een project? Dan komt zijn punt in hetzelfde ticket in `src/setup-points.mjs`. De test daarbij ziet het meeste, maar niet een instelling in een heel nieuwe vorm. (een project goed inrichten)
