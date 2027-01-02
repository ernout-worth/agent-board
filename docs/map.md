# Wanneer het bord ververst
1. **GitHub lezen.** Hoogstens eens per minuut leest de server de issues, pull requests, checks, documenten, wat er onder het pad van een omgeving is samengevoegd en de kaart van het project. Heeft niemand een project tien minuten gelezen, dan leest de server het uit zichzelf, ook zonder open pagina.
2. **Deze computer lezen.** De server leest de sessies van Claude desktop, en de briefs, plannen, terugblikken, rapporten, testrapporten en ontwerpen in de map data. Ze kijkt ook of het prototype van een project is veranderd.
3. **Tonen.** De pagina zet alles in tabs, per project.

# Wanneer de gebruiker beslist
A. **Mergen.** De gebruiker keurt een pull request goed; de server kijkt alles opnieuw na en merget.
B. **Fix vragen.** De gebruiker kiest bevindingen; de server bewaart die op deze computer en de lead stuurt ze door.
C. **Een vraag beantwoorden.** De gebruiker kiest bij een brief in concept een optie of typt een antwoord; de server bewaart het op deze computer en de lead werkt de brief bij.
D. **Iets toevoegen.** De gebruiker typt een idee, feedback of bug; de server zet het als issue in de besloten repository en bewaart op deze computer dat de lead het moet indelen.
E. **Een brief goedkeuren.** De gebruiker keurt een brief zonder open vragen goed; de server bewaart het op deze computer, de lead zet de brief op goedgekeurd en start de architect.
F. **Idee indelen.** De lead hoort dat de gebruiker een idee typte, of de gebruiker zegt het in de chat; de lead deelt het in bij een open epic of laat het onder Geen epic. Het commando schrijft alleen het label epic:<nummer> naar GitHub, in een besloten repository.
G. **Van een idee een ticket maken.** De gebruiker klikt Make ticket bij wat hij zelf toevoegde; de server kijkt na dat het een open idee is in een besloten repository en zet op hetzelfde issue het label status:ticket en IDEA-<nummer> voor de titel. Het idee staat daarna als kaart in Ready op Board, in de baan van zijn epic; de lead schrijft het ticket uit.
H. **Een besluit laten wijzigen of een open vraag beantwoorden.** De gebruiker vraagt bij een ADR, een designregel of een besluit in de specs om een wijziging of intrekking, of beantwoordt een open vraag in de specs; de server bewaart het verzoek op deze computer en zet het, alleen bij een besloten repository, ook als issue daar. Het team maakt er een pull request van; een antwoord gaat mee met de pull request van een ticket dat de kaart toch wijzigt.
I. **Een vraag na een review beantwoorden.** De gebruiker kiest bij een vraag in het reviewrapport een antwoord van de reviewer of typt er een; de server bewaart het op deze computer. Vraagt het antwoord niets aan de pull request, of werk voor later, dan hoort de lead het; vraagt het wel iets, dan gaat het mee met Fix selected of Fix recommended.
J. **Een keuze van de lead beantwoorden.** De gebruiker klikt op Home een antwoord van een keuze aan of typt er een; de server bewaart het op deze computer en de lead hoort het. Tot de lead het heeft verwerkt, staat de keuze onder "With the lead". De klik is het antwoord op die ene vraag, geen go voor meer.
K. **Auto-fix en auto-merge instellen.** De gebruiker zet op Board per project auto-fix aan of uit en kiest voor auto-merge een van drie standen; aanzetten of verruimen vraagt eerst of je het zeker weet. De server bewaart de stand op deze computer.
L. **Een rol aan of uit zetten, later of niet nodig.** De gebruiker klikt onderaan Home in een rij van wat het project heeft ingericht; de server vraagt bij het aanzetten eerst GitHub of de repository besloten is, past de lijst met projecten aan en bewaart het antwoord op deze computer. Er start niemand.

# Wanneer de tester test
4. **Starten.** Na de laatste merge van een epic, of als de gebruiker het vraagt, start de lead de tester.
5. **Doorlopen.** De tester start de demo of de app op deze computer, draait de tests, loopt de schermen door en schrijft zijn rapport in data/.

# Parts

## GitHub
De repository van het project: issues, pull requests, checks, documenten en de commits die het pad van een omgeving veranderen.
- place: left, outside

## Claude desktop
Waar de agents werken; zijn sessiebestanden zeggen wie aan welk ticket werkt.
- place: left, outside

## Gebruiker
Kijkt op het bord en beslist met de knoppen.
- place: left, outside

## Server van het bord
Leest alles, voegt het samen en doet zonder klik niets op GitHub, behalve wat je met een schakelaar hebt aangezet.
- place: middle
- steps: 1 2 A B C D E G H I J K L
- technical: server.mjs, src/
- does: Kijkt bij elke klik alles opnieuw na op verse gegevens.
- does: Neemt een reviewrapport dat klaar is zelf over uit de eigen map van de reviewer, en zet op de kaart of die nog werkt of waarom het niet is overgenomen.
- does: Vindt de ontwerpen van een project zelf: elke map met schetsen onder data/<project>/designs/ is één ontwerp, net als de map uit config.json en elke map daaronder.
- does: Vergelijkt het prototype in Git op deze computer met de commit van de stories, en leest daarbij alleen.
- never: Luistert naar een andere computer.
- never: Verandert iets op GitHub zonder klik, behalve wat je met een schakelaar hebt aangezet, of iets in de map van een sessie.
- never: Schrijft een melding, een idee of een verzoek naar een openbare repository.
- from GitHub: issues, pull requests, documenten, wat er onder het pad van een omgeving is samengevoegd, of de repository besloten is [1]
- from Claude desktop: sessies [2]
- to GitHub: merge [A]
- to GitHub: accepteren, afwijzen of een ticket maken van een melding
- to GitHub: een nieuw idee [D]
- to GitHub: van een idee een ticket maken [G]
- to GitHub: een verzoek als issue, alleen bij een besloten repository [H]
- to Pagina van het bord: alles per project [3]
- to Gegevens op deze computer: wanneer een ticket van kolom wisselde en een conflict had [1]
- to Gegevens op deze computer: fixverzoeken [B]
- to Gegevens op deze computer: antwoorden bij een brief [C]
- to Gegevens op deze computer: nieuwe ideeën voor de lead [D]
- to Gegevens op deze computer: goedkeuring van een brief [E]
- to Gegevens op deze computer: verzoeken om een besluit te wijzigen [H]
- to Gegevens op deze computer: antwoorden op een vraag na een review [I]
- to Gegevens op deze computer: antwoorden op een keuze [J]
- to Gegevens op deze computer: de stand van auto-fix, auto-merge en "Release by itself" [K]
- to Gegevens op deze computer: een rol aan of uit, later of niet nodig [L]
- text: [README, What the board reads](../README.md)

