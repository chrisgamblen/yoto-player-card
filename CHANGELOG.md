# Changelog

## v0.6.2

- Slimmer progress bar: 2px instead of 3px, to match the other cards.

## v0.6.1

- Stop also cancels a running sleep timer.
- The example automation clears the timer when the player stops after being paused, too.

## v0.6.0

- Active buttons keep the text colour for their icon and words. The tint and outline show that they're on.
- Buttons light up when Home Assistant accepts a command and flash red when it refuses one.
- In the library, the card that's playing keeps its outline and the chapter that's playing has a tint, instead of coloured text.
- A slightly larger history icon, and the same smooth motion for every change of size.

## v0.5.0

- All buttons are 34px, the same as in the idle row, with a larger invisible area around them so they're still easy to tap.

## v0.4.1

- The stopwatch hand ticks exactly as the countdown's seconds change.
- Opening and closing Today or the library changes the size of the card smoothly.

## v0.4.0

- New sleep timer button. Tap through 10, 20 and 30 mins, and the timer starts once the line along the bottom fills.
- Tapping a running timer shows "Cancel?". Tap again to cancel, or do nothing to keep the countdown.
- A time you've picked still starts if you close the card before the line fills.

## v0.3.1

- The idle row is more compact: 34px buttons and smaller side padding, to sit level with other one-row cards.

## v0.3.0

- Active buttons have a soft outline and a light tint.
- Text follows Mushroom's font sizes when your theme sets them.
- Slimmer progress bar, a little more side padding, and long titles fade at the edge.

## v0.2.4

- The line above Today runs the full width of the card.

## v0.2.3

- More room around Today, with a faint line above it.

## v0.2.2

- The history button stays in the same place when the card is idle.

## v0.2.1

- Idle is now a single slim row that grows into the player when something starts.

## v0.2.0

First release.

- What's playing: cover, card, chapter and progress, with play/pause and stop.
- Card library with search and chapters.
- Today's listening, from midnight to now.
- Sleep timer that works with a Home Assistant `timer`.
