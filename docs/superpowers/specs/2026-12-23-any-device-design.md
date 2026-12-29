# Make a book on any device — design

Approach picked 2026-12-23 ("Yes, write it up"). Approved 2026-12-23. Part 1 is planned in plans/2026-12-23-any-device-layout.md.

Items marked *(proposed)* are the writer's calls, not something the owner asked for in words.

## Intent

The owner wants anyone to be able to make their book on whatever device they have: phone, tablet or laptop. Today the
layout suits laptops only, and the app opens folders, while most trip photos are in a phone's gallery. The owner asked
for three things: a layout that fits, editing by touch, and a way to select photos instead of a folder.

This reverses two earlier decisions: "Mobile phones as the editing device" was a non-goal in the first design
(2026-12-09), and "No phone layout for the editor" in the UI refresh (2026-12-10).

## Today, measured

Sample trip, desktop Chromium set to each size. Not yet seen on real devices.

| Screen | Phone 390×844 | Tablet upright 820×1180 | Tablet sideways 1180×820 |
|---|---|---|---|
| Start, Pick, Export | Usable; the header takes four rows | Good | Good |
| Crew | Form squashed, page preview cut off | Good | Good |
| Edit | 48 px left for the book between the panels | Spread 280 px wide | Works, cramped |

On a phone held sideways (844×390) the header and toolbar take 231 px of the 390.

- The sticker panel (232 px) and Inspector (256 px) have fixed widths. The stage gets what is left.
- Resize handles are 10 px. Inline text editing needs a double-click. Keeping a photo's shape needs Shift.
- `folderFromFiles` keys files by path. Loose photos have no folder path, so two called `IMG_0001.JPG` would silently
  become one.
- Drafts and thumbnails are found by folder name (`chooseAutosave`, `thumbKey`).

## Goals

- A person with only a phone can go from gallery photos to a finished PDF.
- Every feature is reachable at every size. Nothing is laptop-only.
- The book is the biggest thing on the Edit screen at every size.
- Everything can be done with one or two fingers, without a keyboard, mouse, hover or double-tap.
- Coming back later on the same device, the book and its photos are there.

## Non-goals

- Syncing between devices, accounts, or uploading anything.
- An app-store app, installing to the Home Screen, or working offline.
- Taking photos inside the app.
- Zoom for mouse and trackpad. It can come later.
- A different book format. `version: 1` stays, and nothing about screen size, zoom or view goes into the book.

## Anti-goals

