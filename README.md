# Zweedse puzzel maker

Een kleine webapp waarmee je Zweedse puzzels (raadsels met de vraag in het vakje) kunt genereren, spelen en printen.
De woordenbank bouw je op met Excel-uploads: elke upload **voegt toe**, er is geen master-Excel.

## Bestanden

| Bestand | Doel |
|---|---|
| `index.html`, `style.css`, `app.js` | De app zelf (scherm, spelen, printen) |
| `generator.js` | Het algoritme dat het puzzelraster opbouwt |
| `importer.js`, `xlsx-mini.js`, `jszip.min.js` | Excel lezen en schrijven (.xlsx) |
| `storage.js` | Opslag: Supabase als `config.js` is ingevuld, anders alleen in je eigen browser |
| `config.js` | Hier komen je Supabase-URL en key |
| `supabase-schema.sql` | Eenmalig uitvoeren in Supabase (maakt de tabel `words`) |
| `netlify.toml` | Zegt tegen Netlify dat er geen build nodig is |

## Excel-formaat

Eerste werkblad, kolommen **Vraag** en **Antwoord**. Antwoorden: alleen letters (min. 2). Spaties, koppeltekens en accenten
worden automatisch verwijderd (`Den Haag` wordt `DENHAAG`). Hetzelfde antwoord mag met meerdere vragen voorkomen.
Dubbele vraag/antwoord-paren worden overgeslagen. Houd vragen kort (ca. 25 tekens) zodat ze in een vakje passen.

## Volgorde van opzetten

1. Code in GitHub zetten
2. Netlify koppelen aan de GitHub-repo (de app werkt dan al in lokale modus)
3. Supabase-project + `supabase-schema.sql` uitvoeren
4. `config.js` invullen met je Supabase-URL en key 

## Goed om te weten

- De database is (via de anon key) voor iedereen met de link te lezen en te wijzigen. Prima voor privégebruik.
- Alleen `.xlsx` wordt gelezen (geen `.xls` of `.csv`), en alleen het eerste werkblad.
- Puzzels worden niet opgeslagen; print ze of speel ze direct. Een nieuwe klik op Genereren maakt een nieuwe puzzel.
