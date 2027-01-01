# Drafts for NuvioMedia/NuvioTV (not posted)

Nuvio closes feature PRs that have no maintainer-approved request, so these come first. One feature per issue.

## 1. Comment on the open request for custom fonts

Where: https://github.com/NuvioMedia/NuvioTV/issues/3791

> This would help Arabic users too. Inter, DM Sans and Open Sans, the three app fonts, have no Arabic glyphs, so Arabic
> text falls back to the system font and the font setting has no visible effect on it.
>
> If custom fonts are more than you want to take on, a smaller step would be bundling one Arabic family, such as Tajawal
> (SIL Open Font License, about 60 KB per weight), as an extra app font.
>
> I'd be glad to implement either one if a maintainer approves it.

## 2. New feature request

**Title:** [Feature]: Show a second-language title under the main title

**Area:** UI / Layout

**Problem statement**

> I want to see the English title with its Arabic name below it. The TMDB language setting is either/or:
> English gives English titles only, and Arabic switches descriptions and other details as well.

**Proposed solution**

> An optional "Secondary title language" setting, off by default. When set, the Modern Home hero and the details page show
> the title in that language on a smaller line under the main title or logo. Nothing is shown when TMDB has no translation
> or it matches the main title.

**Are you planning to implement this yourself?** Yes, but I understand implementation still needs maintainer approval

**Alternatives considered**

> An add-on that draws both titles into the logo and landscape images. It works, but only for that add-on's own rows, and
> TMDB enrichment replaces the artwork.
