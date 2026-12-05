# Reading screen — audio auto-scroll

How the text reader keeps the **currently playing verse** visible while audio is playing.

See also: [Chapter audio](./chapter-audio.md) for playback, cues, and the audio panel, and
[Chapter-focused scrolling](./chapter-focused-scroll.md) for how the reader rests on one chapter.

## Overview

Auto-scroll is **scroll-only-when-needed**: if the playing verse is already inside a safe visible band, the list does not move. When the verse moves outside that band (or layout changes), `read.tsx` scrolls the chapter `ScrollView` so the verse sits near the top of the viewport, above the audio panel. The target never leaves the playing chapter's rest band, so near the end of a chapter the list stops where a fling would.

```mermaid
flowchart LR
  Audio[AudioPlayButton]
  State[currentPlayingChapter / Verse]
  Layout[ChapterItem verse layouts]
  Scroll[scrollToPlayingVerse]
  List[ScrollView scrollTo]

  Audio --> State
  State --> Scroll
  Layout --> Scroll
  Scroll --> List
```

## Key files

| File | Role |
|------|------|
| `src/app/read.tsx` | Owns `scrollToPlayingVerse`, the chapter `ScrollView`, and when scroll runs |
| `src/hooks/use-chapter-focus-scroll.ts` | Chapter spans, rest bands, the scroll ref, `liveOffset`, and `viewportHeightRef` |
| `src/components/reading/chapter-item.tsx` | Measures verse Y positions and reports them via `onVerseLayout` |
| `src/components/reading/audio-play-button.tsx` | Drives `onCurrentVerseChange`, `onCurrentChapterChange`, panel height |

The reading list is a Reanimated `Animated.ScrollView` in `read.tsx` that mounts at most five chapters: the active one and up to two on each side. Do not add `removeClippedSubviews` or other virtualization without re-validating auto-scroll.

## Playback state

`AudioPlayButton` updates React state in `read.tsx`:

- `currentPlayingChapter` — chapter number for the active cue
- `currentPlayingVerse` — verse number for the active cue
- `isAudioPanelOpen` — whether the panel is open (verse tap-to-seek is enabled when open)

Refs mirror this state (`currentPlayingChapterRef`, `currentPlayingVerseRef`) so `scrollToPlayingVerse` can read the latest values inside stable callbacks and `requestAnimationFrame` retries.

Highlighting in `ChapterItem` uses the same state: `highlightedVerse` when `item.chapter === currentPlayingChapter`.

## Verse position data (`verseLayoutsRef`)

Scroll needs each verse’s **Y offset within the scroll content**, not screen coordinates.

### How `ChapterItem` builds positions

1. **Layout callbacks** (`onLayout` on sections, paragraphs, and the sections container) record structural offsets.
2. **`onTextLayout` on each paragraph** parses line text to find where each verse starts (superscript + word-joiner marker). That yields a per-paragraph `Map<verseNumber, lineY>`.
3. **`reportVerseLayouts`** sums container + section + paragraph + line offsets into one `Map<verseNumber, y>` per chapter and calls `onVerseLayout(chapterNumber, verseToY)`.

`read.tsx` stores that map in `verseLayoutsRef: Map<chapter, Map<verse, y>>`.

### Chapter spans

Each `ChapterItem` root reports `onLayout`. Its `y` is the chapter's top in scroll content, because chapters are direct children of the `ScrollView`. `useChapterFocusScroll` keeps these in `spansRef: Map<chapter, {top, height}>` and drops chapters that are no longer mounted.

### Text size changes

When `fontSize` or `lineHeight` changes, `ChapterItem` clears `verseLineYsRef` and re-reports layouts after `onTextLayout` runs again. `read.tsx` re-runs scroll when sizes change. `maintainVisibleContentPosition` is anchored on the active chapter, so a faded chapter above it growing does not push the text being read down.

## Scroll algorithm (`scrollToPlayingVerse`)

Implemented in `src/app/read.tsx`.

### 1. Resolve inputs

- Playing `chapter` and `verse` from refs
- `chapterSpan` from `focus.spansRef`
- `verseY` from `verseLayoutsRef.get(chapter)?.get(verse)`
- `restBand` from `focus.getRestBand(chapter)`

If any of these is missing, retry up to **3** times on the next animation frame (layouts may not be ready yet).

### 2. Position in scroll content

`verseAbsoluteY = chapterSpan.top + verseY` is the verse's offset along the scrollable content axis.

