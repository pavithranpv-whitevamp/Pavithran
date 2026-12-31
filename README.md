# Pavithran — Portfolio Website

Personal portfolio of **Pavithran**, Graphic Designer & Motion Graphics Video Editor.
A plain HTML/CSS website hosted free on **Cloudflare Pages**, straight from this GitHub repo.

## Adding and editing your work — the admin page

Go to **https://pavithran.pages.dev/admin/** on any phone or computer and log in with your
username and password. You stay logged in on that device for 30 days.

- **+ Add new work**: title, category, photos (straight from your gallery), YouTube links,
  description → **Publish**. The site updates about a minute later.
- **Main category** is the tag on the project's card. **Also show it under** adds extra categories:
  the project then also appears under those filters on the Portfolio page, tagged with that category.
- Tap a project to edit it, or scroll to the bottom to delete it.
- Large photos are shrunk automatically before upload.

How it works: `src/admin/index.html` is the page, and `functions/admin/api/[[path]].js` is a
Cloudflare Pages Function that saves each change to this repo as one commit (so Cloudflare rebuilds).
It needs three settings in Cloudflare → Workers & Pages → pavithran → Settings → Variables and Secrets:

| Name | Type | Value |
|---|---|---|
| `ADMIN_USER` | Text | your admin username |
| `ADMIN_PASSWORD` | Secret | your admin password |
| `GITHUB_TOKEN` | Secret | a fine-grained GitHub token for this repo with **Contents: Read and write** |

After changing any of them, redeploy (Deployments → latest → ⋯ → Retry deployment).
Changing the password logs out every device. When the GitHub token expires, create a new one and replace it.

The older Pages CMS dashboard (`.pages.yml`, app.pagescms.org) still works too, if you ever want it.

## Private Vault — your secret files

**https://pavithran.pages.dev/admin/vault/** is a private folder for your scripts, plugins and other
files. It uses the same username and password as the admin page. Upload (drag-and-drop works),
sort into folders, rename, download and delete — up to 500 MB per file (files over 20 MB are stored
in 20 MB pieces and joined back together when you download them).

The files are **not** stored in this GitHub repo (the repo is public). They live in Cloudflare KV storage,
which only the vault can read. One-time setup:

1. Cloudflare → **Storage & Databases → KV → Create** a namespace called `pavithran-vault`.
2. **Workers & Pages → pavithran → Settings → Bindings → Add → KV namespace**:
   Variable name `VAULT`, namespace `pavithran-vault` → Save.
3. Deployments → latest → ⋯ → **Retry deployment**.

Files: `src/admin/vault/index.html` (the page) and `functions/admin/vault-api/[[path]].js` (its back end).
Cloudflare's free KV plan allows 1 GB of storage in total and about 1,000 saves per day
(every 20 MB piece of a big file counts as one save).

## Dori — your private money and life tracker

**https://pavithran.pages.dev/admin/dori/** (it was called Daythread) has its own login. Set it in Dori → Settings → your name.
Until then, or if you forget it, the admin username and password work. Changing `ADMIN_PASSWORD` in Cloudflare also resets it. Entries are kept in the
`VAULT` storage (keys starting `dt:`), never in this repo, which is public.

- For the coach and photos, add a **Secret** named `GEMINI_API_KEY` in Cloudflare → Workers & Pages → pavithran →
  Settings → Variables and Secrets, then redeploy. Everything else works without it. Google may use what is sent on Gemini's free tier to
  improve its products; the paid tier doesn't allow that. `GEMINI_MODEL` (optional) picks another model.
- Settings (top right) → **Download a backup** saves every entry in one file; **Restore from a backup** puts them back.
- Files: `src/admin/dori/index.html` (the page), `site.js` beside it (login, saving, AI) and
  `functions/admin/dori-api/[[path]].js` (the back end).

## Portfolio showcase and testimonials

- **Work wall:** every YouTube video and design in your projects becomes a tile on the Home page
  (a mix of the newest, from projects with "Show on the Home page" on). Tapping a tile plays it right there; arrows go to the next piece. YouTube Shorts
  links (`youtube.com/shorts/…`) are shown vertical, other links wide. Nothing to set up — it's
  built from your projects automatically.