## Pagina van het bord
Toont het werk in acht tabs (Home, Context, Board, Input, Designs, Prototype, Tests & releases, Team) met hun schermen, een tweede rij voor een tab met meer dan een scherm, en stuurt de klikken van de gebruiker naar de server. Designs toont de ontwerpen per onderwerp: een lijst van alle ontwerpen en één ontwerp open met zijn schermen bij elkaar, zijn brief, de tickets en wat het vervangt. Op Tests staat boven het laatste rapport "Extra review": de gevoelige en grote tickets die het bord zonder de gebruiker samenvoegde, met waarom, die alleen de gebruiker met een klik afvinkt.
- place: middle
- steps: 3
- technical: public/
- from Gebruiker: klikken [A]

## Board
De tickets in kolommen, van Brief tot Done, per epic. Een ticket in review toont één oordeel over de pull request: zou samenvoegen, of zou nog niet samenvoegen. Het is dat van de reviewer, tenzij het securityrapport een belangrijk punt open heeft of niet te lezen is; dan is het rood, met de reden. Wacht het op een ander ticket, dan staat dat erbij. "Needs you" toont alleen de tickets die op de gebruiker wachten, een kolomkop alleen die kolom, en Done noemt de tickets van de laatste twee dagen; oudere staan opgevouwen. Tickets die samen gebouwd worden, of volgens een plan samen gebouwd gaan worden, staan als één groep onder elkaar, met een stippellijn ertussen.
- place: in Pagina van het bord
- technical: src/board.mjs

## Home en Specs
Waar het project om gaat, wat er wacht (de keuzes van de lead eerst, met hun antwoorden, die je daar met een knop of in eigen woorden geeft, en zijn advies; met per review het deel, één zin over waar het over gaat, het oordeel, de aantallen, hoeveel tickets erop wachten en de knoppen Kies wat te herstellen en Goedkeuren en mergen; de review waar de meeste tickets op wachten staat eerst, en na vier regels opent een knop de rest op dezelfde plek), als laatste één regel met het aantal open vragen in de specs dat je kunt beantwoorden, die naar de tab Specs gaat, onder elk plan een link naar dat plan op Team, en de kaart van hoe het werkt. Onder de naam van het project staat één regel met de laatste build naar een omgeving: wanneer hij is samengevoegd, hoeveel tickets erin zaten en hoeveel wijzigingen er daarna meegingen, met een link naar de tab Releases; zonder omgeving of iets onder een pad staat er niets, en kon het bord de releases niet lezen, dan zegt de regel dat. Is het wachten, het aantal herstelrondes, bugs of merge conflicts duidelijk erger dan in de 14 dagen ervoor, dan staat daaronder één regel die dat zegt, met een link naar Team; en onder wie aan zet is staat hoeveel agents er nu aan het werk zijn. Bij een besluit kan de gebruiker vragen om het te wijzigen of in te trekken. Home staat in een vaste volgorde: wat op jou wacht, hoe ver elke epic is, wie van het team aan zet is (ontwerper, architect, coder, nakijker, security specialist, lead) en wat als volgende goed te starten is; kon het bord de sessies niet lezen, dan zegt het dat in plaats van een rol te raden. Vlak daarboven staat ingeklapt één regel met wat het project heeft ingericht, wat later komt en wat het niet heeft, met bij elk wat het geeft; niets daarvan telt als iets dat op de gebruiker wacht. Als laatste op Home staat ingeklapt één plaatje van hoe het werk rondgaat (Input, Board, Tests en Releases, en wat van opzij voedt), met een link naar elk onderdeel dat het project heeft en een markering waar jij beslist. Wat het project is en zijn verhaal staan op Specs, niet op Home. De tab Specs toont niet meer de hele kaart tegelijk, maar drie weergaven waaruit je er één kiest: waar het uit bestaat (de modules eerst, met met welke modules elk praat), wat er wanneer gebeurt (één stroom in stappen) en wat er naar buiten gaat en binnenkomt; de open vragen en besluiten staan eronder. De gebruiker kiest er een onderdeel, ziet waarmee het praat en leest ernaast wat het doet; dat blijft gekozen bij een andere weergave, en het adres onthoudt het. Elk onderdeel op de kaart heeft daar een eigen pagina, met wat de kaart erover zegt en de open vragen, besluiten, ontwerpregels en tickets die het noemen.
- place: in Pagina van het bord

## Overview
Een eigen plek op het bord, boven de projecten, met in de balk het getal van wat wacht. Per project staat wat Home onder Waiting for you toont: keuzes van de lead, chats, tickets in review, briefs en het aantal open vragen in de specs, met dezelfde rijen. Een rij brengt de gebruiker naar het ticket, de brief, de chat of de tab Specs in zijn eigen project; er staat geen knop om samen te voegen of goed te keuren. Projecten waar niets wacht staan in één regel, een project dat niet te lezen is geeft zijn reden en houdt de rest niet tegen. Het bord opent hier als het adres leeg is en er meer dan één project is.
- place: in Pagina van het bord
- technical: src/overview.mjs, public/overview.js, public/waiting.js
- never: Voegt samen of keurt goed.

