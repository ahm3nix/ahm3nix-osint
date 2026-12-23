# Before selling or going commercial

Checked 2026-12-23 against `DATA_SOURCES.md` and a web search. This is a
checklist, not legal advice. "Confirm" marks a point whose current official
terms were not read in full.

## Not allowed commercially: remove, replace or get permission

| Source | Used for | What to do |
| --- | --- | --- |
| OpenSky Network | Main flights feed | Get a written licence, or use another feed |
| TeleGeography (bundled) | Submarine cables | Delete `src/data/local_data/telegeography_submarine_cables/`, or buy a licence |
| Bhote Koshi event pack (bundled) | Nepal scene and story | Remove the images, `src/data/bhoteKoshiFloodPath.json` and the scene, or get permission |
| Google News RSS | News search, country media, cockpit news | Replace it (GDELT allows commercial use with credit) |
| Open-Meteo free API | Air-quality estimates and other weather requests | Buy their commercial plan, or remove it |
| S2 Underground GhostMaps | GhostMaps layer | Remove it, or get permission |
| iNaturalist | Wildlife sightings and photos | Keep only records and photos whose licence allows it |
| Smithsonian volcanoes | Data library | Remove it, or get permission |
| GBIF | Data library | Some records are non-commercial: filter or remove |
| FL511 and Houston TranStar cameras | Off by default | Keep them off without written permission |

## Paid account or agreement

| Source | What to do |
| --- | --- |
| Esri World Imagery and place names | Confirm: use an ArcGIS account and key, and show "Powered by Esri" |
| Google 3D, Places, Street View | Own billed key; keep the Google credit; never store the content. Confirm the current terms |
| TomTom, Liveuamap, World News API | Own plan; its terms apply |

## Unclear: ask first

| Source | Why |
| --- | --- |
| AISStream (ships) | No formal terms found |
| adsbdb (flight routes) | Its route data may not be copied without permission |
| Traffic cameras | Each operator has its own terms; see `DATA_SOURCES.md` |

## Allowed with credit

adsb.lol and OpenStreetMap (ODbL: credit, and share changes to the data),
GDELT, NASA, NOAA, USGS, Copernicus/Sentinel, Wikidata, Natural Earth.

## Planned: Free and Paid versions

Not started; postponed on 2026-12-23. One app with two versions, and one list
where each data source is set to Free, Paid or both. Proposed start: Free has
every source; Paid leaves out those under "Not allowed commercially" and warns
when one is added. Then replace what Paid is missing, flights and news first.