- **Showcase on project pages:** any project with 3 or more photos gets a 3D stage with a timeline strip, then a wall
  of every photo in its own shape. It is built automatically from the project's photos, in their admin order.
- **PDFs:** in the admin page, **PDFs → Add a PDF** (up to 10 MB each). Each one gets a card on the project
  page that opens a separate viewer: a book whose pages turn, or a list of all pages with zoom.
  Tick **It's a tri-fold** and it folds open in 3D instead (`src/assets/js/trifold.js`); it needs the two flat sheets:
  outside (flap, back, cover), then inside. Files are saved in `pdfs/`;
  **+ New brochure from photos** does the same with photos already in the project: tap them in page order.
  The viewer is `src/_pdf.html`, `src/assets/js/pdf-viewer.js` and the pdf.js library in `src/assets/pdfjs/`.
- **Testimonials:** admin page → **Testimonials**. Send colleagues the link
  **https://pavithran.pages.dev/recommend/** (there's a WhatsApp button for it). What they write
  is saved on the site (in the VAULT storage, by `functions/api/recommend.js`) and shows up in
  admin → Testimonials → **New from colleagues** (the button gets a number badge). Tap
  **Add to website**, then **Publish**. Nothing goes live until you publish. The "Working with me" section appears on
  Home and About as soon as at least one testimonial is shown, and stays hidden while there are none.
  Saved in `content/testimonials.json`.
- **About page:** "My Creative Approach" and "What makes my work different" are in
  `src/about-me/index.html` (search for `ap-steps` and `dif-grid`) — edit the wording any time.

## Unsolicited Redesigns