## Feedback
Het scherm Input: de meldingen uit de app van een project en wat de gebruiker zelf toevoegt, in één lijst met drie soorten: idee, feedback en bug. Bovenaan wat nog geen sterren heeft, dan op sterren (drie eerst), en opgevouwen Klaar en Afgewezen. De gebruiker geeft één, twee of drie sterren; die staan als label op het issue. De lijst is te filteren op soort en module. De gebruiker accepteert of wijst een melding af (met reden), en maakt met één klik een ticket op Board (hetzelfde issue, label status:ticket). Met de knop Add voegt hij een idee, feedback of bug toe; van wat hij zelf toevoegde maakt hij met één klik een ticket (IDEA-<nummer>, in de baan van zijn epic). Alleen als de repository besloten is, ook als de lijst leeg is. Elke bug waar de tester zeker van is staat er ook, met From a test en Drop; bij een openbare repository met een testrapport is er een Input met alleen die punten.
- place: in Pagina van het bord
- technical: src/feedback.mjs, src/ideas.mjs, src/order.mjs, src/stars.mjs, src/private-only.mjs, public/input.js, public/feedback-tab.js
- never: Toont meldingen of ideeën van een openbare repository.
- from Gebruiker: een nieuw idee, feedback of bug [D]
- stories: AB

## Documenten
De tabs ADR, Design system en Security: de besluiten, designregels en het beeld van de beveiliging van het project. Security komt uit één bestand en toont de aanvallen die de security specialist op papier bedacht, de zwaarste eerst, met bij elke aanval wat ertegen is gedaan en wat nog open staat. Bij een maatregel zonder ticket kan de gebruiker om een ticket vragen. Zonder dreigingsmodel, of zonder security specialist, staan de risico's er zoals het bestand ze heeft, zonder merk dat iets gedekt is. Elk scherm onder Context begint met wat het is en waarvoor de agents het gebruiken. Een besluit of designregel is een kaart met een van vier merktekens (van kracht, ingetrokken, wordt gewijzigd, wacht op jou). De groepen komen uit de README.md van de map; een kaart toont de korte versie van het bestand (`## In short`), of zonder die sectie de eerste alinea, en de gebruiker kan dan om een korte versie vragen. Een besluit, designregel of ticket zegt op de regel `Part:` over welke module het gaat; ADR en Design system tonen dat als label en hebben een filter op module, en zonder die regel zegt het bord dat er nog geen onderdeel is. Bij een ADR of designregel kan de gebruiker vragen om een wijziging of intrekking; het bord past zelf niets aan.
- place: in Pagina van het bord
- stories: AB

## Releases
De tab Releases, voor een project met een omgeving in docs/releases.md (zonder dat document, of met `None.`, is er alleen Tests): per omgeving een kaart met de laatste build die is samengevoegd, wat is samengevoegd en nog in geen build zit en wat je kunt nalopen, met "Open" als het project een adres gaf. Daaronder wat er onder het pad van de gekozen omgeving op de standaardbranch is samengevoegd, nieuwste bovenaan, en onderaan het document in zijn korte versie. Een rij is een build, met de commit waarvan hij is gemaakt (de regel `Built from: <commit>` in zijn pull request), of een wijziging. Een build opent naar zijn tickets per epic, een ticket naar de regels om na te klikken uit `## Click through`; het filter Part versmalt die tickets. Meldt een project op GitHub hoe ver een release is (de regel `- reports: deployments` bij een test- of sandboxomgeving), dan staat dat bovenaan de kaart als "The project says …" met de tijd en de tickets die meegingen, en "No word since" als het stil blijft. Per test- of sandboxomgeving heeft de kaart een schakelaar "Release by itself" met een tijd; alleen jouw klik zet hem om, en de vraag bij het aanzetten zegt wie er uitrolt: de lead, die waar dat met een pull request gaat die ene zelf mag mergen. Staat hij aan, dan vraagt het bord een release: eens per dag op jouw tijd, of met "Release now". Vragen is opschrijven; de kaart zegt dat er gevraagd is, of waarom niet. Productie en een omgeving waarvan de soort niet bekend is hebben er geen. Zelf kijkt het bord nooit in een omgeving: het ziet wanneer iets is samengevoegd, niet of het daar draait. Alle woorden op de tab zijn Engels, zoals de rest van het bord.
- place: in Pagina van het bord
- technical: src/releases.mjs, src/releases-none.mjs, src/release-reports.mjs, src/release-switches.mjs, src/release-round.mjs, src/release-asks.mjs, src/release-asking.mjs, src/release-may.mjs, src/release-notes.mjs, public/releases.js, public/releases-view.js, public/release-block.js, public/release-switch.js, public/releases.css
- never: Rolt iets uit of stuurt iets naar een omgeving.
- never: Bewaart wat het over releases leest, behalve wat het zelf vroeg.
- stories: AB

## Gegevens op deze computer
Projecten, briefs, plannen, terugblikken met de uitkomst per punt, handoffs, rapporten, testrapporten met schermafdrukken, fixverzoeken, antwoorden bij een brief, nieuwe ideeën voor de lead, verzoeken om een besluit te wijzigen, antwoorden op een vraag na een review, de keuzes van de lead en je antwoorden daarop, de stand van auto-fix en auto-merge per project, de stories van een prototype, je antwoorden over wat een project heeft klaargezet, en eerdere reviewrondes: van elk rapport en elk fixverzoek een kopie per commit, per ticket de tijden: wanneer het van kolom wisselde, wie er aan zet was en wanneer zijn pull request een conflict had, en per kaart (ADR, ontwerpregel, besluit) wanneer het bord de tekst voor het laatst zag veranderen, en welke gevoelige of grote tickets die het bord zelf samenvoegde je hebt afgevinkt.
- place: right
- technical: config.json, data/
- never: Komt in git: git negeert deze bestanden.