- The laptop editor looks or behaves differently from today.
- Screen size, arrangement or zoom changes the exported PDF. (Letters the app's fonts lack are already drawn with the
  device's own fonts, so those can differ between devices today. That stays as it is.)
- Someone loses a book because the browser cleared its storage and nobody had told them that could happen.
- A person scrolls or swipes and moves a photo by accident.
- Photos dropped without a word: every photo that could not be added is named.

## Approaches

**Editor**

1. **One editor that rearranges itself (picked).** The same components in a different arrangement per size. All features
   everywhere and one thing to maintain; every panel has to be checked at each size.
2. **A separate, simpler phone editor.** Better tailored, but features would be missing and each new one built twice.

**Chosen photos**

1. **Keep copies on the device (picked).** The book is there on return. Uses storage, which the browser may clear.
2. **Don't keep copies.** No extra storage, but the same photos must be chosen again each visit, and matching can fail
   when the phone renames them.

## Order of work

Three parts, each usable and released by itself: **1 layout, 2 touch, 3 choosing photos**.

---

## Part 1: Layout

The arrangement follows the space available to the app, never the device's name. A narrow laptop window or a zoomed-in
browser gets the arrangement that fits it. Turning the device or resizing changes arrangement at once and keeps the
page, the selection, typed text and any open dialog. If the size cannot be measured, the app uses Wide.

| Arrangement | When *(proposed)* |
|---|---|
| **Wide** | 1200 px and wider, and at least 500 px high: exactly today's layout |
| **Medium** | 700–1199 px wide, and at least 500 px high |
| **Small** | under 700 px wide, or under 500 px high |

### Edit, small

```
┌────────────────────────┐
│ Edit ▾    ↶ ↷   Save ⋯ │  one header row
│   ‹  Page 3 of 24  ›   │
│ ┌────────────────────┐ │
│ │      one page      │ │
│ └────────────────────┘ │
│ Add Stickers Page Style More │
└────────────────────────┘
```

- **One page at a time** when upright. ‹ › move one page. A **Both pages** switch in More shows the spread, for
  panoramas and for judging a pair. Sideways starts with both pages.
- **Sideways:** the bottom bar becomes a slim rail at the side, so height goes to the book.
- **Bottom bar:**
  - *Add*: photo, text, stamp, piece, tape, QR code, Write, Draw.
  - *Stickers*: the sticker tray, with upload.
  - *Page*: paper, layout, add page, special page, delete page.
  - *Style*: Book style.
  - *More*: Guides, How it will print, Both pages.
- **With something selected** the bar changes to that thing's actions: Edit text (or Caption), Replace, Look, Crop,
  Delete, Done. Only actions that apply are shown. *Look* opens the rest of today's Inspector.
- **Drawers** rise from the bottom to about half the height, can be pulled taller, and scroll inside. The page moves so
  that the selected thing stays visible above the drawer. One drawer at a time. Closing: a Close button, a drag down, or
  a tap on the book. Sideways, drawers come from the side.
- **Text** is typed in a field in the drawer, not on the page, with the page updating above it. The field stays visible
  above the on-screen keyboard.

### Edit, medium

Both pages, large. The toolbar is one row: page turning, Add, Stickers, Page, Style, More. One side drawer at a time
(stickers, or the Inspector for the selection) lies next to the book when sideways and rises from the bottom when
upright. Selecting something does not by itself open a drawer; the action bar does.

### Other screens

- **Header:** one row when small. Undo, redo, Save and the unsaved mark stay visible; Versions, Change folder and
  Credits go in ⋯. The step list becomes a menu showing the current step.
- **Pick:** settings start folded when small; three photos across; **Build book** stays in reach at the bottom.
- **Crew:** one column when small: the form, then the page previews scaled to the full width.
- **Export:** one column; each print-check line stacks its page, message and button.
- **Dialogs** (photo picker, Book style, crop, face crop, Versions, QR, prompts) fill the screen when small, with their
  buttons always visible.
- No screen scrolls sideways at 320 px or wider. Notches and rounded corners cover nothing.
- Wording that says "this computer" or "your computer" about the person's photos says "device" instead: the start
  screen, Export and the README.
- The workspace's fixed minimum height goes, so it fits a phone held sideways.

## Part 2: Touch

These rules follow the pointer actually used (finger, pen or mouse), so a laptop with a touchscreen gets both. Mouse
behaviour does not change.

**In the wide arrangement** (a large tablet held sideways, a laptop with a touchscreen) the first touch on the book brings
up a small floating bar with the zoom buttons and the selected thing's actions. Someone using only a mouse never sees it.
In Medium and Small the zoom buttons are always there and work with a mouse too.

| Finger | Does |
|---|---|
| Tap a thing | Selects it |
| Drag the selected thing | Moves it |
| Drag anywhere else, page fitted to the screen | A sideways swipe turns the page |
| Drag anywhere else, zoomed in | Moves the view |
| Two fingers | Zoom, up to 4×, and move the view |

- **Only a selected thing can be dragged.** This is what stops accidental moves.
- **Zoom buttons** (−, +, Fit) do the same as pinching. Turning the page returns to Fit.
- **Handles** are at least 44 px to touch and look about 16 px. On a small thing they sit outside its corners, so its
  middle can still be dragged.
- **Keep shape** *(proposed)*: a switch among the selected thing's actions, on at first for touch. Things that always
  keep their shape do not show it. Off gives today's free resize.
- **Rotating** by finger settles on 0°, 90°, 180° and 270° when within 3° *(proposed)*.
- **Two fingers during a drag, resize or stroke** cancel it and zoom. Nothing is recorded for undo.
- **Draw:** one finger or pen draws, two fingers zoom and move the view.
- **Buttons and list rows** are at least 44 px high for touch. Anything shown only on hover today is always visible or
  has another way to reach it; tooltips that explain a disabled button become text.
- Typing in a field does not make iPhones zoom the page.
- The browser's own back-swipe at the screen edge is left alone.

## Part 3: Choosing photos

### Starting

- **Choose photos** joins **Open trip folder** on the start screen, on every device. On touch-first devices it is the
  main button; on laptops the folder button stays the main one. Where the browser cannot open folders, that button is
  not shown.
- It opens the device's own photo chooser, many at once. The app then asks for a trip name, offering "My trip".
  Each trip on the device has its own name, because drafts and thumbnails are found by it; a taken name gets a number.
- Photos are copied into the browser's storage one at a time, with progress and Cancel. Originals are kept at full
  size, for printing. After that the trip goes through the same Pick, Crew, Edit and Export as a folder.
- Cancel while creating a trip removes what was copied. Cancel while adding to one keeps the photos already added.

### Coming back

- The start screen lists **Trips on this device**: name, number of photos, space used, last changed. Each has
  **Continue** and **Delete**.
- Continue opens straight into the newest draft. The "continue or start fresh" question is for folders only
  *(proposed)*.
- Delete says what goes (the photo copies, the book, its thumbnails, stickers and versions) and that it cannot be
  undone, and offers a backup first.
- **Add photos** on the Pick screen adds more to an open device trip. The book, its edits and undo stay. New photos are
  offered for picking and do not change the pages. (The open book is identified by photo count and size today, so a
  device trip needs an identity that does not change.) On Android the button brings only the gallery, so there
  **Add from files** beside it opens the file chooser; other systems offer both from the one button.
- **Change folder** becomes **Your trips** for a device trip and goes back to the start screen. While files are being
  made, both ask first, as leaving the book stops that.
- A trip deleted in one tab ends in every other: that tab says so, offers the book as `travelbook.json`, and stores
  nothing more of it. Where a browser cannot pass the word between tabs, a tab finds out when it comes to the front or
  the next time it saves.

### Names and doubles

- Two different photos with the same name are both kept; the later one is stored as `IMG_0001 (2).JPG`.
- Choosing the very same photo again (same content) skips it. The result says how many were skipped.
- A photo that cannot be read is named with the reason, as for folders today. Videos are skipped, and counted.

### Missing location

Phones may remove a photo's location when it is picked in a browser, and it differs by system and version. When none of
the chosen photos has a location, Pick says so once: the route map and place names will be missing, and opening the
photos as a folder, where the device can, may keep them.

### Photos without a date

Solved separately and live since 2026-12-23 (see 2026-12-23-photo-dates-and-backup-design.md): a day comes from the file
name where it holds one, and the person can put any other photo on a day from the Pick screen. Checked at phone size with
trips of only WhatsApp photos, only screenshots, and only photos that say nothing: each could be built into a book.
Device trips use it as it is. Some phones may rename a photo when it is picked in a browser; its day is then set by hand.

### Saving and backup

Every edit is autosaved on the device as now. For a device trip, **Save** becomes **Back up**.

- **Back up** downloads one `.zip`: the photos, stickers and `travelbook.json` at the top, laid out as a trip folder.
- Unzipped on a computer it opens with **Open trip folder**. That is how a book moves from a phone to a laptop.
- **Open a backup** on the start screen turns such a file back into a trip on this device, on any device.
- **Both directions** *(proposed; the owner has not decided)*: a trip opened as a folder also gets **Back up**, beside its
  Save, so a laptop book can move to a phone. If the device already has that trip, the app asks whether to replace it or
  keep both. The app says so if a laptop trip is too big for the phone.
- If the photos cannot all be read or the file would be too big for the device, the app says so and offers the book file
  alone.
- The live backup reminder and the words beside Save (`BackupLine`, `src/core/backup.ts`) are reused, with a zip counting
  as the copy. Nothing second is added beside them, and the rule against nagging stays.

### Storage

- Before copying, the app compares the photos' size with the space the browser reports. If they will not fit, it says
  how much is needed and free, and copies nothing. If space runs out part way, the photos already copied stay and the
  rest are named.
- The app asks the browser to keep its storage, through the existing `askToKeepStorage`. It says plainly, once when a trip is created and in the trips list:
  "Your browser may clear trips you haven't opened for a while. Back up to be safe." Safari's documented rule removes a
  site's storage after seven days of browser use without visiting that site, and a granted request may not prevent it.
- If a trip's photos are gone but its draft remains, the app opens the draft, shows "Photo missing" as it does for
  folders, and offers to choose the photos again and match them. A photo matched by name alone, with a different size,
  is listed for the person to check, because phones reuse names.

## Big trips on small devices

- Full-size photos are decoded one at a time on phones and tablets. Export already does this; thumbnails decode two to
  six at once today, and iPhones do not report their memory, so that needs a limit of its own.
- Target: a 100-photo trip, copied, edited and exported as one print-quality PDF on the owner's phone. It is measured
  early in part 3. If it fails, the owner hears the real limit and decides before more is built. 300 photos is
  measured and reported, not promised.
- While exporting, the app asks to keep the screen on and says to leave it open. If an export fails, the book is safe,
  and the message suggests the screen-quality PDF or a backup to finish on a computer.

## Accessibility

- Drawers, the bars and the step menu work with a keyboard and a screen reader, and give focus back when closed.
- Page zoom by the browser is never disabled; 200% zoom on a laptop gives the smaller arrangement.
- Drawer and page-turn motion follows the reduced-motion setting.

## Checking it

- All existing tests pass unchanged at laptop size. Before-and-after screenshots at 1280 and 1440 px match.
- New browser tests run the whole journey at 390×844, 844×390, 820×1180 and 1180×820 with touch on, and check for
  sideways scrolling at 320 px on every screen.
- The same book exported from a small and a wide window gives the same PDF.
- Safari's engine is tested as well as Chrome's. That needs a one-time test-browser download, which is asked for first.
- **Real devices:** simulated sizes cannot prove photo choosing, storage, memory or the on-screen keyboard. At least one
  iPhone and one Android phone are checked by the owner for each part. Phones need the site over https, so this happens
  on the live site, published only when the owner says so. Until then it is reported as not checked on real devices.

## Left to the builder

- Component structure, how arrangements are switched, and the look of drawers and bars within the app's existing style.
- The store for photo copies. IndexedDB is the expected choice: the app already uses it, while the browser's private
  file system can only be written in the simple way from iOS 26.
- The exact file-chooser settings, chosen by which keeps the original file and its location on real phones.
- Exact pixel limits in the arrangement table, if testing shows better ones, as long as 1280 px laptops keep today's.