The Portfolio page has two tabs: **Work** (your own projects) and **Unsolicited Redesigns**
(someone else's design you saw, redone in your style).

To add one: admin page → **Unsolicited Redesigns** → **Add a redesign** → name it → choose
**Poster, Flyer, Bi-fold brochure or Tri-fold brochure** → add the original under **Before** and yours under **After**
(photos in page order, or one PDF) → Publish.

- **Poster**: a drag-to-compare slider. With several photos, photo 2 is compared with photo 2, and so on.
- **Flyer**: the slider for the first page, and each version opens as a page-turning book.
- **Bi-fold**: the same book. Two flat sheets (outside, then inside) are cut at the fold into cover, inside and back; four separate pages also work.
- **Tri-fold**: folds open in 3D. Needs the two full flat sheets, outside first. Anything else opens as a book.

Each one is a file in `content/projects/` with `"redesign": true`, a `kind`, and a `before` and `after` side.
The page carries a short note that it's a personal concept, not commissioned by the original business.

## Visitors

Admin page → **Visitors** shows how many people opened the site, which pages, from where and on what device.
`functions/api/hit.js` saves one small entry per page opened in the `VAULT` storage. No cookies, names or IP
addresses are saved, and entries delete themselves after 90 days. Browsers that have opened the admin page
aren't counted. At most 400 pages a day are counted per Cloudflare location, so the vault never runs out of
its free daily saves.

## WhatsApp button, recruiter assistant and Career Timeline

- **WhatsApp button + "Cue" (the "Hiring? Ask Cue" chat)** appear on every public page, with gentle animations. Both live in
  `src/assets/js/assistant.js`: change the WhatsApp number in `WA_NUMBER`, and edit any answer in
  the `ANSWERS` list (each has the words that trigger it and the reply). It's free and needs no server —
  it answers from the facts written there, and sends anything it can't answer to WhatsApp.
- **Career Timeline** (Home and About pages) is in `src/index.html` and `src/about-me/index.html`
  (search for `xp-panel`). Each job is a clip with `data-start` / `data-end` (YYYY-MM); leave out
  `data-end` for your current job. Durations and the "years" numbers update themselves.
  When you change jobs, update the job list in `assistant.js` too.

## INFO college preview

**https://pavithran.pages.dev/info-college/** is a homepage redesign preview for INFO Institute of Engineering.
It lives in `src/info-college/` and stays open to everyone even while the rest of the site is under construction
(the `OPEN` line in `functions/_middleware.js`). Its other pages lead to `coming-soon/`. Colours are at the top of
`files/site.css`. It is hidden from Google while it is a preview.
This is design 2. The first design is kept at **/info-college/design-1/** for comparing; delete `src/info-college/design-1/` when it's no longer needed.

## How the site is organised

| Folder / file | What it is |
|---|---|
| `content/projects/` | One file per project — the dashboard writes these |
| `images/` | Every picture on the site — the dashboard uploads here |
| `pdfs/` | PDF files — the admin page uploads here |
| `src/` | Page templates: Home, Portfolio, About Me, Contact, thank-you and 404 pages |
| `src/_project.html` | The layout every project page uses |
| `src/assets/css/style.css` | Colours, fonts and layout (brand colours at the top) |
| `src/assets/js/main.js` | Preloader, effects, mobile menu, portfolio filter, image viewer |
| `build.js` | Turns all of the above into the finished website (in `dist/`) |
| `.pages.yml` | Settings for the older Pages CMS dashboard |
| `src/admin/`, `functions/admin/` | The admin page, the private vault, and their back ends |

To change wording on the About or Contact page, edit `src/about-me/index.html` or `src/contact/index.html`
on github.com (✏️ pencil icon → change the text → **Commit changes**).

## Contact form

The form on the Contact page is sent by [FormSubmit](https://formsubmit.co) (free, no account) to
Pavithranwv@gmail.com.

## Hosting on Cloudflare Pages

Cloudflare dashboard → **Workers & Pages → pavithran → Settings → Build**:
Build command `node build.js`, Build output directory `dist`.

## Edit website (click-to-edit)

Admin page → **Edit website** opens a page of the site with every editable text and picture outlined in gold.
Tap a text to change it (Shift+Enter for a new line, Esc to cancel), or tap a picture to replace it, then **Publish**.
**Undo last publish** puts the pages back as they were before the last publish.

- `lib/editable.mjs` decides what can be edited, the same way in `build.js` (which makes the marked copies at
  `/admin/edit/<page>`) and in the admin API (which writes the change back into `src/<page>`).
- Project pages, testimonials and redesigns are edited in their own admin sections, not here.

## Full control

- **Career timeline, Tools & AI tools, Hero timeline box, Cue assistant** (admin menu → Website): forms that save
  `content/career.json`, `tools.json`, `hero.json` and `cue.json`. `build.js` builds the About page's timeline bar,
  cards and tools, the "Software I work with" band on every page, and the Home page's timeline box from them, and
  writes `/assets/cue.json`, which Cue loads.
- **Edit website** also changes where buttons and links go (tap a button → Link bar).
- **Code editor** (`/admin/code/`): every text file in `src/` and `content/`, with a history for each file.
  `functions/`, `lib/` and `build.js` stay out of it, so logging in and saving always keep working.
- **Restore a file** (`/admin/restore/`): a plain page, separate from the admin page and locked in the code editor,
  that puts any file back to an earlier version, even if a change broke the admin page.
- **Dashboard → Customize**: hide, show and reorder the dashboard boxes; saved for all devices.

## Site settings

Admin page → **Site settings** saves `content/settings.json`: contact details, contact form email, menu,
Google titles and descriptions, the share picture, colours and fonts, the construction page's words, the site icon,
the profile photo, and a **Download backup (ZIP)** button. The pages keep their original details in `src/`;
`build.js` (`settingsFix`) swaps in whatever was changed, on every built page, Cue and the styles, and writes
`/assets/site-settings.json`, which the construction page (`functions/_middleware.js`) reads.

## Showreel

Admin page → **Showreel**. Switch it on, then either paste a YouTube link (best) or upload an MP4/WebM video up to 20 MB. It appears as a big video just under the top of the Home page. You can also add a heading, a line under it, a cover picture, and a "Watch showreel" button in the top section. Uploaded videos are saved in the `videos/` folder. Settings live in `content/showreel.json`.