## Team
De lead en de andere rollen, met hun regels en het commando team.mjs. De tester loopt na een epic de schermen door met verzonnen gegevens en schrijft een testrapport; hij lost niets op. Hij doet in elk project mee, tot je hem daar uitzet. De lead deelt ideeën in bij een epic. De reviewer schrijft bij een vraag de antwoorden om uit te kiezen, zijn advies en zijn oordeel over de pull request, en geeft elk punt een soort. Hij schrijft ook waar de pull request over gaat, in twee of drie zinnen voor iemand die het ticket niet kent. Hij zoekt ook naar dubbel werk. De coder schrijft bij elke wijziging in de code een unit test die zonder die wijziging faalt; de reviewer kijkt daarop. De security specialist is een rol die per project aan of uit staat. Als vierde klus werkt hij op papier een dreigingsmodel uit in `docs/security.md`: welke aanvallen kunnen, met kans, gevolg en wat ertegen is. Als vijfde klus legt hij het project naast de lijsten van OWASP die erbij passen en schrijft de uitkomst in `docs/security-baselines.md`, als controle dat geen soort aanval is vergeten. De lead schrijft met de gebruiker het document over releases van een project; de architect zet in elk ticket wat je na een release kunt naklikken. De architect markeert op de kaart elke module van het product. Voor wat een project al heeft doet hij dat in één voorstel, samen met het onderdeel en de korte versie van elke ADR en ontwerpregel; het telt als je het samenvoegt. Wat het team van reviews leert, staat per project in `docs/conventions.md`, "Zo doen we het hier": de coder en de reviewer lezen het en melden dat. De architect kijkt terug na elk plan, en meteen bij een belangrijk punt of een punt dat terugkomt: hij geeft elk punt een uitkomst, stelt tickets en afspraken voor en houdt `docs/conventions.md` bij; `node team.mjs status` zegt wanneer hij aan de beurt is. Tests via de schermen (`npm run e2e`) laten een browser de demo nalopen. Hoe de tester een project op deze computer start, staat per project in `docs/testing.md`. De architect leest het prototype van een project en schrijft de stories per epic. Het tabblad Team heeft twee schermen: hoe het gaat, en per plan. Per plan kies je een plan, onderweg of klaar, en zie je naast elkaar de cijfers over zijn hele tijd (wachten, herstelrondes, merge conflicts, bugs, bevindingen en nieuwe tokens per stap) en wat de architect ervan leerde, met daaronder elk ticket; het adres onthoudt het plan.
- place: right
- technical: team/, team.mjs, e2e/
- steps: 4 5
- never: Test op een testomgeving, op productie of met echte gegevens.
- from Gegevens op deze computer: briefs, plannen, handoffs, fixverzoeken, antwoorden bij een brief, ideeverzoeken, verzoeken, antwoorden na een review, terugblikken en uitkomsten [I]
- from Gegevens op deze computer: antwoorden op een keuze [J]
- to Gegevens op deze computer: keuzes van de lead
- to Gegevens op deze computer: stories van een prototype
- to GitHub: een pull request per verzoek [H]
- text: [README, The team](../README.md)
- text: [Zo doen we het hier](conventions.md)
- text: [Testen](testing.md)

