# Releases

Agent board rolt niets uit. Het draait alleen op de computer van de gebruiker, en er is geen sandbox en geen testomgeving.

## Environments
<!-- Het bord leest deze lijst en niets anders in dit bestand. -->
None.

## When we roll out
Er is niets om uit te rollen. Een nieuwe versie is de standaardbranch op GitHub; de gebruiker haalt hem binnen wanneer hij wil.

## Who rolls out
De gebruiker, op zijn eigen computer: `git pull` in de map van het bord, en het bord opnieuw starten (zie de README). Buiten GitHub gebeurt er niets.

## How GitHub sees it
Er is geen map van een omgeving, dus geen merge die iets laat meegaan en geen pull request met `Built from:`. Elke merge op de standaardbranch is alleen nieuwe code.

## When it fails
Start het bord na `git pull` niet of niet goed, dan zie je dat meteen in de terminal. Terugdraaien kan met `git checkout` van de vorige commit, en het bord opnieuw starten.
