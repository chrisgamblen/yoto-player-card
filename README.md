# Yoto Player Card

A Home Assistant card for a Yoto player, using the built-in [Yoto integration](https://www.home-assistant.io/integrations/yoto/).

- **What's playing:** cover, card name, chapter and progress. Long lines drift to their end and back.
- **Controls:** play/pause, stop, library and a sleep timer.
- **Library:** opens inside the card. A searchable grid of covers, then a card's chapters with "Play from the start" on top.
- **Today:** the history button opens a slim bar of playing and paused time from midnight to now.
- **Idle:** a slim row with a "Choose a card" button. It grows into the player when something starts.

It uses your Home Assistant theme's colours, and Mushroom's font sizes when your theme sets them.

![The player, its library and a card's chapters](preview.png)

## Installation

### HACS (recommended)

1. In Home Assistant, go to **HACS**.
2. Click the three dots in the top right and select **Custom repositories**.
3. Add `https://github.com/chrisgamblen/yoto-player-card` with the type **Dashboard**.
4. Search for **Yoto Player Card** and click **Download**.
5. Reload your browser.

### Manual

1. Copy `yoto-player-card.js` to `/config/www/yoto-player-card/`.
2. Go to **Settings > Dashboards > ⋮ > Resources** and add `/local/yoto-player-card/yoto-player-card.js` as a JavaScript module.
3. Reload your browser.

## Use

```yaml
type: custom:yoto-player-card
entity: media_player.kids_yoto
```

| Option | Default | |
|---|---|---|
| `entity` | required | The Yoto's `media_player`. |
| `name` | the entity's name | The first line. |
| `sleep_timer` | found by name | A `timer` helper. For `media_player.kids_yoto` the card looks for `timer.kids_yoto_sleep`; for `media_player.sam_s_yoto` also `timer.sam_yoto_sleep`. `false` hides the button. |
| `sleep_minutes` | `[10, 20, 30]` | The lengths each tap moves through, in minutes. |

Tap the button until it shows the length you want, and the timer starts when the line along the bottom fills. Tap a running timer and then "Cancel?" to stop it, or do nothing to keep it.

The card only starts and cancels the timer. Fading out and stopping when it finishes is up to a Home Assistant automation, so it works with every dashboard closed. [`examples/sleep-timer.yaml`](examples/sleep-timer.yaml) has the timer, a fade-out script and the automations.

## Good to know

- "Play from the start" plays the first chapter from its beginning.
- The integration doesn't report a card's author or its chapter lengths while browsing, so the library doesn't show them.
- The playing chapter is highlighted by matching its title, because the integration doesn't say which chapter id is playing.
- The integration reads the library when it starts. If a new card is missing, reload the integration.

## Embedding

For a card that hosts this one, such as a room popup:

```js
const player = document.createElement("yoto-player-card");
player.setAttribute("embedded", "");   // a tile on the host's background
player.setConfig({ type: "custom:yoto-player-card", entity, name });
player.hass = hass;                    // and again on every hass update
```

Tapping Library or "Choose a card" fires `yoto-library-open` (it bubbles; `detail` is `{ entity }`). Call `preventDefault()` to handle it yourself; otherwise the card opens the library in place.

To show the library in the host's own sheet:

```js
const panel = document.createElement("yoto-library-panel");
panel.entity = entity;
panel.hass = hass;                     // and again on every hass update
panel.addEventListener("yoto-library-close", closeSheet);
```

The panel has its own header with a back button. It fires `yoto-library-close` when that is tapped at the top level, or once something has been chosen. For a system back button, call `panel.back()`: it returns `true` if it went up a level, and `false` when the host should close the sheet. Add the `scroll` attribute if the panel should scroll by itself instead of with the page.

Not affiliated with Yoto.