# Decisions
- D1 Server van het bord: Kan iemand anders bij het bord? Nee. De server luistert alleen op deze computer en weigert andere hostnamen en klikken van andere pagina's.
- D2 Server van het bord: Verandert het bord iets zonder dat ik klik? Alleen wat je met een schakelaar hebt aangezet. Met auto-fix vraagt het de coder zelf om op te lossen wat nu moet worden opgelost. Met auto-merge voegt het samen wat vanzelf mag. Al het andere pas na een klik. De server kijkt altijd eerst alles opnieuw na.
- D3 Gegevens op deze computer: Komen mijn briefs, plannen en rapporten op GitHub? Nee. Ze staan in data/ en config.json, en git negeert die.
- D4 Board: Kan het bord mergen als een check faalt? Nee. Alleen als het rapport over de nieuwste commit gaat, alle checks slagen en er geen conflict is.
- D9 Documenten: Waar komen de ADR's en designregels vandaan? Van de standaardbranch op GitHub: docs/adr/ en docs/design/, één bestand per besluit of regel.
- D11 Server van het bord: Past het bord mijn brief zelf aan als ik een vraag beantwoord of hem goedkeur? Nee. Een klik wordt een verzoek op deze computer; de lead werkt de brief bij en zegt in de chat wat het betekent.
- D10 Feedback: Staan de meldingen van mijn app op een openbare pagina? Nee. Alleen als GitHub zegt dat de repository besloten is; anders is er geen tab, ook niet met meldingen.
- D16 Documenten: Waar komt de tab Security vandaan? Van docs/security.md op de standaardbranch van het project. Zonder dat bestand is er geen tab.
- D14 Home en Specs: Kan ik op Home al mergen? Ja, met dezelfde controle en dezelfde vraag als in het paneel van het ticket. Kan het niet, dan staat de knop uit met de reden ernaast.
- D12 Feedback: Kan een idee in een openbare repository terechtkomen? Nee. Alleen bij een besloten repository is er een scherm Input. Een idee is een issue met het label idea; de epic staat erop als label epic:<nummer>.
- D13 Server van het bord: Kan het bord een idee naar een openbare repository sturen? Nee. De functie die het naar GitHub schrijft weigert dat zelf, dus ook een directe aanroep van de server of een ander commando kan het niet.
- D15 Home en Specs: Wanneer kan ik een brief op het bord goedkeuren? Als er geen vraag meer open staat en de lead al je antwoorden heeft verwerkt. Tot dan is de knop uit, met de reden erbij.
- D17 Team: Maakt de lead een epic of een ticket van een idee? Nee. Hij deelt het alleen in bij een bestaand epic, of laat het onder Geen epic. Een ticket maken is de knop van de gebruiker.
- D18 Team: Doet de security specialist bij elk project mee? Nee. Alleen bij een project met een besloten repository waar hij aanstaat.
- D19 Team: Telt een nieuw beeld van de beveiliging meteen? Nee. Pas als de gebruiker de pull request merget; de gewone reviewer kijkt hem eerst na.
- D20 Feedback: Krijgt de lead een bericht als een idee een ticket wordt? Nee. Het idee staat op Board in Ready, en de lead schrijft het uit zoals een ticket uit een melding.
- D22 Documenten: Past het bord een besluit zelf aan als ik op wijzigen klik? Nee. Je klik wordt een verzoek; het team maakt een pull request, en het besluit verandert pas als jij samenvoegt.
- D23 Documenten: Wat als een project zijn ADR's uit een ander document maakt? Dan vraagt de lead je eerst waar de wijziging heen moet. Het bord toont alleen wat er na het samenvoegen op GitHub staat.
- D149 Documenten: Bedenkt het bord zelf bij welke module iets hoort? Nee. Een document of ticket zegt het op één regel; zonder die regel zegt het bord dat er nog geen onderdeel is.
- D150 Documenten: Is de korte versie een kopie die kan achterlopen? Nee. Het is de bovenkant van het bestand dat de agents lezen, en het bord zegt het als de details of de korte tekst na de controle zijn veranderd.
- D144 Home en Specs: Waar lees ik wat het project is? Op Specs, boven de kaart, met het verhaal ingeklapt eronder; Home toont wat wacht, hoe ver elke epic is en wie aan zet is.
- D145 Home en Specs: Betekent "geen open vragen" bij een brief dat er niets op me wacht? Nee. Die regel gaat alleen over de tekst van de brief; wat over het plan of de tickets wacht, staat bovenaan de brief met wie aan zet is.
- D24 Board: Houdt de security specialist een merge tegen? Jouw knop niet: zijn verslag staat op het ticket naast het gewone verslag, en jij beslist. Wat het bord vanzelf samenvoegt wel: hoort er een security-review bij, dan moet dat verslag er zijn, zonder belangrijk punt of open vraag.
- D25 Board: Houdt een rood oordeel van de reviewer het samenvoegen tegen? Nee. Groen "zou samenvoegen" of rood "zou nog niet samenvoegen" is zijn advies; de knop kijkt alleen naar het rapport, de checks en conflicten.
- D69 Board: Is een conflict een punt dat je kunt laten fixen? Ja, vanzelf, en aangevinkt. Het komt niet in het rapport van de reviewer en telt niet mee bij de open punten, en het bord lost zelf niets op.
- D26 Server van het bord: Verandert mijn antwoord op een vraag na een review het rapport? Nee. Je antwoord staat apart op deze computer. Het rapport blijft geldig, en er gaat niets naar GitHub.
- D27 Board: Houdt een vraag zonder antwoord het samenvoegen tegen? Nee. Het bord zegt dat er nog een vraag open staat, maar de knop blijft aan.
- D28 Team: Moet ik een vraag in een tweede ronde opnieuw beantwoorden? Nee. Je antwoord hoort bij de pull request en de vraag; de reviewer krijgt het mee en vraagt het niet opnieuw.
- D29 Team: Wat doet de lead met een antwoord voor later? Hij maakt er één ticket van in de repository van het project en zegt welk. Aan de pull request verandert niets.
- D30 Server van het bord: Gaat mijn verzoek naar GitHub? Alleen als de repository van het project besloten is: dan wordt het een issue daar. Bij een openbare repository blijft het op deze computer.
- D31 Home en Specs: Verdwijnt een besluit als ik het intrek? Nee. Het staat daarna onder Ingetrokken, met de datum en je reden.
- D32 Home en Specs: Wie bedenkt de opties bij een open vraag? De lead of de architect, in docs/map.md, met hun advies erbij. Het bord bedenkt geen opties en geen antwoorden.
- D33 Board: Kan ik een punt van de security specialist laten fixen? Ja, met een vinkje onder "Your decision", net als een punt van de reviewer. Het staat daar met het merk Security, en alleen als zijn rapport over de nieuwste commit gaat.
- D34 Team: Wat gebeurt er als een pull request is samengevoegd en het ticket nog open staat? De lead zet het dicht, of maakt een nieuw ticket voor wat overblijft. Het bord waarschuwt alleen en zet zelf niets dicht.
- D35 Claude desktop: Ziet het bord dat een chat op mij wacht? Ja, als Claude desktop dat na een beurt heeft opgeschreven, en alleen voor chats die ik zelf begon, bij het ene project waar de meeste sessies draaien die hij startte. De regel blijft op deze computer: het bord toont hem, bewaart hem niet en stuurt hem nergens heen.
- D36 Overview: Waar zie ik wat er in al mijn projecten op mij wacht? Op Overview, eerst in de balk met de projecten. Het toont per project wat Home onder Waiting for you toont, met dezelfde rijen; beslissen doe ik in het project.
- D67 Overview: Tellen de open vragen in de specs mee onder "Waiting for you"? Ja, als één regel per project met het aantal; je beantwoordt ze op de tab Specs.
- D37 Releases: Rolt het bord iets uit? Nee. Het leest alleen wat er op GitHub onder het pad van een omgeving is samengevoegd; uitrollen blijft van de gebruiker en het hulpmiddel van het project.
- D38 Releases: Wat staat er op de tab? Per omgeving een kaart, en daaronder rijen van één omgeving tegelijk, nieuwste bovenaan: een build ("Build of <commit>") of een wijziging ("Change"), en onderaan het document kort. Wat is samengevoegd en in geen build zit staat op de kaart ("Merged, in no build yet").
- D39 Releases: Zie ik dat een versie al draait? Alleen als het project dat zelf meldt: dan staat er "The project says: done" met de tijd. Het bord kijkt niet in een omgeving; zonder melding zegt de tab alleen wanneer iets onder het pad is samengevoegd.
- D40 Releases: Wanneer is een rij een build, en van welke commit? Als de samengevoegde pull request in zijn beschrijving één regel `Built from: <commit>` heeft. Zonder die regel is het een wijziging; het bord raadt geen build. Twee builds na elkaar van dezelfde commit zijn één build in stappen.
- D41 Releases: Blijft wat de tab toont op deze computer? Ja. De server leest het hoogstens eens per minuut met alleen leesvragen en schrijft niets naar GitHub. Op deze computer bewaart hij per omgeving alleen wat hij vroeg en wat er van het laatste dagmoment kwam; de rest houdt hij in het geheugen.
- D42 Releases: Wat als een project geen omgeving of geen document heeft? Zonder docs/releases.md is er geen tab. Kon het bord het document of het hele project niet lezen, dan is de tab er wel en zegt hij dat. Met `None.` staat er het document en één zin dat er niets wordt uitgerold, en vraagt het bord GitHub niets.
- D43 Team: Wie bepaalt wanneer er naar de sandbox wordt uitgerold? Jij, met de lead van het project. De regel staat in gewone taal in docs/releases.md van dat project; het bord toont hem en bedenkt niets. Of een test- of sandboxomgeving vanzelf mag releasen, en hoe laat, kies je met de schakelaar op haar kaart.
- D44 Team: Wie schrijft wat ik na een release kan naklikken? De architect, onder Click through in elk nieuw ticket. Het bord toont die regels bij de build of wijziging waarmee het ticket meeging; een ticket zonder dat kopje staat er met zijn titel.
- D45 Team: Welke soorten punten geeft een review? Eén van acht, altijd dezelfde: past niet bij het ticket, gaat mis, test ontbreekt, dubbel gebouwd, wijkt af van een afspraak, security, tekst klopt niet meer, of een open keuze (alleen bij een vraag). Elk punt heeft er één, ook bij de security specialist, en `check-report` weigert een rapport zonder. Een oud rapport blijft zonder label op het bord staan.
- D46 Releases: Welke tickets gingen met een build mee? Die van de pull requests waarvan de merge-commit tussen de commit van de vorige build naar dezelfde omgeving en die van deze build zit (GitHub compare, alleen lezen, één keer per paar, tot 1000 commits); een pull request met `Built from:` telt niet. Het ticket is het issue dat de pull request sluit. Per build staan eerst de aantallen en de tickets met regels om na te klikken, per epic; opgevouwen de rest. Een ticket dat ook iets onder het pad veranderde, zegt dat. De eerste build die het bord ziet heeft geen tickets: het bord raadt niet.
- D47 Releases: Wat zie ik bij een teruggedraaide build? "Rolled back to <commit>", met de tickets die er niet meer in zitten; die staan dan weer bij "Merged, in no build yet". Een build van een commit buiten de standaardbranch (compare zegt diverged) toont de tickets die erbij kwamen en één regel dat hij niet van de standaardbranch is.
- D48 Board: Houdt het bord het samenvoegen tegen als een pull request op een breed ticket wacht? Nee. Het toont waarop hij wacht, op Home, op Overview, op de kaart en boven de keuzes in het ticket; de knop blijft aan, zoals bij een rood oordeel (D25). Jij zegt de lead wanneer hij verder mag.
- D49 Overview: Wat zegt het bord als het iets niet kon lezen? Dat het dat niet weet, en nooit "niets" of "klopt". Op Overview staat dan geen "Nothing is waiting for you" maar welk project niet (helemaal) gelezen kon worden, en dat daar iets kan wachten. Hetzelfde geldt op Home, ook bij een project dat nog begint, voor de kaart van de specs en voor "Still to come" bij het securityrapport. Een bestand zonder werk voor jou telt daarbij niet mee: de uitkomsten van een terugblik, de bewaarde kopieën, de tijden van tickets en de schetsen van een ontwerp.
- D50 Hoe het team loopt: Hoe zie ik welke soort punt terugkomt? Op de tab Team, onder The last 14 days: hoeveel punten de reviews vonden en per soort, naast de 14 dagen daarvoor, en welke soort in de meeste tickets zat, vanaf twee tickets en twee pull requests. Het stelt geen doel en kleurt niets; punten zonder soort staan apart.
- D200 Home en Specs: In welke volgorde wachten dingen op mij? Eerst de keuzes en de chats, dan de reviews: waar de meeste open tickets op wachten staat eerst, ook via een ander ticket, en bij evenveel wat het langst wacht. Daarna de briefs en de vragen van de specs.
- D213 Home en Specs: Wacht iets op mij dat niet is ingericht? Nee. Het staat ingeklapt onderaan Home en telt niet mee onder Waiting for you of op Overview.

