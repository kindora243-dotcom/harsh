# Lawn wedding venue website

A single-file, high-converting landing page for an open-air wedding lawn (`index.html`). No build step: open it in a browser or upload it to any static host (Netlify, Vercel, GitHub Pages, cPanel).

## What's on the page

- Sticky header with phone and a "Check date" button; a fixed Call / Chat / Check date bar on phones
- Illustrated dusk mandap hero with the offer (free 48-hour date hold) and key reassurances
- Date-availability form above the fold that turns into a pre-filled WhatsApp enquiry
- Key figures, a function-by-function plan (haldi to reception), three priced packages
- Live budget estimator (guests, days, menu, decor) that sends the estimate on WhatsApp
- Objection-handling sections: rain plan, power backup, rooms, parking, safety, outside vendors, booking steps and FAQ

## Make it the client's own

All venue name, phone, prices and figures are **sample placeholders**.

1. Edit the `CFG` block at the top of the main `<script>` in `index.html`: name, phone, WhatsApp number (digits with country code), address, lawn rent, menus and decor prices.
2. Replace the figures, package text, FAQ answers and function capacities with the venue's real facts.
3. Add real Google reviews and real photos of the lawn — these lift conversion most and were deliberately not invented.
4. Optional: add Google Analytics / Meta Pixel; the form already fires a `generate_lead` event if `gtag` is present.
