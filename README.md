<a href="https://p10node.org"><img src="images/banner.png" width="100%" alt="p10node OSS, an open-source non-profit organization. Released under open licences. Maintained in public."></a>

# p10node/.github

How [p10node OSS](https://p10node.org) presents itself on GitHub: the organization's profile page, its logos and pictures, and the files every repository of the organization inherits.

| Path | What it is |
|:--|:--|
| [profile/README.md](profile/README.md) | The page at [github.com/p10node](https://github.com/p10node) |
| [FUNDING.yml](FUNDING.yml) | The Sponsor button, on every repository that has no file of its own |
| [images/](images/) | Logos, social pictures, the profile banner and the project badges |
| [scripts/draw.ts](scripts/draw.ts) | Draws the banner and the badges from p10node.org's own sources |

## Logos and pictures

<p>
  <img src="images/p10node-oss-logo.svg" height="44" alt="p10node OSS logo">&nbsp;&nbsp;
  <img src="images/p10node-oss-mark.svg" height="44" alt="p10node OSS mark">
</p>

Green `#2DA44E`, deep green `#116329`, white lettering. Each logo and social picture has its SVG source beside its PNG export.

| Picture | Files | Size |
|:--|:--|:--|
| Logo | [SVG](images/p10node-oss-logo.svg) · [PNG](images/p10node-oss-logo.png) | 760 × 165 (PNG at 2×) |
| Mark, rounded | [SVG](images/p10node-oss-mark.svg) · [PNG](images/p10node-oss-mark.png) | 512 × 512 (PNG at 2×) |
| Avatar, `p10` | [SVG](images/social/avatar.svg) · [PNG](images/social/avatar.png) | 1024 × 1024 |
| Avatar, `p10node` | [SVG](images/social/avatar-square.svg) · [PNG](images/social/avatar-square.png) | 1024 × 1024 |
| GitHub social preview | [SVG](images/social/github-social-preview.svg) · [PNG](images/social/github-social-preview.png) | 1280 × 640 |
| Open Graph | [SVG](images/social/og-image.svg) · [PNG](images/social/og-image.png) | 1200 × 630 |
| X header | [SVG](images/social/x-header.svg) · [PNG](images/social/x-header.png) | 1500 × 500 |
| LinkedIn cover | [SVG](images/social/linkedin-cover.svg) · [PNG](images/social/linkedin-cover.png) | 1128 × 191 |
| Profile banner | [PNG](images/banner.png) | 1280 × 240 (at 2×) |
| Project badges | [images/projects/](images/projects/) | one SVG per featured project |

## Redrawing the banner and the badges

The banner is the door of p10node.org with the site's own words, and each badge is the site's `name | status` form. Both are drawn from the website's source, `p10node-org`, checked out next to this repository, so they never drift from the site:

```sh
bun scripts/draw.ts ../p10node-org
```

It needs [Bun](https://bun.sh), that checkout with `bun install` run in it, and Google Chrome for the banner. Run it again when a project's status changes in the site's `src/data/curated.ts`, or when the home page changes its words or its door. A newly featured project also needs its cell in the table of [profile/README.md](profile/README.md).
