# A 3D landing page

Approved 2026-12-30. Planned in plans/2026-12-30-landing-page.md.
Items marked *(Call)* are the writer's choices, not something the owner asked for in words.

## Why

A new visitor lands on the start card today: a title, one line and two buttons. It says little about what the app
makes, and never shows a book. The owner wants a landing page in 3D, which also says who designed and developed the app
and lets people visit the owner's own website.

## Goals

- A new visitor sees what comes out, a printed travel book, before being asked for photos.
- The book is in 3D: it follows the mouse, opens on scrolling, and its pages turn to show what the app does.
- **Make your book** is in reach all the time, and one press brings the start screen.
- "Designed and developed by Atish Ojha" is on the page, linked to the owner's website.
- People who have used the app before are not held up by it.

## Non-goals

- Changing the start screen, the editor or anything in a book, apart from one small link on the start screen.
- Visitor counts, forms, sign-ups, a blog, or reviews.
- Other languages: the app's screens are in English, and so is this page.
- Pages that bend as paper does, and photo-real light.

## Anti-goals

- Someone who comes back for a book finds a page in the way, or thinks the book is gone.
- A page that is slow, jumpy or hot on an ordinary phone.
- Words or buttons that can only be reached by scrolling through an animation.
- Anything loaded from another site, or a change to the Content-Security-Policy.
- Claims the app does not keep, made-up reviews, or anyone's private photos.

## Approaches

**The 3D**

1. **CSS 3D (chosen).** The book is made of ordinary page elements, turned in space by the browser. No new package, a
   small download, sharp words at any zoom, works offline. The pages turn like stiff card.
2. **Three.js.** Bending pages, real light and shadow. A new package several times the size of this whole page, heavier
   on older phones, and its text is not text to a screen reader.
3. **A recorded film.** Can look best, but is large, does not answer to the visitor, and is out of date at each change.

**The address**

1. **The same address, before the start screen (chosen).** Every link to the app already given out leads to it, and
   opening without internet keeps working as it does.
2. **An address of its own** (`/welcome`). Nothing changes for the app, but hardly anyone would arrive there.
3. **The app moved to an address of its own.** Clean, but installed apps and what browsers keep for opening offline are
   tied to today's address.

## What the person sees

### Top

"Travel Book" and **Make your book** stay at the top of the window throughout.

### The book

- **Opening view:** a closed book on a table, slightly turned, with a drawn mountain cover. Beside it the heading "Your
  trip, as a real book", the line "Turn your trip photos into a diary you can print, with a copy for every friend", the
  button **Make your book**, and "Your photos never leave your device". *(Call: the words)*
- With a mouse, the book leans gently towards it. On a touch screen it does not; it follows scrolling only.
- **Scrolling** opens the cover and turns one leaf for each of five steps. The book stays in view while the words of
  each step pass beside it, or below it on a phone:

| Step | Words | On the open pages |
| --- | --- | --- |
| 1 | **The best photos, picked for you.** Sharp, well lit, no near-doubles. You have the last word. | Loose photos, some ticked |
| 2 | **Laid out day by day.** A finished first draft, with maps and place names if your photos hold them. | A day page with polaroids, tape and a small route map |
| 3 | **Made to look like yours.** Four styles, ten covers, stickers, tickets and your own drawings. | A page with stickers, a stamp, a ticket and a doodle |
| 4 | **A copy for each friend.** With their name and a note from you. | A dedication page and a crew page |
| 5 | **Ready to print.** PDFs made for print shops, checked before you pay. | A two-page panorama |

- **End:** the book closes with its back cover up. **Make your book** once more, then three short facts: "Free",
  "No account", "Works without internet once it is on your device" *(Call; a visit to this page alone keeps nothing, so "after the
  first visit" was not true)*.
- **Foot:** "Designed and developed by Atish Ojha", linked to the website, and Credits & licences.

### Pictures

Drawn scenes, papers, stickers and fonts the app already has. The "photos" are the six drawn travel scenes. Names on the
pages are made up. *(Call)*

### Less motion, small screens, no mouse

- **When the device asks for less motion:** no leaning, no turning. The book is shown open and still, once for each
  step, beside its words.
- **Phones:** the book sits above the words and takes at most half the height of the screen.
- **Keyboard and screen readers:** the words are ordinary headings and paragraphs in reading order. The book is one
  picture with a short description, and nothing in it takes the focus.
- **Light and dark** follow the device, in the app's own colours.
- The same wide, medium and small arrangements as the app, down to 320 px wide.

## Who sees it

The start screen comes at once, without the landing page, when any of these holds:

1. The app runs in its own window (installed).
2. **Make your book** was pressed here before. This is remembered in the browser.
3. The browser keeps a trip, an autosaved book, or the app itself for use without internet. This is how people from
   before this page are known, those who work from a folder too. It is noted as 2, so that it is looked up once only.
   (The app itself was added while planning: the service worker has to hear from the app that a new version works.)
4. The page was reloaded by the app itself to finish an export.
5. The address ends in `#start`. *(Call: a link that goes past the page, also of use in the guide and tests)*

If the browser can't say whether it keeps a book, the start screen comes: better to skip the page than to hide a book.
While it is looked up nothing but the background shows, and never the landing page first and then the app.

The start screen gets one quiet link, **About Travel Book**, at its foot beside Credits & licences. It brings the landing
page for that visit only.

**Back** in the browser leaves the site from either screen, as it does today. A step back that could close an open book
is not worth it. *(Call)*

## The website link

- It needs the full address from the owner. It is in one place in the code. **Until it is given, the name is shown
  without a link**, and no address is guessed.
- It opens in a new tab, and passes no information on to the website about where the visitor came from inside the app.
- It is the only link on the page to another site. Nothing is loaded from there.

## How it is built

- `src/ui/landing/`: the page, the book, the steps, and a stylesheet of its own.
- One small piece decides which of the two comes first. The app itself is a separate part, fetched quietly once the
  landing page is on screen, so that **Make your book** answers at once. If it can't be fetched the page says so and
  offers to try again.
- **Downloading the app for use without internet (about 6 MB) still begins only when the start screen is shown.** People
  who only look do not pay for it.
- Scrolling sets one number, how far the book is open, at most once per frame. All turning is `transform` only, which
  graphics chips do cheaply. No scroll is ever taken over or slowed down.
- Pages that are out of sight are not drawn.
- `index.html` gets a description and a preview picture for links shared in chats. *(Call)* The picture is one of our
  own files, made from the page.
- No new package. The Content-Security-Policy stays as it is. Saved books are not touched.

## Must be proven

- Each of the five rules, and that a browser with only a folder book in it goes straight to the start screen.
- No flash of the landing page for a returning visitor.
- Everything can be read and pressed with the keyboard, with less motion, at 200 % text and at 320 px.
- No sideways scrolling at 320, 390, 768, 1024, 1280 and 1440 px.
- No request to another site, and none for the offline files, while only the landing page is open.
- On a phone-sized screen with the processor slowed four times, scrolling the whole page keeps most frames under 33 ms.
- What loads before the landing page can be read is under 150 KB packed, fonts and pictures left out.
- The app's own browser tests go on as before, through rule 5 or a browser that has used the app.
- Opening without internet still works after an update from today's version.

A real phone, Safari and Firefox have to be tried by the owner: the 3D of Safari differs most.

## Left to the builder

- The exact angles, timings, shadows and paper thickness.
- How each sample page is drawn, as long as it shows what the app can really make.
- How the preview picture is made.
