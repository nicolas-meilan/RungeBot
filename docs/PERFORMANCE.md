# Performance record

What was measured, what changed, and in which version. Add a section per version that is measured; keep the older ones.

## How it is measured

The real server, panel, and overlay of a version, with made-up data, in two visible Chrome windows (panel and overlay apart), 8 to 14 seconds per case, one run each. CPU is the percentage of one core; GPU, the use of the graphics card by that window's GPU process; memory, private MB. It is for comparing versions on one computer: it is neither the desktop app nor OBS, which may draw the overlay at a lower frame rate.

## Next version

Compared with 0.8.15, in the panel. 14 to 20 seconds per case, two runs.

Changes:

- The preview of a new giveaway draws 20 pictures a second instead of 30. The overlay does not change.
- The sample alerts of a new account's welcome dialog keep their colors still and have no glint (`?lite=1` of the alert page). Alerts in the overlay do not change.

| Case | CPU | GPU | Memory |
| --- | --- | --- | --- |
| Giveaways page with no giveaway | 20 → 14 | 0.7 → 0.4 | 642 → 625 |
| Welcome dialog of a new account | 60 → 41 | 3.6 → 2.8 | 590 → 560 |

Where the cost is:

- A battle's preview costs per picture drawn, hardly per pixel: at 30, 20, and 15 pictures a second the dragon page alone took 18, 12, and 8 % CPU.
- In the welcome dialog it is the sample alert, which is animated all the time; without it, the dialog takes 4 % CPU. The blur behind the dialog makes no clear difference.

## 0.8.15

Compared with 0.8.14.

Changes:

- A giveaway that goes on shows the battle's picture in the panel instead of drawing it again (the overlay already does).
- The large music player no longer looks for its place on every frame: on scroll and resize, and every 200 ms.
- A page paused for five minutes closes YouTube's player, and opens it again where the song was.

| Case | CPU | GPU | Memory |
| --- | --- | --- | --- |
| Panel: fight, 14 people | 17 → 0.3 | 0.7 → 0 | 575 → 494 |
| Panel: fight, 300 people | 38 → 0.2 | 0.9 → 0 | 797 → 460 |
| Panel: sign-up, 14 or 300 people | 10–11 → 2 | 0.4 → 0 | 490–580 → 460 |
| Panel: listening, large player | 22 → 8.5 | 1.8 → 1.3 | 655 → 626 |
| Panel: listening, small player | 11 → 8.5 | 1.8 → 1.3 | 650 → 623 |
| Panel: listening, minimized | 6 → 5.5 | 0.6 → 0.6 | 700 → 692 |
| Floating window (imitated in Chrome) | 8.5 → 7.7 | 1.2 → 1.2 | 544 → 565 |
| Panel: paused, player closed | 1 → 0.5 | 0 → 0 | 737 → 614 |
| Overlay: paused, player closed | 0.7 → 0.1 | 0 → 0 | 520 → 425 |
| Overlay: music playing | 10 → 11 | 1.7 → 1.7 | 503 → 501 |
| Overlay: fight, 14 / 300 people | 29 / 56 → 29 / 51 | 1.3 / 1.7 → same | no clear change |

The closed player was measured a few seconds after closing, with the five minutes shortened.

## 0.8.14

Compared with 0.6.1, the last version without music or giveaways.

- The home and Commands pages cost the same in both (0.4 and 1.3 % CPU, about 460 to 510 MB).
- Welcome dialog of a new account: 60 % CPU in both.
- Giveaways page with no giveaway, with its preview: 20 to 31 % CPU.
- Music playing in the overlay: 10 % CPU, 1.7 % GPU, about 250 MB more.

## Not done yet

- The overlay during a fight: measure it in OBS before changing the drawing.