### 3. Visible band

Tracked on scroll via the `liveOffset` shared value and `viewportHeightRef` (from the `ScrollView` `onLayout`):

| Constant | Value | Meaning |
|----------|-------|---------|
| `TOP_PAD` | 60 | Top inset below toolbar |
| `PANEL_BUFFER` | 150 | Extra space above audio panel |
| `bottomPad` | `audioPanelHeightRef + PANEL_BUFFER` | Bottom inset |

```
visibleTop    = currentScroll + TOP_PAD
visibleBottom = currentScroll + viewportHeight - bottomPad
```

Scroll runs only if `verseAbsoluteY < visibleTop` or `verseAbsoluteY > visibleBottom`.

### 4. Apply scroll

```ts
setActiveChapter(chapter);
const offset = Math.min(Math.max(verseAbsoluteY - TOP_PAD, restBand.top), restBand.bottom);
focus.scrollRef.current?.scrollTo({ y: Math.max(0, offset), animated: true });
```

The target places the verse near the top safe area, not centered, and is clamped to the chapter's rest band. `setActiveChapter` makes the playing chapter the focused one, so the toolbar title and fade follow the audio.

## When auto-scroll runs

| Trigger | Location |
|---------|----------|
| Playing verse or chapter changes | `useEffect` on `currentPlayingVerse`, `currentPlayingChapter`, `isAudioPanelOpen`. When the chapter changes it calls `setActiveChapter` first and scrolls two frames later, after the new window mounts |
| Text size or line height changes | `useEffect` on `fontSize`, `lineHeight` from `useReadingTextStyles()` |
| Verse or chapter layouts updated for playing chapter | `rescrollIfPlaying` from `handleVerseLayout` and the chapter's `onLayout` |
| Audio panel height changes | `AudioPlayButton` `onPanelHeightChange` |

The scroll handler updates `liveOffset` only. It does not trigger auto-scroll by itself.

## Initial chapter scroll (separate from audio)

The reader opens with the requested chapter and the one before it mounted. Once their spans are known, `useChapterFocusScroll` jumps to the requested chapter's rest top without animation, once per load (`revealedRef`). That path is independent of `scrollToPlayingVerse`.

## Regression (commit `cd0c628`) and fix

### What broke

The text-size refactor introduced a scroll path that did not work end-to-end:

- `measureInWindow` on verse + list viewport refs that were **never wired** through `ReadingChapterList`
- Verse `Text` refs not passed to `ChapterItem`
- A separate list wrapper with **`removeClippedSubviews`** and tight **`windowSize`** / batching, which interfered with measurement

`scrollToPlayingVerse` then exited early, so the list stayed at the chapter top while audio advanced.

### What we kept

- **`verseLayoutsRef`** from `ChapterItem` `onVerseLayout` (text layout + structural offsets)
- Layout refresh when text size changes
- Re-scroll when layouts update for the playing chapter

The chapter-focus change later replaced the `FlatList` with a `ScrollView` of a few mounted chapters and replaced `measureLayout` with chapter `onLayout` spans.

### Approaches to avoid without testing

- Scrolling from `measureInWindow` without a stable, attached viewport ref
- Relying on per-verse `Text` refs instead of `onTextLayout` layout maps
- Extracting the list into a heavily virtualized component without verifying refs and layout callbacks for off-screen chapters

## Debugging checklist

1. Confirm `currentPlayingVerse` / `currentPlayingChapter` update during playback.
2. Log or breakpoint `verseLayoutsRef.get(chapter)?.get(verse)` — should be a number after layout.
3. Confirm `focus.spansRef.current.has(chapter)` after the chapter mounts, and that `focus.getRestBand(chapter)` is not null (it needs the neighbors laid out too).
4. If scroll never fires, check early returns in `scrollToPlayingVerse` (missing layout or band, `viewportH <= 0`, verse already in view).
5. After changing text size, confirm `onTextLayout` re-runs and `handleVerseLayout` fires for the playing chapter.

## Related constants and hooks

- `useReaderScroll`: the chapter window, available chapters, and `setActiveChapter`. `activeChapter` drives the toolbar title, download context, checkpoint, and audio prev/next.
- `useChapterFocusScroll`: chapter spans, rest bands, and the gesture handling described in [Chapter-focused scrolling](./chapter-focused-scroll.md).
- `useReadingTextStyles`: font metrics; changes must invalidate verse layouts.
