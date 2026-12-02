# Armée de l'Air livery — sources

What `npm run livery:build` (`scripts/rafale-livery.js`) reads to paint the
`Rafale.gltf` beside this folder:

| File          | Use                                                                                                                                                                                                                                                                                    |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `panels.json` | Panel lines as polylines in model metres, in three views (top, side, bottom), traced by `scripts/livery/trace-panels.js` off a top view of the Rafale's joints and the Dassault Rafale C three-view by Dr Dan Saranga (the-blueprints.com). The drawings themselves are not kept here. |
| `fonts/`      | Barlow Regular and SemiBold (SIL Open Font License 1.1, see `fonts/OFL.txt`), the typeface of the markings.                                                                                                                                                                            |