- D51 Team: Waar staat wat we van reviews leren? In `docs/conventions.md`, "Zo doen we het hier", in de repository van het project: kort, en de coder en de reviewer melden dat ze het lazen. Een nieuwe afspraak telt pas als je de pull request samenvoegt.
- D52 Server van het bord: Wie beslist dat een actie alleen in een privé-repository mag? Eén controle, in `src/private-only.mjs`. Elke plek die iets van een project naar een repository schrijft (feedback afhandelen, een idee toevoegen, sorteren of ticket maken, een issue voor een verzoek, de security specialist aanzetten en starten) vraagt die functie, met wat GitHub op dat moment over de repository zei. Alleen `true` laat door; weet het bord het niet, dan is het antwoord nee.
- D159 Server van het bord: Moet ik het bord vertellen waar mijn ontwerpen staan? Nee. Het leest elke map onder de ontwerpen van het project, één ontwerp per map; de map die je eerder noemde werkt nog.
- D59 Team: Wat doet het bord als GitHub even niet antwoordt? `watch` gaat door met wat geen GitHub nodig heeft (antwoorden, goedkeuringen, verzoeken op deze computer) en meldt de fout één keer. Een afwijzing kijkt eerst wat al op het issue staat en doet alleen wat ontbreekt; stopt ze halverwege, dan zegt de melding wat gelukt was en maakt een tweede poging het af. Bij een nieuw idee staat de notitie voor de lead er eerder dan het bord opnieuw leest.

