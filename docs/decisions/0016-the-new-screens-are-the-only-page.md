# 0016. The new screens are the only page

Status: accepted
Date: 2027-01-02
Paths: dashboard/app.html, bin/dashboard.py, bin/team.py, bin/a11y-check.mjs, bin/nav-page.mjs, bin/onboarding-page.mjs, bin/selftest-nav.sh, bin/selftest-onboarding.sh
Keywords: dashboard, old page, index.html, app.html, /app, first run, setup, schedules, Helm, Connections, Demo, Shoelace, removed

## What was chosen

**`dashboard/index.html` is removed and `dashboard/app.html` is served in its place,** at `/`, at `/index.html` and at `/app`, so an old bookmark still opens. The owner asked for it on 2027-01-02: "remove the old page and replace with New Look". Two pages meant two menus, two fonts and two answers to "where do I do this".

**What moved first, because nothing else could do it:**

- *The first time.* A new data folder opens on "Set up Quarterdeck": what this computer has and lacks, what is missing first, each with its command and a Copy button. It runs nothing. "Skip this" and "Add your first project" both end it for good.
- *Schedules.* Settings lists the work that starts by itself, with Pause, Resume, Remove and "New schedule". A schedule spends money and no terminal command can make, pause or remove one, so it could not wait.
- *A project whose folder is gone.* The new screens left out a registered project when its folder had moved or was no git checkout. It is listed again, says where the folder was, and shows the command that takes it off the list.

**What did not move has a ticket each,** #297 to #314, with the terminal command that does the same today. Helm (#297) is first, in the release after this one. Connections (#298) is designed again before it is built, not copied. The server side of every one of them stays, and its tests stay.

**The old page's own files went with it:** its scripts, its stylesheet, the Shoelace components and Space Grotesk in the dashboard. The pure Helm modules (`helm.js`, `assistant.js`, `suggest.js`, `turns.js`, `convo.js`) stay for #297. Everything can be read at the tag `v0.4.0`.

**The browser checks were rewritten for the one page, not dropped.** `a11y-check.mjs` walks every page in both themes at two widths; `nav-page.mjs` covers the address, Back and Forward, hostile addresses, type and widths, and the schedules; `onboarding-page.mjs` covers the first time and adding a project.

## Options rejected, and what each costs

- **Move everything first, then remove:** about 18 features, some of them never opened by anyone. The two pages would have stayed side by side for weeks, which was the complaint.
- **Keep the old page at another address:** every change has to be made and tested twice, and a menu link to it is a door back into the confusion.
- **Move Connections as it was:** the owner wants it designed again. A copy would be thrown away.
- **Remove the server side too:** less code, but Helm and Connections would have to be written again from nothing in the next releases.

## What is hard to reverse

- Little. The old page is one tag away, and no data changed shape.

## Known limits

- Until #298, a service is connected with `qtdeck connect`, and one that fails does not say so on a page.
- Until #313, an add-on's alerts, events and page have no place on a screen. The add-on itself still loads and runs.
- Until #299 there is no Demo. The website's tour shows the screens with made-up projects.
- "New schedule" offers the jobs that make sense without more input. A schedule made earlier with other options keeps them and is listed.

## What would make this wrong

- More than one of the removed pages is asked for again in the first two weeks. Then its ticket goes before Helm.
