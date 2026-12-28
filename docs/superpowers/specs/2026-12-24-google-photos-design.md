# Help bringing in Google Photos

## Why

Many people's trip photos are only in Google Photos. Since 31 March 2025 no outside app may read them there, so people
have to download them. They don't know how, and what arrives is confusing: zips, several parts, and dates and places in
small extra files instead of in the photos. The app needs no connection to Google for this: it needs to say how, and to
read what comes.

## Goal

Someone with an album in Google Photos gets it into a book without outside help, on the right days and with its places.

## What the person sees

**Start screen.** Under the two buttons, "Photos in Google Photos?" opens a guide. A zip, or loose photos, can also be
dropped anywhere on the start screen.

**The guide.** Two ways, in loose words as Google's screens change: one album or some photos (photos.google.com,
Download), and a lot at once (takeout.google.com, only Google Photos, only the albums wanted, .zip). What to do with
the zip: choose it here, all parts together, without unpacking; or unpack it and open the folder. A few lines for a
phone. It is part of the app, so it works without internet; the two addresses are plain links. At its foot: **Choose the
zip**, and **Open trip folder** where the browser can.

**After choosing a zip** comes the usual "Name your trip", with the album's name offered, how many photos of what size,
and, when the zip holds several folders, a list to choose from. Whole-year folders ("Photos from 2024") are off when
there are albums, as Takeout puts an album's photos in both. A zip that cannot be read, or a part that seems to be
missing, is named there. Then photos are copied as for chosen photos, and the trip is one of "Trips on this device".
On **Pick**, such a trip has "Add from a zip" beside "Add photos", for a part that came later.

**Dates.** A photo dated by Google's file has a mark and "Date from Google Photos", like those from a file name, and can
be put on another day in the same way.

**Edited photos.** Of a photo that was edited in Google Photos both versions arrive. The edited one is used, and the
app says so: in the note after copying, or in a folder on Pick in a group of its own, "Other versions", from which the original can be picked too.

## Decisions

**Zip photos are copied into the browser, like chosen photos.** A page cannot come back to a chosen file later, so a
trip that can be opened again needs its photos kept. Only the photos wanted are copied, never the zip; nothing is unpacked
twice. Where a folder can be opened, the dialog tells people with a lot (over 1 GB) that unpacking and opening the
folder needs no copy. Refused: keeping a handle to the zip (Chrome only, breaks when the file is moved).

**What Google's file says is kept as facts, not as the photo's own date.** `takenAt` still only says what the photo
says, so books match their files as before. The facts (world time, whether it is only the upload's, place) are read at
opening for a folder, and kept in the trip's record for a zip. Nothing new goes into the book; `version: 1` stays.

**Only gaps are filled.** The date is used where the photo has none, the place where it has none.

**Which date wins, for a photo without its own:** by hand; a camera's own name (`IMG_20241105_102345`), which is local
time; Google's; a date in any other name. Google's date is only a guess when it is within two minutes of the upload, as it
then often is the upload: it counts as other names' dates do, inside the trip or when picked, and a name's date goes first.

**The local day.** `photoTakenTime` is world time. The clock at the place is told by the first of these that is there:
1. the time in the file's name, when it differs from Google's by a whole number of quarter hours (not for Pixel's `PXL_`
   names, which are in world time);
2. the photo's place (Google's or its own): the zone of the nearest of some 1,550 known places (tz database plus hand-made
   points), and the browser's own zone rules, summer time included;
3. the trip's photo nearest in time whose own data says both clock and world time, or whose place is known;
4. this device's time zone.
Near a border step 2 can be an hour off, which matters only around midnight. In step 4 a book opened in another part of
the world may group such photos differently on Pick; pages already made don't change.

**Where a file came from.** Several downloads may come together, and two people's have the same names in them. So a file is
known by its zip, or the folder its `Takeout/` lies in, and its path. Parts whose names have the same time of making
(`takeout-20250110T101500Z-1-002`) are one download. A JSON file is looked for beside the photo first, then in its
download, then anywhere, but further away only when there is one such file and one photo of that path, and never in a
download of another time. When it could be of two photos, neither gets it: no date is better than a wrong one.

**Matching a file to its photo.** Same folder after `Takeout/`. Tried from exact to loose:
`name.jpg.supplemental-metadata.json` and every shorter cut of it, `name.jpg.json`, `name.json`; `(1)` before the photo's
ending, or at the end of the JSON's name. A cut inside the photo's own name counts only from 40 characters on, and only
when the title inside agrees; one that differs in upper and lower case only when the title is the very name. A photo whose name
has a number never takes the file of the name without it, cut or not. Where the names of several photos were cut alike, the
numbers tell those files apart and not the photos: then a numbered photo gets none, and any other one only when the title is
nearer its name than theirs. A photo without
one has that of the same photo elsewhere, also in a folder of a zip that is not ticked, and an edited copy its original's. In an opened folder a JSON file is read before
anything is concluded from its name.

**Edited copies** are told by Google's own words for them (`-edited`, `-bearbeitet`, …), with the original in the same download.
`beach-edited(1)` is of `beach(1)`, and so is `beach(1)-edited`. An edited copy has no JSON file, so its original's says that it is
Google's. After any other word both are kept. If the edited copy turns out to be damaged, the original comes instead.
In a folder the original stays available, so no old book changes.

**The same photo twice** is one of the same name, size and contents: by the checksum in a zip's list, and in a folder by
comparing 16 samples of 4 KB spread over each file, the first and the last bytes among them (files up to 64 KB whole). Reading
all of them would take over half a minute for 1,000 photos, at every opening. Samples are no proof, but nothing is lost by a
mistake: the photo set aside is under "Other versions". A count moves meanwhile. What was found is not kept for the next opening:
that would be one more store to keep true and to clear, to save a few seconds.

**Whole years** are told by Google's name for them ("Photos from 2024", in the languages known), or by a year in the name and
photos that are in another folder too. Any other folder is an album, and ticked.

**Live photos.** The video that belongs to a photo (same name, no JSON of its own, while the photo has one) is not listed as
a video of the trip.

**Reading zips.** Own reader over `File.slice`: the list at the end of the zip in pieces, then only the entries wanted.
Stored entries are a slice of the zip, not read into memory; deflated ones go through `DecompressionStream`, or the fflate
already in the app where a browser lacks it. Zip64 and UTF-8 names. Refused with a plain reason: locked with a password,
damaged or not fully downloaded, a split zip, another kind of archive, another packing method, too many entries (300,000), entries that
claim more bytes than the zip has. An entry that gives more or fewer bytes than it says is a failed photo; one that says it
grows more than 200-fold beyond 50 MB, or is over 500 MB, is not unpacked. One whose path is over 1,000 letters is left out, and named. Paths are never used to write; only the last part is kept, cleaned.
Checksums tell the same photo twice, but photos are not checked against them: reading every photo twice would take minutes, and a photo that is broken is named when drawn.

## Left out

- Signing in to Google, or fetching from it.
- Several folders in one book for opened folders (its own job). Paths and facts are per file, so it can build on this.
- `.tgz`: said, with what to do.
- Descriptions, people and album titles from the JSON.
- Moving pictures from live or motion photos.

## Edge cases

Place 0, 0 means none. Time 0 or missing, or not a time from 1900 to tomorrow: no date. Broken, huge (over 1 MB) or missing
JSON: as if there were none. A folder with only zips in it says to choose the zips. A zip with no photos says so. Two parts of
one album with a photo of one name: both kept. Cancelling removes what was copied. When storage runs out the rest is named, and
the same zip can be chosen again: photos already there are skipped, and get their dates if those came later.