- D55 Team: Bedenkt het bord zelf een keuze? Nee. Alleen de lead zet er een op, met `node team.mjs ask`, op het moment dat hij haar in de chat stelt; het bord bedenkt niets en toont wat er staat.
- D56 Gegevens op deze computer: Gaan de keuzes van de lead naar GitHub? Nee. Ze staan in data/, en git negeert die.
- D60 Team: Is een klik op een keuze een go voor meer? Nee. Het is het antwoord op die ene vraag, en wat de lead daarna mag staat per soort antwoord in zijn rol.
- D57 Claude desktop: Staat een chat er nog als zijn keuze al op het bord staat? Nee. Dan staat alleen de keuze er, met een knop naar de chat, zolang de lead haar niet heeft afgehandeld.
- D142 Claude desktop: Hoe weet het bord wie er aan een brief werkt? Aan de titel die het team een sessie geeft als het haar start; alleen die titel, de tijden en of ze gearchiveerd is. Is die sessie weg, langer dan een dag stil of is niet bekend wanneer ze iets deed, dan zegt het bord wat de staat van de brief vertelt en raadt het nooit een rol. Kon het de sessies niet lezen, dan zegt het dat het niet weet wie er aan zet is.
- D146 Board: Staan onder "Needs you" dezelfde tickets als op Home? Ja: beide lezen dezelfde lijst, dus een ticket kan niet op de een wachten en op de ander niet.
- D58 Board: Wanneer staat een ticket op Done? Als het issue dicht is en er geen pull request meer open staat voor het ticket. Staat er nog wel een open pull request, dan bepaalt die de kolom (Building, Pre-review of Your review, met dezelfde regels als bij een open issue), telt het ticket mee onder "Waiting for you" en zegt de kaart in tekst dat het issue dicht is en de pull request nog open. Het bord sluit of heropent nooit een issue.
- D62b Board: Zegt het bord "Would merge" als security een belangrijk punt open heeft? Nee, dan is het oordeel rood, met de reden erbij, ook als dat punt uit een rapport over een oudere commit komt. Samenvoegen blijft jouw keuze.
- D83 Board: Verdwijnt er iets uit het paneel van een review? Nee. Onder de keuze staan twee vouwen: Details, met de pull request, de rapporten met de punten waarover niets te kiezen is, waar het op wacht en het ticket, en Notes for the agent, met de code, de teksten voor de pull request, wat is nagekeken en de sessies.
- D84 Board: Wat zie ik als ik een review open? Eerst waar het over gaat, dan de keuze: het oordeel in één regel, elk belangrijk punt met een vinkje, de kleine punten samen in één regel, en de knoppen. Wat ik kan kiezen is niet veranderd.
- D85 Board: Kan ik samenvoegen nadat ik een fix vroeg? Nee, niet zolang het verzoek er staat. Ik trek het in, of ik wacht op de nieuwe review. Het paneel zegt wat ik vroeg en waar het verzoek is.
- D208 Board: Kan ik in één klik vragen wat geadviseerd is? Ja, met Fix recommended: elk open punt met "nu doen" van de reviewer en van security, en het conflict. Een vraag beantwoordt het nooit voor je. Is er een belangrijk punt of een conflict, dan valt die knop op, anders Approve and merge.

- D53 Gegevens op deze computer: Komt de terugblik in de repository? Nee. De terugblik en de uitkomst per punt staan bij het plan in data/, ook bij een openbare repository. Het ticket toont bij elk punt de uitkomst (alleen hier, in de hele oplossing aangepakt, of ervan geleerd); het geheel staat op Team bij het plan ("Per plan"), en Home linkt erheen; alleen een plan dat daar niet staat houdt het onder het plan op Home.

