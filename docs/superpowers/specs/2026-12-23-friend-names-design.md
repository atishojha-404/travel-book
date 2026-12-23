# Friends' names that print well

## Why

On friends' copies of the four old cover designs with the title at the top, the added lines can print badly, and nothing
on screen shows it: a name on Kraft is cream on the photo's white border; on Illustrated it runs over the tent; on Photo
the name and the volume line run into each other. Also, letters the app's own fonts lack (Chinese, Arabic, emoji and
more) print as empty boxes, in a friend's name and in any other text of the book, without a warning.

The owner asked for both to be fixed on 2026-12-23. This replaces the cover styles rule that old covers keep these faults.

## Goals

- The name and the volume line can be read on every friend's copy and every volume, whatever is under them.
- Any text the owner's device can show prints as it looks on screen.
- When a letter still can't be printed, the owner is told before ordering a print.

## Anti-goals

- The owner's own book changes: its saved file, its pages on screen, and its plain, single-volume export stay as they are,
  except that empty boxes become letters.
- Anything is downloaded or sent out. No new fonts or packages.
- The new cover designs, and old designs with the title in the middle or at the bottom, change.

## Part 1: names and volume lines on the old covers, title at the top

- Kraft, Cloth and Illustrated: the name stays between the corner stickers. Where the photo, the picture or anything else
  on the cover is under it, it is printed in dark ink on a small cream paper label, straight, as wide as the name with a
  little margin, inside the safe area. Where only the plain cover is under it, it stays as today (Cloth usually).
- Photo: the name alone stays as today. With a volume line too, the two share the space under the dates on the dark band,
  one under the other. On a page with no room for two lines of 7 pt they become one line: "Asha's copy · Volume 2".
- The volume line on Kraft, Cloth and Illustrated stays under the dates; where it can't avoid the photo even at its
  smallest, it gets the same label.
- No line covers the title or the dates, or the other line. The label is made at export and never saved in the book.

## Part 2: letters the app's fonts don't have

- A run of text that neither the chosen font nor Kalam can draw is drawn with the device's own fonts, through a canvas
  using the same font list as the editor, and placed in the PDF as a picture: sharp at 600 dpi, transparent, in the text's
  colour (emoji in their own colours), at the same size and baseline as the words beside it.
- A line with right-to-left letters is drawn whole that way, so its words keep their order.
- Wrapping, centring and fitting (names, piece labels, captions, QR captions, spine titles) use the real widths.
- Same text, size and colour is made once per export. Text the app's fonts can draw is untouched, byte for byte.
- Everything made from the PDF (volumes, print-shop files, flipbook, spread images) gets this too.
- If the device can't draw a letter either, or there is no canvas, the export still finishes and says so by the missing
  photos message: "Some letters can't be printed: …" with the texts concerned.

## Approaches considered

- Bundling fonts for more scripts: exact outlines, but tens of megabytes for Chinese alone, and never every script.
- Only warning: cheap, but the friend's name would still not print.
- The device's own fonts as pictures (chosen): works offline for whatever the owner can type; the letters are pictures at
  print sharpness rather than outlines.
- For the names, moving or shrinking the photo on copies: changes a cover the owner arranged. A label does not.

## Left to the builder

Label size, corner and exact cream; how the label is carried to the PDF; how a missing letter is detected.
