# PosNew Hub

[Portal BSU 2026](https://bsu.posnew.com/) is available in Quick Launch and the directory for NIK checks, QR downloads, and disbursement guidance.

PosNew Hub is an independent logistics productivity portal created by Ikhsan Radiansyah. It provides a single directory for operational utilities, business automation tools, pricing calculators, tracking services, converters, and independent projects. The directory also includes an AI-assisted official offer-letter generator at `suratpenawaran.posnew.com`, a print-ready PDF shipping label generator at `label.posnew.com`, a customer-facing Standard Parcel tariff calculator at `tarifppb.posnew.com`, the v23 Prangko Prisma ordering and design workflow at `prisma.posnew.com` with guided cropping, automatic background removal, five templates, and 300 DPI output, plus completed-passport home delivery registration at `paspor.posnew.com`.

## Project structure

```text
.
├── index.html                 # Main workspace directory
├── about-me.html              # Creator profile
├── 404.html                   # Custom not-found page
├── assets/
│   ├── styles.css             # Shared responsive design system
│   ├── app.js                 # Search, filters, theme and UI behavior
│   └── ikhsan-radiansyah.webp # Optimized profile image
├── functions/_middleware.js   # Redirects the old Pages domain to posnew.com
├── _headers                   # Security and caching headers for Cloudflare Pages
├── site.webmanifest           # Installable web-app metadata
├── sitemap.xml
├── robots.txt
└── favicon / social preview assets
```

## Deploying to Cloudflare Pages

1. Replace the repository contents with this project while keeping the existing Git history.
2. Commit and push the changes to the branch connected to Cloudflare Pages.
3. No build command is required. Use the repository root as the output directory.

## Editing the workspace directory

Workspace cards are defined directly in `index.html`. Each card has:

- `data-category` for category filters;
- `data-search` for search keywords;
- a destination URL;
- a title, description, tags, and Lucide icon.

The site uses static HTML, CSS, and JavaScript only.

> PosNew Hub is independently developed and is not an official corporate website of PT Pos Indonesia (Persero).