- D61 Team: Wanneer kijkt de architect terug? Na elk plan waarvan alle tickets dicht zijn, en meteen bij een punt zonder uitkomst dat belangrijk is, of dat klein is, terugkomt (dezelfde soort in hetzelfde bestand als in een eerdere pull request) en nog open staat. Een klein punt dat in het nieuwste rapport hersteld is wacht niet. `node team.mjs status` zegt het onder "For the architect"; de lead start dan één terugblik over alles wat wacht, nooit meer dan één tegelijk. Weet het bord iets niet te lezen, dan zegt het dat, en telt dat niet als "niets".
- D62 Team: Wie kijkt of een punt uit het securityrapport ook elders speelt? Dezelfde terugblik: de architect, met dezelfde uitkomsten. Heeft het project een security specialist, dan leest die een breed ticket met `**Sensitive:** yes` voor het geplaatst wordt, en zet hij het risico in `docs/security.md`.
- D179 Team: Wat is een module op de kaart? Een onderdeel waarvan de regel place het woord module heeft. Wat als module telt, is de afspraak van het project zelf; het bord leest de kaart en neemt niets aan over de code.
- D63 Gegevens op deze computer: Komen testrapporten in de repository? Nee. Ze staan met hun schermafdrukken in data/, ook bij een openbare repository.
- D64 Team: Wanneer is de tester zeker van een bug? Als iets echt niet werkt of de layout kapot is, volgens een bron die hij noemt, hij het twee keer zag na een verse start, en hij de stappen en het bewijs geeft. Anders kies jij.
- D65 Team: Heeft elke wijziging in de code een unit test? Ja. De coder schrijft er een die faalt zonder de wijziging. Alleen tekst, documenten of opmaak, alleen de tests of de automatische controles op GitHub, of alleen opruimen zonder dat de werking verandert, hebben er geen, met de reden in de pull request. Een ontbrekende test houdt het samenvoegen tegen als de wijziging er helemaal geen heeft, als een regel van "Done when" of het doel van het ticket ongemerkt stuk kan, of als het stuk beslist over gegevens, rechten, geheimen, samenvoegen, kosten of wat deze computer verlaat, en bij twijfel. Elk ander stuk is samen één klein punt, dat nooit zelf een ronde begint.
- D66 Team: Gaat er iets van deze computer naar buiten als de schermen getest worden? Nee. Playwright, alleen voor testen en vastgepind, stuurt een browser op deze computer naar de demo op 127.0.0.1. GitHub draait die tests op zijn eigen machine met dezelfde verzonnen demo (D318); het kijkt bij elke pull request en elke week met npm audit of er een kwetsbaarheid bekend is.
- D68 Team: Hoe weet de tester hoe hij een project start? Uit docs/testing.md in de repository van het project: start met verzonnen gegevens, breedtes, commando's en wat hij nooit opent. Zonder dat document test hij niet.
- D67b Team: Start het bord een test? Nee. De lead start de tester, na de laatste merge van een epic en als jij het vraagt. Hij test alleen op deze computer, met verzonnen gegevens, en lost niets op.
- D86 Team: Hoe weet ik of een punt de moeite waard is? Bij elk punt staat wat ik ervan merk en wat er gebeurt als ik het laat, in gewone woorden, en wat de reviewer zou doen, met de reden. Dat geldt ook voor een klein punt en voor een punt van security. Het advies vinkt niets aan: ik kies. Alleen met auto-fix aan gaat een klein punt met het advies om het nu te doen vanzelf mee.
- D81 Team: Wie schrijft waar een pull request over gaat? De reviewer, in zijn rapport, in twee of drie zinnen voor iemand die het ticket niet kent. Het bord neemt niets over uit het ticket; bij een ouder rapport zegt het dat er nog geen samenvatting is.
- D80 Team: Welke tickets gaan niet vanzelf door? De gevoelige, die inloggen, rechten, gegevens of koppelingen raken, en de grote, met heel veel bestanden: die gaan alleen vanzelf op de ruimste stand van auto-merge (D258). Een wijziging aan de regels voor samenvoegen gaat nooit vanzelf. De architect markeert ze in elk project.
- D218 Team: Met welk gereedschap worden de schermen van een project getest? Met Playwright, tenzij het project al een ander gereedschap heeft dat werkt, of Playwright het niet kan.
- D169 Team: Valt de security specialist mijn product aan? Nee. Hij bedenkt aanvallen op papier, uit de specs, de besluiten en de code, en schrijft geen aanval op die werkt.
- D170 Team: Wie zegt dat een maatregel gebouwd is? De security specialist, nadat die het in de code zag. Tot dan zegt het bord "Merged, not seen".
- D171 Team: Vergelijkt het bord mijn project met een baseline? Nee. De security specialist doet dat, met de baselines die jij voor het project koos, en het bord laat het alleen zien, met de datum.
- D199 Team: Kan het team meerdere tickets in één keer bouwen? Ja, kleine, met één coder, één pull request en één review; binnen een plan kies je het per plan (losse tickets: D363). Elk ticket houdt een eigen kaart, en de kaarten gaan samen door de kolommen.
- D111 Team: Wie schrijft de stories van een prototype? De architect. Hij leest het prototype op één vaste commit en schrijft per story wat het doet, waar je het vindt en wat er al in het product zit. Jij leest ze na; klopt er iets niet, dan zeg je het de lead.
- D206 Board: Kan de lead een merge tegenhouden? Nee. Hij kan adviseren te wachten, en dan vraagt het bord je nog niet, behalve als er een belangrijk punt openstaat. Samenvoegen kan altijd.
- D59b Board: Wacht een kaart op het securityrapport? Ja, als er een security-review bij de pull request hoort: in een project met een security specialist, bij een gevoelig ticket of een wijziging aan een dependency, of als hij er al een sessie of rapport voor heeft. Het bord ziet dat zelf. Dan staat hij pas in Your review als beide rapporten over de nieuwste commit gaan; tot dan zegt de kaart welk rapport nog komt. Een project zonder die rol wacht nooit.
- D212 Team: Doet de tester bij elk project mee? Ja, tot je hem voor dat project uitzet. Zonder docs/testing.md test hij niets.
- D203 Team: Hoeveel tickets kunnen samen? De grootte beslist, met hoogstens vijf tickets: gepland hoogstens zo'n twaalf bestanden code, gebouwd hoogstens zo'n zestien bestanden en 450 regels code. Tests en documenten tellen niet mee. De architect en de lead schatten het; het bord telt geen bestanden of regels.
- D361 Team: Hoor ik het als een project niet verder kan zonder mij? Ja: de lead stuurt één bericht naar je telefoon met de vraag, de keuzes en zijn advies eerst. De rest staat in de chat, waar je kunt antwoorden zonder het bord. Per onderwerp één keer, nooit over voortgang en niet tijdens een pauze of terwijl je met de lead praat. Het komt alleen aan met Remote Control aan voor de sessie van de lead, en die zet hij alleen op jouw woord aan; zonder dat wacht de vraag in de chat en op het bord.
- D110 Gegevens op deze computer: Komen de stories van een prototype in een repository? Nee. Ze staan in data/, ook bij een besloten repository. Alleen wat een ticket ervan nodig heeft, staat in dat ticket, in de eigen repository van het project.
- D210 Gegevens op deze computer: Hoe weet het bord wat een project heeft klaargezet? Het kijkt naar wat er echt is; alleen "ja", "later" en "niet nodig" worden bewaard, op deze computer.
- D124 Server van het bord: Leest het bord GitHub als er geen pagina openstaat? Ja, elke tien minuten, alleen om op deze computer te noteren in welke kolom een ticket staat en of het een conflict heeft. Op GitHub verandert het niets.
- D204 Server van het bord: Uit welke map neemt het bord een reviewrapport over? Alleen uit die van de nieuwste sessie van de reviewer (of de security specialist) van die pull request, als die klaar is. Bij twijfel neemt het niets over en zegt de kaart waarom.
- D195 Server van het bord: Leest het bord elke keer alles opnieuw van GitHub? Nee, alleen wat veranderd is, en één keer per dag alles, of als je op Refresh klikt.
- D75 Server van het bord: Wie zet auto-fix en auto-merge aan? Alleen jij, op het bord, per project en los van elkaar. Ze staan eerst uit en blijven na een herstart zoals ze waren. Dat controleert het bord met een eigen aantekening in je gebruikersmap, buiten de map van het bord: kan het niet vaststellen dat jij ze zo hebt gezet, dan staan ze uit en vraagt het je opnieuw te kiezen. Geen sessie en geen commando verandert ze. Verandert hun bestand van buiten, dan zet het bord ze uit. Een project dat later op het bord komt, begint met beide uit, en haal je een project van het bord, dan gaan ze uit.
- D140 Pagina van het bord: Betekent een kleur op elk scherm hetzelfde? Ja: amber is altijd "het wacht op jou". De regels staan in docs/design/, en het bord toont ze onder Design system.
- D141 Pagina van het bord: Werken mijn oude links nog? Ja: elk scherm heeft zijn adres gehouden, en een tab is alleen een groep schermen.

# Withdrawn
- D155 Home en Specs: Toont Specs nog de hele kaart in één keer? Nee. Het toont drie weergaven, één tegelijk; de hele tekening staat ingeklapt eronder. Ingetrokken op 2026-12-28: Specs tekent nu het hele product in één tekening.

# Open questions
- Claude desktop: Blijven de sessiebestanden leesbaar na een update van Claude desktop? [gap]
