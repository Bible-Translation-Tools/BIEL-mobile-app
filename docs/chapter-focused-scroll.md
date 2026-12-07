# Reading screen: chapter-focused scrolling

The reader rests on one chapter at a time, as the YouVersion Bible app does. The active chapter is drawn at full strength and its neighbors are faded. A fling stops at the end of the active chapter, and moving on to the next chapter takes a deliberate gesture.

See also: [Audio auto-scroll](./reading-autoscroll.md).

## Behavior

| Gesture | Result |
|---------|--------|
| Fling inside a chapter that would stop inside it | Native momentum runs untouched |
| Fling that would pass the chapter end | Eases to a stop at the end, with a peek of the next chapter |
| Short drag past the end (under ~300dp) | Springs back to the same rest point |
| Long drag past the end | Focus moves to the next chapter while the finger is down; on release the list settles at its top |
| Fling started from rest at the end | Moves on and settles at the next chapter's top |

The same rules apply going up.

## Key files

| File | Role |
|------|------|
| `src/domain/chapter-focus.ts` | Pure rules, all worklets: rest bands, drag focus, scroll velocity, fling distance, release plan |
| `src/hooks/use-reader-scroll.ts` | The chapter window and `setActiveChapter` |
| `src/hooks/use-chapter-focus-scroll.ts` | Runs the rules on the UI thread for each scroll event, and settles the list |
| `src/components/reading/chapter-item.tsx` | Reports its span with `onLayout`; fades when not active |
| `src/app/read.tsx` | Renders the mounted chapters in an `Animated.ScrollView` |

## Chapter window

`useReaderScroll` holds a `ChapterWindow`: `{ before, active, after }`, with up to two fetched chapters on each side, nearest first. Only these chapters are mounted, and the same two on each side are kept in a cache, so moving to a neighbor is synchronous.

Two are mounted on each side, not one, so that a neighbor has the chapter beyond it laid out. A neighbor's rest band is the one it rests in once it has focus, with a peek of both of its own neighbors. For a chapter shorter than the viewport, such as Psalm 117, that band is a single offset, its top minus the `peekAboveFraction` peek, and the list shows the chapter after it below. With only one neighbor mounted, the list could not reach that offset before the window moved on: a flick back from Psalm 118 stopped at the top of the content, a drag back could never pass the flip point, and the list rested 72dp off once Psalm 116 mounted.

`setActiveChapter(chapter)` is the only way to move the window. `activeChapter` is the one source for the toolbar title, download context, reading checkpoint, and audio prev/next.

If the next chapter fails to load, the not-available footer shows below the active chapter.

## Rest bands

Each chapter has a range of scroll offsets it can rest in:

```
top    = span.top - viewport × peekAboveFraction                (-Infinity for the first chapter)
bottom = max(top, span.top + span.height - viewport × (1 - peekBelowFraction)) (+Infinity for the last chapter)
```

`viewport` is the list height less the open audio panel. A chapter shorter than the viewport rests only at its top.

## Threads

The gesture runs on the UI thread. A Reanimated `useAnimatedScrollHandler` gets `onBeginDrag`, `onScroll`, `onEndDrag`, and `onMomentumEnd` as each native event fires, and it decides there. The JS thread is too late for this. On a fast fling it saw its first scroll event about 450ms after release, when the list was already ~3000dp further on.

The JS thread owns the chapter window, the spans from `onLayout`, and the list height. It copies them to the UI thread as a `FocusLayout` shared value whenever one of them changes, and it copies the active chapter as a second shared value. The UI thread runs `getFocusAround` on that copy to get the rest bands. When a gesture moves focus, the UI thread updates its copy of the active chapter at once, then calls `setActiveChapter` on the JS thread through `scheduleOnRN`. `setIsInteracting` reaches the JS thread the same way.

## Gestures

**During a drag**, once the offset passes the midpoint between the active chapter's bottom and the next chapter's top (plus `flipHysteresis`), focus moves to the next chapter. The toolbar title and the fade change while the finger is still down. The upward case is the mirror image.

**Velocity** is measured from the offsets and timestamps of the scroll events in the last 64ms (`velocityWindow`). The velocity that Android reports at release is often zero after a fast flick, so the plan does not use it.

**On release**, `planRelease` picks one of three plans:

1. **Commit.** The drag started at rest on an edge (within `restSlop`), the finger went past that edge, and the release is faster than `commitVelocity`. Focus moves to the neighbor and the list settles at its near edge.
2. **Settle.** The offset is outside the active band, or the predicted fling stop is past an edge. The list eases to that edge.
3. **Momentum.** Anything else: the native fling runs.

**During the native fling**, `planRelease` runs again on every scroll event, with the velocity measured so far. When its predicted stop passes an edge, the native fling keeps its full speed until it is a brake away from the edge: the distance an ease of `brakeTime` (180ms) covers when it starts at the current speed, `speed × brakeTime / 3`. Then the list eases onto the edge from that speed, as YouVersion does. Taking over earlier, as soon as the stop was predicted, turned a hard flick in a medium chapter into a slow glide of up to 2s at a lower speed than the finger. The ease starts one frame along its path, because a timing animation otherwise shows its start value for a whole frame and the takeover stalled. A fling that starts on a rest edge and passes that edge moves on to the neighbor, as a commit. This step catches flicks whose release looked still. Such a flick has a release velocity of zero and no drag movement, but its fling has a velocity on the first frame. If the fling ends outside the band anyway, the list eases back in.

The fling stop is predicted with Android `OverScroller` spline physics, and with `v * 0.998 / 0.002` on iOS.

**The settle** is a Reanimated `withTiming` with `Easing.out(Easing.cubic)` that drives `scrollTo`. When the list is already moving toward the target, the duration is `3 * distance / speed`, which makes the starting speed of the ease match the release speed. That duration is clamped to 180–2000ms, or 180–400ms when moving on to a neighbor so the next chapter slides into place quickly even after a slow flick. A spring back with no speed toward the target takes 320ms. A new touch cancels the settle. On Android, the native `scrollTo` command stops a running fling, so the settle takes over from it.

## Mounting and layout

- **Frozen during a gesture.** The mounted chapters change only at rest, from drag start until the settle or momentum ends. Offsets and spans measured during a gesture therefore stay in the same coordinates. A far chapter is added or dropped after the list stops.
- **Anchored on the active chapter.** `maintainVisibleContentPosition.minIndexForVisible` is the active chapter's index, so dropping the chapter above or resizing text keeps the active chapter still, not the faded one.
- **Initial reveal.** On load, the list jumps without animation to the requested chapter's rest top once its spans and its neighbors' spans are known.

## Tuned values

| Value | Setting | Why |
|-------|---------|-----|
| `peekAboveFraction` | 0.2 of the viewport | A few faded lines of the previous chapter above the heading (about 140dp on a Pixel 3a) |
| `peekBelowFraction` | 0.5 of the visible list | The chapter's last verse rests mid-screen, readable without scrolling into the next chapter |
| Flip point | Midpoint + 24dp | About 160dp past the rest edge on the Pixel 3a (635dp visible list): a 300px pull springs back and a 600px drag flips |
| `commitVelocity` | 0.5 dp/ms | A short flick from rest moves on; a slow pull does not |
| `velocityWindow` | 64ms | About four frames at 60Hz: enough samples to smooth a fling, short enough to follow the finger |
| `restSlop` | 12dp | Treats a drag that starts on the edge as starting from rest, despite rounding |
| Neighbor opacity | 0.35, 180ms fade | Matches YouVersion's 0.35–0.4 |
| Settle duration | `3 * d / v`, 180–2000ms | Matches release speed; 2000ms covers Android's ~1.9s natural fling at top speed |
| `brakeTime` | 180ms | A flick near a chapter edge keeps full speed, then brakes in about 150–200ms, measured against YouVersion on a Pixel 3a |
| Move-on duration cap | 400ms | Moving to a neighbor slides about half a screen; matching a slow flick's speed took up to 2s |

## Differences from YouVersion

- YouVersion stops a fling with a small overshoot and spring (~22px). Here the fling eases out with no overshoot.
- The settle is a timing curve, not native momentum, so its feel differs slightly from a native fling.

## Testing

`src/domain/__tests__/chapter-focus.test.ts` covers the bands, flip point, velocity, and release plans. Gesture feel needs a device: try a hard fling, a short pull past the end, a long drag, and a flick from rest, in both directions.
