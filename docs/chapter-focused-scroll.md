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
| `src/domain/chapter-focus.ts` | Pure rules: rest bands, drag focus, fling distance, release plan |
| `src/hooks/use-reader-scroll.ts` | The chapter window and `setActiveChapter` |
| `src/hooks/use-chapter-focus-scroll.ts` | Connects the rules to the `ScrollView` and settles on the UI thread |
| `src/components/reading/chapter-item.tsx` | Reports its span with `onLayout`; fades when not active |
| `src/app/read.tsx` | Renders the mounted chapters in an `Animated.ScrollView` |

## Chapter window

`useReaderScroll` holds a `ChapterWindow`: `{ prev, active, next }`. Only these three chapters are mounted. Chapters up to two on each side are kept in a cache, so moving to a neighbor is synchronous and its own neighbor is usually ready.

`setActiveChapter(chapter)` is the only way to move the window. `activeChapter` is the one source for the toolbar title, download context, reading checkpoint, and audio prev/next.

If the next chapter fails to load, the not-available footer shows below the active chapter.

## Rest bands

Each chapter has a range of scroll offsets it can rest in:

```
top    = span.top - peekAbove                                   (-Infinity for the first chapter)
bottom = max(top, span.top + span.height + peekBelow - viewport) (+Infinity for the last chapter)
```

`viewport` is the list height less the open audio panel. A chapter shorter than the viewport rests only at its top.

## Gestures

**During a drag**, once the offset passes the midpoint between the active chapter's bottom and the next chapter's top (plus `flipHysteresis`), focus moves to the next chapter. The toolbar title and the fade change while the finger is still down. The upward case is the mirror image.

**On release**, `planRelease` picks one of three plans:

1. **Commit.** The drag started at rest on an edge (within `restSlop`), the finger went past that edge, and the release is faster than `commitVelocity`. Focus moves to the neighbor and the list settles at its near edge.
2. **Settle.** The offset is outside the active band, or the predicted fling stop is past an edge. The list eases to that edge.
3. **Momentum.** Anything else: the native fling runs. If it ends outside the band anyway, the list eases back in.

The fling stop is predicted with Android `OverScroller` spline physics, and with `v * 0.998 / 0.002` on iOS.

**The settle** runs on the UI thread. A Reanimated `withTiming` with `Easing.out(Easing.cubic)` drives `scrollTo`. When the list is already moving toward the target, the duration is `3 * distance / speed`, which makes the starting speed of the ease match the release speed. That duration is clamped to 180–2000ms. A spring back with no speed toward the target takes 320ms. A new touch cancels the settle.

## Mounting and layout

- **Frozen during a gesture.** The mounted chapters change only at rest, from drag start until the settle or momentum ends. Offsets and spans measured during a gesture therefore stay in the same coordinates. A far chapter is added or dropped after the list stops.
- **Anchored on the active chapter.** `maintainVisibleContentPosition.minIndexForVisible` is the active chapter's index, so dropping the chapter above or resizing text keeps the active chapter still, not the faded one.
- **Initial reveal.** On load, the list jumps without animation to the requested chapter's rest top once its spans and its neighbors' spans are known.

## Tuned values

| Value | Setting | Why |
|-------|---------|-----|
| `peekAbove` | 72dp | One or two faded lines of the previous chapter above the heading, as in YouVersion |
| `peekBelow` | 128dp | About 360px of the next chapter on the test phone, inside YouVersion's 300–400px |
| Flip point | Midpoint + 24dp | On a phone this is ~300dp past the end: a 300px pull springs back and a 1200px drag flips |
| `commitVelocity` | 0.5 dp/ms | A short flick from rest moves on; a slow pull does not |
| `restSlop` | 12dp | Treats a drag that starts on the edge as starting from rest, despite rounding |
| Neighbor opacity | 0.35, 180ms fade | Matches YouVersion's 0.35–0.4 |
| Settle duration | `3 * d / v`, 180–2000ms | Matches release speed; 2000ms covers Android's ~1.9s natural fling at top speed |

## Differences from YouVersion

- YouVersion stops a fling with a small overshoot and spring (~22px). Here the fling eases out with no overshoot.
- The settle is a timing curve, not native momentum, so its feel differs slightly from a native fling.

## Testing

`src/domain/__tests__/chapter-focus.test.ts` covers the bands, flip point, and release plans. Gesture feel needs a device: try a hard fling, a short pull past the end, a long drag, and a flick from rest, in both directions.
